// ============================================================
// Águila Inventario Pro - Módulo: qa-block2-inventory.mjs
// Copyright © 2026 José A. G. Betancourt
// ============================================================

/**
 * ÁGUILA INVENTARIO PRO — SUITE DE PRUEBAS QA BLOQUE 2 (ESCENARIOS A–H)
 * Archivo: tests/qa-block2-inventory.mjs
 *
 * Cobertura integral:
 * - Suite A: Acordeón de marcas con apóstrofes (Sonric's, Sabritas, Gamesa) vía toggleBrandUI y applyBrandStates
 * - Suite B: renderProductCard (1 activa + 1 vacía, 2 activas, sin existencias/Resurtir) y validaciones de movimiento
 * - Suite C: Colisión window.editarProducto (carga en ambos órdenes inventory-ui.js <-> inventory.js, 1 lote y multi-lote)
 * - Suite D: Fechas locales (parseLocalDate, getLocalDateString, TZ negativa, inválidos, timestamps, 0 días en renderSingleWarehouse)
 * - Suite E: inventory-core.js (1 lote y multi-lote, agotamiento parcial, total del más próximo y total global -> fechaCaducidad '')
 * - Suite F: lote-mover.js (parcial, total, fusión, destinos vacíos/'__custom__', normalización 'recepcion', sincronización previa al render)
 * - Suite G: cargarInventario / loadInventory (éxito, error RTDB, timeout 10s, reintento tras error, token anti-liberación prematura)
 * - Suite H: search-controller.js (búsqueda, limpieza síncrona con #btn-clear-search sin duplicados, nueva búsqueda, preservación de filtros)
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

console.log(`📁 Directorio raíz: ${rootDir}`);
console.log('🧪 Iniciando Suite QA Bloque 2 (Escenarios A–H)...\n');

const testResults = {
  total: 0,
  passed: 0,
  failed: 0,
  suites: []
};

function startSuite(suiteName) {
  console.log(`\n================================================================================`);
  console.log(`🔷 ${suiteName}`);
  console.log(`================================================================================`);
  const suiteRecord = { name: suiteName, tests: [] };
  testResults.suites.push(suiteRecord);
  return suiteRecord;
}

async function runTest(suiteRecord, testName, testFn) {
  testResults.total++;
  process.stdout.write(`  ▶ ${testName}... `);
  try {
    await testFn();
    testResults.passed++;
    suiteRecord.tests.push({ name: testName, status: 'PASS' });
    console.log('✅ [PASS]');
  } catch (error) {
    testResults.failed++;
    const errMsg = error && error.stack ? error.message : String(error);
    suiteRecord.tests.push({ name: testName, status: 'FAIL', error: errMsg });
    console.log(`❌ [FAIL]\n      Motivo: ${errMsg}`);
    if (process.env.DEBUG_TESTS) {
      console.error(error);
    }
  }
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function parseAttributes(attrStr) {
  const attrs = {};
  const attrRegex = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  const cleaned = String(attrStr || '').replace(attrRegex, (_, key, v1, v2) => {
    attrs[key] = decodeHtmlEntities(v1 !== undefined ? v1 : v2);
    return ' ';
  });
  const boolRegex = /(?:^|\s)([a-zA-Z_][a-zA-Z0-9_:-]*)(?=\s|$)/g;
  let b;
  while ((b = boolRegex.exec(cleaned)) !== null) {
    attrs[b[1]] = true;
  }
  return attrs;
}

function parseHtmlFragment(html, parentNode = null) {
  const nodes = [];
  const src = String(html || '');
  const tagStack = [];
  const tokenRegex = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)([^>]*?)(\/?)>/g;
  let lastIndex = 0;
  let match;

  function appendText(text) {
    if (!text) return;
    const target = tagStack.length > 0 ? tagStack[tagStack.length - 1] : null;
    if (target) {
      target._rawText += text;
    }
  }

  while ((match = tokenRegex.exec(src)) !== null) {
    if (match.index > lastIndex) {
      appendText(src.slice(lastIndex, match.index));
    }
    lastIndex = tokenRegex.lastIndex;

    if (match[0].startsWith('<!--')) continue;

    if (match[1]) {
      // Closing tag
      const closeTag = match[1].toUpperCase();
      for (let i = tagStack.length - 1; i >= 0; i--) {
        if (tagStack[i].tagName === closeTag) {
          const closed = tagStack.splice(i)[0];
          closed._innerHTML = src.slice(closed._contentStart, match.index);
          closed.textContent = closed._rawText.replace(/\s+/g, ' ').trim();
          closed.innerText = closed.textContent;
          break;
        }
      }
      continue;
    }

    const tagName = match[2].toUpperCase();
    const attrStr = match[3] || '';
    const selfClosing = Boolean(match[4]) || ['INPUT', 'IMG', 'BR', 'HR'].includes(tagName);

    const el = new MockElement('', tagName);
    el._rawText = '';
    el._contentStart = tokenRegex.lastIndex;
    const attrs = parseAttributes(attrStr);
    Object.entries(attrs).forEach(([k, v]) => {
      if (k === 'class') {
        String(v).split(/\s+/).filter(Boolean).forEach(c => el.classList.add(c));
      } else if (k === 'style') {
        String(v).split(';').forEach(pair => {
          const idx = pair.indexOf(':');
          if (idx > -1) {
            const prop = pair.slice(0, idx).trim().replace(/-([a-z])/g, (_, g) => g.toUpperCase());
            const val = pair.slice(idx + 1).trim();
            if (prop) el.style[prop] = val;
          }
        });
      } else if (k === 'hidden') {
        el.hidden = true;
      } else if (k === 'disabled') {
        el.disabled = true;
      } else {
        el.setAttribute(k, v === true ? '' : v);
      }
    });

    const currentParent = tagStack.length > 0 ? tagStack[tagStack.length - 1] : parentNode;
    if (currentParent) {
      el.parentNode = currentParent;
      if (tagStack.length > 0) {
        currentParent.children.push(el);
      } else {
        nodes.push(el);
      }
    } else {
      nodes.push(el);
    }

    if (!selfClosing) {
      tagStack.push(el);
    }
  }

  return nodes;
}

class MockEvent {
  constructor(type, opts = {}) {
    this.type = type;
    this.bubbles = Boolean(opts.bubbles);
    this.defaultPrevented = false;
    this.propagationStopped = false;
    this.target = opts.target || null;
    this.currentTarget = opts.currentTarget || null;
  }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this.propagationStopped = true; }
}

class MockElement {
  constructor(id = '', tagName = 'DIV') {
    this.id = id;
    this.tagName = String(tagName || 'DIV').toUpperCase();
    this._value = '';
    this.textContent = '';
    this.innerText = '';
    this._innerHTML = '';
    this.style = {};
    this.disabled = false;
    this.hidden = false;
    this.dataset = {};
    this.attrs = {};
    this.listeners = {};
    this.children = [];
    this.options = [];
    this.selectedIndex = 0;
    this.parentNode = null;
    this.focused = false;
    this.focusCount = 0;

    const classes = new Set();
    this._classes = classes;
    this.classList = {
      add: (...tokens) => tokens.forEach(t => classes.add(t)),
      remove: (...tokens) => tokens.forEach(t => classes.delete(t)),
      contains: (token) => classes.has(token),
      toggle: (token) => {
        if (classes.has(token)) {
          classes.delete(token);
          return false;
        }
        classes.add(token);
        return true;
      }
    };
  }

  get className() {
    return Array.from(this._classes).join(' ');
  }

  set className(val) {
    this._classes.clear();
    String(val || '').split(/\s+/).filter(Boolean).forEach(c => this._classes.add(c));
  }

  get value() {
    return this._value || '';
  }

  set value(val) {
    this._value = String(val ?? '');
    if (this.tagName === 'SELECT' && Array.isArray(this.options)) {
      let foundIndex = -1;
      this.options.forEach((opt, idx) => {
        const matches = String(opt.value).toLowerCase() === String(this._value).toLowerCase();
        opt.selected = matches;
        if (matches && foundIndex === -1) foundIndex = idx;
      });
      if (foundIndex !== -1) this.selectedIndex = foundIndex;
    }
  }

  get innerHTML() {
    return this._innerHTML;
  }

  set innerHTML(html) {
    this._innerHTML = String(html || '');
    this.children = [];
    this.options = [];
    const parsed = parseHtmlFragment(this._innerHTML, this);
    this.children.push(...parsed);
    if (this.tagName === 'SELECT') {
      this.options = this.querySelectorAll('option');
      const selIdx = this.options.findIndex(o => o.selected);
      if (selIdx !== -1) {
        this.selectedIndex = selIdx;
        this._value = this.options[selIdx].value;
      } else if (this.options.length > 0 && !this._value) {
        this._value = this.options[0].value;
      }
    }
  }

  insertAdjacentHTML(position, html) {
    if (position === 'beforeend') {
      const parsed = parseHtmlFragment(html, this);
      this.children.push(...parsed);
      this._innerHTML += String(html || '');
    } else {
      this.innerHTML = String(html || '') + this._innerHTML;
    }
  }

  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  remove() {
    if (this.parentNode && Array.isArray(this.parentNode.children)) {
      this.parentNode.children = this.parentNode.children.filter(c => c !== this);
    }
  }

  focus() {
    this.focused = true;
    this.focusCount++;
  }

  setAttribute(name, val) {
    this.attrs[name] = String(val);
    if (name === 'id') this.id = String(val);
    if (name === 'value') this.value = String(val);
    if (name === 'hidden') this.hidden = true;
    if (name.startsWith('data-')) {
      const rawKey = name.slice(5);
      const camelKey = rawKey.replace(/-([a-z])/g, (_, g) => g.toUpperCase());
      this.dataset[rawKey] = String(val);
      this.dataset[camelKey] = String(val);
    }
  }

  getAttribute(name) {
    if (name === 'id' && this.id) return this.id;
    if (name === 'class') return this.className;
    if (Object.prototype.hasOwnProperty.call(this.attrs, name)) {
      return this.attrs[name];
    }
    if (name.startsWith('data-')) {
      const rawKey = name.slice(5);
      const camelKey = rawKey.replace(/-([a-z])/g, (_, g) => g.toUpperCase());
      if (this.dataset[rawKey] !== undefined) return this.dataset[rawKey];
      if (this.dataset[camelKey] !== undefined) return this.dataset[camelKey];
    }
    return null;
  }

  hasAttribute(name) {
    return this.getAttribute(name) !== null;
  }

  removeAttribute(name) {
    delete this.attrs[name];
    if (name === 'hidden') this.hidden = false;
    if (name.startsWith('data-')) {
      const rawKey = name.slice(5);
      delete this.dataset[rawKey];
    }
  }

  addEventListener(evt, fn) {
    this.listeners[evt] = this.listeners[evt] || [];
    this.listeners[evt].push(fn);
  }

  removeEventListener(evt, fn) {
    if (!this.listeners[evt]) return;
    this.listeners[evt] = this.listeners[evt].filter(f => f !== fn);
  }

  async dispatchEvent(evt) {
    const ev = typeof evt === 'string' ? new MockEvent(evt) : evt;
    ev.target = this;
    ev.currentTarget = this;
    if (typeof this['on' + ev.type] === 'function') {
      await this['on' + ev.type].call(this, ev);
    }
    const fns = this.listeners[ev.type] || [];
    for (const fn of fns) {
      await fn.call(this, ev);
    }
  }

  async click() {
    await this.dispatchEvent(new MockEvent('click', { bubbles: true }));
  }

  _matchesSingleSelector(sel) {
    const s = sel.trim();
    if (!s) return false;
    if (s.startsWith('#')) {
      return this.id === s.slice(1);
    }
    if (s.startsWith('.')) {
      return this.classList.contains(s.slice(1));
    }
    const attrExact = /^\[([a-zA-Z0-9_-]+)=["']([\s\S]*)["']\]$/.exec(s);
    if (attrExact) {
      return this.getAttribute(attrExact[1]) === attrExact[2];
    }
    const attrPresence = /^\[([a-zA-Z0-9_-]+)\]$/.exec(s);
    if (attrPresence) {
      return this.hasAttribute(attrPresence[1]);
    }
    const tagAttr = /^([a-zA-Z0-9-]+)\[([a-zA-Z0-9_-]+)=["']([\s\S]*)["']\]$/.exec(s);
    if (tagAttr) {
      return this.tagName === tagAttr[1].toUpperCase() && this.getAttribute(tagAttr[2]) === tagAttr[3];
    }
    if (/^[a-zA-Z0-9-]+$/.test(s)) {
      return this.tagName === s.toUpperCase();
    }
    return false;
  }

  _matchesSelector(selector) {
    const parts = String(selector || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return false;
    if (parts.length === 1) {
      return this._matchesSingleSelector(parts[0]);
    }
    if (!this._matchesSingleSelector(parts[parts.length - 1])) return false;
    let cursor = this.parentNode;
    let idx = parts.length - 2;
    while (cursor && idx >= 0) {
      if (cursor._matchesSingleSelector && cursor._matchesSingleSelector(parts[idx])) {
        idx--;
      }
      cursor = cursor.parentNode;
    }
    return idx < 0;
  }

  _collectAll(acc = []) {
    for (const child of this.children) {
      acc.push(child);
      if (child._collectAll) child._collectAll(acc);
    }
    return acc;
  }

  querySelectorAll(selector) {
    const all = this._collectAll([]);
    return all.filter(el => el._matchesSelector(selector));
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

class MockDocument {
  constructor() {
    this.body = new MockElement('body', 'BODY');
    this.elementsById = new Map();
    this.listeners = {};
  }

  registerElement(el) {
    if (el && el.id) this.elementsById.set(el.id, el);
    return el;
  }

  createElement(tagName) {
    return new MockElement('', tagName);
  }

  _allElements() {
    const seen = new Set();
    const result = [];
    const walk = (el) => {
      if (!el || seen.has(el)) return;
      seen.add(el);
      result.push(el);
      if (Array.isArray(el.children)) {
        el.children.forEach(walk);
      }
    };
    walk(this.body);
    this.elementsById.forEach(walk);
    return result;
  }

  getElementById(id) {
    if (this.elementsById.has(id)) return this.elementsById.get(id);
    const found = this._allElements().find(el => el.id === id) || null;
    return found;
  }

  querySelectorAll(selector) {
    return this._allElements().filter(el => el._matchesSelector(selector));
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  addEventListener(evt, fn) {
    this.listeners[evt] = this.listeners[evt] || [];
    this.listeners[evt].push(fn);
  }
}

function createFakeTimers() {
  let nextId = 1;
  const tasks = new Map();
  let now = 0;

  return {
    setTimeout(fn, delay = 0) {
      const id = nextId++;
      tasks.set(id, { id, fn, runAt: now + Math.max(0, Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) {
      if (id !== null && id !== undefined) {
        tasks.delete(id);
      }
    },
    advanceBy(ms) {
      const target = now + ms;
      while (true) {
        let earliest = null;
        for (const task of tasks.values()) {
          if (task.runAt <= target && (!earliest || task.runAt < earliest.runAt)) {
            earliest = task;
          }
        }
        if (!earliest) break;
        tasks.delete(earliest.id);
        now = earliest.runAt;
        earliest.fn();
      }
      now = target;
    },
    pendingCount() {
      return tasks.size;
    }
  };
}

function createRtdbMock(initialData = {}) {
  const db = JSON.parse(JSON.stringify(initialData));
  const listeners = new Map();

  function getAtPath(pathStr) {
    const parts = String(pathStr || '').split('/').filter(Boolean);
    let cur = db;
    for (const p of parts) {
      if (cur == null || typeof cur !== 'object') return null;
      cur = cur[p];
    }
    return cur === undefined ? null : JSON.parse(JSON.stringify(cur));
  }

  function setAtPath(pathStr, val) {
    const parts = String(pathStr || '').split('/').filter(Boolean);
    if (parts.length === 0) return;
    let cur = db;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') {
        cur[parts[i]] = {};
      }
      cur = cur[parts[i]];
    }
    if (val === undefined || val === null) {
      delete cur[parts[parts.length - 1]];
    } else {
      cur[parts[parts.length - 1]] = JSON.parse(JSON.stringify(val));
    }
  }

  function resolveServerTimestamps(obj) {
    if (obj === null || obj === undefined) return obj;
    if (typeof obj === 'object' && obj.__serverTimestamp) return Date.now();
    if (Array.isArray(obj)) return obj.map(resolveServerTimestamps);
    if (typeof obj === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(obj)) {
        out[k] = resolveServerTimestamps(v);
      }
      return out;
    }
    return obj;
  }

  function makeRef(pathStr) {
    const cleanPath = String(pathStr || '').replace(/^\/+|\/+$/g, '');
    return {
      _path: cleanPath,
      async once(evt) {
        assert.equal(evt, 'value');
        const val = getAtPath(cleanPath);
        return {
          exists: () => val !== null && val !== undefined,
          val: () => val
        };
      },
      async set(val) {
        setAtPath(cleanPath, resolveServerTimestamps(val));
      },
      async update(patch) {
        const cur = getAtPath(cleanPath) || {};
        setAtPath(cleanPath, { ...cur, ...resolveServerTimestamps(patch) });
      },
      async push(val) {
        const key = 'push_' + Math.random().toString(36).slice(2, 9);
        const cur = getAtPath(cleanPath) || {};
        cur[key] = resolveServerTimestamps(val);
        setAtPath(cleanPath, cur);
        return { key };
      },
      async transaction(updater, onComplete) {
        const current = getAtPath(cleanPath);
        const result = updater(current);
        if (result === undefined) {
          if (typeof onComplete === 'function') {
            await onComplete(null, false, { val: () => current, exists: () => current !== null });
          }
          return { committed: false, snapshot: { val: () => current } };
        }
        const resolved = resolveServerTimestamps(result);
        setAtPath(cleanPath, resolved);
        const snap = { val: () => getAtPath(cleanPath), exists: () => true };
        if (typeof onComplete === 'function') {
          await onComplete(null, true, snap);
        }
        return { committed: true, snapshot: snap };
      },
      on(evt, successCb, errorCb) {
        listeners.set(cleanPath, { evt, successCb, errorCb });
        return successCb;
      },
      off(evt, cb) {
        offCalls.push({ path: cleanPath, evt, cb });
        const cur = listeners.get(cleanPath);
        if (!cur) return;
        if (!cb || cur.successCb === cb) {
          listeners.delete(cleanPath);
        }
      }
    };
  }

  const offCalls = [];

  return {
    db,
    listeners,
    offCalls,
    getAtPath,
    setAtPath,
    firebase: {
      auth: () => ({ currentUser: { uid: 'qa-uid-1', email: 'qa@aguila.test' } }),
      database: Object.assign(
        () => ({ ref: (p) => makeRef(p) }),
        { ServerValue: { TIMESTAMP: { __serverTimestamp: true } } }
      )
    }
  };
}

function loadScripts(ctx, files) {
  for (const file of files) {
    const fullPath = path.join(rootDir, file);
    const code = fs.readFileSync(fullPath, 'utf8');
    vm.runInContext(code, ctx, { filename: fullPath });
  }
}

function createBaseVmContext(options = {}) {
  const doc = options.document || new MockDocument();
  const toasts = [];
  const storageMap = new Map();
  const fakeTimers = options.fakeTimers || null;

  const sandbox = {
    console: options.quiet ? { log: () => {}, warn: () => {}, error: () => {}, debug: () => {}, info: () => {} } : console,
    document: doc,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    RegExp,
    Error,
    Promise,
    Set,
    Map,
    URL,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURIComponent,
    decodeURIComponent,
    escape,
    unescape,
    btoa: (str) => Buffer.from(str, 'binary').toString('base64'),
    atob: (b64) => Buffer.from(b64, 'base64').toString('binary'),
    setTimeout: fakeTimers ? fakeTimers.setTimeout : setTimeout,
    clearTimeout: fakeTimers ? fakeTimers.clearTimeout : clearTimeout,
    Event: MockEvent,
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k)
    },
    showToast: (msg, type) => {
      toasts.push({ msg, type });
    },
    escapeHtml: (str) => String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;'),
    escapeJsStr: (str) => String(str ?? '')
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/"/g, '\\"'),
    firebase: options.firebase || undefined,
    INVENTORY_STATE: {
      productos: [],
      productosFiltrados: [],
      marcasExpandidas: {},
      filtroEstado: 'todos',
      filtroBodega: 'all',
      searchTerm: '',
      isRenderingInventory: false,
      determinante: 'DETQA1'
    },
    ANALYTICS_STATE: {
      resumen: { analyticsPerProduct: {} },
      movimientos: []
    },
    BRAND_EXPIRY_CONFIG: {
      Sabritas: 45,
      Gamesa: 60,
      Quaker: 90,
      "Sonric's": 90,
      default: 60
    }
  };

  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox._toasts = toasts;
  const ctx = vm.createContext(sandbox);
  return { ctx, doc, toasts, storageMap };
}

function relativeDate(daysOffset) {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// =============================================================================
// SUITE A: Acordeón de marcas con apóstrofes (Sonric's y otras marcas)
// =============================================================================
const suiteA = startSuite("Suite A: Acordeón de marcas (Sonric's y otras marcas)");

await runTest(suiteA, "A1: toggleBrandUI abre y cierra Sonric's sin afectar Sabritas ni Gamesa", async () => {
  const { ctx, doc } = createBaseVmContext({ quiet: true });
  const invList = doc.registerElement(new MockElement('inventory-list', 'DIV'));
  doc.registerElement(new MockElement('out-of-stock-list', 'DIV'));
  doc.body.appendChild(invList);

  loadScripts(ctx, ['date-utils.js', 'inventory.js', 'inventory-ui.js']);
  ctx.INVENTORY_STATE.marcasExpandidas = {
    "Sonric's": true,
    Sabritas: true,
    Gamesa: true
  };

  const products = [
    {
      codigoBarras: '750100000001',
      nombre: "Paleta Sonric's",
      marca: "Sonric's",
      piezasPorCaja: 24,
      totalCajas: 4,
      totalPiezas: 96,
      bodegas: [{ id: 'lot_s1', loteId: 'lot_s1', ubicacion: 'Dulces 1', cajas: 4, fechaCaducidad: relativeDate(90) }]
    },
    {
      codigoBarras: '750100000002',
      nombre: 'Doritos Nacho',
      marca: 'Sabritas',
      piezasPorCaja: 30,
      totalCajas: 5,
      totalPiezas: 150,
      bodegas: [{ id: 'lot_sab1', loteId: 'lot_sab1', ubicacion: 'Botana 1', cajas: 5, fechaCaducidad: relativeDate(60) }]
    },
    {
      codigoBarras: '750100000003',
      nombre: 'Emperador Chocolate',
      marca: 'Gamesa',
      piezasPorCaja: 18,
      totalCajas: 3,
      totalPiezas: 54,
      bodegas: [{ id: 'lot_gam1', loteId: 'lot_gam1', ubicacion: 'Galleta 1', cajas: 3, fechaCaducidad: relativeDate(60) }]
    }
  ];

  ctx.renderInventoryUI(products, 'inventory-list', { isPreGrouped: true });

  const sections = doc.querySelectorAll('[data-brand-section]');
  const sonricsSection = sections.find(el => el.getAttribute('data-brand-section') === "Sonric's");
  const sabritasSection = sections.find(el => el.getAttribute('data-brand-section') === 'Sabritas');
  const gamesaSection = sections.find(el => el.getAttribute('data-brand-section') === 'Gamesa');

  assert.ok(sonricsSection, "Debe existir sección DOM para Sonric's");
  assert.ok(sabritasSection, 'Debe existir sección DOM para Sabritas');
  assert.ok(gamesaSection, 'Debe existir sección DOM para Gamesa');

  // Cerrar Sonric's vía toggleBrandUI
  ctx.toggleBrandUI("Sonric's");
  assert.equal(ctx.INVENTORY_STATE.marcasExpandidas["Sonric's"], false);
  assert.equal(sonricsSection.querySelector('[data-products-list]').style.display, 'none');
  assert.equal(sonricsSection.querySelector('[data-brand-header]').classList.contains('expanded'), false);
  assert.equal(sonricsSection.querySelector('[data-brand-arrow]').textContent, 'chevron_right');

  // Sabritas y Gamesa siguen abiertas
  assert.equal(sabritasSection.querySelector('[data-products-list]').style.display, 'block');
  assert.equal(gamesaSection.querySelector('[data-products-list]').style.display, 'block');

  // Reabrir Sonric's vía toggleBrandUI
  ctx.toggleBrandUI("Sonric's");
  assert.equal(ctx.INVENTORY_STATE.marcasExpandidas["Sonric's"], true);
  assert.equal(sonricsSection.querySelector('[data-products-list]').style.display, 'block');
  assert.equal(sonricsSection.querySelector('[data-brand-header]').classList.contains('expanded'), true);
  assert.equal(sonricsSection.querySelector('[data-brand-arrow]').textContent, 'expand_more');

  // Cerrar y reabrir Sabritas
  ctx.toggleBrandUI('Sabritas');
  assert.equal(sabritasSection.querySelector('[data-products-list]').style.display, 'none');
  ctx.toggleBrandUI('Sabritas');
  assert.equal(sabritasSection.querySelector('[data-products-list]').style.display, 'block');
});

await runTest(suiteA, "A2: applyBrandStates sincroniza expansión/colapso de Sonric's y otras marcas", async () => {
  const { ctx, doc } = createBaseVmContext({ quiet: true });
  const invList = doc.registerElement(new MockElement('inventory-list', 'DIV'));
  doc.body.appendChild(invList);
  loadScripts(ctx, ['date-utils.js', 'inventory.js', 'inventory-ui.js']);

  const products = [
    {
      codigoBarras: '750100000001',
      nombre: "Gudu Pop Sonric's",
      marca: "Sonric's",
      piezasPorCaja: 20,
      totalCajas: 2,
      totalPiezas: 40,
      bodegas: [{ id: 'lot_s1', loteId: 'lot_s1', ubicacion: 'Dulces 1', cajas: 2, fechaCaducidad: relativeDate(80) }]
    },
    {
      codigoBarras: '750100000002',
      nombre: 'Ruffles Queso',
      marca: 'Sabritas',
      piezasPorCaja: 15,
      totalCajas: 4,
      totalPiezas: 60,
      bodegas: [{ id: 'lot_sab1', loteId: 'lot_sab1', ubicacion: 'Botana 1', cajas: 4, fechaCaducidad: relativeDate(80) }]
    }
  ];

  ctx.INVENTORY_STATE.marcasExpandidas = { "Sonric's": true, Sabritas: true };
  ctx.renderInventoryUI(products, 'inventory-list', { isPreGrouped: true });

  ctx.INVENTORY_STATE.marcasExpandidas["Sonric's"] = false;
  ctx.INVENTORY_STATE.marcasExpandidas.Sabritas = false;
  ctx.applyBrandStates();

  const sections = doc.querySelectorAll('[data-brand-section]');
  const sonrics = sections.find(el => el.getAttribute('data-brand-section') === "Sonric's");
  const sabritas = sections.find(el => el.getAttribute('data-brand-section') === 'Sabritas');
  assert.equal(sonrics.querySelector('[data-products-list]').style.display, 'none');
  assert.equal(sabritas.querySelector('[data-products-list]').style.display, 'none');

  ctx.INVENTORY_STATE.marcasExpandidas["Sonric's"] = true;
  ctx.applyBrandStates();
  assert.equal(sonrics.querySelector('[data-products-list]').style.display, 'block');
  assert.equal(sonrics.querySelector('[data-brand-arrow]').textContent, 'expand_more');
  assert.equal(sabritas.querySelector('[data-products-list]').style.display, 'none');
});

// =============================================================================
// SUITE B: renderProductCard y validaciones de movimiento
// =============================================================================
const suiteB = startSuite('Suite B: renderProductCard (bodegas activas/vacías) y validaciones Mover');

await runTest(suiteB, 'B1: 1 bodega activa + 1 vacía habilita Mover apuntando al lote activo', async () => {
  const { ctx } = createBaseVmContext({ quiet: true });
  loadScripts(ctx, ['date-utils.js', 'inventory.js', 'inventory-ui.js']);

  const movedCalls = [];
  ctx.window.moverProducto = (loteId, code) => movedCalls.push({ loteId, code });

  const product = {
    codigoBarras: '750100001001',
    nombre: 'Marías Gamesa',
    marca: 'Gamesa',
    piezasPorCaja: 24,
    totalCajas: 5,
    totalPiezas: 120,
    bodegas: [
      { id: 'lote_vacio', loteId: 'lote_vacio', ubicacion: 'Galleta 1', cajas: 0, stock: 0, fechaCaducidad: relativeDate(20) },
      { id: 'lote_activo', loteId: 'lote_activo', ubicacion: 'Galleta 2', cajas: 5, stock: 5, fechaCaducidad: relativeDate(90) }
    ]
  };

  const html = ctx.renderProductCard(product, 'inventory-list');
  const container = new MockElement('card-wrap', 'DIV');
  container.innerHTML = html;

  const moveBtn = container.querySelector('.btn-move-product');
  assert.ok(moveBtn, 'Debe renderizar botón Mover');
  assert.equal(container.querySelector('[data-resurtir]'), null, 'No debe renderizar Resurtir con stock > 0');

  const onclickCode = moveBtn.getAttribute('onclick');
  assert.ok(onclickCode && onclickCode.includes('lote_activo'), 'El onclick debe apuntar al lote activo');
  assert.ok(!onclickCode.includes('lote_vacio'), 'El onclick NO debe apuntar al lote vacío');

  vm.runInContext(`(function(event){ ${onclickCode} })({ stopPropagation: function(){} })`, ctx);
  assert.deepEqual(movedCalls, [{ loteId: 'lote_activo', code: '750100001001' }]);
});

await runTest(suiteB, 'B2: 2 bodegas activas muestran botones Mover por bodega y guía en botón de tarjeta', async () => {
  const { ctx, toasts } = createBaseVmContext({ quiet: true });
  loadScripts(ctx, ['date-utils.js', 'inventory.js', 'inventory-ui.js']);

  const movedCalls = [];
  ctx.window.moverProducto = (loteId, code) => movedCalls.push({ loteId, code });

  const product = {
    codigoBarras: '750100001002',
    nombre: 'Chokis',
    marca: 'Gamesa',
    piezasPorCaja: 18,
    totalCajas: 7,
    totalPiezas: 126,
    bodegas: [
      { id: 'lote_g1', loteId: 'lote_g1', ubicacion: 'Galleta 1', cajas: 3, stock: 3, fechaCaducidad: relativeDate(40) },
      { id: 'lote_g2', loteId: 'lote_g2', ubicacion: 'Galleta 2', cajas: 4, stock: 4, fechaCaducidad: relativeDate(80) }
    ]
  };

  const html = ctx.renderProductCard(product, 'inventory-list');
  const container = new MockElement('card-wrap', 'DIV');
  container.innerHTML = html;

  const moveBtns = container.querySelectorAll('.btn-move-product');
  assert.equal(moveBtns.length, 3, 'Debe renderizar 2 botones Mover en bodegas + 1 botón Mover en tarjeta');

  const lot1Onclick = moveBtns[0].getAttribute('onclick');
  const lot2Onclick = moveBtns[1].getAttribute('onclick');
  const cardOnclick = moveBtns[2].getAttribute('onclick');

  assert.ok(lot1Onclick.includes('lote_g1'));
  assert.ok(lot2Onclick.includes('lote_g2'));
  assert.ok(cardOnclick.includes('Elige Mover en el lote correspondiente'));

  vm.runInContext(`(function(event){ ${lot1Onclick} })({ stopPropagation: function(){} })`, ctx);
  vm.runInContext(`(function(event){ ${lot2Onclick} })({ stopPropagation: function(){} })`, ctx);
  vm.runInContext(`(function(event){ ${cardOnclick} })({ stopPropagation: function(){} })`, ctx);

  assert.deepEqual(movedCalls, [
    { loteId: 'lote_g1', code: '750100001002' },
    { loteId: 'lote_g2', code: '750100001002' }
  ]);
  assert.ok(toasts.some(t => t.msg.includes('Elige Mover en el lote correspondiente')));
});

await runTest(suiteB, 'B3: Producto sin existencias muestra Resurtir y omite Mover', async () => {
  const { ctx } = createBaseVmContext({ quiet: true });
  loadScripts(ctx, ['date-utils.js', 'inventory.js', 'inventory-ui.js']);

  const product = {
    codigoBarras: '750100001003',
    nombre: 'Arcoiris',
    marca: 'Gamesa',
    piezasPorCaja: 12,
    totalCajas: 0,
    totalPiezas: 0,
    stockTotal: 0,
    bodegas: [
      { id: 'lote_zero', loteId: 'lote_zero', ubicacion: 'Galleta 1', cajas: 0, stock: 0, fechaCaducidad: '' }
    ]
  };

  const html = ctx.renderProductCard(product, 'out-of-stock-list');
  const container = new MockElement('card-wrap', 'DIV');
  container.innerHTML = html;

  assert.ok(container.querySelector('[data-resurtir]'), 'Debe renderizar botón Resurtir');
  assert.equal(container.querySelector('.btn-move-product'), null, 'No debe renderizar botón Mover');
});

await runTest(suiteB, 'B4: Rechaza destino igual al origen, cantidad inválida y permite mover a bodega vacía válida', async () => {
  const cad = relativeDate(100);
  const rtdb = createRtdbMock({
    usuarios: { 'qa-uid-1': { determinante: 'DETQA1' } },
    productos: {
      DETQA1: {
        '750100001004': {
          codigoBarras: '750100001004',
          nombre: 'Cremax',
          marca: 'Gamesa',
          piezasPorCaja: 16,
          stockTotal: 6,
          totalCajas: 6,
          totalPiezas: 96,
          stock: 6,
          fechaCaducidad: cad,
          lotes: {
            lote_g1: { bodega: 'Galleta 1', fechaCaducidad: cad, stock: 6 },
            lote_g2_vacio: { bodega: 'Galleta 2', fechaCaducidad: cad, stock: 0 }
          }
        }
      }
    }
  });

  const { ctx } = createBaseVmContext({ quiet: true, firebase: rtdb.firebase });
  loadScripts(ctx, ['date-utils.js', 'inventory-core.js', 'lote-mover.js']);

  const producto = { codigoBarras: '750100001004', nombre: 'Cremax', marca: 'Gamesa', piezasPorCaja: 16 };
  const loteOrigen = { loteId: 'lote_g1', bodega: 'Galleta 1', fechaCaducidad: cad, stock: 6 };

  // Destino igual al origen
  await assert.rejects(
    () => ctx.window.ejecutarMovimientoLote(producto, loteOrigen, 'galleta 1', 2),
    /igual al lote origen/i
  );

  // Cantidades inválidas
  for (const invalidQty of [0, -1, NaN, '', null, 'abc']) {
    await assert.rejects(
      () => ctx.window.ejecutarMovimientoLote(producto, loteOrigen, 'Galleta 2', invalidQty),
      /CANTIDAD_INVALIDA/
    );
  }

  // Bodega vacía válida como destino ('Galleta 2' tenía stock: 0)
  const res = await ctx.window.ejecutarMovimientoLote(producto, loteOrigen, 'Galleta 2', 2);
  assert.equal(res.success, true);
  assert.equal(res.bodegaDestino, 'Galleta 2');

  const saved = rtdb.getAtPath('productos/DETQA1/750100001004');
  assert.equal(saved.stockTotal, 6);
  assert.equal(saved.lotes.lote_g1.stock, 4);
  assert.equal(saved.lotes.lote_g2_vacio.stock, 2);
});

// =============================================================================
// SUITE C: Colisión window.editarProducto (ambos órdenes de carga)
// =============================================================================
const suiteC = startSuite('Suite C: Colisión window.editarProducto en ambos órdenes de carga');

for (const order of [
  ['inventory.js', 'inventory-ui.js'],
  ['inventory-ui.js', 'inventory.js']
]) {
  const orderLabel = order.join(' -> ');

  await runTest(suiteC, `C1 (${orderLabel}): Edición 1 lote y multi-lote conserva campos, #add-lote-id y botones`, async () => {
    const fakeTimers = createFakeTimers();
    const { ctx, doc } = createBaseVmContext({ quiet: true, fakeTimers });

    const elBarcode = doc.registerElement(new MockElement('add-barcode', 'INPUT'));
    const elName = doc.registerElement(new MockElement('add-product-name', 'INPUT'));
    const elBrand = doc.registerElement(new MockElement('add-brand', 'SELECT'));
    const elPiezas = doc.registerElement(new MockElement('add-pieces-per-box', 'INPUT'));
    const elWarehouse = doc.registerElement(new MockElement('add-warehouse', 'SELECT'));
    elWarehouse.innerHTML = `
      <option value="General">General</option>
      <option value="Galleta 1">Galleta 1</option>
      <option value="Galleta 2">Galleta 2</option>
    `;
    const elDate = doc.registerElement(new MockElement('add-expiry-date', 'INPUT'));
    const elBoxes = doc.registerElement(new MockElement('add-boxes', 'INPUT'));
    const elLoteId = doc.registerElement(new MockElement('add-lote-id', 'INPUT'));

    const tabAdd = doc.registerElement(new MockElement('tab-add', 'DIV'));
    const h2 = new MockElement('', 'H2');
    h2.textContent = 'Agregar Producto';
    tabAdd.appendChild(h2);

    const form = doc.registerElement(new MockElement('add-product-form', 'FORM'));
    const submitBtn = new MockElement('', 'BUTTON');
    submitBtn.setAttribute('type', 'submit');
    submitBtn.textContent = 'Guardar';
    form.appendChild(submitBtn);
    tabAdd.appendChild(form);
    doc.body.appendChild(tabAdd);

    let switchCalls = 0;
    ctx.window.switchTab = () => { switchCalls++; };

    loadScripts(ctx, ['date-utils.js', ...order]);

    assert.ok(
      ctx.window.editarProducto.toString().includes('add-lote-id'),
      `window.editarProducto debe ser la versión multi-lote de inventory-ui.js (${orderLabel})`
    );

    const dateSingle = relativeDate(45);
    const dateLoteA = relativeDate(30);
    const dateLoteB = relativeDate(120);

    // 1) Producto de 1 lote
    const singleProd = {
      id: '750100002001',
      codigoBarras: '750100002001',
      nombre: 'Saladitas',
      marca: 'Gamesa',
      piezasPorCaja: 24,
      totalCajas: 3.5,
      ubicacion: 'Galleta 1',
      fechaCaducidad: dateSingle,
      bodegas: [
        {
          id: 'lote_single_1',
          loteId: 'lote_single_1',
          ubicacion: 'Galleta 1',
          cajas: 3.5,
          fechaCaducidad: dateSingle,
          lotes: [{ id: 'lote_single_1', loteId: 'lote_single_1', ubicacion: 'Galleta 1', cajas: 3.5, fechaCaducidad: dateSingle }]
        }
      ]
    };

    // 2) Producto multi-lote
    const multiProd = {
      id: '750100002002',
      codigoBarras: '750100002002',
      nombre: 'Príncipe',
      marca: 'Gamesa',
      piezasPorCaja: 20,
      totalCajas: 9,
      ubicacion: 'Galleta 1',
      fechaCaducidad: dateLoteA,
      bodegas: [
        {
          id: 'lote_multi_a',
          loteId: 'lote_multi_a',
          ubicacion: 'Galleta 1',
          cajas: 4,
          fechaCaducidad: dateLoteA,
          lotes: [{ id: 'lote_multi_a', loteId: 'lote_multi_a', ubicacion: 'Galleta 1', cajas: 4, fechaCaducidad: dateLoteA }]
        },
        {
          id: 'lote_multi_b',
          loteId: 'lote_multi_b',
          ubicacion: 'Galleta 2',
          cajas: 5,
          fechaCaducidad: dateLoteB,
          lotes: [{ id: 'lote_multi_b', loteId: 'lote_multi_b', ubicacion: 'Galleta 2', cajas: 5, fechaCaducidad: dateLoteB }]
        }
      ]
    };

    ctx.INVENTORY_STATE.productos = [singleProd, multiProd];

    // Editar 1 lote
    await ctx.window.editarProducto('lote_single_1', '750100002001');
    fakeTimers.advanceBy(100);
    assert.equal(elBarcode.value, '750100002001');
    assert.equal(elName.value, 'Saladitas');
    assert.equal(elBrand.value, 'Gamesa');
    assert.equal(elPiezas.value, '24');
    assert.equal(elWarehouse.value, 'Galleta 1');
    assert.equal(elDate.value, dateSingle);
    assert.equal(elBoxes.value, '3.5');
    assert.equal(elLoteId.value, 'lote_single_1');
    assert.equal(ctx.window.EDITING_LOTE_ID, 'lote_single_1');
    assert.equal(h2.textContent, '✏️ Editar Producto');
    assert.equal(submitBtn.textContent, '💾 Actualizar Producto');
    assert.ok(switchCalls >= 1);

    // Editar segundo lote específico de producto multi-lote
    await ctx.window.editarProducto('lote_multi_b', '750100002002');
    fakeTimers.advanceBy(100);
    assert.equal(elBarcode.value, '750100002002');
    assert.equal(elName.value, 'Príncipe');
    assert.equal(elWarehouse.value, 'Galleta 2');
    assert.equal(elDate.value, dateLoteB);
    assert.equal(elBoxes.value, '5');
    assert.equal(elLoteId.value, 'lote_multi_b');
    assert.equal(ctx.window.EDITING_LOTE_ID, 'lote_multi_b');
    assert.equal(ctx.window.EDITING_PRODUCT_ID, 'lote_multi_b');
  });
}

// =============================================================================
// SUITE D: Fechas locales, inválidos, TZ negativa y 0 días
// =============================================================================
const suiteD = startSuite('Suite D: Fechas locales, TZ negativa, inválidos, timestamps y 0 días');

await runTest(suiteD, 'D1: parseLocalDate y getLocalDateString con cambio de año, inválidos y timestamps', async () => {
  const { ctx } = createBaseVmContext({ quiet: true });
  loadScripts(ctx, ['date-utils.js']);

  // Cambio de año local
  const dec31 = ctx.window.parseLocalDate('2026-12-31');
  assert.ok(dec31 instanceof ctx.Date);
  assert.equal(dec31.getFullYear(), 2026);
  assert.equal(dec31.getMonth(), 11);
  assert.equal(dec31.getDate(), 31);
  assert.equal(dec31.getHours(), 0);

  const jan01 = ctx.window.parseLocalDate('2027-01-01');
  assert.ok(jan01 instanceof ctx.Date);
  assert.equal(jan01.getFullYear(), 2027);
  assert.equal(jan01.getMonth(), 0);
  assert.equal(jan01.getDate(), 1);
  assert.equal(jan01.getHours(), 0);

  assert.equal(ctx.window.getLocalDateString(dec31), '2026-12-31');
  assert.equal(ctx.window.getLocalDateString(jan01), '2027-01-01');

  // Valores inválidos
  assert.equal(ctx.window.parseLocalDate('2026-02-31'), null);
  assert.equal(ctx.window.parseLocalDate('2026-13-01'), null);
  assert.equal(ctx.window.parseLocalDate('invalida'), null);
  assert.equal(ctx.window.parseLocalDate(NaN), null);
  assert.equal(ctx.window.parseLocalDate('sin-fecha'), null);
  assert.equal(ctx.window.parseLocalDate(''), null);
  assert.equal(ctx.window.parseLocalDate(null), null);
  assert.equal(ctx.window.getLocalDateString(new Date('invalid')), '');
  assert.equal(ctx.window.getLocalDateString(NaN), '');

  // Timestamps reales e ISO con hora preservados
  const ts = Date.UTC(2026, 11, 31, 23, 45, 0);
  const parsedTs = ctx.window.parseLocalDate(ts);
  assert.ok(parsedTs instanceof ctx.Date);
  assert.equal(parsedTs.getTime(), ts);

  const isoStr = '2026-12-31T23:45:00.000Z';
  const parsedIso = ctx.window.parseLocalDate(isoStr);
  assert.ok(parsedIso instanceof ctx.Date);
  assert.equal(parsedIso.getTime(), Date.parse(isoStr));
});

await runTest(suiteD, 'D2: Verificación explícita en zona horaria negativa (TZ=America/Mexico_City) alrededor de 2026-12-31 -> 2027-01-01', async () => {
  const script = `
    const fs = require('node:fs');
    const vm = require('node:vm');
    const assert = require('node:assert/strict');
    const ctx = vm.createContext({ console, Date, Number, String, Boolean, RegExp, Math, window: {} });
    ctx.window = ctx;
    vm.runInContext(fs.readFileSync(${JSON.stringify(path.join(rootDir, 'date-utils.js'))}, 'utf8'), ctx);
    const d1 = ctx.parseLocalDate('2026-12-31');
    const d2 = ctx.parseLocalDate('2027-01-01');
    assert.equal(d1.getFullYear(), 2026);
    assert.equal(d1.getMonth(), 11);
    assert.equal(d1.getDate(), 31);
    assert.equal(d2.getFullYear(), 2027);
    assert.equal(d2.getMonth(), 0);
    assert.equal(d2.getDate(), 1);
    // 23:30 hora local en Mexico City (UTC-6) ya es 2027-01-01 en UTC, pero local debe seguir siendo 2026-12-31
    const lateLocal = new Date(2026, 11, 31, 23, 30, 0);
    assert.equal(ctx.getLocalDateString(lateLocal), '2026-12-31');
    assert.equal(ctx.parseLocalDate('2026-02-31'), null);
    console.log('TZ_OK');
  `;
  const output = execFileSync(process.execPath, ['-e', script], {
    env: { ...process.env, TZ: 'America/Mexico_City' },
    encoding: 'utf8'
  });
  assert.ok(output.includes('TZ_OK'));
});

await runTest(suiteD, 'D3: calculateExpiryInfo, calculateInventorySummary y renderSingleWarehouse (0 días vs inválido)', async () => {
  const { ctx } = createBaseVmContext({ quiet: true });
  // Cargar sin date-utils.js primero para verificar fallback local de inventory.js e inventory-ui.js
  loadScripts(ctx, ['inventory.js', 'inventory-ui.js']);

  const todayStr = relativeDate(0);
  const pastStr = relativeDate(-5);
  const futureStr = relativeDate(120);
  const nearStr = relativeDate(10);

  const grouped = [
    {
      codigoBarras: '750100003001',
      nombre: 'Vencido',
      marca: 'Sabritas',
      totalCajas: 2,
      bodegas: [{ id: 'l1', ubicacion: 'Botana 1', cajas: 2, fechaCaducidad: pastStr }]
    },
    {
      codigoBarras: '750100003002',
      nombre: 'Por caducar',
      marca: 'Sabritas',
      totalCajas: 3,
      bodegas: [{ id: 'l2', ubicacion: 'Botana 1', cajas: 3, fechaCaducidad: nearStr }]
    },
    {
      codigoBarras: '750100003003',
      nombre: 'Vigente',
      marca: 'Gamesa',
      totalCajas: 4,
      bodegas: [{ id: 'l3', ubicacion: 'Galleta 1', cajas: 4, fechaCaducidad: futureStr }]
    },
    {
      codigoBarras: '750100003004',
      nombre: 'Fecha invalida',
      marca: 'Gamesa',
      totalCajas: 1,
      bodegas: [{ id: 'l4', ubicacion: 'Galleta 1', cajas: 1, fechaCaducidad: '2026-02-31' }]
    }
  ];

  const expVencido = ctx.window.calculateExpiryInfo(grouped[0], ctx.BRAND_EXPIRY_CONFIG);
  assert.ok(expVencido.text.includes('VENCIDO'));
  assert.equal(expVencido.color, '#ef4444');
  assert.ok(expVencido.days <= 0);

  const expNear = ctx.window.calculateExpiryInfo(grouped[1], ctx.BRAND_EXPIRY_CONFIG);
  assert.ok(expNear.text.includes('VENCE EN'));
  assert.equal(expNear.color, '#f59e0b');
  assert.ok(expNear.days > 0 && expNear.days <= 45);

  const expFuture = ctx.window.calculateExpiryInfo(grouped[2], ctx.BRAND_EXPIRY_CONFIG);
  assert.ok(expFuture.text.includes('días'));
  assert.equal(expFuture.color, '#10b981');
  assert.ok(expFuture.days > 60);

  const expInvalid = ctx.window.calculateExpiryInfo(grouped[3], ctx.BRAND_EXPIRY_CONFIG);
  assert.equal(expInvalid.text, '');
  assert.equal(expInvalid.days, Infinity);

  const summary = ctx.window.calculateInventorySummary(grouped, ctx.BRAND_EXPIRY_CONFIG);
  assert.equal(summary.caducados, 1);
  assert.equal(summary.proximosCaducar, 1);
  assert.equal(summary.conExistencia, 4);
  assert.equal(summary.totalCajas, 10);

  // renderSingleWarehouse con bodegaDays === 0 (fecha de hoy local o timestamp actual)
  const htmlZero = ctx.renderSingleWarehouse({
    bodegas: [{ ubicacion: 'Botana 1', cajas: 2, fechaCaducidad: todayStr }]
  }, 1.5);
  assert.ok(htmlZero.includes('(0 días)'), `Esperaba "(0 días)" en renderSingleWarehouse, obtenido: ${htmlZero}`);
  assert.ok(!htmlZero.includes('(? días)'), 'No debe mostrar "? días" cuando bodegaDays === 0');

  // Fecha inválida debe mostrar (? días) de forma segura
  const htmlInvalid = ctx.renderSingleWarehouse({
    bodegas: [{ ubicacion: 'Botana 1', cajas: 2, fechaCaducidad: '2026-02-31' }]
  }, 1.5);
  assert.ok(htmlInvalid.includes('(? días)'), 'Fecha inválida debe mostrar (? días)');
});

// =============================================================================
// SUITE E: inventory-core.js (1 lote y multi-lote, recálculo de fechaCaducidad)
// =============================================================================
const suiteE = startSuite('Suite E: inventory-core.js (agotamiento parcial, por lote más próximo y total)');

await runTest(suiteE, 'E1: Producto de 1 lote: agotar parcialmente y luego agotar totalmente', async () => {
  const cad1 = relativeDate(40);
  const rtdb = createRtdbMock({
    usuarios: { 'qa-uid-1': { determinante: 'DETQA1' } },
    productos: {
      DETQA1: {
        '750100004001': {
          codigoBarras: '750100004001',
          nombre: 'Sabritas Sal',
          marca: 'Sabritas',
          piezasPorCaja: 20,
          stockTotal: 5,
          totalCajas: 5,
          totalPiezas: 100,
          stock: 5,
          fechaCaducidad: cad1,
          lotes: {
            lote_uno: { bodega: 'Botana 1', fechaCaducidad: cad1, stock: 5 }
          }
        }
      }
    }
  });

  // Cargar SIN date-utils.js para probar también parseLocalDateFallback de inventory-core.js
  const { ctx } = createBaseVmContext({ quiet: true, firebase: rtdb.firebase });
  loadScripts(ctx, ['inventory-core.js']);

  // Parcial: restar 2 -> quedan 3 y mantiene cad1
  const rem1 = await ctx.window.modificarStock('750100004001', 2, 'restar', 'lote_uno');
  assert.equal(rem1, 3);
  let saved = rtdb.getAtPath('productos/DETQA1/750100004001');
  assert.equal(saved.stockTotal, 3);
  assert.equal(saved.totalPiezas, 60);
  assert.equal(saved.fechaCaducidad, cad1);

  // Total: restar 3 -> quedan 0 y fechaCaducidad raíz queda ''
  const rem2 = await ctx.window.modificarStock('750100004001', 3, 'restar', 'lote_uno');
  assert.equal(rem2, 0);
  saved = rtdb.getAtPath('productos/DETQA1/750100004001');
  assert.equal(saved.stockTotal, 0);
  assert.equal(saved.totalPiezas, 0);
  assert.equal(saved.lotes.lote_uno.stock, 0);
  assert.equal(saved.fechaCaducidad, '');
});

await runTest(suiteE, 'E2: Producto multi-lote: agotar parcial, agotar lote más próximo y agotar todos', async () => {
  const cadNear = relativeDate(15);
  const cadMid = relativeDate(60);
  const cadFar = relativeDate(150);

  const rtdb = createRtdbMock({
    usuarios: { 'qa-uid-1': { determinante: 'DETQA1' } },
    productos: {
      DETQA1: {
        '750100004002': {
          codigoBarras: '750100004002',
          nombre: 'Ruffles Original',
          marca: 'Sabritas',
          piezasPorCaja: 15,
          stockTotal: 9,
          totalCajas: 9,
          totalPiezas: 135,
          stock: 9,
          fechaCaducidad: cadNear,
          lotes: {
            lote_far: { bodega: 'Botana 3', fechaCaducidad: cadFar, stock: 4 },
            lote_near: { bodega: 'Botana 1', fechaCaducidad: cadNear, stock: 2 },
            lote_mid: { bodega: 'Botana 2', fechaCaducidad: cadMid, stock: 3 }
          }
        }
      }
    }
  });

  const { ctx } = createBaseVmContext({ quiet: true, firebase: rtdb.firebase });
  loadScripts(ctx, ['date-utils.js', 'inventory-core.js']);

  // 1) Agotar parcialmente lote más próximo (restar 1 de 2 en lote_near)
  await ctx.window.modificarStockMultiLote('750100004002', 1, 'Venta parcial');
  let saved = rtdb.getAtPath('productos/DETQA1/750100004002');
  assert.equal(saved.lotes.lote_near.stock, 1);
  assert.equal(saved.stockTotal, 8);
  assert.equal(saved.fechaCaducidad, cadNear);

  // 2) Agotar completamente el lote más próximo (restar 1 restante) -> raíz pasa a cadMid
  await ctx.window.modificarStockMultiLote('750100004002', 1, 'Agotar más próximo');
  saved = rtdb.getAtPath('productos/DETQA1/750100004002');
  assert.equal(saved.lotes.lote_near.stock, 0);
  assert.equal(saved.lotes.lote_mid.stock, 3);
  assert.equal(saved.lotes.lote_far.stock, 4);
  assert.equal(saved.stockTotal, 7);
  assert.equal(saved.fechaCaducidad, cadMid);

  // 3) Agotar lote_mid completo y 1 caja de lote_far (restar 4) -> raíz pasa a cadFar
  await ctx.window.modificarStockMultiLote('750100004002', 4, 'Consumo FEFO');
  saved = rtdb.getAtPath('productos/DETQA1/750100004002');
  assert.equal(saved.lotes.lote_mid.stock, 0);
  assert.equal(saved.lotes.lote_far.stock, 3);
  assert.equal(saved.stockTotal, 3);
  assert.equal(saved.fechaCaducidad, cadFar);

  // 4) Agotar todos los lotes restantes (restar 3) -> fechaCaducidad raíz queda ''
  await ctx.window.modificarStockMultiLote('750100004002', 3, 'Agotar todo');
  saved = rtdb.getAtPath('productos/DETQA1/750100004002');
  assert.equal(saved.lotes.lote_far.stock, 0);
  assert.equal(saved.stockTotal, 0);
  assert.equal(saved.totalCajas, 0);
  assert.equal(saved.totalPiezas, 0);
  assert.equal(saved.fechaCaducidad, '');
});

// =============================================================================
// SUITE F: lote-mover.js
// =============================================================================
const suiteF = startSuite('Suite F: lote-mover.js (parcial, total, validaciones, normalización y sync)');

await runTest(suiteF, 'F1: Rechaza destinos vacíos y __custom__ sin alterar RTDB', async () => {
  const cad = relativeDate(90);
  const rtdb = createRtdbMock({
    usuarios: { 'qa-uid-1': { determinante: 'DETQA1' } },
    productos: {
      DETQA1: {
        '750100005001': {
          codigoBarras: '750100005001',
          nombre: 'Tostitos',
          marca: 'Sabritas',
          piezasPorCaja: 20,
          stockTotal: 5,
          totalCajas: 5,
          totalPiezas: 100,
          stock: 5,
          fechaCaducidad: cad,
          lotes: {
            lote_b1: { bodega: 'Botana 1', fechaCaducidad: cad, stock: 5 }
          }
        }
      }
    }
  });

  const { ctx } = createBaseVmContext({ quiet: true, firebase: rtdb.firebase });
  loadScripts(ctx, ['date-utils.js', 'inventory-core.js', 'lote-mover.js']);

  const prod = { codigoBarras: '750100005001', nombre: 'Tostitos', piezasPorCaja: 20 };
  const origen = { loteId: 'lote_b1', bodega: 'Botana 1', fechaCaducidad: cad, stock: 5 };

  for (const badDest of ['', '   ', '__custom__', null, 123]) {
    await assert.rejects(
      () => ctx.window.ejecutarMovimientoLote(prod, origen, badDest, 1),
      /Bodega destino inválida/
    );
  }

  const unchanged = rtdb.getAtPath('productos/DETQA1/750100005001');
  assert.equal(unchanged.stockTotal, 5);
  assert.equal(Object.keys(unchanged.lotes).length, 1);
});

await runTest(suiteF, 'F2: Movimiento parcial, normalización "recepcion" -> "📥 Recepción", total y sync en memoria antes de render', async () => {
  const cad1 = relativeDate(50);
  const cad2 = relativeDate(110);
  const rtdb = createRtdbMock({
    usuarios: { 'qa-uid-1': { determinante: 'DETQA1' } },
    productos: {
      DETQA1: {
        '750100005002': {
          codigoBarras: '750100005002',
          nombre: 'Cheetos Torciditos',
          marca: 'Sabritas',
          piezasPorCaja: 25,
          stockTotal: 10,
          totalCajas: 10,
          totalPiezas: 250,
          stock: 10,
          fechaCaducidad: cad1,
          lotes: {
            lote_b1: { bodega: 'Botana 1', fechaCaducidad: cad1, stock: 6 },
            lote_b3: { bodega: 'Botana 3', fechaCaducidad: cad2, stock: 4 }
          }
        }
      }
    }
  });

  const { ctx, doc } = createBaseVmContext({ quiet: true, firebase: rtdb.firebase });
  doc.registerElement(new MockElement('inventory-list', 'DIV'));
  doc.registerElement(new MockElement('out-of-stock-list', 'DIV'));

  loadScripts(ctx, ['date-utils.js', 'inventory.js', 'inventory-ui.js', 'inventory-core.js', 'lote-mover.js']);

  // Instrumentar applyFiltersAndRender para verificar que INVENTORY_STATE.productos ya está sincronizado ANTES del render
  const renderSnapshots = [];
  const origApply = ctx.window.applyFiltersAndRender;
  ctx.window.applyFiltersAndRender = function () {
    const prodsInMem = (ctx.INVENTORY_STATE.productos || [])
      .filter(p => p.codigoBarras === '750100005002')
      .map(p => ({ bodega: p.bodega, cajas: p.cajas, fechaCaducidad: p.fechaCaducidad }));
    renderSnapshots.push(prodsInMem);
    return origApply();
  };

  // Seed memoria inicial
  ctx.window.sincronizarProductoEnMemoria('750100005002', rtdb.getAtPath('productos/DETQA1/750100005002'));
  renderSnapshots.length = 0;

  const prod = { codigoBarras: '750100005002', nombre: 'Cheetos Torciditos', piezasPorCaja: 25 };

  // 1) Parcial con destino sin normalizar 'recepcion' -> '📥 Recepción'
  const res1 = await ctx.window.ejecutarMovimientoLote(
    prod,
    { loteId: 'lote_b1', bodega: 'Botana 1', fechaCaducidad: cad1, stock: 6 },
    'recepcion',
    2
  );
  assert.equal(res1.bodegaDestino, '📥 Recepción');
  assert.equal(renderSnapshots.length, 1, 'Debe renderizar exactamente 1 vez tras sincronizar en memoria');
  const memSum1 = renderSnapshots[0].reduce((s, x) => s + x.cajas, 0);
  assert.equal(memSum1, 10, 'Suma en memoria antes de render debe conservar 10 cajas');
  assert.ok(renderSnapshots[0].some(x => x.bodega === '📥 Recepción' && x.cajas === 2));
  assert.ok(renderSnapshots[0].some(x => x.bodega === 'Botana 1' && x.cajas === 4));

  let saved = rtdb.getAtPath('productos/DETQA1/750100005002');
  assert.equal(saved.stockTotal, 10);
  assert.equal(saved.fechaCaducidad, cad1);
  const recLot = Object.values(saved.lotes).find(l => l.bodega === '📥 Recepción');
  assert.ok(recLot && recLot.stock === 2 && recLot.fechaCaducidad === cad1);

  // 2) Movimiento total de lo restante en Botana 1 (4 cajas) a Botana 2
  const res2 = await ctx.window.ejecutarMovimientoLote(
    prod,
    { loteId: 'lote_b1', bodega: 'Botana 1', fechaCaducidad: cad1, stock: 4 },
    'botana 2',
    4
  );
  assert.equal(res2.bodegaDestino, 'Botana 2');
  assert.equal(renderSnapshots.length, 2);
  const memSum2 = renderSnapshots[1].reduce((s, x) => s + x.cajas, 0);
  assert.equal(memSum2, 10);
  assert.ok(!renderSnapshots[1].some(x => x.bodega === 'Botana 1'), 'Botana 1 agotada no debe quedar activa en memoria');
  assert.ok(renderSnapshots[1].some(x => x.bodega === 'Botana 2' && x.cajas === 4));

  saved = rtdb.getAtPath('productos/DETQA1/750100005002');
  assert.equal(saved.stockTotal, 10);
  assert.equal(saved.lotes.lote_b1, undefined);
  assert.equal(saved.fechaCaducidad, cad1);
});

// =============================================================================
// SUITE G: cargarInventario / loadInventory (éxito, error, timeout 10s y token)
// =============================================================================
const suiteG = startSuite('Suite G: cargarInventario / loadInventory (éxito, error, timeout 10s y token)');

await runTest(suiteG, 'G1: Renderizado exitoso, error RTDB y segundo renderizado tras error', async () => {
  const fakeTimers = createFakeTimers();
  const cad = relativeDate(75);
  const rtdb = createRtdbMock({
    usuarios: { 'qa-uid-1': { determinante: 'DETQA1' } },
    productos: {
      DETQA1: {
        '750100006001': {
          codigoBarras: '750100006001',
          nombre: 'Cacahuates Japoneses',
          marca: 'Sabritas',
          piezasPorCaja: 24,
          lotes: { l1: { bodega: 'Botana 1', fechaCaducidad: cad, stock: 4 } }
        }
      }
    }
  });

  const { ctx, doc } = createBaseVmContext({ quiet: true, firebase: rtdb.firebase, fakeTimers });
  doc.registerElement(new MockElement('inventory-list', 'DIV'));
  doc.registerElement(new MockElement('out-of-stock-list', 'DIV'));
  loadScripts(ctx, ['date-utils.js', 'inventory.js', 'inventory-ui.js', 'inventory-core.js']);

  // 1) Primera carga: error en callback RTDB
  await ctx.window.loadInventory();
  assert.equal(ctx.INVENTORY_STATE.isRenderingInventory, true);
  const listener1 = rtdb.listeners.get('productos/DETQA1');
  assert.ok(listener1 && typeof listener1.errorCb === 'function');
  listener1.errorCb(new Error('PERMISSION_DENIED'));
  assert.equal(ctx.INVENTORY_STATE.isRenderingInventory, false, 'Error RTDB debe liberar isRenderingInventory');

  // 2) Segundo renderizado tras error -> exitoso
  const secondLoad = await ctx.window.loadInventory();
  assert.notEqual(secondLoad, null, 'No debe quedar bloqueado tras error previo');
  assert.equal(ctx.INVENTORY_STATE.isRenderingInventory, true);
  const listener2 = rtdb.listeners.get('productos/DETQA1');
  const val = rtdb.getAtPath('productos/DETQA1');
  listener2.successCb({ val: () => val });
  assert.equal(ctx.INVENTORY_STATE.isRenderingInventory, false);
  assert.equal(ctx.INVENTORY_STATE.productos.length, 1);
  assert.equal(ctx.INVENTORY_STATE.productos[0].cajas, 4);
});

await runTest(suiteG, 'G2: Timeout de 10s libera el bloqueo y ejecución antigua NO libera bloqueo más reciente', async () => {
  const fakeTimers = createFakeTimers();
  const rtdb = createRtdbMock({
    usuarios: { 'qa-uid-1': { determinante: 'DETQA1' } },
    productos: { DETQA1: {} }
  });

  const { ctx, doc } = createBaseVmContext({ quiet: true, firebase: rtdb.firebase, fakeTimers });
  doc.registerElement(new MockElement('inventory-list', 'DIV'));
  doc.registerElement(new MockElement('out-of-stock-list', 'DIV'));
  loadScripts(ctx, ['date-utils.js', 'inventory.js', 'inventory-ui.js', 'inventory-core.js']);

  // Timeout de 10s
  await ctx.window.loadInventory();
  assert.equal(ctx.INVENTORY_STATE.isRenderingInventory, true);
  fakeTimers.advanceBy(10000);
  assert.equal(ctx.INVENTORY_STATE.isRenderingInventory, false, 'Timeout de 10s debe liberar el bloqueo');

  // Token de ejecución: capturar callback de ejecución 1 sin resolver, luego iniciar ejecución 2
  ctx.INVENTORY_STATE.isRenderingInventory = true;
  await ctx.window.cargarInventario();
  const staleListener = rtdb.listeners.get('productos/DETQA1');
  const staleToken = ctx.INVENTORY_STATE._activeRenderToken;

  ctx.INVENTORY_STATE.isRenderingInventory = true;
  await ctx.window.cargarInventario();
  const newerListener = rtdb.listeners.get('productos/DETQA1');
  const newerToken = ctx.INVENTORY_STATE._activeRenderToken;
  assert.ok(newerToken > staleToken, 'El token debe ser monotónico');

  // Si el callback antiguo (success o error) se ejecuta tarde, NO debe liberar isRenderingInventory de ejecución 2
  staleListener.successCb({ val: () => null });
  assert.equal(ctx.INVENTORY_STATE.isRenderingInventory, true, 'Ejecución antigua NO debe liberar bloqueo más reciente');

  staleListener.errorCb(new Error('late error'));
  assert.equal(ctx.INVENTORY_STATE.isRenderingInventory, true, 'Error antiguo NO debe liberar bloqueo más reciente');

  // Solo cuando la ejecución más reciente termina se libera
  newerListener.successCb({ val: () => null });
  assert.equal(ctx.INVENTORY_STATE.isRenderingInventory, false, 'Ejecución más reciente sí debe liberar bloqueo');
});

await runTest(suiteG, 'G3: loadInventory libera isRenderingInventory si cargarInventario rechaza', async () => {
  const { ctx } = createBaseVmContext({ quiet: true });
  loadScripts(ctx, ['date-utils.js', 'inventory.js']);
  ctx.window.cargarInventario = async () => {
    throw new Error('BOOM');
  };
  await assert.rejects(() => ctx.window.loadInventory(), /BOOM/);
  assert.equal(ctx.INVENTORY_STATE.isRenderingInventory, false);
});

await runTest(suiteG, 'G4: Desuscribir antes del primer snapshot libera bloqueo, cancela timer y permite nueva carga', async () => {
  const fakeTimers = createFakeTimers();
  const cad = relativeDate(75);
  const rtdb = createRtdbMock({
    usuarios: { 'qa-uid-1': { determinante: 'DETQA1' } },
    productos: {
      DETQA1: {
        '750100006002': {
          codigoBarras: '750100006002',
          nombre: 'Emperador Limón',
          marca: 'Gamesa',
          piezasPorCaja: 18,
          lotes: { l1: { bodega: 'Galleta 1', fechaCaducidad: cad, stock: 6 } }
        }
      }
    }
  });

  const { ctx, doc } = createBaseVmContext({ quiet: true, firebase: rtdb.firebase, fakeTimers });
  doc.registerElement(new MockElement('inventory-list', 'DIV'));
  doc.registerElement(new MockElement('out-of-stock-list', 'DIV'));
  loadScripts(ctx, ['date-utils.js', 'inventory.js', 'inventory-ui.js', 'inventory-core.js']);

  // A) Iniciar carga (activa isRenderingInventory) y desuscribir antes del primer snapshot
  const pendingBefore = fakeTimers.pendingCount();
  await ctx.window.loadInventory();
  assert.equal(ctx.INVENTORY_STATE.isRenderingInventory, true);
  assert.equal(fakeTimers.pendingCount(), pendingBefore + 1, 'Debe haber 1 timeout de 10s adicional pendiente');
  const canceledListener = rtdb.listeners.get('productos/DETQA1');
  assert.ok(canceledListener, 'Debe existir listener RTDB activo');
  assert.equal(typeof ctx.window.INVENTORY_CORE._unsubscribeInventario, 'function');

  ctx.window.INVENTORY_CORE._unsubscribeInventario();
  assert.equal(ctx.INVENTORY_STATE.isRenderingInventory, false, 'Desuscribir antes del primer snapshot debe liberar isRenderingInventory');
  assert.equal(ctx.window.INVENTORY_CORE._unsubscribeInventario, null, 'Debe limpiar _unsubscribeInventario');
  assert.equal(fakeTimers.pendingCount(), pendingBefore, 'Debe cancelar el timeout de 10s pendiente');
  assert.equal(rtdb.listeners.get('productos/DETQA1'), undefined, 'Debe desuscribir el listener RTDB');

  // Un snapshot tardío del listener cancelado NO debe poblar productos ni re-renderizar
  canceledListener.successCb({ val: () => rtdb.getAtPath('productos/DETQA1') });
  assert.equal(ctx.INVENTORY_STATE.productos.length, 0);

  // B) Iniciar una nueva carga después de cancelar la anterior y entregar su snapshot
  const reloadPromise = await ctx.window.loadInventory();
  assert.notEqual(reloadPromise, null, 'La nueva carga debe poder iniciarse tras cancelar la anterior');
  assert.equal(ctx.INVENTORY_STATE.isRenderingInventory, true);
  const newListener = rtdb.listeners.get('productos/DETQA1');
  assert.ok(newListener, 'Debe registrarse el nuevo listener RTDB');

  newListener.successCb({ val: () => rtdb.getAtPath('productos/DETQA1') });
  assert.equal(ctx.INVENTORY_STATE.isRenderingInventory, false, 'La nueva carga debe finalizar y liberar el bloqueo');
  assert.equal(ctx.INVENTORY_STATE.productos.length, 1);
  assert.equal(ctx.INVENTORY_STATE.productos[0].nombre, 'Emperador Limón');
  assert.equal(ctx.INVENTORY_STATE.productos[0].cajas, 6);
});

await runTest(suiteG, 'G5: Protección de token: desuscribir carga antigua no libera bloqueo de carga más reciente', async () => {
  const fakeTimers = createFakeTimers();
  const cad = relativeDate(90);
  const rtdb = createRtdbMock({
    usuarios: { 'qa-uid-1': { determinante: 'DETQA1' } },
    productos: {
      DETQA1: {
        '750100006003': {
          codigoBarras: '750100006003',
          nombre: 'Sabritas Adobadas',
          marca: 'Sabritas',
          piezasPorCaja: 20,
          lotes: { l1: { bodega: 'Botana 1', fechaCaducidad: cad, stock: 3 } }
        }
      }
    }
  });

  const { ctx, doc } = createBaseVmContext({ quiet: true, firebase: rtdb.firebase, fakeTimers });
  doc.registerElement(new MockElement('inventory-list', 'DIV'));
  doc.registerElement(new MockElement('out-of-stock-list', 'DIV'));
  loadScripts(ctx, ['date-utils.js', 'inventory.js', 'inventory-ui.js', 'inventory-core.js']);

  // 1) Iniciar carga antigua (token 1) y capturar su handle antes de sustituir
  await ctx.window.loadInventory();
  const staleUnsub = ctx.window.INVENTORY_CORE._unsubscribeInventario;
  const staleToken = ctx.INVENTORY_STATE._activeRenderToken;
  assert.equal(typeof staleUnsub, 'function');

  // Simular carrera donde la carga antigua aún no se había desuscrito antes de arrancar la nueva carga (token 2)
  ctx.window.INVENTORY_CORE._unsubscribeInventario = null;
  await ctx.window.cargarInventario();
  ctx.INVENTORY_STATE.isRenderingInventory = true;
  const newerToken = ctx.INVENTORY_STATE._activeRenderToken;
  const newerListener = rtdb.listeners.get('productos/DETQA1');
  assert.ok(newerToken > staleToken);
  assert.ok(newerListener);

  // Intentar desuscribir la carga antigua: NO debe liberar el bloqueo ni desuscribir la nueva carga
  staleUnsub();
  assert.equal(ctx.INVENTORY_STATE.isRenderingInventory, true, 'Desuscribir carga antigua NO debe liberar el bloqueo de la nueva carga');
  assert.equal(rtdb.listeners.get('productos/DETQA1'), newerListener, 'El listener de la carga nueva debe seguir activo');

  // Al entregar el snapshot de la nueva carga, sí finaliza y libera el bloqueo
  newerListener.successCb({ val: () => rtdb.getAtPath('productos/DETQA1') });
  assert.equal(ctx.INVENTORY_STATE.isRenderingInventory, false);
  assert.equal(ctx.INVENTORY_STATE.productos.length, 1);
  assert.equal(ctx.INVENTORY_STATE.productos[0].cajas, 3);
});

await runTest(suiteG, 'G6: Desuscripción repetida es idempotente y no arroja errores ni altera estado', async () => {
  const fakeTimers = createFakeTimers();
  const rtdb = createRtdbMock({
    usuarios: { 'qa-uid-1': { determinante: 'DETQA1' } },
    productos: { DETQA1: {} }
  });

  const { ctx, doc } = createBaseVmContext({ quiet: true, firebase: rtdb.firebase, fakeTimers });
  ctx.window.addEventListener = () => {};
  ctx.window.removeEventListener = () => {};
  doc.registerElement(new MockElement('inventory-list', 'DIV'));
  doc.registerElement(new MockElement('out-of-stock-list', 'DIV'));
  loadScripts(ctx, ['listener-manager.js', 'date-utils.js', 'inventory.js', 'inventory-ui.js', 'inventory-core.js']);

  const pendingBefore = fakeTimers.pendingCount();
  await ctx.window.loadInventory();
  assert.equal(ctx.INVENTORY_STATE.isRenderingInventory, true);
  assert.equal(fakeTimers.pendingCount(), pendingBefore + 1);
  const unsub = ctx.window.INVENTORY_CORE._unsubscribeInventario;
  assert.equal(typeof unsub, 'function');

  // Primera desuscripción
  unsub();
  assert.equal(ctx.INVENTORY_STATE.isRenderingInventory, false);
  assert.equal(rtdb.offCalls.length, 1);
  assert.equal(fakeTimers.pendingCount(), pendingBefore);

  // Segunda desuscripción directa y vía LISTENERS_MANAGER -> no deben lanzar error ni repetir off()
  unsub();
  ctx.window.LISTENERS_MANAGER.unsubscribe('inventario_listener');
  assert.equal(ctx.INVENTORY_STATE.isRenderingInventory, false);
  assert.equal(rtdb.offCalls.length, 1, 'Llamadas repetidas a unsubscribeFn no deben invocar off() nuevamente');
  assert.equal(fakeTimers.pendingCount(), pendingBefore);
});

// =============================================================================
// SUITE H: search-controller.js
// =============================================================================
const suiteH = startSuite('Suite H: search-controller.js (búsqueda, limpieza síncrona sin duplicados y filtros activos)');

await runTest(suiteH, 'H1: Buscar, limpiar síncrono con #btn-clear-search, buscar de nuevo y preservar filtros activos', async () => {
  const fakeTimers = createFakeTimers();
  const { ctx, doc } = createBaseVmContext({ quiet: true, fakeTimers });

  const searchHost = doc.registerElement(new MockElement('search-container', 'DIV'));
  doc.registerElement(new MockElement('inventory-list', 'DIV'));
  doc.registerElement(new MockElement('out-of-stock-list', 'DIV'));
  doc.body.appendChild(searchHost);

  loadScripts(ctx, ['date-utils.js', 'inventory.js', 'inventory-ui.js', 'search-controller.js']);

  // Productos iniciales en dos bodegas y estados
  ctx.INVENTORY_STATE.productos = [
    {
      id: 'l1',
      loteId: 'l1',
      codigoBarras: '750100007001',
      nombre: 'Doritos Nacho',
      marca: 'Sabritas',
      piezasPorCaja: 20,
      ubicacion: 'Botana 1',
      bodega: 'Botana 1',
      cajas: 5,
      stockTotal: 5,
      fechaCaducidad: relativeDate(80)
    },
    {
      id: 'l2',
      loteId: 'l2',
      codigoBarras: '750100007002',
      nombre: 'Emperador Chocolate',
      marca: 'Gamesa',
      piezasPorCaja: 18,
      ubicacion: 'Galleta 1',
      bodega: 'Galleta 1',
      cajas: 3,
      stockTotal: 3,
      fechaCaducidad: relativeDate(90)
    },
    {
      id: 'l3',
      loteId: 'l3',
      codigoBarras: '750100007003',
      nombre: 'Chokis Agotada',
      marca: 'Gamesa',
      piezasPorCaja: 18,
      ubicacion: 'Galleta 1',
      bodega: 'Galleta 1',
      cajas: 0,
      stockTotal: 0,
      fechaCaducidad: ''
    }
  ];

  // Activar filtros de estado y bodega antes de buscar
  ctx.window.setInventoryBodegaFilter('Galleta 1');
  ctx.window.setInventoryStatusFilter('con-existencia');
  assert.equal(ctx.INVENTORY_STATE.productosFiltrados.length, 1);
  assert.equal(ctx.INVENTORY_STATE.productosFiltrados[0].nombre, 'Emperador Chocolate');

  const setSearchCalls = [];
  const origSetSearchTerm = ctx.window.setSearchTerm;
  ctx.window.setSearchTerm = function (term) {
    setSearchCalls.push(term);
    return origSetSearchTerm(term);
  };

  ctx.window.SearchController.renderGlobalSearch('search-container');

  const input = doc.getElementById('global-search-input');
  const clearBtn = doc.getElementById('btn-clear-search');
  const summary = doc.getElementById('search-results-summary');
  assert.ok(input && clearBtn && summary);

  // 1) Buscar término que no coincide en Galleta 1 ('Doritos')
  input.value = 'Doritos';
  await input.dispatchEvent(new MockEvent('input', { bubbles: true }));
  assert.equal(setSearchCalls.length, 0, 'Con texto no vacío debe respetar debounce de 300ms');

  fakeTimers.advanceBy(300);
  assert.deepEqual(setSearchCalls, ['Doritos']);
  assert.equal(ctx.INVENTORY_STATE.productosFiltrados.length, 0);
  assert.equal(clearBtn.hidden, false);
  assert.ok(summary.textContent.includes('0 resultados'));

  // 2) Limpiar con #btn-clear-search -> debe actualizar SÍNCRONAMENTE sin esperar 300ms y sin duplicados
  await clearBtn.click();
  assert.deepEqual(setSearchCalls, ['Doritos', ''], 'Limpiar debe invocar setSearchTerm("") de inmediato');
  assert.equal(input.value, '');
  assert.equal(clearBtn.hidden, true);
  assert.equal(input.focused, true);
  assert.equal(summary.textContent, 'Busca por nombre, marca o código de barras.');
  // Debe mantener filtros activos (Galleta 1 + con-existencia => solo Emperador Chocolate)
  assert.equal(ctx.INVENTORY_STATE.filtroBodega, 'Galleta 1');
  assert.equal(ctx.INVENTORY_STATE.filtroEstado, 'con-existencia');
  assert.equal(ctx.INVENTORY_STATE.productosFiltrados.length, 1);
  assert.equal(ctx.INVENTORY_STATE.productosFiltrados[0].nombre, 'Emperador Chocolate');

  // Avanzar 400ms y confirmar que NO hubo búsquedas duplicadas
  fakeTimers.advanceBy(400);
  assert.deepEqual(setSearchCalls, ['Doritos', ''], 'No debe disparar búsquedas duplicadas tras limpiar');

  // 3) Buscar nuevamente ('Emperador') y luego limpiar borrando a vacío por evento input
  input.value = 'Emperador';
  await input.dispatchEvent(new MockEvent('input', { bubbles: true }));
  fakeTimers.advanceBy(300);
  assert.deepEqual(setSearchCalls, ['Doritos', '', 'Emperador']);
  assert.equal(ctx.INVENTORY_STATE.productosFiltrados.length, 1);

  input.value = '';
  await input.dispatchEvent(new MockEvent('input', { bubbles: true }));
  assert.deepEqual(setSearchCalls, ['Doritos', '', 'Emperador', ''], 'Vaciar input debe aplicar inmediatamente');
  fakeTimers.advanceBy(400);
  assert.deepEqual(setSearchCalls, ['Doritos', '', 'Emperador', '']);
  assert.equal(ctx.INVENTORY_STATE.productosFiltrados.length, 1);
  assert.equal(ctx.INVENTORY_STATE.productosFiltrados[0].nombre, 'Emperador Chocolate');
});

// =============================================================================
// RESUMEN FINAL
// =============================================================================
console.log('\n================================================================================');
console.log('📊 RESUMEN QA BLOQUE 2 (ESCENARIOS A–H)');
console.log('================================================================================');
for (const s of testResults.suites) {
  const passCount = s.tests.filter(t => t.status === 'PASS').length;
  console.log(`  • ${s.name}: ${passCount}/${s.tests.length} PASS`);
}
console.log(`\nTotal: ${testResults.passed}/${testResults.total} PASS, ${testResults.failed} FAIL`);

if (testResults.failed > 0) {
  process.exit(1);
}
