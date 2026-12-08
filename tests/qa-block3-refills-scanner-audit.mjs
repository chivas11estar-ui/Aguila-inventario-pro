// ============================================================
// Águila Inventario Pro - Módulo: qa-block3-refills-scanner-audit.mjs
// Copyright © 2026 José A. G. Betancourt
// ============================================================

/**
 * ÁGUILA INVENTARIO PRO — SUITE QA BLOQUE 3 (REFILLS, ESCÁNER Y AUDITORÍA)
 * Archivo: tests/qa-block3-refills-scanner-audit.mjs
 *
 * Cobertura integral:
 * - Área A (R1–R10): Reintentos de refills, contrato real, idempotencia por operationId,
 *   anti-degradación, options.silent, 0 toasts duplicados, initRefillAutocomplete idempotente y null-checks.
 * - Área B (S1–S12): AudioContext singleton/cierre seguro, carreras getUserMedia/attachToElement/scan,
 *   readyState >= 1, torchSupported/torchEnabled, puentes closeScanner/bridgeScanToSearch,
 *   enrutamiento determinista en openScanner, hardStop() idempotente y modal móvil (#close-scanner-top/#btn-toggle-torch/CSS).
 * - Área C (U1–U9): Apagado de cámara en Auditoría Rápida (normal, cancelación, cambio de pantalla,
 *   salida inesperada, reentrada), normalizeAuditWarehouse/saveBodega/matching, payload intacto (campo `codigo`)
 *   y texto legible en showToast (Sonric's sin &#39;) conservando escape XSS en innerHTML.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

console.log(`📁 Directorio raíz: ${rootDir}`);
console.log('🧪 Iniciando Suite QA Bloque 3 (Refills, Escáner y Auditoría)...\n');

const testResults = {
  total: 0,
  passed: 0,
  failed: 0,
  suites: []
};

function startSuite(suiteName) {
  console.log('\n================================================================================');
  console.log(`🔷 ${suiteName}`);
  console.log('================================================================================');
  const record = { name: suiteName, tests: [] };
  testResults.suites.push(record);
  return record;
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
    const errMsg = error && error.message ? error.message : String(error);
    suiteRecord.tests.push({ name: testName, status: 'FAIL', error: errMsg });
    console.log(`❌ [FAIL]\n      Motivo: ${errMsg}`);
    if (process.env.DEBUG_TESTS && error?.stack) {
      console.error(error.stack);
    }
  }
}

// -----------------------------------------------------------------------------
// UTILIDADES DE SIMULACIÓN (DOM, EVENTOS, TIMERS, STORAGE Y RTDB EN MEMORIA)
// -----------------------------------------------------------------------------
class MockEvent {
  constructor(type, opts = {}) {
    this.type = type;
    this.bubbles = Boolean(opts.bubbles);
    this.detail = opts.detail;
    this.key = opts.key || '';
    this.ctrlKey = Boolean(opts.ctrlKey);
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
    this.parentNode = null;
    this.focused = false;
    this.selected = false;
    this.srcObject = null;
    this.readyState = 0;
    this.paused = true;
    this.muted = false;
    this.onloadedmetadata = null;
    this.playCalls = 0;
    this.pauseCalls = 0;
    this.loadCalls = 0;
    this._playImpl = null;

    const classes = new Set();
    this._classes = classes;
    this.classList = {
      add: (...tokens) => tokens.forEach((t) => classes.add(t)),
      remove: (...tokens) => tokens.forEach((t) => classes.delete(t)),
      contains: (token) => classes.has(token),
      toggle: (token, force) => {
        if (force === true) { classes.add(token); return true; }
        if (force === false) { classes.delete(token); return false; }
        if (classes.has(token)) { classes.delete(token); return false; }
        classes.add(token); return true;
      }
    };
  }

  get className() { return Array.from(this._classes).join(' '); }
  set className(val) {
    this._classes.clear();
    String(val || '').split(/\s+/).filter(Boolean).forEach((c) => this._classes.add(c));
  }

  get value() { return this._value; }
  set value(val) { this._value = String(val ?? ''); }

  get innerHTML() { return this._innerHTML; }
  set innerHTML(html) {
    this._innerHTML = String(html || '');
    this.children = [];
    if (this.tagName === 'SELECT') {
      const optRegex = /<option\b([^>]*)>([\s\S]*?)<\/option>/gi;
      let m;
      const opts = [];
      while ((m = optRegex.exec(this._innerHTML)) !== null) {
        const attrStr = m[1] || '';
        const text = m[2] || '';
        const valMatch = /value\s*=\s*["']([^"']*)["']/i.exec(attrStr);
        const opt = new MockElement('', 'OPTION');
        opt.value = valMatch ? valMatch[1] : text;
        opt.textContent = text;
        opt.parentNode = this;
        opts.push(opt);
      }
      this.options = opts;
      this.children = opts;
    } else if (this._innerHTML.includes('id=')) {
      const tagRegex = /<(button|input|div|span|select|form)\b([^>]*)>/gi;
      let m;
      while ((m = tagRegex.exec(this._innerHTML)) !== null) {
        const tag = m[1].toUpperCase();
        const attrStr = m[2] || '';
        const idMatch = /\bid\s*=\s*["']([^"']+)["']/i.exec(attrStr);
        if (!idMatch) continue;
        const child = new MockElement(idMatch[1], tag);
        child.parentNode = this;
        if (/\bdisabled\b/i.test(attrStr)) child.disabled = true;
        const attrPairs = /\b(data-[a-z0-9-]+)\s*=\s*["']([^"']*)["']/gi;
        let am;
        while ((am = attrPairs.exec(attrStr)) !== null) {
          child.setAttribute(am[1], am[2]);
        }
        this.children.push(child);
      }
    }
  }

  prepend(child) {
    child.parentNode = this;
    this.children.unshift(child);
  }

  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  insertBefore(newNode, refNode) {
    if (!newNode) return newNode;
    newNode.parentNode = this;
    const idx = refNode ? this.children.indexOf(refNode) : -1;
    if (idx >= 0) {
      this.children.splice(idx, 0, newNode);
    } else {
      this.children.push(newNode);
    }
    return newNode;
  }

  remove() {
    if (this.parentNode && Array.isArray(this.parentNode.children)) {
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    }
    this.parentNode = null;
  }

  focus() { this.focused = true; }
  select() { this.selected = true; }
  reset() {
    this._collectAll([]).forEach((el) => {
      if (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA') {
        el.value = '';
      }
    });
  }

  contains(target) {
    if (!target) return false;
    if (target === this) return true;
    return this._collectAll([]).includes(target);
  }

  setAttribute(name, val) {
    this.attrs[name] = String(val);
    if (name === 'id') this.id = String(val);
    if (name === 'value') this.value = String(val);
    if (name.startsWith('data-')) {
      const rawKey = name.slice(5);
      const camelKey = rawKey.replace(/-([a-z])/g, (_, g) => g.toUpperCase());
      this.dataset[rawKey] = String(val);
      this.dataset[camelKey] = String(val);
    }
  }

  getAttribute(name) {
    if (name === 'id' && this.id) return this.id;
    if (Object.prototype.hasOwnProperty.call(this.attrs, name)) return this.attrs[name];
    if (name.startsWith('data-')) {
      const rawKey = name.slice(5);
      if (this.dataset[rawKey] !== undefined) return this.dataset[rawKey];
    }
    return null;
  }

  hasAttribute(name) { return this.getAttribute(name) !== null; }

  addEventListener(evt, fn) {
    this.listeners[evt] = this.listeners[evt] || [];
    this.listeners[evt].push(fn);
  }

  removeEventListener(evt, fn) {
    if (!this.listeners[evt]) return;
    this.listeners[evt] = this.listeners[evt].filter((f) => f !== fn);
  }

  listenerCount(evt) {
    return (this.listeners[evt] || []).length;
  }

  async dispatchEvent(evt) {
    const ev = typeof evt === 'string' ? new MockEvent(evt) : evt;
    if (!ev.target) ev.target = this;
    ev.currentTarget = this;
    if (typeof this['on' + ev.type] === 'function') {
      await this['on' + ev.type].call(this, ev);
    }
    const fns = (this.listeners[ev.type] || []).slice();
    for (const fn of fns) {
      await fn.call(this, ev);
    }
  }

  async click() {
    await this.dispatchEvent(new MockEvent('click', { bubbles: true, target: this }));
  }

  async play() {
    this.playCalls++;
    if (typeof this._playImpl === 'function') {
      return await this._playImpl(this);
    }
    this.paused = false;
  }

  pause() {
    this.pauseCalls++;
    this.paused = true;
  }

  load() {
    this.loadCalls++;
  }

  closest(selector) {
    let cur = this;
    while (cur) {
      if (cur._matchesSingle && cur._matchesSingle(selector)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }

  _matchesSingle(sel) {
    const s = String(sel || '').trim();
    if (!s) return false;
    if (s.startsWith('#')) return this.id === s.slice(1);
    if (s.startsWith('.')) return this.classList.contains(s.slice(1));
    const attrPresence = /^\[([a-zA-Z0-9_-]+)\]$/.exec(s);
    if (attrPresence) return this.hasAttribute(attrPresence[1]);
    const attrExact = /^\[([a-zA-Z0-9_-]+)=["']([^"']*)["']\]$/.exec(s);
    if (attrExact) return this.getAttribute(attrExact[1]) === attrExact[2];
    if (/^[a-zA-Z0-9-]+$/.test(s)) return this.tagName === s.toUpperCase();
    return false;
  }

  _collectAll(acc = []) {
    for (const child of this.children) {
      acc.push(child);
      if (child._collectAll) child._collectAll(acc);
    }
    return acc;
  }

  querySelectorAll(selector) {
    const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    return this._collectAll([]).filter((el) => parts.some((p) => {
      if (p.includes('.active:not(.hidden)')) {
        const base = p.split(' ')[0].replace('.active:not(.hidden)', '');
        const tagPart = p.split(' ')[1];
        if (!tagPart) return el._matchesSingle(base) && el.classList.contains('active') && !el.classList.contains('hidden');
        return false;
      }
      return el._matchesSingle(p);
    }));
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
    this.readyState = 'complete';
    this.hidden = false;
    this.visibilityState = 'visible';
  }

  registerElement(el) {
    if (el && el.id) {
      const prev = this.elementsById.get(el.id);
      if (prev && prev !== el && typeof prev.remove === 'function') {
        prev.remove();
      }
      this.elementsById.set(el.id, el);
    }
    return el;
  }

  unregisterElement(id) {
    const prev = this.elementsById.get(id);
    if (prev && typeof prev.remove === 'function') {
      prev.remove();
    }
    this.elementsById.delete(id);
    this._allElements()
      .filter((el) => el && el.id === id)
      .forEach((el) => el.remove?.());
  }

  createElement(tagName) {
    return new MockElement('', tagName);
  }

  _allElements() {
    const seen = new Set();
    const out = [];
    const walk = (el) => {
      if (!el || seen.has(el)) return;
      seen.add(el);
      out.push(el);
      if (Array.isArray(el.children)) el.children.forEach(walk);
    };
    walk(this.body);
    this.elementsById.forEach(walk);
    return out;
  }

  getElementById(id) {
    if (this.elementsById.has(id)) return this.elementsById.get(id);
    return this._allElements().find((el) => el.id === id) || null;
  }

  querySelectorAll(selector) {
    const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    const all = this._allElements();
    return all.filter((el) => parts.some((p) => {
      if (p === '.tab-content.active:not(.hidden)') {
        return el.classList.contains('tab-content') && el.classList.contains('active') && !el.classList.contains('hidden');
      }
      if (p === '.tab-content.active') {
        return el.classList.contains('tab-content') && el.classList.contains('active');
      }
      return el._matchesSingle(p);
    }));
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  addEventListener(evt, fn) {
    this.listeners[evt] = this.listeners[evt] || [];
    this.listeners[evt].push(fn);
  }

  removeEventListener(evt, fn) {
    if (!this.listeners[evt]) return;
    this.listeners[evt] = this.listeners[evt].filter((f) => f !== fn);
  }

  listenerCount(evt) {
    return (this.listeners[evt] || []).length;
  }

  async dispatchEvent(evt) {
    const ev = typeof evt === 'string' ? new MockEvent(evt) : evt;
    const fns = (this.listeners[ev.type] || []).slice();
    for (const fn of fns) {
      await fn.call(this, ev);
    }
  }
}

function createStorageMock() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key(i) { return Array.from(map.keys())[i] ?? null; },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); },
    clear() { map.clear(); },
    _map: map
  };
}

function createFakeTimers() {
  let nextId = 1;
  const tasks = new Map();
  let now = 0;

  return {
    setTimeout(fn, delay = 0) {
      const id = nextId++;
      tasks.set(id, { id, fn, runAt: now + Math.max(0, Number(delay) || 0), interval: null });
      return id;
    },
    clearTimeout(id) {
      if (id !== null && id !== undefined) tasks.delete(id);
    },
    setInterval(fn, delay = 1000) {
      const id = nextId++;
      const step = Math.max(1, Number(delay) || 1000);
      tasks.set(id, { id, fn, runAt: now + step, interval: step });
      return id;
    },
    clearInterval(id) {
      if (id !== null && id !== undefined) tasks.delete(id);
    },
    requestAnimationFrame(fn) {
      const id = nextId++;
      tasks.set(id, { id, fn, runAt: now + 16, interval: null, isRaf: true });
      return id;
    },
    cancelAnimationFrame(id) {
      if (id !== null && id !== undefined) tasks.delete(id);
    },
    async advanceBy(ms) {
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
        if (earliest.interval !== null) {
          tasks.set(earliest.id, { ...earliest, runAt: now + earliest.interval });
        }
        await earliest.fn();
      }
      now = target;
    },
    pendingCount() { return tasks.size; }
  };
}

function createRtdbMock(initialData = {}, hooks = {}) {
  const db = JSON.parse(JSON.stringify(initialData));
  const listeners = new Map();
  const pushLog = [];
  const setLog = [];
  const updateLog = [];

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

  function resolveTimestamps(obj) {
    if (obj === null || obj === undefined) return obj;
    if (typeof obj === 'object' && obj.__serverTimestamp) return Date.now();
    if (Array.isArray(obj)) return obj.map(resolveTimestamps);
    if (typeof obj === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(obj)) out[k] = resolveTimestamps(v);
      return out;
    }
    return obj;
  }

  function makeQuery(cleanPath, filter = {}) {
    return {
      _path: cleanPath,
      orderByChild(field) {
        return makeQuery(cleanPath, { ...filter, field });
      },
      startAt(val) {
        return makeQuery(cleanPath, { ...filter, startAt: val });
      },
      endAt(val) {
        return makeQuery(cleanPath, { ...filter, endAt: val });
      },
      limitToLast(n) {
        return makeQuery(cleanPath, { ...filter, limitToLast: n });
      },
      async once(evt) {
        assert.equal(evt, 'value');
        if (typeof hooks.onOnce === 'function') {
          await hooks.onOnce(cleanPath);
        }
        const raw = getAtPath(cleanPath);
        if (!raw || typeof raw !== 'object' || !filter.field) {
          return { exists: () => raw !== null && raw !== undefined, val: () => raw };
        }
        const out = {};
        for (const [k, v] of Object.entries(raw)) {
          if (!v || typeof v !== 'object') continue;
          const fv = v[filter.field];
          if (filter.startAt !== undefined && fv < filter.startAt) continue;
          if (filter.endAt !== undefined && fv > filter.endAt) continue;
          out[k] = v;
        }
        return { exists: () => Object.keys(out).length > 0, val: () => (Object.keys(out).length ? out : null) };
      },
      on(evt, successCb, errorCb) {
        listeners.set(cleanPath, { evt, successCb, errorCb, filter });
        return successCb;
      },
      off() {
        listeners.delete(cleanPath);
      }
    };
  }

  function makeRef(pathStr) {
    const cleanPath = String(pathStr || '').replace(/^\/+|\/+$/g, '');
    const queryBase = makeQuery(cleanPath);
    return {
      ...queryBase,
      async set(val) {
        if (typeof hooks.onSet === 'function') await hooks.onSet(cleanPath, val);
        const resolved = resolveTimestamps(val);
        setLog.push({ path: cleanPath, value: resolved });
        setAtPath(cleanPath, resolved);
      },
      async update(patch) {
        if (typeof hooks.onUpdate === 'function') await hooks.onUpdate(cleanPath, patch);
        const cur = getAtPath(cleanPath) || {};
        const resolved = resolveTimestamps(patch);
        updateLog.push({ path: cleanPath, patch: resolved });
        setAtPath(cleanPath, { ...cur, ...resolved });
      },
      async push(val) {
        if (typeof hooks.onPush === 'function') await hooks.onPush(cleanPath, val);
        const key = 'push_' + (pushLog.length + 1);
        const resolved = resolveTimestamps(val);
        const cur = getAtPath(cleanPath) || {};
        cur[key] = resolved;
        setAtPath(cleanPath, cur);
        pushLog.push({ path: cleanPath, key, value: resolved });
        return { key };
      },
      async transaction(updater, onComplete) {
        if (typeof hooks.onTransaction === 'function') await hooks.onTransaction(cleanPath);
        const current = getAtPath(cleanPath);
        const result = updater(current);
        if (result === undefined) {
          if (typeof onComplete === 'function') {
            await onComplete(null, false, { val: () => current, exists: () => current !== null });
          }
          return { committed: false, snapshot: { val: () => current } };
        }
        const resolved = resolveTimestamps(result);
        setAtPath(cleanPath, resolved);
        const snap = { val: () => getAtPath(cleanPath), exists: () => true };
        if (typeof onComplete === 'function') {
          await onComplete(null, true, snap);
        }
        return { committed: true, snapshot: snap };
      }
    };
  }

  return {
    db,
    listeners,
    pushLog,
    setLog,
    updateLog,
    getAtPath,
    setAtPath,
    firebase: {
      auth: () => ({ currentUser: { uid: 'qa-uid-3', email: 'promotor@aguila.test' } }),
      database: Object.assign(
        () => ({
          ref: (p) => makeRef(p),
          goOffline: () => {},
          goOnline: () => {}
        }),
        { ServerValue: { TIMESTAMP: { __serverTimestamp: true } } }
      )
    }
  };
}

function createBaseContext(options = {}) {
  const doc = options.document || new MockDocument();
  const storage = options.localStorage || createStorageMock();
  const toasts = [];
  const winListeners = {};
  const fakeTimers = options.fakeTimers || null;

  const nav = {
    onLine: options.onLine !== undefined ? options.onLine : true,
    vibrate: options.vibrate || (() => {}),
    mediaDevices: options.mediaDevices || undefined
  };

  const loc = {
    hash: options.hash || '',
    pathname: '/',
    search: '',
    hostname: 'localhost'
  };

  const sandbox = {
    console: options.quiet ? { log: () => {}, warn: () => {}, error: () => {}, debug: () => {}, info: () => {} } : console,
    document: doc,
    navigator: nav,
    location: loc,
    HTMLElement: MockElement,
    Event: MockEvent,
    CustomEvent: MockEvent,
    localStorage: storage,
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
    WeakSet,
    WeakMap,
    URL,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURIComponent,
    decodeURIComponent,
    setTimeout: fakeTimers ? fakeTimers.setTimeout : setTimeout,
    clearTimeout: fakeTimers ? fakeTimers.clearTimeout : clearTimeout,
    setInterval: fakeTimers ? fakeTimers.setInterval : setInterval,
    clearInterval: fakeTimers ? fakeTimers.clearInterval : clearInterval,
    requestAnimationFrame: fakeTimers ? fakeTimers.requestAnimationFrame : ((fn) => setTimeout(fn, 16)),
    cancelAnimationFrame: fakeTimers ? fakeTimers.cancelAnimationFrame : clearTimeout,
    scrollTo: () => {},
    addEventListener(evt, fn) {
      winListeners[evt] = winListeners[evt] || [];
      winListeners[evt].push(fn);
    },
    removeEventListener(evt, fn) {
      if (!winListeners[evt]) return;
      winListeners[evt] = winListeners[evt].filter((f) => f !== fn);
    },
    async dispatchEvent(evt) {
      const ev = typeof evt === 'string' ? new MockEvent(evt) : evt;
      const fns = (winListeners[ev.type] || []).slice();
      for (const fn of fns) await fn(ev);
    },
    _winListenerCount(evt) {
      return (winListeners[evt] || []).length;
    },
    showToast: options.useRealToast ? undefined : ((msg, type) => {
      toasts.push({ msg: String(msg ?? ''), type: type || 'info' });
    }),
    escapeHtml: (str) => String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;'),
    withTimeout: (promise) => Promise.resolve(promise),
    parseRequiredInteger: (val, label = 'Valor', min = 1) => {
      const n = parseInt(val, 10);
      if (!Number.isFinite(n) || n < min) throw new Error(`${label} inválido`);
      return n;
    },
    firebase: options.firebase || undefined,
    APP_STATE: { activeTab: options.activeTab || 'inventory' },
    PROFILE_STATE: { determinante: options.determinante || 'DET301' },
    INVENTORY_STATE: {
      determinante: options.determinante || 'DET301',
      productos: [],
      productosFiltrados: [],
      marcasExpandidas: {}
    },
    INVENTORY_CORE: {
      determinante: options.determinante || 'DET301',
      RECEPTION_WAREHOUSE: '📥 Recepción'
    },
    ANALYTICS_STATE: {
      determinante: options.determinante || 'DET301',
      movimientos: [],
      resumen: { analyticsPerProduct: {} }
    }
  };

  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  return { ctx, doc, storage, toasts, nav, loc };
}

async function flushMicrotasks(ticks = 8) {
  for (let i = 0; i < ticks; i++) {
    await Promise.resolve();
  }
}

function loadScripts(ctx, files) {
  for (const file of files) {
    const fullPath = path.join(rootDir, file);
    const code = fs.readFileSync(fullPath, 'utf8');
    vm.runInContext(code, ctx, { filename: fullPath });
  }
}

function todayLocalStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function seedPendingQueue(storage, det, todayStr, entriesMap) {
  storage.setItem(`aguila_pending_refills_${det}_${todayStr}`, JSON.stringify(entriesMap));
}

function readPendingQueue(storage, det, todayStr) {
  const raw = storage.getItem(`aguila_pending_refills_${det}_${todayStr}`);
  return raw ? JSON.parse(raw) : {};
}

// =============================================================================
// ÁREA A: REFILLS Y REINTENTOS (R1–R10)
// =============================================================================
const suiteA = startSuite('Área A: Refills y Reintentos (R1–R10)');

await runTest(suiteA, 'R1: Reintento sin conexión retorna contrato real { skipped: true, reason: "offline" } y botón manual muestra 1 toast exacto', async () => {
  const today = todayLocalStr();
  const rtdb = createRtdbMock({ movimientos: { DET301: {} } });
  const { ctx, doc, storage, toasts, nav } = createBaseContext({ quiet: true, firebase: rtdb.firebase, onLine: false });

  const container = doc.registerElement(new MockElement('refills-today-container', 'DIV'));
  doc.body.appendChild(container);

  loadScripts(ctx, ['date-utils.js', 'refill-safe.js', 'refills-today.js']);

  // 1) Llamada directa offline (silent: true) -> 0 toasts
  const resSilent = await ctx.window.retryPendingRefillOperations({ silent: true, todayStr: today });
  assert.equal(resSilent.skipped, true);
  assert.equal(resSilent.reason, 'offline');
  assert.equal(resSilent.total, 0);
  assert.equal(toasts.length, 0, 'silent: true offline debe emitir 0 toasts');

  // 2) Llamada desde botón manual en refills-today.js -> exactamente 1 toast de sin conexión
  ctx.window.REFILLS_TODAY_STATE.movimientos = [{
    operationId: 'op_offline_1',
    tipo: 'operacion_pendiente',
    estadoOperacion: 'pending',
    productoCodigo: '7501001',
    productoNombre: 'Sabritas Sal',
    fecha: Date.now()
  }];
  ctx.window.renderRefillsTodayUI();
  toasts.length = 0;

  // El botón fue renderizado dentro de #refills-today-container -> simulamos click sobre el botón real
  const btn = doc.getElementById('btn-retry-pending-refills');
  assert.ok(btn, 'Debe existir #btn-retry-pending-refills');
  await btn.click();

  assert.equal(toasts.length, 1, 'Botón manual offline debe emitir exactamente 1 toast (no 2)');
  assert.equal(toasts[0].type, 'warning');
  assert.ok(/sin conexión/i.test(toasts[0].msg), `Toast offline esperado, recibido: ${toasts[0].msg}`);

  // 3) Verificar que al recuperar conexión (onLine = true) con 0 pendientes responde limpio
  nav.onLine = true;
  toasts.length = 0;
  ctx.window.REFILLS_TODAY_STATE.movimientos = [];
  const resOnline = await ctx.window.retryPendingRefillOperations({ silent: false, todayStr: today });
  assert.equal(resOnline.total, 0);
  assert.equal(resOnline.skipped, 0);
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].type, 'info');
});

await runTest(suiteA, 'R2: Recuperación de conexión y reintento exitoso (stock_confirmed_pending_mov) confirma RTDB sin duplicar stock', async () => {
  const today = todayLocalStr();
  const nowMs = Date.now();
  const opId = 'op_confirm_201';
  const rtdb = createRtdbMock({
    movimientos: {
      DET301: {
        [opId]: {
          operationId: opId,
          tipo: 'operacion_pendiente',
          estadoOperacion: 'pending',
          productoCodigo: '7502001',
          productoNombre: 'Doritos Nacho',
          cajasMovidas: 2,
          piezasMovidas: 40,
          fecha: nowMs,
          timestamp: nowMs
        }
      }
    }
  });

  const { ctx, storage, toasts } = createBaseContext({ quiet: true, firebase: rtdb.firebase, onLine: true });
  let stockMutations = 0;
  ctx.window.modificarStock = async () => { stockMutations++; };
  ctx.window.modificarStockMultiLote = async () => { stockMutations++; };
  ctx.window.guardarProducto = async () => { stockMutations++; };

  loadScripts(ctx, ['date-utils.js', 'refill-safe.js', 'refills-today.js']);

  seedPendingQueue(storage, 'DET301', today, {
    [opId]: {
      operationId: opId,
      determinante: 'DET301',
      todayStr: today,
      stage: 'stock_confirmed_pending_mov',
      confirmedPayload: {
        operationId: opId,
        tipo: 'salida',
        estadoOperacion: 'confirmed',
        productoCodigo: '7502001',
        productoNombre: 'Doritos Nacho',
        productoMarca: 'Sabritas',
        cajasMovidas: 2,
        piezasMovidas: 40,
        fecha: nowMs,
        timestamp: nowMs
      }
    }
  });

  const res = await ctx.window.retryPendingRefillOperations({ silent: false, todayStr: today });
  assert.equal(res.total, 1);
  assert.equal(res.confirmed, 1);
  assert.equal(res.alreadyConfirmed, 0);
  assert.equal(res.needsReconciliation, 0);
  assert.equal(res.failed, 0);
  assert.equal(stockMutations, 0, 'Confirmar stock_confirmed_pending_mov NO debe volver a descontar stock');

  const savedMov = rtdb.getAtPath(`movimientos/DET301/${opId}`);
  assert.equal(savedMov.estadoOperacion, 'confirmed');
  assert.equal(savedMov.tipo, 'salida');
  assert.equal(savedMov.piezasMovidas, 40);
  assert.deepEqual(readPendingQueue(storage, 'DET301', today), {}, 'Debe limpiarse de la cola local al confirmarse');
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].type, 'success');
});

await runTest(suiteA, 'R3: Idempotencia por operationId: operación ya confirmada y reintento repetido nunca duplican piezas ni movimientos', async () => {
  const today = todayLocalStr();
  const nowMs = Date.now();
  const opId = 'op_already_301';
  const rtdb = createRtdbMock({
    movimientos: {
      DET301: {
        [opId]: {
          operationId: opId,
          tipo: 'salida',
          estadoOperacion: 'confirmed',
          productoCodigo: '7503001',
          productoNombre: 'Emperador',
          cajasMovidas: 3,
          piezasMovidas: 72,
          fecha: nowMs,
          timestamp: nowMs
        }
      }
    }
  });

  const { ctx, storage, toasts } = createBaseContext({ quiet: true, firebase: rtdb.firebase, onLine: true });
  let stockMutations = 0;
  ctx.window.modificarStock = async () => { stockMutations++; };
  ctx.window.modificarStockMultiLote = async () => { stockMutations++; };

  loadScripts(ctx, ['date-utils.js', 'refill-safe.js', 'refills-today.js']);

  seedPendingQueue(storage, 'DET301', today, {
    [opId]: {
      operationId: opId,
      determinante: 'DET301',
      todayStr: today,
      stage: 'reserved_before_stock',
      operation: {
        mode: 'exit',
        product: { codigoBarras: '7503001', nombre: 'Emperador', marca: 'Gamesa', piezasPorCaja: 24, stockTotal: 10 },
        totalCajas: 3,
        totalPiezas: 72
      }
    }
  });

  const res1 = await ctx.window.retryPendingRefillOperations({ silent: false, todayStr: today });
  assert.equal(res1.total, 1);
  assert.equal(res1.alreadyConfirmed, 1);
  assert.equal(res1.confirmed, 0);
  assert.equal(stockMutations, 0, 'Ya confirmada NO debe modificar stock');
  assert.equal(rtdb.setLog.length, 0, 'Ya confirmada NO debe reescribir RTDB');
  assert.equal(rtdb.pushLog.length, 0);
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].type, 'info');

  // Reintento repetido -> total 0, 0 mutaciones
  toasts.length = 0;
  const res2 = await ctx.window.retryPendingRefillOperations({ silent: true, todayStr: today });
  assert.equal(res2.total, 0);
  assert.equal(res2.confirmed, 0);
  assert.equal(stockMutations, 0);
  assert.equal(Object.keys(rtdb.getAtPath('movimientos/DET301')).length, 1, 'No debe duplicar registros en movimientos');
});

await runTest(suiteA, 'R4: Operación stock_in_flight (incluso remote === null) se marca para reconciliación preservando metadatos', async () => {
  const today = todayLocalStr();
  const nowMs = Date.now();
  const opId = 'op_recon_401';
  const rtdb = createRtdbMock({ movimientos: { DET301: {} } });

  const { ctx, storage, toasts } = createBaseContext({ quiet: true, firebase: rtdb.firebase, onLine: true });
  let stockMutations = 0;
  ctx.window.modificarStock = async () => { stockMutations++; };
  ctx.window.modificarStockMultiLote = async () => { stockMutations++; };

  loadScripts(ctx, ['date-utils.js', 'refill-safe.js', 'refills-today.js']);

  seedPendingQueue(storage, 'DET301', today, {
    [opId]: {
      operationId: opId,
      determinante: 'DET301',
      todayStr: today,
      stage: 'stock_in_flight',
      createdAt: nowMs,
      operation: {
        mode: 'exit',
        product: { codigoBarras: '7504001', nombre: 'Ruffles Queso', marca: 'Sabritas', piezasPorCaja: 20, stockTotal: 8 },
        totalCajas: 2,
        totalPiezas: 40,
        warehouse: 'Botana 1',
        selectedLoteId: 'lote_b1'
      }
    }
  });

  const res = await ctx.window.retryPendingRefillOperations({ silent: false, todayStr: today });
  assert.equal(res.total, 1);
  assert.equal(res.needsReconciliation, 1);
  assert.equal(res.confirmed, 0);
  assert.equal(stockMutations, 0, 'stock_in_flight nunca debe re-aplicar descuento de stock');

  const savedRecon = rtdb.getAtPath(`movimientos/DET301/${opId}`);
  assert.ok(savedRecon, 'Debe persistir registro de reconciliación aunque remote haya sido null');
  assert.equal(savedRecon.tipo, 'fallido');
  assert.equal(savedRecon.estadoOperacion, 'stock_confirmado_movimiento_pendiente');
  assert.equal(savedRecon.requiereReconciliacion, true);
  assert.equal(savedRecon.productoCodigo, '7504001');
  assert.equal(savedRecon.productoNombre, 'Ruffles Queso');
  assert.equal(savedRecon.cajasSolicitadas, 2);
  assert.equal(savedRecon.piezasSolicitadas, 40);
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].type, 'warning');
  assert.ok(/por verificar/i.test(toasts[0].msg));
});

await runTest(suiteA, 'R5: Error transitorio de red mantiene operación pendiente local y nunca la convierte en confirmada', async () => {
  const today = todayLocalStr();
  const nowMs = Date.now();
  const opId = 'op_netfail_501';
  const failNetwork = async () => {
    const err = new Error('network timeout');
    err.code = 'NETWORK_ERROR';
    throw err;
  };
  const rtdb = createRtdbMock(
    {
      movimientos: {
        DET301: {
          [opId]: {
            operationId: opId,
            tipo: 'operacion_pendiente',
            estadoOperacion: 'pending',
            productoCodigo: '7505001',
            productoNombre: 'Chokis',
            cajasMovidas: 1,
            piezasMovidas: 24,
            fecha: nowMs
          }
        }
      }
    },
    {
      onSet: failNetwork,
      onUpdate: failNetwork
    }
  );

  const { ctx, storage, toasts } = createBaseContext({ quiet: true, firebase: rtdb.firebase, onLine: true });
  loadScripts(ctx, ['date-utils.js', 'refill-safe.js', 'refills-today.js']);

  seedPendingQueue(storage, 'DET301', today, {
    [opId]: {
      operationId: opId,
      determinante: 'DET301',
      todayStr: today,
      stage: 'stock_confirmed_pending_mov',
      confirmedPayload: {
        operationId: opId,
        tipo: 'salida',
        estadoOperacion: 'confirmed',
        productoCodigo: '7505001',
        productoNombre: 'Chokis',
        cajasMovidas: 1,
        piezasMovidas: 24,
        fecha: nowMs
      }
    }
  });

  const res = await ctx.window.retryPendingRefillOperations({ silent: false, todayStr: today });
  assert.equal(res.total, 1);
  assert.equal(res.failed, 1);
  assert.equal(res.confirmed, 0);

  const remoteMov = rtdb.getAtPath(`movimientos/DET301/${opId}`);
  assert.equal(remoteMov.estadoOperacion, 'pending', 'No debe pasar a confirmed sin persistencia');
  const queueAfter = readPendingQueue(storage, 'DET301', today);
  assert.ok(queueAfter[opId], 'Debe conservarse en la cola local para futuro reintento');
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].type, 'warning');
});

await runTest(suiteA, 'R6: Concurrencia (in_progress) impide doble ejecución simultánea y total === 0 responde correctamente', async () => {
  const today = todayLocalStr();
  let releaseRead;
  const readGate = new Promise((r) => { releaseRead = r; });
  let readCalls = 0;

  const rtdb = createRtdbMock(
    { movimientos: { DET301: {} } },
    {
      onOnce: async () => {
        readCalls++;
        if (readCalls === 1) await readGate;
      }
    }
  );

  const { ctx, toasts } = createBaseContext({ quiet: true, firebase: rtdb.firebase, onLine: true });
  loadScripts(ctx, ['date-utils.js', 'refill-safe.js', 'refills-today.js']);

  const firstPromise = ctx.window.retryPendingRefillOperations({ silent: true, todayStr: today });
  // Dar un microtick para entrar al bloqueo
  await Promise.resolve();
  const secondResult = await ctx.window.retryPendingRefillOperations({ silent: true, todayStr: today });

  assert.equal(secondResult.skipped, true);
  assert.equal(secondResult.reason, 'in_progress');
  assert.equal(secondResult.total, 0);
  assert.equal(toasts.length, 0);

  releaseRead();
  const firstResult = await firstPromise;
  assert.equal(firstResult.total, 0);
  assert.equal(firstResult.skipped, 0);
});

await runTest(suiteA, 'R7: Anti-degradación en refills-today.js: snapshot viejo o de otra tienda nunca degrada un movimiento confirmado', async () => {
  const today = todayLocalStr();
  const nowMs = Date.now();
  const opId = 'op_antidegrade_701';
  const rtdb = createRtdbMock({
    movimientos: {
      DET301: {},
      DET999: {}
    }
  });

  const { ctx } = createBaseContext({ quiet: true, firebase: rtdb.firebase, onLine: true, determinante: 'DET301' });
  loadScripts(ctx, ['date-utils.js', 'refill-safe.js', 'refills-today.js']);

  // 1) Registrar confirmado en memoria vía hook
  ctx.window.onRefillMovementConfirmed({
    operationId: opId,
    tipo: 'salida',
    estadoOperacion: 'confirmed',
    productoCodigo: '7507001',
    productoNombre: 'Marías',
    cajasMovidas: 2,
    piezasMovidas: 48,
    fecha: nowMs,
    timestamp: nowMs
  });

  // 2) Suscribirse a DET301 y capturar su listener
  ctx.window.loadRefillsToday(true);
  const det301Listener = rtdb.listeners.get('movimientos/DET301');
  assert.ok(det301Listener, 'Debe existir listener para DET301');

  // Llega snapshot rezagado con el mismo opId todavía en 'pending' + bandera requiereReconciliacion
  det301Listener.successCb({
    val: () => ({
      [opId]: {
        operationId: opId,
        tipo: 'operacion_pendiente',
        estadoOperacion: 'pending',
        requiereReconciliacion: true,
        errorMovimiento: 'stale',
        productoCodigo: '7507001',
        productoNombre: 'Marías',
        cajasMovidas: 2,
        piezasMovidas: 48,
        fecha: nowMs - 5000
      }
    })
  });

  const merged = ctx.window.REFILLS_TODAY_STATE.movimientos.find((m) => m.operationId === opId);
  assert.ok(merged, 'Movimiento debe permanecer en memoria');
  assert.equal(merged.estadoOperacion, 'confirmed', 'Snapshot pending viejo NO debe degradar confirmed');
  assert.equal(merged.requiereReconciliacion, undefined, 'Banderas obsoletas deben eliminarse al ganar confirmed');
  assert.equal(merged.errorMovimiento, undefined, 'errorMovimiento obsoleto debe eliminarse al ganar confirmed');

  // 3) Cambiar a otra determinante DET999 -> un snapshot tardío del listener viejo de DET301 debe ser ignorado
  ctx.INVENTORY_CORE.determinante = 'DET999';
  ctx.INVENTORY_STATE.determinante = 'DET999';
  ctx.PROFILE_STATE.determinante = 'DET999';
  ctx.window.loadRefillsToday(true);
  const det999Listener = rtdb.listeners.get('movimientos/DET999');
  assert.ok(det999Listener);

  det301Listener.successCb({
    val: () => ({
      op_from_old_store: {
        operationId: 'op_from_old_store',
        tipo: 'salida',
        estadoOperacion: 'confirmed',
        productoCodigo: '9999',
        productoNombre: 'Otra tienda',
        cajasMovidas: 1,
        piezasMovidas: 10,
        fecha: nowMs
      }
    })
  });

  const leaked = ctx.window.REFILLS_TODAY_STATE.movimientos.find((m) => m.operationId === 'op_from_old_store');
  assert.equal(leaked, undefined, 'Snapshot tardío de otra tienda debe descartarse por _subscriptionToken');
});

await runTest(suiteA, 'R8: options.silent respetado (0 toasts en silent/auto, exactamente 1 toast en botón manual y llamada directa)', async () => {
  const today = todayLocalStr();
  const nowMs = Date.now();
  const op1 = 'op_silent_801';
  const op2 = 'op_manual_802';
  const rtdb = createRtdbMock({ movimientos: { DET301: {} } });

  const { ctx, doc, storage, toasts } = createBaseContext({ quiet: true, firebase: rtdb.firebase, onLine: true });
  const container = doc.registerElement(new MockElement('refills-today-container', 'DIV'));
  doc.body.appendChild(container);

  loadScripts(ctx, ['date-utils.js', 'refill-safe.js', 'refills-today.js', 'app.js']);

  // 1) silent: true -> 0 toasts
  seedPendingQueue(storage, 'DET301', today, {
    [op1]: {
      operationId: op1,
      determinante: 'DET301',
      todayStr: today,
      stage: 'stock_confirmed_pending_mov',
      confirmedPayload: {
        operationId: op1, tipo: 'salida', estadoOperacion: 'confirmed',
        productoCodigo: '7508001', productoNombre: 'Papas', cajasMovidas: 1, piezasMovidas: 12, fecha: nowMs
      }
    }
  });
  await ctx.window.retryPendingRefillOperations({ silent: true, todayStr: today });
  assert.equal(toasts.length, 0, 'silent: true debe emitir 0 toasts');

  // 2) app.js triggerPendingRefillsRetry('online') usa auto: true -> 0 toasts
  await ctx.window.triggerPendingRefillsRetry('online');
  assert.equal(toasts.length, 0, 'triggerPendingRefillsRetry (auto: true) debe emitir 0 toasts');

  // 3) Botón manual en refills-today.js -> exactamente 1 toast (no 2)
  seedPendingQueue(storage, 'DET301', today, {
    [op2]: {
      operationId: op2,
      determinante: 'DET301',
      todayStr: today,
      stage: 'stock_confirmed_pending_mov',
      confirmedPayload: {
        operationId: op2, tipo: 'salida', estadoOperacion: 'confirmed',
        productoCodigo: '7508002', productoNombre: 'Galleta', cajasMovidas: 1, piezasMovidas: 10, fecha: nowMs
      }
    }
  });
  ctx.window.REFILLS_TODAY_STATE.movimientos = [{
    operationId: op2, tipo: 'operacion_pendiente', estadoOperacion: 'pending',
    productoCodigo: '7508002', productoNombre: 'Galleta', cajasMovidas: 1, piezasMovidas: 10, fecha: nowMs
  }];
  ctx.window.renderRefillsTodayUI(ctx.window.buildRefillsTodayReport());
  const retryBtn = doc.getElementById('btn-retry-pending-refills');
  assert.ok(retryBtn, 'Debe renderizar #btn-retry-pending-refills en #refills-today-container');
  toasts.length = 0;

  await retryBtn.click();
  assert.equal(toasts.length, 1, 'Flujo visible de botón manual debe producir exactamente 1 toast');
  assert.equal(toasts[0].type, 'success');
});

await runTest(suiteA, 'R9: initRefillAutocomplete es idempotente, limpia listeners al cambiar de input y tolera DOM inexistente', async () => {
  const fakeTimers = createFakeTimers();
  const { ctx, doc } = createBaseContext({ quiet: true, fakeTimers });
  let catalogCalls = 0;
  ctx.window.buscarCatalogoPorNombre = async (q) => {
    catalogCalls++;
    return [{ codigo: '7509001', nombre: `Producto ${q}`, marca: 'Gamesa', piezasPorCaja: 24 }];
  };

  loadScripts(ctx, ['date-utils.js', 'refill-safe.js']);

  // 1) Sin elementos en DOM -> no debe lanzar error
  assert.doesNotThrow(() => ctx.window.initRefillAutocomplete());

  // 2) Crear input y suggestions e inicializar 3 veces seguidas (incluido timer de 1000ms)
  const input1 = doc.registerElement(new MockElement('refill-name-search', 'INPUT'));
  const suggestions = doc.registerElement(new MockElement('refill-name-suggestions', 'DIV'));
  doc.body.appendChild(input1);
  doc.body.appendChild(suggestions);

  ctx.window.initRefillAutocomplete();
  ctx.window.initRefillAutocomplete();
  await fakeTimers.advanceBy(1100);

  assert.equal(input1.listenerCount('input'), 1, 'No debe duplicar listener input');
  assert.equal(input1.listenerCount('keydown'), 1, 'No debe duplicar listener keydown');
  assert.equal(doc.listenerCount('click'), 1, 'No debe duplicar listener click en document');

  input1.value = 'emp';
  await input1.dispatchEvent(new MockEvent('input'));
  await fakeTimers.advanceBy(150);
  assert.equal(catalogCalls, 1, 'Solo debe disparar 1 consulta al catálogo por entrada');

  // 3) Reemplazar el input en DOM y re-inicializar -> limpia listeners del input viejo y no acumula en document
  const input2 = doc.registerElement(new MockElement('refill-name-search', 'INPUT'));
  ctx.window.initRefillAutocomplete();
  assert.equal(input1.listenerCount('input'), 0, 'Debe limpiar listener input del nodo anterior');
  assert.equal(input2.listenerCount('input'), 1);
  assert.equal(doc.listenerCount('click'), 1, 'Document debe conservar exactamente 1 listener click');

  // 4) Quitar elementos del DOM y re-inicializar -> limpia todo sin error
  doc.unregisterElement('refill-name-search');
  ctx.window.initRefillAutocomplete();
  assert.equal(input2.listenerCount('input'), 0);
  assert.equal(doc.listenerCount('click'), 0);
});

await runTest(suiteA, 'R10: Null-checks en renderLoteSelector y handleRefillSubmitSafe sin nodos opcionales (#refill-pieces/#refill-warehouse)', async () => {
  const { ctx, doc } = createBaseContext({ quiet: true });
  const loteContainer = doc.registerElement(new MockElement('refill-lote-selector-container', 'DIV'));
  const barcodeEl = doc.registerElement(new MockElement('refill-barcode', 'INPUT'));
  const boxesEl = doc.registerElement(new MockElement('refill-boxes', 'INPUT'));
  // Intencionalmente ausentes: #refill-pieces, #refill-warehouse, #refill-expiry-date
  doc.body.appendChild(loteContainer);
  doc.body.appendChild(barcodeEl);
  doc.body.appendChild(boxesEl);

  loadScripts(ctx, ['date-utils.js', 'refill-safe.js']);

  // renderLoteSelector si está expuesto o a través de searchProductForRefillSafe sin #refill-warehouse
  ctx.window.buscarProductoPorCodigo = async () => ({
    _exists: true,
    codigoBarras: '7501010',
    nombre: 'Emperador',
    marca: 'Gamesa',
    piezasPorCaja: 24,
    stockTotal: 5,
    lotes: [{ loteId: 'l1', bodega: 'Galleta 1', stock: 5, fechaCaducidad: '2027-06-01' }]
  });
  await ctx.window.searchProductForRefillSafe('7501010');

  // handleRefillSubmitSafe con campos faltantes no debe lanzar TypeError por .value de null
  barcodeEl.value = '7501010';
  boxesEl.value = '0';
  await assert.doesNotReject(async () => {
    await ctx.window.handleRefillSubmitSafe(new MockEvent('submit'));
  });
});

// =============================================================================
// ÁREA B: ESCÁNER, CÁMARA Y CICLO DE VIDA (S1–S12)
// =============================================================================
const suiteB = startSuite('Área B: Escáner, Cámara y Ciclo de Vida (S1–S12)');

function createMockAudioContextClass() {
  const instances = [];
  class MockAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 0;
      this.destination = {};
      this.resumeCalls = 0;
      this.closeCalls = 0;
      this.oscillators = [];
      instances.push(this);
    }
    createOscillator() {
      const osc = {
        type: '',
        frequency: { setValueAtTime() {} },
        onended: null,
        started: false,
        stopped: false,
        connect() {},
        start() { this.started = true; },
        stop() { this.stopped = true; }
      };
      this.oscillators.push(osc);
      return osc;
    }
    createGain() {
      return {
        gain: { setValueAtTime() {} },
        connect() {}
      };
    }
    resume() {
      this.resumeCalls++;
      this.state = 'running';
      return Promise.resolve();
    }
    close() {
      this.closeCalls++;
      this.state = 'closed';
      return Promise.resolve();
    }
  }
  return { MockAudioContext, instances };
}

function createMockTrack(options = {}) {
  const listeners = {};
  const track = {
    kind: 'video',
    stopped: false,
    stopCalls: 0,
    appliedConstraints: [],
    getCapabilities() {
      return options.capabilities || { torch: Boolean(options.torchSupported), focusMode: ['continuous'] };
    },
    async applyConstraints(c) {
      if (options.failTorch && c?.advanced?.[0]?.torch !== undefined) {
        throw new Error('TORCH_FAILED');
      }
      this.appliedConstraints.push(c);
    },
    addEventListener(evt, fn) {
      listeners[evt] = listeners[evt] || [];
      listeners[evt].push(fn);
    },
    removeEventListener(evt, fn) {
      if (!listeners[evt]) return;
      listeners[evt] = listeners[evt].filter((f) => f !== fn);
    },
    emitEnded() {
      (listeners.ended || []).slice().forEach((fn) => fn());
    },
    stop() {
      this.stopped = true;
      this.stopCalls++;
    }
  };
  return track;
}

function createMockStream(tracks) {
  const arr = Array.isArray(tracks) ? tracks : [tracks];
  return {
    get active() { return arr.some((t) => !t.stopped); },
    getTracks() { return arr.slice(); },
    getVideoTracks() { return arr.filter((t) => t.kind === 'video'); }
  };
}

function setupScannerBase(options = {}) {
  const fakeTimers = options.fakeTimers || createFakeTimers();
  const audio = createMockAudioContextClass();
  const { ctx, doc, toasts } = createBaseContext({
    quiet: true,
    fakeTimers,
    activeTab: options.activeTab || 'inventory',
    mediaDevices: options.mediaDevices || { getUserMedia: async () => createMockStream(createMockTrack()) }
  });
  ctx.window.AudioContext = audio.MockAudioContext;
  if (options.barcodeSupported !== false) {
    ctx.window.BarcodeDetector = class MockBarcodeDetector {
      async detect() {
        return typeof options.onDetect === 'function' ? await options.onDetect() : [];
      }
    };
  }

  const modal = doc.registerElement(new MockElement('scanner-modal', 'DIV'));
  modal.classList.add('hidden');
  const video = doc.registerElement(new MockElement('scanner-video', 'VIDEO'));
  const torchBtn = doc.registerElement(new MockElement('btn-toggle-torch', 'BUTTON'));
  torchBtn.classList.add('hidden');
  const torchIcon = new MockElement('', 'SPAN');
  torchIcon.textContent = 'flashlight_on';
  torchBtn.appendChild(torchIcon);
  modal.appendChild(video);
  modal.appendChild(torchBtn);
  doc.body.appendChild(modal);

  return { ctx, doc, toasts, fakeTimers, audio, modal, video, torchBtn, torchIcon };
}

await runTest(suiteB, 'S1: AudioContext singleton reutilizado en múltiples lecturas y resume() cuando está suspended', async () => {
  let codeSeq = 0;
  const env = setupScannerBase({
    onDetect: async () => [{ rawValue: `750000${++codeSeq}` }]
  });
  loadScripts(env.ctx, ['scanner-mlkit.js']);

  env.video.readyState = 2;
  const ready = await env.ctx.ScannerService.requestCamera(env.video);
  assert.equal(ready, true);

  env.ctx.ScannerService.continuousMode = true;
  const codes = [];
  env.ctx.ScannerService.scan((c) => codes.push(c));
  await flushMicrotasks();
  assert.equal(codes.length, 1);
  assert.equal(env.audio.instances.length, 1, 'Debe crear exactamente 1 AudioContext');

  // Suspender el contexto y esperar siguiente lectura -> debe reutilizar y llamar resume()
  env.audio.instances[0].state = 'suspended';
  await env.fakeTimers.advanceBy(100);
  await flushMicrotasks();
  assert.ok(codes.length >= 2);
  assert.equal(env.audio.instances.length, 1, 'No debe crear un segundo AudioContext en la misma sesión');
  assert.ok(env.audio.instances[0].resumeCalls >= 1, 'Debe invocar resume() cuando el contexto está suspended');

  env.ctx.ScannerService.hardStop();
});

await runTest(suiteB, 'S2: Cierre seguro y diferido de AudioContext en hardStop() (con/sin beep activo y nueva sesión limpia)', async () => {
  let detectCode = '7501111';
  const env = setupScannerBase({
    onDetect: async () => (detectCode ? [{ rawValue: detectCode }] : [])
  });
  loadScripts(env.ctx, ['scanner-mlkit.js']);

  // 1) Beep activo al momento de hardStop() -> cierra al disparar onended (sin doble cierre)
  env.video.readyState = 2;
  await env.ctx.ScannerService.requestCamera(env.video);
  env.ctx.ScannerService.continuousMode = false;
  env.ctx.ScannerService.scan(() => {});
  await flushMicrotasks();

  const ctx1 = env.audio.instances[0];
  assert.ok(ctx1 && ctx1.oscillators.length === 1);
  env.ctx.ScannerService.hardStop();
  assert.equal(ctx1.closeCalls, 0, 'No debe cerrar AudioContext bruscamente mientras el oscilador sigue sonando');
  assert.equal(env.ctx.ScannerService._audioContext, null, 'Referencia interna debe desacoplarse para la siguiente sesión');

  ctx1.oscillators[0].onended();
  assert.equal(ctx1.closeCalls, 1, 'Debe cerrar al terminar onended');
  await env.fakeTimers.advanceBy(200);
  assert.equal(ctx1.closeCalls, 1, 'Fallback temporizado no debe provocar doble close()');

  // 2) Nueva sesión crea contexto limpio y cierra inmediatamente si no hay beep sonando
  detectCode = '7502222';
  env.video.readyState = 2;
  await env.ctx.ScannerService.requestCamera(env.video);
  env.ctx.ScannerService.scan(() => {});
  await flushMicrotasks();

  const ctx2 = env.audio.instances[1];
  assert.ok(ctx2 && ctx2 !== ctx1, 'Nueva sesión debe crear un nuevo AudioContext');
  ctx2.oscillators[0].onended();
  env.ctx.ScannerService.hardStop();
  assert.equal(ctx2.closeCalls, 1, 'Sin beep activo, hardStop() debe cerrar AudioContext de inmediato');
});

await runTest(suiteB, 'S3: Carreras en getUserMedia: cerrar antes de responder, stream tardío y dos intentos consecutivos', async () => {
  const resolvers = [];
  const streams = [];
  const env = setupScannerBase({
    mediaDevices: {
      getUserMedia: () => new Promise((resolve) => {
        const track = createMockTrack();
        const stream = createMockStream(track);
        streams.push({ stream, track });
        resolvers.push(() => resolve(stream));
      })
    }
  });
  loadScripts(env.ctx, ['scanner-mlkit.js']);
  env.video.readyState = 2;

  // 1) Iniciar y cerrar antes de que getUserMedia responda -> stream tardío debe detener sus tracks
  const p1 = env.ctx.ScannerService.requestCamera(env.video);
  env.ctx.ScannerService.hardStop();
  resolvers[0]();
  const r1 = await p1;
  assert.equal(r1, false, 'requestCamera cancelado debe resolver false');
  assert.equal(streams[0].track.stopped, true, 'El track del stream tardío debe detenerse inmediatamente');
  assert.equal(env.ctx.ScannerService.persistentStream, null, 'No debe reactivar persistentStream tras cierre');
  assert.equal(env.ctx.ScannerService.activeVideoElement, null);

  // 2) Dos solicitudes consecutivas: la primera responde tarde y debe descartarse; la segunda gana
  const pA = env.ctx.ScannerService.requestCamera(env.video);
  const pB = env.ctx.ScannerService.requestCamera(env.video);
  resolvers[2](); // B responde primero
  const rB = await pB;
  resolvers[1](); // A responde tarde
  const rA = await pA;

  assert.equal(rB, true, 'La solicitud más reciente (B) debe ganar');
  assert.equal(rA, false, 'La solicitud antigua (A) debe descartarse');
  assert.equal(streams[1].track.stopped, true, 'Track de la solicitud obsoleta A debe liberarse');
  assert.equal(streams[2].track.stopped, false, 'Track de la solicitud vigente B debe quedar activo');
  assert.equal(env.ctx.ScannerService.persistentStream, streams[2].stream);

  env.ctx.ScannerService.hardStop();
  assert.equal(streams[2].track.stopped, true);
});

await runTest(suiteB, 'S4: attachToElement resuelve de inmediato cuando videoElement.readyState >= 1', async () => {
  const env = setupScannerBase();
  loadScripts(env.ctx, ['scanner-mlkit.js']);

  env.video.readyState = 2; // HAVE_CURRENT_DATA
  const ok = await env.ctx.ScannerService.requestCamera(env.video);
  assert.equal(ok, true);
  assert.equal(env.video.playCalls, 1);
  assert.equal(env.video.onloadedmetadata, null);
  env.ctx.ScannerService.hardStop();
});

await runTest(suiteB, 'S5: attachToElement con readyState === 0 maneja cancelación por hardStop() y timeout limpiando onloadedmetadata', async () => {
  const track1 = createMockTrack();
  const track2 = createMockTrack();
  let call = 0;
  const env = setupScannerBase({
    mediaDevices: {
      getUserMedia: async () => createMockStream(++call === 1 ? track1 : track2)
    }
  });
  loadScripts(env.ctx, ['scanner-mlkit.js']);

  // 1) Cancelación mientras espera onloadedmetadata
  env.video.readyState = 0;
  const pCancel = env.ctx.ScannerService.requestCamera(env.video);
  await flushMicrotasks();
  assert.equal(typeof env.video.onloadedmetadata, 'function');
  env.ctx.ScannerService.hardStop();
  const resCancel = await pCancel;
  assert.equal(resCancel, false);
  assert.equal(env.video.onloadedmetadata, null, 'Debe limpiar onloadedmetadata al cancelar');
  assert.equal(track1.stopped, true);

  // 2) Timeout en attachToElement si nunca llega loadedmetadata
  env.ctx.ScannerService.attachTimeoutMs = 200;
  env.video.readyState = 0;
  const pTimeout = env.ctx.ScannerService.requestCamera(env.video);
  await flushMicrotasks();
  await env.fakeTimers.advanceBy(250);
  const resTimeout = await pTimeout;
  assert.equal(resTimeout, false);
  assert.equal(env.video.onloadedmetadata, null);
  assert.equal(track2.stopped, true, 'El track del stream no adjuntado debe liberarse tras timeout');
});

await runTest(suiteB, 'S6: Cancelación del loop scan() (timers y rAF) en stop()/hardStop() y descarte de detecciones tardías', async () => {
  let resolveDetect;
  const env = setupScannerBase({
    onDetect: () => new Promise((r) => { resolveDetect = r; })
  });
  loadScripts(env.ctx, ['scanner-mlkit.js']);

  env.video.readyState = 2;
  await env.ctx.ScannerService.requestCamera(env.video);

  const detected = [];
  env.ctx.ScannerService.scan((c) => detected.push(c));
  await flushMicrotasks();

  // Cerrar mientras detector.detect() sigue en vuelo
  env.ctx.ScannerService.hardStop();
  resolveDetect([{ rawValue: '7509999' }]);
  await flushMicrotasks();

  assert.equal(detected.length, 0, 'Detección tardía tras hardStop() no debe ejecutar callback');
  assert.equal(env.fakeTimers.pendingCount(), 0, 'No deben quedar timers/rAF del loop pendientes');
});

await runTest(suiteB, 'S7: Linterna con soporte real (checkTorchCapability, toggleTorch y manejo de error sin estado contradictorio)', async () => {
  const track = createMockTrack({ torchSupported: true });
  const env = setupScannerBase({
    mediaDevices: { getUserMedia: async () => createMockStream(track) }
  });
  loadScripts(env.ctx, ['scanner-mlkit.js']);

  env.video.readyState = 2;
  await env.ctx.ScannerService.requestCamera(env.video);
  assert.equal(env.ctx.ScannerService.torchSupported, true);
  assert.equal(env.torchBtn.classList.contains('hidden'), false);

  await env.ctx.ScannerService.toggleTorch();
  assert.equal(env.ctx.ScannerService.torchEnabled, true);
  assert.equal(env.torchIcon.textContent, 'flashlight_off');

  // Simular fallo en applyConstraints al intentar apagar -> debe conservar estado real (true) sin lanzar error
  track.applyConstraints = async () => { throw new Error('HARDWARE_BUSY'); };
  await env.ctx.ScannerService.toggleTorch();
  assert.equal(env.ctx.ScannerService.torchEnabled, true, 'Ante error en API no debe invertir estado contradictoriamente');

  // Al cerrar con hardStop() debe restablecer torchEnabled = false y UI
  env.ctx.ScannerService.hardStop();
  assert.equal(env.ctx.ScannerService.torchEnabled, false);
  assert.equal(env.ctx.ScannerService.torchSupported, false);
  assert.equal(env.torchBtn.classList.contains('hidden'), true);
  assert.equal(env.torchIcon.textContent, 'flashlight_on');
});

await runTest(suiteB, 'S8: Torch no disponible no se activa y evento ended del track restablece estado de linterna', async () => {
  const trackNoTorch = createMockTrack({ torchSupported: false });
  const env1 = setupScannerBase({
    mediaDevices: { getUserMedia: async () => createMockStream(trackNoTorch) }
  });
  loadScripts(env1.ctx, ['scanner-mlkit.js']);
  env1.video.readyState = 2;
  await env1.ctx.ScannerService.requestCamera(env1.video);

  assert.equal(env1.ctx.ScannerService.torchSupported, false);
  assert.equal(env1.torchBtn.classList.contains('hidden'), true);
  await env1.ctx.ScannerService.toggleTorch();
  assert.equal(env1.ctx.ScannerService.torchEnabled, false, 'No debe activar torch si no está soportado');
  env1.ctx.ScannerService.hardStop();

  // Evento ended del track con torch encendido -> debe resetear estado
  const trackWithTorch = createMockTrack({ torchSupported: true });
  const env2 = setupScannerBase({
    mediaDevices: { getUserMedia: async () => createMockStream(trackWithTorch) }
  });
  loadScripts(env2.ctx, ['scanner-mlkit.js']);
  env2.video.readyState = 2;
  await env2.ctx.ScannerService.requestCamera(env2.video);
  await env2.ctx.ScannerService.toggleTorch();
  assert.equal(env2.ctx.ScannerService.torchEnabled, true);

  trackWithTorch.emitEnded();
  assert.equal(env2.ctx.ScannerService.torchEnabled, false, 'Track ended debe restablecer torchEnabled');
  assert.equal(env2.torchBtn.classList.contains('hidden'), true);
});

await runTest(suiteB, 'S9: Puentes globales window.closeScanner (Escape/#close-scanner en app.js) y window.bridgeScanToSearch en ambos órdenes', async () => {
  // Orden 1: search-controller.js -> scanner-mlkit.js (no sobrescribe bridgeScanToSearch)
  const env1 = setupScannerBase();
  const closeBtn = env1.doc.registerElement(new MockElement('close-scanner', 'BUTTON'));
  env1.doc.body.appendChild(closeBtn);
  loadScripts(env1.ctx, ['search-controller.js', 'scanner-mlkit.js', 'app.js']);
  const bridgeFromSearch = env1.ctx.window.bridgeScanToSearch;
  assert.equal(typeof bridgeFromSearch, 'function');
  assert.equal(typeof env1.ctx.window.closeScanner, 'function');
  assert.ok(bridgeFromSearch.toString().includes('🎯 Producto'), 'scanner-mlkit.js no debe sobrescribir bridgeScanToSearch de search-controller.js');

  // Abrir modal y cerrar con tecla Escape vía app.js
  env1.video.readyState = 2;
  await env1.ctx.ScannerService.requestCamera(env1.video);
  env1.modal.classList.remove('hidden');
  env1.modal.classList.add('active');
  await env1.doc.dispatchEvent(new MockEvent('keydown', { key: 'Escape' }));
  assert.equal(env1.modal.classList.contains('hidden'), true, 'Escape debe cerrar #scanner-modal vía closeScanner');
  assert.equal(env1.ctx.ScannerService.persistentStream, null);

  // Orden 2: scanner-mlkit.js primero (crea fallback escribible) -> search-controller.js después (lo reemplaza limpiamente)
  const env2 = setupScannerBase();
  const searchInput = env2.doc.registerElement(new MockElement('global-search-input', 'INPUT'));
  env2.doc.body.appendChild(searchInput);
  loadScripts(env2.ctx, ['scanner-mlkit.js']);
  assert.equal(typeof env2.ctx.window.bridgeScanToSearch, 'function', 'Fallback bridgeScanToSearch debe existir sin search-controller.js');
  env2.ctx.window.bridgeScanToSearch('7505555');
  assert.equal(searchInput.value, '7505555');

  loadScripts(env2.ctx, ['search-controller.js']);
  assert.ok(env2.ctx.window.bridgeScanToSearch.toString().includes('🎯 Producto'), 'search-controller.js debe poder reemplazar el fallback');
});

await runTest(suiteB, 'S10: Enrutamiento determinista en openScanner: llega a búsqueda en inventory (sin duplicar) y NO filtra inventario en audit/refill', async () => {
  // 1) En pestaña inventory: código llega a #global-search-input una sola vez sin duplicar toasts
  const envInv = setupScannerBase({
    activeTab: 'inventory',
    onDetect: async () => [{ rawValue: '7507777' }]
  });
  const searchInput = envInv.doc.registerElement(new MockElement('global-search-input', 'INPUT'));
  envInv.doc.body.appendChild(searchInput);
  loadScripts(envInv.ctx, ['search-controller.js', 'scanner-mlkit.js']);

  let bridgeCalls = 0;
  const origBridge = envInv.ctx.window.bridgeScanToSearch;
  envInv.ctx.window.bridgeScanToSearch = (code) => {
    bridgeCalls++;
    return origBridge(code);
  };

  envInv.video.readyState = 2;
  await envInv.ctx.window.openScanner((code) => {
    envInv.ctx.window.bridgeScanToSearch(code);
  });
  await flushMicrotasks();
  assert.equal(searchInput.value, '7507777');
  assert.equal(bridgeCalls, 1, 'Si el callback ya invocó bridgeScanToSearch, openScanner no debe duplicarlo');
  assert.equal(envInv.toasts.length, 1, 'No debe duplicar toast de búsqueda');

  // 2) En pestaña audit: NO debe tocar #global-search-input ni llamar bridgeScanToSearch
  const envAud = setupScannerBase({
    activeTab: 'audit',
    onDetect: async () => [{ rawValue: '7508888' }]
  });
  const searchInputAud = envAud.doc.registerElement(new MockElement('global-search-input', 'INPUT'));
  envAud.doc.body.appendChild(searchInputAud);
  loadScripts(envAud.ctx, ['search-controller.js', 'scanner-mlkit.js']);

  let audBridgeCalls = 0;
  envAud.ctx.window.bridgeScanToSearch = () => { audBridgeCalls++; };
  const audCodes = [];
  envAud.video.readyState = 2;
  await envAud.ctx.window.openScanner((code) => audCodes.push(code));
  await flushMicrotasks();
  assert.deepEqual(audCodes, ['7508888']);
  assert.equal(audBridgeCalls, 0, 'En audit no debe invocar bridgeScanToSearch');
  assert.equal(searchInputAud.value, '', 'En audit no debe sobrescribir #global-search-input');
});

await runTest(suiteB, 'S11: hardStop() y closeScanner() liberan todas las pistas y toleran llamadas repetidas sin errores', async () => {
  const t1 = createMockTrack({ torchSupported: true });
  const t2 = createMockTrack();
  const env = setupScannerBase({
    mediaDevices: { getUserMedia: async () => createMockStream([t1, t2]) }
  });
  loadScripts(env.ctx, ['scanner-mlkit.js']);

  env.video.readyState = 2;
  await env.ctx.ScannerService.requestCamera(env.video);
  await env.ctx.ScannerService.toggleTorch();
  env.ctx.ScannerService.continuousMode = true;
  env.ctx.ScannerService.scan(() => {});

  assert.doesNotThrow(() => {
    env.ctx.window.closeScanner();
    env.ctx.window.closeScanner();
    env.ctx.ScannerService.hardStop();
  });

  assert.equal(t1.stopped, true);
  assert.equal(t2.stopped, true);
  assert.equal(env.ctx.ScannerService.persistentStream, null);
  assert.equal(env.ctx.ScannerService.activeVideoElement, null);
  assert.equal(env.ctx.ScannerService.isScanning, false);
  assert.equal(env.ctx.ScannerService.continuousMode, false);
  assert.equal(env.ctx.ScannerService.torchEnabled, false);
  assert.equal(env.video.srcObject, null);
  assert.equal(env.modal.classList.contains('hidden'), true);
});

await runTest(suiteB, 'S12: Modal móvil (#btn-toggle-torch, #close-scanner-top, contraste linterna, CSS dvh/z-index) contra archivos reales', async () => {
  const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(rootDir, 'styles.css'), 'utf8');
  const customStylesCss = fs.readFileSync(path.join(rootDir, 'custom-styles.css'), 'utf8');

  const extractDivBlock = (html, attrPattern, label) => {
    const startMatch = attrPattern.exec(html);
    assert.ok(startMatch, `index.html debe contener ${label}`);
    let depth = 0;
    const tagRegex = /<\/?div\b[^>]*>/gi;
    tagRegex.lastIndex = startMatch.index;
    let m;
    while ((m = tagRegex.exec(html)) !== null) {
      if (m[0].startsWith('</')) {
        depth -= 1;
        if (depth === 0) return html.slice(startMatch.index, tagRegex.lastIndex);
      } else if (!m[0].endsWith('/>')) {
        depth += 1;
      }
    }
    assert.fail(`No se pudo delimitar el bloque ${label} en index.html`);
  };

  // 1) Validar estructura real de index.html dentro de #scanner-modal
  const scannerModalHtml = extractDivBlock(indexHtml, /<div\b[^>]*\bid=["']scanner-modal["'][^>]*>/i, '#scanner-modal');
  const videoWrapperHtml = extractDivBlock(scannerModalHtml, /<div\b[^>]*\bclass=["'][^"']*\bscanner-video-wrapper\b[^"']*["'][^>]*>/i, '.scanner-video-wrapper');

  const modalTagMatch = /<div\b[^>]*\bid=["']scanner-modal["'][^>]*>/i.exec(scannerModalHtml);
  const modalClassMatch = /\bclass=["']([^"']*)["']/i.exec(modalTagMatch[0]);
  assert.ok(modalClassMatch && modalClassMatch[1].split(/\s+/).includes('hidden'), '#scanner-modal debe iniciar con clase hidden en index.html');

  const torchBtnMatch = /<button\b([^>]*\bid=["']btn-toggle-torch["'][^>]*)>([\s\S]*?)<\/button>/i.exec(videoWrapperHtml);
  assert.ok(torchBtnMatch, '#btn-toggle-torch debe existir dentro de #scanner-modal > .scanner-video-wrapper');
  const torchClassMatch = /\bclass=["']([^"']*)["']/i.exec(torchBtnMatch[1]);
  const torchClasses = torchClassMatch ? torchClassMatch[1].split(/\s+/).filter(Boolean) : [];
  assert.ok(torchClasses.includes('hidden'), '#btn-toggle-torch debe iniciar con clase hidden en index.html');
  assert.ok(/<span\b[^>]*>[\s\S]*?<\/span>/i.test(torchBtnMatch[2]), '#btn-toggle-torch debe contener un <span> para el ícono de linterna');

  assert.ok(/<button\b[^>]*\bid=["']close-scanner["'][^>]*>/i.test(scannerModalHtml), '#scanner-modal debe contener #close-scanner');
  assert.ok(/<button\b[^>]*\bid=["']close-scanner-top["'][^>]*>/i.test(scannerModalHtml), '#scanner-modal debe contener #close-scanner-top');

  // 2) Validar reglas reales en styles.css y custom-styles.css
  const parseTopLevelCssRules = (cssText) => {
    const clean = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = new Map();
    let i = 0;
    let depth = 0;
    let selectorStart = 0;
    let bodyStart = -1;
    let currentSelector = '';

    while (i < clean.length) {
      const ch = clean[i];
      if (ch === '"' || ch === "'") {
        const quote = ch;
        i += 1;
        while (i < clean.length && clean[i] !== quote) {
          if (clean[i] === '\\') i += 1;
          i += 1;
        }
        i += 1;
        continue;
      }
      if (ch === '{') {
        if (depth === 0) {
          currentSelector = clean.slice(selectorStart, i).trim();
          bodyStart = i + 1;
        }
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          const body = clean.slice(bodyStart, i);
          if (!currentSelector.startsWith('@')) {
            for (const sel of currentSelector.split(',')) {
              const s = sel.trim();
              if (!s) continue;
              rules.set(s, `${rules.get(s) || ''}\n${body}`);
            }
          }
          selectorStart = i + 1;
        }
      }
      i += 1;
    }
    return rules;
  };

  for (const [fileName, cssText] of [['styles.css', stylesCss], ['custom-styles.css', customStylesCss]]) {
    const rules = parseTopLevelCssRules(cssText);
    const modalCss = rules.get('.scanner-modal') || '';
    const wrapperCss = rules.get('.scanner-video-wrapper') || '';
    const overlayCss = rules.get('.scanner-overlay') || '';
    const torchCss = rules.get('.scanner-torch-btn') || '';
    const torchHiddenCss = rules.get('.scanner-torch-btn.hidden') || '';

    assert.match(modalCss, /height\s*:\s*100dvh\b/i, `${fileName}: .scanner-modal debe usar 100dvh`);
    assert.match(wrapperCss, /min-height\s*:\s*0(?:px)?\s*(?:!important)?\s*;/i, `${fileName}: .scanner-video-wrapper debe definir min-height: 0`);
    assert.match(overlayCss, /position\s*:\s*absolute\s*(?:!important)?\s*;/i, `${fileName}: .scanner-overlay debe tener position: absolute`);
    assert.match(overlayCss, /inset\s*:\s*0(?:px)?\s*(?:!important)?\s*;/i, `${fileName}: .scanner-overlay debe tener inset: 0`);
    assert.match(overlayCss, /pointer-events\s*:\s*none\s*(?:!important)?\s*;/i, `${fileName}: .scanner-overlay debe tener pointer-events: none`);
    assert.match(torchCss, /pointer-events\s*:\s*auto\s*(?:!important)?\s*;/i, `${fileName}: .scanner-torch-btn debe aceptar pointer-events: auto`);
    assert.match(torchHiddenCss, /display\s*:\s*none\s*!important/i, `${fileName}: .scanner-torch-btn.hidden debe ocultar el botón`);

    const overlayZMatch = /z-index\s*:\s*(-?\d+)\s*(?:!important)?\s*;/i.exec(overlayCss);
    const torchZMatch = /z-index\s*:\s*(-?\d+)\s*(?:!important)?\s*;/i.exec(torchCss);
    assert.ok(overlayZMatch, `${fileName}: .scanner-overlay debe declarar z-index numérico`);
    assert.ok(torchZMatch, `${fileName}: .scanner-torch-btn debe declarar z-index numérico`);
    assert.ok(
      Number(torchZMatch[1]) > Number(overlayZMatch[1]),
      `${fileName}: .scanner-torch-btn z-index (${torchZMatch[1]}) debe ser mayor que .scanner-overlay (${overlayZMatch[1]})`
    );
  }

  // 3) Flujo real de scanner-mlkit.js + app.js con DOM fiel a index.html
  const tracks = [];
  const env = setupScannerBase({
    mediaDevices: {
      getUserMedia: async () => {
        const track = createMockTrack({ torchSupported: true });
        tracks.push(track);
        return createMockStream(track);
      }
    }
  });
  env.modal.className = modalClassMatch[1];
  env.torchBtn.className = torchClassMatch[1];
  const closeBtn = env.doc.registerElement(new MockElement('close-scanner', 'BUTTON'));
  const closeTopBtn = env.doc.registerElement(new MockElement('close-scanner-top', 'BUTTON'));
  env.modal.appendChild(closeBtn);
  env.modal.appendChild(closeTopBtn);

  loadScripts(env.ctx, ['search-controller.js', 'scanner-mlkit.js', 'app.js']);

  // Sesión 1: openScanner muestra #btn-toggle-torch, alterna torchEnabled con contraste y #close-scanner-top cierra todo
  env.video.readyState = 2;
  await env.ctx.window.openScanner(() => {});
  assert.equal(env.modal.classList.contains('hidden'), false, 'openScanner debe mostrar #scanner-modal');
  assert.equal(env.ctx.ScannerService.torchSupported, true);
  assert.equal(env.torchBtn.classList.contains('hidden'), false, '#btn-toggle-torch debe mostrarse cuando torchSupported es true');
  assert.equal(env.torchBtn.style.color, '#ffffff');
  assert.equal(env.torchIcon.textContent, 'flashlight_on');

  await env.torchBtn.click();
  assert.equal(env.ctx.ScannerService.torchEnabled, true, 'Primer clic debe encender torchEnabled');
  assert.equal(env.torchIcon.textContent, 'flashlight_off');
  assert.equal(env.torchBtn.style.background, '#fbbf24');
  assert.equal(env.torchBtn.style.color, '#0f172a', 'Con torchEnabled=true sobre #fbbf24 el ícono debe tener contraste oscuro #0f172a');
  assert.equal(env.torchBtn.getAttribute('aria-pressed'), 'true');

  await env.torchBtn.click();
  assert.equal(env.ctx.ScannerService.torchEnabled, false, 'Segundo clic debe apagar torchEnabled');
  assert.equal(env.torchIcon.textContent, 'flashlight_on');
  assert.equal(env.torchBtn.style.background, 'rgba(0,0,0,0.5)');
  assert.equal(env.torchBtn.style.color, '#ffffff');
  assert.equal(env.torchBtn.getAttribute('aria-pressed'), 'false');

  await env.torchBtn.click();
  assert.equal(env.ctx.ScannerService.torchEnabled, true);

  await closeTopBtn.click();
  assert.equal(env.modal.classList.contains('hidden'), true, 'Clic en #close-scanner-top debe ocultar #scanner-modal');
  assert.equal(env.modal.classList.contains('active'), false);
  assert.equal(tracks[0].stopped, true, 'Clic en #close-scanner-top debe detener la cámara');
  assert.equal(env.ctx.ScannerService.persistentStream, null);
  assert.equal(env.ctx.ScannerService.torchEnabled, false);
  assert.equal(env.ctx.ScannerService.torchSupported, false);
  assert.equal(env.torchBtn.classList.contains('hidden'), true, 'hardStop() debe volver a ocultar #btn-toggle-torch');
  assert.equal(env.torchBtn.style.color, '#ffffff');
  assert.equal(env.torchIcon.textContent, 'flashlight_on');

  // Sesión 2: clic en #close-scanner cierra #scanner-modal y detiene ScannerService
  env.video.readyState = 2;
  await env.ctx.window.openScanner(() => {});
  assert.equal(env.torchBtn.classList.contains('hidden'), false);
  await closeBtn.click();
  assert.equal(env.modal.classList.contains('hidden'), true, 'Clic en #close-scanner debe ocultar #scanner-modal');
  assert.equal(tracks[1].stopped, true);
  assert.equal(env.ctx.ScannerService.persistentStream, null);
  assert.equal(env.torchBtn.classList.contains('hidden'), true);

  // Sesión 3: tecla Escape cierra #scanner-modal y detiene ScannerService
  env.video.readyState = 2;
  await env.ctx.window.openScanner(() => {});
  await env.doc.dispatchEvent(new MockEvent('keydown', { key: 'Escape' }));
  assert.equal(env.modal.classList.contains('hidden'), true, 'Tecla Escape debe ocultar #scanner-modal');
  assert.equal(tracks[2].stopped, true);
  assert.equal(env.ctx.ScannerService.persistentStream, null);
  assert.equal(env.torchBtn.classList.contains('hidden'), true);

  // Sesión 4: hardStop() directo con torch encendido vuelve a ocultar #btn-toggle-torch
  env.video.readyState = 2;
  await env.ctx.window.openScanner(() => {});
  await env.torchBtn.click();
  assert.equal(env.torchBtn.classList.contains('hidden'), false);
  env.ctx.ScannerService.hardStop();
  assert.equal(env.torchBtn.classList.contains('hidden'), true, 'hardStop() directo debe ocultar #btn-toggle-torch');
  assert.equal(tracks[3].stopped, true);

  // 4) Ruta fallback de app.js (sin window.closeScanner) también responde a #close-scanner-top
  const fallbackCtx = createBaseContext({ quiet: true });
  const fbModal = fallbackCtx.doc.registerElement(new MockElement('scanner-modal', 'DIV'));
  fbModal.classList.add('active');
  const fbCloseBtn = fallbackCtx.doc.registerElement(new MockElement('close-scanner', 'BUTTON'));
  const fbCloseTopBtn = fallbackCtx.doc.registerElement(new MockElement('close-scanner-top', 'BUTTON'));
  fallbackCtx.doc.body.appendChild(fbModal);
  fbModal.appendChild(fbCloseBtn);
  fbModal.appendChild(fbCloseTopBtn);
  let fbHardStops = 0;
  fallbackCtx.ctx.window.ScannerService = { hardStop() { fbHardStops++; } };
  loadScripts(fallbackCtx.ctx, ['app.js']);
  await fbCloseTopBtn.click();
  assert.equal(fbHardStops, 1, 'Fallback de app.js debe invocar ScannerService.hardStop() desde #close-scanner-top');
  assert.equal(fbModal.classList.contains('hidden'), true);
  assert.equal(fbModal.classList.contains('active'), false);
});

// =============================================================================
// ÁREA C: AUDITORÍA RÁPIDA Y NORMALIZACIÓN (U1–U9)
// =============================================================================
const suiteC = startSuite('Área C: Auditoría Rápida, Normalización y Notificaciones (U1–U9)');

function setupAuditContext(options = {}) {
  const fakeTimers = options.fakeTimers || createFakeTimers();
  const rtdb = options.rtdb || createRtdbMock({
    productos: { DET301: {} },
    auditorias: { DET301: {} }
  });
  const env = createBaseContext({
    quiet: true,
    fakeTimers,
    firebase: rtdb.firebase,
    activeTab: 'audit',
    useRealToast: Boolean(options.useRealToast)
  });

  // Elementos básicos del módulo de auditoría (IDs reales de index.html / audit.js)
  const ids = [
    ['audit-warehouse', 'SELECT'],
    ['audit-warehouse-manual', 'INPUT'],
    ['current-warehouse-display', 'SPAN'],
    ['audit-barcode', 'INPUT'],
    ['audit-boxes', 'INPUT'],
    ['audit-loose-pieces', 'INPUT'],
    ['audit-live-total', 'DIV'],
    ['audit-stock-info', 'DIV'],
    ['audit-lote-selector-container', 'DIV'],
    ['audit-form', 'FORM'],
    ['audit-normal-form', 'FORM'],
    ['audit-quick-scan-container', 'DIV'],
    ['quick-audit-list', 'DIV'],
    ['audit-differences-panel', 'DIV'],
    ['save-warehouse-btn', 'BUTTON'],
    ['btn-quick-audit-mode', 'BUTTON'],
    ['btn-save-quick-audit', 'BUTTON'],
    ['btn-cancel-quick-audit', 'BUTTON'],
    ['finish-audit-btn', 'BUTTON'],
    ['btn-audit-search', 'BUTTON'],
    ['scanner-modal', 'DIV'],
    ['scanner-video', 'VIDEO']
  ];
  const els = {};
  if (!options.partialDom) {
    for (const [id, tag] of ids) {
      const el = env.doc.registerElement(new MockElement(id, tag));
      env.doc.body.appendChild(el);
      els[id] = el;
    }
    els['scanner-modal'].classList.add('hidden');
  } else {
    // DOM parcial: solo algunos elementos
    els['scanner-modal'] = env.doc.registerElement(new MockElement('scanner-modal', 'DIV'));
    env.doc.body.appendChild(els['scanner-modal']);
  }

  return { ...env, rtdb, els, fakeTimers };
}

await runTest(suiteC, 'U1: endQuickAudit() detiene cámara sin window.scannerActive usando closeScanner y fallback ScannerService.hardStop()', async () => {
  const env = setupAuditContext();
  loadScripts(env.ctx, ['date-utils.js', 'inventory-core.js', 'audit.js']);

  // Caso A: solo ScannerService (sin closeScanner y sin window.scannerActive)
  let hardStopCalls = 0;
  env.ctx.window.ScannerService = {
    isScanning: true,
    continuousMode: true,
    persistentStream: { active: true },
    hardStop() {
      hardStopCalls++;
      this.isScanning = false;
      this.persistentStream = null;
      this.continuousMode = false;
    }
  };
  env.els['scanner-modal'].classList.remove('hidden');
  env.els['scanner-modal'].classList.add('active');

  env.ctx.window.endQuickAudit();
  assert.equal(hardStopCalls, 1, 'Debe invocar ScannerService.hardStop() aun sin window.scannerActive');
  assert.equal(env.ctx.window.ScannerService.isScanning, false);
  assert.equal(env.ctx.window.ScannerService.continuousMode, false);
  assert.equal(env.els['scanner-modal'].classList.contains('hidden'), true);

  // Caso B: con window.closeScanner presente
  let closeCalls = 0;
  env.ctx.window.ScannerService.isScanning = true;
  env.ctx.window.closeScanner = () => {
    closeCalls++;
    env.ctx.window.ScannerService.hardStop();
  };
  env.ctx.window.endQuickAudit();
  assert.equal(closeCalls, 1, 'Debe usar window.closeScanner cuando existe');
  assert.equal(env.ctx.window.ScannerService.isScanning, false);
});

await runTest(suiteC, 'U2: Finalización normal (saveQuickAudit) y cancelación apagan cámara y desacoplan guardias', async () => {
  const env = setupAuditContext();
  const track = createMockTrack();
  env.nav.mediaDevices = { getUserMedia: async () => createMockStream(track) };
  env.ctx.window.BarcodeDetector = class { async detect() { return []; } };
  env.els['scanner-video'].readyState = 2;

  loadScripts(env.ctx, ['date-utils.js', 'inventory-core.js', 'scanner-mlkit.js', 'audit.js']);

  // Preparar bodega válida y producto en mock
  env.els['audit-warehouse'].value = 'Botana 1';
  env.ctx.window.saveBodega();
  env.ctx.window.buscarProductoPorCodigo = async () => ({
    _exists: true,
    codigoBarras: '75060010',
    nombre: 'Doritos Nacho',
    marca: 'Sabritas',
    lotes: [{ loteId: 'l_b1', bodega: 'Botana 1', stock: 4, fechaCaducidad: '2027-05-01' }]
  });
  env.ctx.window.reubicarStockAuditoria = async ({ cajasContadas }) => ({
    committed: true,
    metadata: {
      destLoteId: 'l_b1',
      stockDestinoPrevio: 4,
      cajasReubicadas: 0,
      excedenteNuevo: Math.max(0, cajasContadas - 4),
      bodegasAfectadas: []
    }
  });

  // 1) Iniciar Auditoría Rápida y cancelar
  env.ctx.window.startQuickAudit();
  await flushMicrotasks();
  assert.equal(env.ctx.window.isQuickAuditActive, true);
  assert.equal(env.ctx.ScannerService.persistentStream !== null, true);

  env.ctx.window.endQuickAudit();
  assert.equal(env.ctx.window.isQuickAuditActive, false);
  assert.equal(track.stopped, true, 'Cancelar Auditoría Rápida debe detener la cámara');
  assert.equal(env.ctx.ScannerService.persistentStream, null);

  // 2) Iniciar nuevamente, escanear 1 producto y guardar (finalización normal)
  const track2 = createMockTrack();
  env.nav.mediaDevices = { getUserMedia: async () => createMockStream(track2) };
  env.ctx.window.startQuickAudit();
  await flushMicrotasks();

  await env.ctx.window.handleQuickAuditScan('75060010');
  await env.ctx.window.saveQuickAudit();

  assert.equal(env.ctx.window.isQuickAuditActive, false);
  assert.equal(track2.stopped, true, 'saveQuickAudit debe apagar la cámara al terminar');
  assert.equal(env.rtdb.pushLog.length, 1);
  assert.equal(env.rtdb.pushLog[0].value.codigo, '75060010', 'Payload RTDB debe conservar campo `codigo`');
  assert.equal(env.rtdb.pushLog[0].value.productoCodigo, undefined, 'No debe renombrar `codigo` a `productoCodigo`');
});

await runTest(suiteC, 'U3: Cambio de pantalla (hashchange y click en [data-tab]) detiene cámara en Auditoría Rápida', async () => {
  const env = setupAuditContext();
  let hardStopCalls = 0;
  env.ctx.window.ScannerService = {
    isScanning: true,
    continuousMode: true,
    hardStop() { hardStopCalls++; this.isScanning = false; this.continuousMode = false; }
  };
  env.ctx.window.openScanner = async () => {};

  loadScripts(env.ctx, ['date-utils.js', 'inventory-core.js', 'audit.js']);
  env.els['audit-warehouse'].value = 'Galleta 1';
  env.ctx.window.saveBodega();

  // 1) hashchange a #inventory
  env.ctx.window.startQuickAudit();
  await flushMicrotasks();
  assert.equal(env.ctx.window.isQuickAuditActive, true);
  env.loc.hash = '#inventory';
  await env.ctx.dispatchEvent(new MockEvent('hashchange'));
  assert.equal(env.ctx.window.isQuickAuditActive, false);
  assert.equal(hardStopCalls, 1);

  // 2) Click en [data-tab="audit"] NO debe apagar; click en [data-tab="refill"] SÍ debe apagar
  env.ctx.window.ScannerService.isScanning = true;
  env.ctx.window.startQuickAudit();
  await flushMicrotasks();
  const tabAuditBtn = new MockElement('', 'BUTTON');
  tabAuditBtn.setAttribute('data-tab', 'audit');
  await env.doc.dispatchEvent(new MockEvent('click', { target: tabAuditBtn }));
  assert.equal(env.ctx.window.isQuickAuditActive, true, 'Click en la misma pestaña audit no debe cancelar');

  const tabRefillBtn = new MockElement('', 'BUTTON');
  tabRefillBtn.setAttribute('data-tab', 'refill');
  await env.doc.dispatchEvent(new MockEvent('click', { target: tabRefillBtn }));
  assert.equal(env.ctx.window.isQuickAuditActive, false);
  assert.equal(hardStopCalls, 2);
});

await runTest(suiteC, 'U4: Salida inesperada (visibilitychange hidden y pagehide) detiene cámara en Auditoría Rápida', async () => {
  const env = setupAuditContext();
  let hardStopCalls = 0;
  env.ctx.window.ScannerService = {
    isScanning: true,
    continuousMode: true,
    hardStop() { hardStopCalls++; this.isScanning = false; }
  };
  env.ctx.window.openScanner = async () => {};

  loadScripts(env.ctx, ['date-utils.js', 'inventory-core.js', 'audit.js']);
  env.els['audit-warehouse'].value = 'Galleta 2';
  env.ctx.window.saveBodega();

  // 1) visibilitychange -> hidden
  env.ctx.window.startQuickAudit();
  await flushMicrotasks();
  env.doc.hidden = true;
  env.doc.visibilityState = 'hidden';
  await env.doc.dispatchEvent(new MockEvent('visibilitychange'));
  assert.equal(env.ctx.window.isQuickAuditActive, false);
  assert.equal(hardStopCalls, 1);

  // 2) pagehide
  env.doc.hidden = false;
  env.doc.visibilityState = 'visible';
  env.ctx.window.ScannerService.isScanning = true;
  env.ctx.window.startQuickAudit();
  await flushMicrotasks();
  await env.ctx.dispatchEvent(new MockEvent('pagehide'));
  assert.equal(env.ctx.window.isQuickAuditActive, false);
  assert.equal(hardStopCalls, 2);
});

await runTest(suiteC, 'U5: Reentrada a Auditoría Rápida no duplica listeners y descarta callbacks/openScanner tardíos', async () => {
  const env = setupAuditContext();
  let hardStopCalls = 0;
  const openCallbacks = [];
  const openResolvers = [];

  env.ctx.window.ScannerService = {
    isScanning: false,
    continuousMode: false,
    hardStop() { hardStopCalls++; this.isScanning = false; }
  };
  env.ctx.window.openScanner = (opts) => {
    env.ctx.window.ScannerService.isScanning = true;
    openCallbacks.push(opts.onScan);
    return new Promise((resolve) => { openResolvers.push(resolve); });
  };

  loadScripts(env.ctx, ['date-utils.js', 'inventory-core.js', 'audit.js']);
  env.ctx.window.buscarProductoPorCodigo = async (code) => ({
    _exists: true,
    codigoBarras: code,
    nombre: `Prod ${code}`,
    marca: 'Sabritas',
    lotes: [{ loteId: 'l1', bodega: 'Botana 1', stock: 2 }]
  });
  env.els['audit-warehouse'].value = 'Botana 1';
  env.ctx.window.saveBodega();

  const visBefore = env.doc.listenerCount('visibilitychange');
  env.ctx.window.startQuickAudit();
  const visDuring1 = env.doc.listenerCount('visibilitychange');
  assert.equal(visDuring1, visBefore + 1);

  // Reentrar sin cerrar manualmente -> cierra sesión 1 y abre sesión 2 sin duplicar listeners
  env.ctx.window.startQuickAudit();
  assert.equal(env.doc.listenerCount('visibilitychange'), visBefore + 1, 'No debe duplicar guardias en reentrada');

  // Callback onScan de la sesión 1 obsoleta NO debe agregar ítems a sesión 2
  await openCallbacks[0]('75000010');
  assert.ok(!env.els['quick-audit-list'].innerHTML.includes('75000010'), 'Callback obsoleto no debe agregar ítems');

  // Callback onScan de la sesión 2 vigente SÍ agrega
  await openCallbacks[1]('75000020');
  assert.ok(env.els['quick-audit-list'].innerHTML.includes('75000020'), 'Callback vigente sí debe agregar ítems');

  // Cerrar sesión 2 y resolver openScanner tarde -> debe apagar cámara
  env.ctx.window.endQuickAudit();
  const stopsBeforeLateResolve = hardStopCalls;
  env.ctx.window.ScannerService.isScanning = true;
  openResolvers[1]();
  await flushMicrotasks();
  assert.ok(hardStopCalls > stopsBeforeLateResolve, 'Resolución tardía de openScanner tras cancelar debe apagar cámara');
});

await runTest(suiteC, 'U6: initAuditBindings tolera DOM parcial y registra cleanupAudit; cleanupAudit cierra Auditoría Rápida activa', async () => {
  const env = setupAuditContext({ partialDom: true });
  let hardStopCalls = 0;
  env.ctx.window.ScannerService = {
    isScanning: true,
    hardStop() { hardStopCalls++; this.isScanning = false; }
  };
  env.ctx.window.openScanner = async () => {};

  assert.doesNotThrow(() => {
    loadScripts(env.ctx, ['date-utils.js', 'inventory-core.js', 'audit.js']);
  });
  assert.equal(typeof env.ctx.window.cleanupAudit, 'function', 'cleanupAudit debe registrarse aun con DOM parcial');

  env.ctx.window.currentAuditWarehouse = 'Botana 1';
  env.ctx.window.startQuickAudit();
  assert.equal(env.ctx.window.isQuickAuditActive, true);

  env.ctx.window.cleanupAudit();
  assert.equal(env.ctx.window.isQuickAuditActive, false);
  assert.equal(hardStopCalls, 1, 'cleanupAudit debe detener cámara si Auditoría Rápida estaba activa');
});

await runTest(suiteC, 'U7: normalizeAuditWarehouse y saveBodega rechazan vacíos/__manual__/__custom__ (sin convertir a General) y normalizan válidas', async () => {
  const env = setupAuditContext();
  loadScripts(env.ctx, ['date-utils.js', 'inventory-core.js', 'audit.js']);

  // Helper directo
  assert.equal(env.ctx.window.normalizeAuditWarehouse(''), '');
  assert.equal(env.ctx.window.normalizeAuditWarehouse('   '), '');
  assert.equal(env.ctx.window.normalizeAuditWarehouse('__manual__'), '');
  assert.equal(env.ctx.window.normalizeAuditWarehouse('__custom__'), '');
  assert.equal(env.ctx.window.normalizeAuditWarehouse(null), '');
  assert.equal(env.ctx.window.normalizeAuditWarehouse('recepcion'), '📥 Recepción');
  assert.equal(env.ctx.window.normalizeAuditWarehouse('botana 1'), 'Botana 1');

  // saveBodega con vacío y __manual__ vacío -> rechaza sin guardar General ni escribir localStorage
  env.els['audit-warehouse'].value = '';
  env.ctx.window.saveBodega();
  assert.equal(env.ctx.window.currentAuditWarehouse, null, 'Bodega vacía no debe guardarse como General');
  assert.equal(env.storage.getItem('aguila_audit_warehouse'), null);

  env.els['audit-warehouse'].value = '__manual__';
  env.els['audit-warehouse-manual'].value = '   ';
  env.ctx.window.saveBodega();
  assert.equal(env.ctx.window.currentAuditWarehouse, null);
  assert.equal(env.storage.getItem('aguila_audit_warehouse'), null);

  // saveBodega manual válida "recepcion" -> normalizada a "📥 Recepción"
  env.els['audit-warehouse'].value = '__manual__';
  env.els['audit-warehouse-manual'].value = 'recepcion';
  env.ctx.window.saveBodega();
  assert.equal(env.ctx.window.currentAuditWarehouse, '📥 Recepción');
  assert.equal(env.storage.getItem('aguila_audit_warehouse'), '📥 Recepción');
});

await runTest(suiteC, 'U8: Emparejamiento normalizado de bodegas en buscarProductoAudit y registrarConteo conserva payload `codigo`', async () => {
  const env = setupAuditContext();
  loadScripts(env.ctx, ['date-utils.js', 'inventory-core.js', 'audit.js']);

  // Guardar bodega "recepcion" -> normalizada "📥 Recepción"
  env.els['audit-warehouse'].value = '__manual__';
  env.els['audit-warehouse-manual'].value = 'recepcion';
  env.ctx.window.saveBodega();

  // Producto con lote guardado como "recepcion" y un lote null para probar tolerancia
  env.ctx.window.buscarProductoPorCodigo = async () => ({
    _exists: true,
    codigoBarras: '75081001',
    nombre: 'Paleta Mix',
    marca: "Sonric's",
    piezasPorCaja: 24,
    lotes: [
      null,
      { loteId: 'lote_rec_1', bodega: 'recepcion', stock: 5, fechaCaducidad: '2027-08-01' },
      { loteId: 'lote_bot_1', bodega: 'botana 1', stock: 3, fechaCaducidad: '2027-09-01' }
    ]
  });

  env.els['audit-barcode'].value = '75081001';
  await env.ctx.window.buscarProductoAudit();

  assert.ok(env.els['audit-stock-info'].innerHTML.includes('5'), 'Debe encontrar el stock de 5 cajas de lote "recepcion" bajo "📥 Recepción"');
  assert.ok(env.ctx.window.currentAuditProduct, 'currentAuditProduct debe quedar poblado');

  // Registrar conteo y verificar consistencia de bodega y esquema RTDB (`codigo`, no `productoCodigo`)
  let reubicarArgs = null;
  env.ctx.window.reubicarStockAuditoria = async (args) => {
    reubicarArgs = args;
    return {
      committed: true,
      metadata: {
        destLoteId: 'lote_rec_1',
        stockDestinoPrevio: 5,
        cajasReubicadas: 0,
        excedenteNuevo: 1,
        bodegasAfectadas: []
      }
    };
  };

  env.els['audit-boxes'].value = '6';
  env.els['audit-loose-pieces'].value = '';
  await env.ctx.window.registrarConteo(new MockEvent('submit'));

  assert.equal(reubicarArgs.bodegaDestino, '📥 Recepción');
  assert.equal(env.rtdb.pushLog.length, 1);
  const payload = env.rtdb.pushLog[0].value;
  assert.equal(payload.codigo, '75081001', 'Payload debe conservar campo `codigo`');
  assert.equal(payload.productoCodigo, undefined, 'No debe añadir/renombrar a `productoCodigo`');
  assert.equal(payload.bodega, '📥 Recepción');
  assert.equal(payload.contado, 6);
  assert.equal(payload.esperado, 5);
});

await runTest(suiteC, 'U9: Notificación de registrarConteo muestra Sonric\'s sin &#39; sobre ui.js textContent y conserva protección XSS en innerHTML', async () => {
  const env = setupAuditContext({ useRealToast: true });
  loadScripts(env.ctx, ['date-utils.js', 'ui.js', 'inventory-core.js', 'audit.js']);

  env.els['audit-warehouse'].value = 'Dulces 1';
  env.ctx.window.saveBodega();

  const xssName = "Paleta Sonric's <img src=x onerror=alert(1)>";
  env.ctx.window.buscarProductoPorCodigo = async () => ({
    _exists: true,
    codigoBarras: '75091001',
    nombre: xssName,
    marca: "Sonric's",
    piezasPorCaja: 24,
    lotes: [{ loteId: 'l_d1', bodega: 'Dulces 1', stock: 2.5, fechaCaducidad: '2027-10-01' }]
  });
  env.ctx.window.reubicarStockAuditoria = async () => ({
    committed: true,
    metadata: {
      destLoteId: 'l_d1',
      stockDestinoPrevio: 2.5,
      cajasReubicadas: 0,
      excedenteNuevo: 0.5,
      bodegasAfectadas: []
    }
  });

  env.els['audit-barcode'].value = '75091001';
  await env.ctx.window.buscarProductoAudit();

  // Registrar conteo y verificar el nodo real de toast creado por ui.js (usa textContent)
  env.els['audit-boxes'].value = '3';
  await env.ctx.window.registrarConteo(new MockEvent('submit'));

  const toastContainer = env.doc.getElementById('app-toast-container');
  assert.ok(toastContainer && toastContainer.children.length > 0, 'ui.js debe crear nodo de toast');
  const lastToast = toastContainer.children[toastContainer.children.length - 1];
  assert.ok(lastToast.textContent.includes("Sonric's"), `Toast debe mostrar Sonric's literal: ${lastToast.textContent}`);
  assert.ok(!lastToast.textContent.includes('&#39;'), `Toast NO debe mostrar entidad &#39;: ${lastToast.textContent}`);
  assert.equal(lastToast.innerHTML, '', 'ui.js showToast debe escribir en textContent y no en innerHTML');

  // En innerHTML (audit-stock-info sin lote previo), la etiqueta <img debe quedar escapada (&lt;img)
  const origLookup = env.ctx.window.buscarProductoPorCodigo;
  env.ctx.window.buscarProductoPorCodigo = async () => ({
    _exists: true,
    codigoBarras: '75091002',
    nombre: xssName,
    marca: "Sonric's",
    piezasPorCaja: 24,
    lotes: []
  });
  env.els['audit-barcode'].value = '75091002';
  await env.ctx.window.buscarProductoAudit();
  assert.ok(env.els['audit-stock-info'].innerHTML.includes('&lt;img'), 'audit-stock-info innerHTML debe mantener escape XSS');
  assert.ok(!env.els['audit-stock-info'].innerHTML.includes('<img src=x'), 'No debe inyectar HTML crudo en audit-stock-info innerHTML');
  env.ctx.window.buscarProductoPorCodigo = origLookup;

  // Verificar también renderQuickAuditList: formatea stockSistema con formatCajas numérico y escapa XSS
  env.ctx.window.openScanner = async () => {};
  env.ctx.window.startQuickAudit();
  await env.ctx.window.handleQuickAuditScan('75091001');
  const quickHtml = env.els['quick-audit-list'].innerHTML;
  assert.ok(quickHtml.includes('&lt;img'), 'renderQuickAuditList debe mantener escape XSS');
  assert.ok(!quickHtml.includes('<img src=x'), 'renderQuickAuditList no debe inyectar HTML crudo');
  assert.ok(quickHtml.includes('2.5'), 'renderQuickAuditList debe mostrar stockSistema formateado (2.5)');
  env.ctx.window.endQuickAudit();
});

// =============================================================================
// RESUMEN FINAL
// =============================================================================
console.log('\n================================================================================');
console.log('📊 RESUMEN QA BLOQUE 3 (REFILLS, ESCÁNER Y AUDITORÍA)');
console.log('================================================================================');
for (const s of testResults.suites) {
  const passCount = s.tests.filter((t) => t.status === 'PASS').length;
  console.log(`  • ${s.name}: ${passCount}/${s.tests.length} PASS`);
}
console.log(`\nTotal: ${testResults.passed}/${testResults.total} PASS, ${testResults.failed} FAIL`);

if (testResults.failed > 0) {
  process.exit(1);
}
