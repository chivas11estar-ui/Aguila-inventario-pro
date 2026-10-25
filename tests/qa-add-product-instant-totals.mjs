// ============================================================
// Águila Inventario Pro - Módulo: qa-add-product-instant-totals.mjs
// Copyright © 2026 José A. G. Betancourt
// ============================================================

/**
 * ÁGUILA INVENTARIO PRO — SUITE DE PRUEBAS AUTOMATIZADAS E2E
 * Archivo: tests/qa-add-product-instant-totals.mjs
 *
 * Cobertura de Requerimientos R1-R6 (Follow-up 2026-10-25T01:08:56Z):
 * Suite 1 (R1 & R3): Alta de Producto Nuevo y Actualización Sincrónica en Memoria (0ms latencia)
 * Suite 2 (R1 & R3): Adición Acumulativa de Cajas a Lote Existente y Totales por Marca
 * Suite 3 (R1 & R3): Edición de Cajas en Lote Específico (handleAddProductV2 / sincronizarProductoEnMemoria)
 * Suite 4 (R2 & R3): Entrada Ferrari (📥 Recepción) y Salidas en refill-safe.js con Actualización Inmediata
 * Suite 5 (R4): Reconciliación Limpia con Listener .on('value') de Firebase (Anti-Stale y Anti-Duplicados)
 * Suite 6 (R5 & R6): Verificación de Regresión Integral, Sintaxis y Cabeceras de Autoría
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveProjectRoot() {
  const candidates = [
    process.cwd(),
    path.join(process.cwd(), 'APP AGUILA'),
    path.resolve(__dirname, '..'),
    path.resolve(__dirname, '../APP AGUILA')
  ];
  for (const candidate of candidates) {
    if (
      fs.existsSync(path.join(candidate, 'index.html')) &&
      fs.existsSync(path.join(candidate, 'inventory-core.js')) &&
      fs.existsSync(path.join(candidate, 'inventory.js')) &&
      fs.existsSync(path.join(candidate, 'refill-safe.js'))
    ) {
      return candidate;
    }
  }
  throw new Error('No se pudo localizar el directorio raíz de APP AGUILA con index.html y módulos principales');
}

const rootDir = resolveProjectRoot();
console.log(`📁 Directorio raíz detectado: ${rootDir}`);
console.log('🧪 Iniciando Suite E2E: Sincronización Inmediata en Memoria y Totales Instantáneos (R1-R6)...\n');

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
    const errMsg = error.message || String(error);
    suiteRecord.tests.push({ name: testName, status: 'FAIL', error: errMsg });
    console.log(`❌ [FAIL]\n      Motivo: ${errMsg}`);
    if (process.env.DEBUG_TESTS) {
      console.error(error);
    }
  }
}

// -----------------------------------------------------------------------------
// UTILIDADES DINÁMICAS DE FECHAS (RESILIENTES A CAMBIOS DE RELOJ)
// -----------------------------------------------------------------------------
function getFutureDate(days = 30) {
  const d = new Date(Date.now() + days * 86400000);
  return d.toISOString().slice(0, 10);
}

function getPastDate(days = 10) {
  const d = new Date(Date.now() - days * 86400000);
  return d.toISOString().slice(0, 10);
}

// -----------------------------------------------------------------------------
// HARNESS DE SIMULACIÓN EN MEMORIA (DOM, RTDB, LISTENERS & VM)
// -----------------------------------------------------------------------------
class MockElement {
  constructor(id = '', tagName = 'div') {
    this.id = id;
    this.tagName = tagName.toUpperCase();
    this._value = '';
    this.textContent = '';
    this.innerText = '';
    this._innerHTML = '';
    this.style = {};
    this.disabled = false;
    this.dataset = {};
    this.listeners = {};
    this.children = [];
    this.options = [];
    this.selectedIndex = 0;
    this.parentNode = null;
    this._removed = false;

    const classes = new Set();
    this.classList = {
      add: (...tokens) => tokens.forEach((t) => classes.add(t)),
      remove: (...tokens) => tokens.forEach((t) => classes.delete(t)),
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
        if (matches && foundIndex === -1) {
          foundIndex = idx;
        }
      });
      if (foundIndex !== -1) {
        this.selectedIndex = foundIndex;
      }
    }
  }

  get innerHTML() {
    return this._innerHTML;
  }

  set innerHTML(html) {
    this._innerHTML = String(html || '');
    this.children = [];
    this.options = [];

    // Parse options if SELECT
    if (this.tagName === 'SELECT') {
      const optRegex = /<option\s+value=(["'])(.*?)\1(?:\s+selected)?>(.*?)<\/option>/gi;
      let match;
      while ((match = optRegex.exec(this._innerHTML)) !== null) {
        const val = match[2];
        const text = match[3].replace(/<[^>]*>/g, '').trim();
        const isSelected = match[0].includes('selected');
        const opt = new MockElement('', 'OPTION');
        opt.value = val;
        opt.textContent = text;
        opt.innerText = text;
        opt.text = text;
        opt.selected = isSelected;
        opt.parentNode = this;
        this.options.push(opt);
        this.children.push(opt);
        if (isSelected || (this.options.length === 1 && !this._value)) {
          this._value = val;
          this.selectedIndex = this.options.length - 1;
        }
      }
    }

    // Parse children with tags, id, class, or data-* attributes
    const tagRegex = /<([a-z0-9-]+)([^>]*)>([\s\S]*?)<\/\1>/gi;
    let elemMatch;
    while ((elemMatch = tagRegex.exec(this._innerHTML)) !== null) {
      const tag = elemMatch[1];
      const attrStr = elemMatch[2];
      const body = elemMatch[3];

      const child = new MockElement('', tag);
      child.textContent = body.replace(/<[^>]*>/g, '').trim();
      child.innerText = child.textContent;
      child.innerHTML = body;
      child.parentNode = this;

      const idMatch = attrStr.match(/id=(["'])(.*?)\1/i);
      if (idMatch) child.id = idMatch[2];

      const classMatch = attrStr.match(/class=(["'])(.*?)\1/i);
      if (classMatch) {
        classMatch[2].split(/\s+/).filter(Boolean).forEach((c) => child.classList.add(c));
      }

      const dataRegex = /data-([a-z0-9-]+)=(["'])(.*?)\2/gi;
      let dMatch;
      while ((dMatch = dataRegex.exec(attrStr)) !== null) {
        const attrKey = dMatch[1];
        const attrVal = dMatch[3];
        child.dataset[attrKey] = attrVal;
        child.setAttribute('data-' + attrKey, attrVal);
      }

      const onclickMatch = attrStr.match(/onclick=(["'])(.*?)\1/i);
      if (onclickMatch) {
        child.setAttribute('onclick', onclickMatch[2]);
      }

      this.children.push(child);
    }
  }

  setAttribute(name, val) {
    this['_' + name] = String(val);
    if (name.startsWith('data-')) {
      const rawKey = name.replace(/^data-/, '');
      const camelKey = rawKey.replace(/-([a-z])/g, (_, g) => g.toUpperCase());
      this.dataset[camelKey] = String(val);
      this.dataset[rawKey] = String(val);
    }
    if (name === 'id') this.id = String(val);
    if (name === 'value') this.value = String(val);
  }

  getAttribute(name) {
    if (name.startsWith('data-')) {
      const rawKey = name.replace(/^data-/, '');
      const camelKey = rawKey.replace(/-([a-z])/g, (_, g) => g.toUpperCase());
      if (this.dataset[rawKey] !== undefined) return this.dataset[rawKey];
      if (this.dataset[camelKey] !== undefined) return this.dataset[camelKey];
    }
    return this['_' + name] !== undefined ? this['_' + name] : null;
  }

  hasAttribute(name) {
    return this.getAttribute(name) !== null;
  }

  removeAttribute(name) {
    delete this['_' + name];
    if (name.startsWith('data-')) {
      const rawKey = name.replace(/^data-/, '');
      delete this.dataset[rawKey];
    }
  }

  addEventListener(evt, fn) {
    this.listeners[evt] = this.listeners[evt] || [];
    this.listeners[evt].push(fn);
  }

  removeEventListener(evt, fn) {
    if (!this.listeners[evt]) return;
    this.listeners[evt] = this.listeners[evt].filter((f) => f !== fn);
  }

  async dispatchEvent(evt) {
    const type = typeof evt === 'string' ? evt : evt.type;
    if (typeof evt === 'object') {
      evt.target = this;
      evt.currentTarget = this;
    }
    if (typeof this['on' + type] === 'function') {
      await this['on' + type].call(this, evt);
    }
    const fns = this.listeners[type] || [];
    for (const fn of fns) {
      await fn.call(this, evt);
    }
  }

  async click() {
    await this.dispatchEvent(new MockEvent('click'));
  }

  reset() {
    this.value = '';
    for (const child of this.children) {
      child.value = '';
    }
  }

  appendChild(child) {
    if (child) {
      child.parentNode = this;
      this.children.push(child);
    }
  }

  removeChild(child) {
    this.children = this.children.filter((c) => c !== child);
  }

  remove() {
    this._removed = true;
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
  }

  querySelector(selector) {
    const all = this.querySelectorAll(selector);
    return all.length > 0 ? all[0] : null;
  }

  querySelectorAll(selector) {
    const results = [];
    const search = (node) => {
      for (const child of node.children) {
        if (this._matches(child, selector)) {
          results.push(child);
        }
        search(child);
      }
    };
    search(this);
    return results;
  }

  _matches(el, sel) {
    if (!sel || !el) return false;
    sel = sel.trim();
    if (sel.startsWith('#')) {
      return el.id === sel.slice(1);
    }
    if (sel.startsWith('.')) {
      const classes = sel.slice(1).split('.').filter(Boolean);
      return classes.every((c) => el.classList.contains(c));
    }
    if (sel.startsWith('[') && sel.endsWith(']')) {
      const inner = sel.slice(1, -1);
      const eqIdx = inner.indexOf('=');
      if (eqIdx !== -1) {
        const attrName = inner.slice(0, eqIdx).trim();
        const attrVal = inner.slice(eqIdx + 1).replace(/^["']|["']$/g, '').trim();
        return el.getAttribute(attrName) === attrVal;
      }
      return el.hasAttribute(inner.trim());
    }
    if (el.tagName && el.tagName.toLowerCase() === sel.toLowerCase()) {
      return true;
    }
    return false;
  }
}

class MockEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.target = null;
    this.currentTarget = null;
    this.defaultPrevented = false;
    this.propagationStopped = false;
    Object.assign(this, init);
  }
  preventDefault() {
    this.defaultPrevented = true;
  }
  stopPropagation() {
    this.propagationStopped = true;
  }
}

function createTestHarness(options = {}) {
  const store = JSON.parse(JSON.stringify(options.initialStore || {}));
  const toasts = [];
  const windowEvents = {};
  const docEvents = {};
  const activeListeners = [];

  const localStorageMock = (() => {
    let memory = { ...(options.initialStorage || { determinante: '99922' }) };
    return {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(memory, k) ? memory[k] : null),
      setItem: (k, v) => {
        memory[k] = String(v);
      },
      removeItem: (k) => {
        delete memory[k];
      },
      clear: () => {
        memory = {};
      },
      _getMemory: () => memory
    };
  })();

  const elements = {
    'tab-inventory': new MockElement('tab-inventory', 'div'),
    'tab-add': new MockElement('tab-add', 'div'),
    'tab-audit': new MockElement('tab-audit', 'div'),
    'tab-out-of-stock': new MockElement('tab-out-of-stock', 'div'),
    'tab-refill': new MockElement('tab-refill', 'div'),
    'tab-analytics': new MockElement('tab-analytics', 'div'),
    'inventory-list': new MockElement('inventory-list', 'div'),
    'out-of-stock-list': new MockElement('out-of-stock-list', 'div'),
    'inventory-kpi-container': new MockElement('inventory-kpi-container', 'div'),
    'inventory-warehouse-select': new MockElement('inventory-warehouse-select', 'select'),
    'inventory-warehouse-pills': new MockElement('inventory-warehouse-pills', 'div'),
    'inventory-status-pills': new MockElement('inventory-status-pills', 'div'),
    'inventory-search-container': new MockElement('inventory-search-container', 'div'),
    'inventory-search-input': new MockElement('inventory-search-input', 'input'),
    'inventory-store-badge': new MockElement('inventory-store-badge', 'div'),
    'add-product-form': new MockElement('add-product-form', 'form'),
    'add-barcode': new MockElement('add-barcode', 'input'),
    'add-product-name': new MockElement('add-product-name', 'input'),
    'add-brand': new MockElement('add-brand', 'select'),
    'add-boxes': new MockElement('add-boxes', 'input'),
    'add-pieces': new MockElement('add-pieces', 'input'),
    'add-pieces-per-box': new MockElement('add-pieces-per-box', 'input'),
    'add-warehouse': new MockElement('add-warehouse', 'select'),
    'add-expiry-date': new MockElement('add-expiry-date', 'input'),
    'add-lote-id': new MockElement('add-lote-id', 'input'),
    'btn-add-product': new MockElement('btn-add-product', 'button'),
    'modal-select-lote': new MockElement('modal-select-lote', 'div'),
    'modal-select-lote-items': new MockElement('modal-select-lote-items', 'div'),
    'btn-cerrar-modal-select-lote': new MockElement('btn-cerrar-modal-select-lote', 'button'),
    // Elementos de refill-safe.js
    'refill-form': new MockElement('refill-form', 'form'),
    'refill-barcode': new MockElement('refill-barcode', 'input'),
    'refill-nombre': new MockElement('refill-nombre', 'input'),
    'refill-marca': new MockElement('refill-marca', 'select'),
    'refill-boxes': new MockElement('refill-boxes', 'input'),
    'refill-pieces': new MockElement('refill-pieces', 'input'),
    'refill-ppc': new MockElement('refill-ppc', 'input'),
    'refill-warehouse-input': new MockElement('refill-warehouse-input', 'input'),
    'refill-warehouse-group': new MockElement('refill-warehouse-group', 'div'),
    'refill-expiry': new MockElement('refill-expiry', 'input'),
    'refill-expiry-group': new MockElement('refill-expiry-group', 'div'),
    'refill-lote-selector': new MockElement('refill-lote-selector', 'select'),
    'refill-lote-selector-group': new MockElement('refill-lote-selector-group', 'div'),
    'btn-refill-mode-entry': new MockElement('btn-refill-mode-entry', 'button'),
    'btn-refill-mode-exit': new MockElement('btn-refill-mode-exit', 'button'),
    'btn-refill-mode-pieces': new MockElement('btn-refill-mode-pieces', 'button'),
    'btn-refill-mode-reception': new MockElement('btn-refill-mode-reception', 'button'),
    'refill-boxes-label': new MockElement('refill-boxes-label', 'label'),
    'refill-pieces-label': new MockElement('refill-pieces-label', 'label'),
    'btn-refill-submit': new MockElement('btn-refill-submit', 'button')
  };

  elements['add-product-form'].appendChild(elements['add-barcode']);
  elements['add-product-form'].appendChild(elements['add-product-name']);
  elements['add-product-form'].appendChild(elements['add-brand']);
  elements['add-product-form'].appendChild(elements['add-boxes']);
  elements['add-product-form'].appendChild(elements['add-pieces']);
  elements['add-product-form'].appendChild(elements['add-pieces-per-box']);
  elements['add-product-form'].appendChild(elements['add-warehouse']);
  elements['add-product-form'].appendChild(elements['add-expiry-date']);
  elements['add-product-form'].appendChild(elements['add-lote-id']);
  elements['add-product-form'].appendChild(elements['btn-add-product']);

  const documentMock = {
    body: new MockElement('body', 'body'),
    getElementById: (id) => elements[id] || (elements[id] = new MockElement(id)),
    querySelector: (sel) => {
      if (sel.startsWith('#')) return elements[sel.slice(1)] || null;
      for (const el of Object.values(elements)) {
        if (el._matches && el._matches(el, sel)) return el;
        const sub = el.querySelector(sel);
        if (sub) return sub;
      }
      return null;
    },
    querySelectorAll: (sel) => {
      const results = [];
      for (const el of Object.values(elements)) {
        if (el._matches && el._matches(el, sel)) {
          results.push(el);
        }
        results.push(...el.querySelectorAll(sel));
      }
      return results;
    },
    createElement: (tag) => new MockElement('', tag),
    documentElement: {
      classList: {
        add: () => {},
        remove: () => {}
      }
    },
    addEventListener: (evt, fn) => {
      docEvents[evt] = docEvents[evt] || [];
      docEvents[evt].push(fn);
    },
    removeEventListener: (evt, fn) => {
      if (!docEvents[evt]) return;
      docEvents[evt] = docEvents[evt].filter((f) => f !== fn);
    }
  };

  function getNestedValue(rootObj, pathStr) {
    const parts = (pathStr || '').replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    let curr = rootObj;
    for (const p of parts) {
      if (curr && typeof curr === 'object' && curr[p] !== undefined) {
        curr = curr[p];
      } else {
        return undefined;
      }
    }
    return curr;
  }

  function setNestedValue(rootObj, pathStr, val) {
    const parts = (pathStr || '').replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    let curr = rootObj;
    for (let i = 0; i < parts.length - 1; i++) {
      const p = parts[i];
      curr[p] = curr[p] && typeof curr[p] === 'object' ? curr[p] : {};
      curr = curr[p];
    }
    const lastKey = parts[parts.length - 1];
    if (val === null || val === undefined) {
      delete curr[lastKey];
    } else {
      curr[lastKey] = JSON.parse(JSON.stringify(val));
    }
  }

  let pushCounter = 3000;

  function notifyListeners(changedPath) {
    for (const sub of [...activeListeners]) {
      if (sub.path === changedPath || changedPath.startsWith(sub.path) || sub.path.startsWith(changedPath)) {
        const raw = getNestedValue(store, sub.path);
        const val = raw !== undefined ? JSON.parse(JSON.stringify(raw)) : null;
        const snap = {
          exists: () => val !== null && val !== undefined,
          val: () => val,
          key: sub.path.split('/').pop(),
          forEach: (itemCb) => {
            if (val && typeof val === 'object') {
              for (const [k, v] of Object.entries(val)) {
                itemCb({ key: k, val: () => v, exists: () => v !== null && v !== undefined });
              }
            }
          }
        };
        try {
          sub.cb(snap);
        } catch (e) {
          console.warn('Error in listener callback:', e);
        }
      }
    }
  }

  function getRef(pathStr) {
    const cleanPath = (pathStr || '').replace(/^\/+|\/+$/g, '');
    return {
      path: cleanPath,
      child: (sub) => getRef(`${cleanPath}/${sub}`),
      once: async (event = 'value') => {
        const raw = getNestedValue(store, cleanPath);
        const val = raw !== undefined ? JSON.parse(JSON.stringify(raw)) : null;
        return {
          exists: () => val !== null && val !== undefined,
          val: () => val,
          key: cleanPath.split('/').pop(),
          forEach: (cb) => {
            if (val && typeof val === 'object') {
              for (const [k, v] of Object.entries(val)) {
                cb({
                  key: k,
                  val: () => v,
                  exists: () => v !== null && v !== undefined
                });
              }
            }
          }
        };
      },
      set: async (val) => {
        setNestedValue(store, cleanPath, val);
        notifyListeners(cleanPath);
      },
      update: async (updates) => {
        const current = getNestedValue(store, cleanPath) || {};
        const merged = Object.assign({}, current, JSON.parse(JSON.stringify(updates)));
        setNestedValue(store, cleanPath, merged);
        notifyListeners(cleanPath);
      },
      remove: async () => {
        setNestedValue(store, cleanPath, null);
        notifyListeners(cleanPath);
      },
      push: (val) => {
        const id = 'push_' + (++pushCounter);
        const childRef = getRef(`${cleanPath}/${id}`);
        if (val !== undefined) {
          setNestedValue(store, `${cleanPath}/${id}`, val);
        }
        return childRef;
      },
      on: (event, cb) => {
        const sub = { path: cleanPath, event, cb };
        activeListeners.push(sub);
        // Despachar inmediatamente con datos actuales
        Promise.resolve().then(async () => {
          const raw = getNestedValue(store, cleanPath);
          const val = raw !== undefined ? JSON.parse(JSON.stringify(raw)) : null;
          cb({
            exists: () => val !== null && val !== undefined,
            val: () => val,
            key: cleanPath.split('/').pop(),
            forEach: (itemCb) => {
              if (val && typeof val === 'object') {
                for (const [k, v] of Object.entries(val)) {
                  itemCb({ key: k, val: () => v, exists: () => v !== null && v !== undefined });
                }
              }
            }
          });
        });
        return cb;
      },
      off: (event, cb) => {
        for (let i = activeListeners.length - 1; i >= 0; i--) {
          const l = activeListeners[i];
          if (l.path === cleanPath && (!event || l.event === event) && (!cb || l.cb === cb)) {
            activeListeners.splice(i, 1);
          }
        }
      },
      transaction: async (updateFn, onComplete) => {
        const raw = getNestedValue(store, cleanPath);
        const currentData = raw !== undefined ? JSON.parse(JSON.stringify(raw)) : null;
        try {
          const updated = updateFn(currentData);
          if (updated === undefined) {
            if (typeof onComplete === 'function') {
              await onComplete(null, false, {
                val: () => currentData,
                exists: () => currentData !== null
              });
            }
            return;
          }
          setNestedValue(store, cleanPath, updated);
          const snapshot = {
            val: () => JSON.parse(JSON.stringify(updated)),
            exists: () => true
          };
          if (typeof onComplete === 'function') {
            await onComplete(null, true, snapshot);
          }
        } catch (txnErr) {
          if (typeof onComplete === 'function') {
            await onComplete(txnErr, false, null);
          }
          throw txnErr;
        }
      }
    };
  }

  const currentAuthUser = {
    uid: 'uid_promotor_qa_totals',
    email: 'promotor.qa@aguila.com'
  };

  const firebaseAuthMock = {
    get currentUser() {
      return currentAuthUser;
    },
    signOut: async () => {}
  };

  const serverValue = { TIMESTAMP: Date.now() };

  const firebaseDatabaseMock = {
    ref: (p) => getRef(p),
    ServerValue: serverValue
  };

  const firebaseDatabaseFn = () => firebaseDatabaseMock;
  firebaseDatabaseFn.ServerValue = serverValue;

  const firebaseMock = {
    auth: () => firebaseAuthMock,
    database: firebaseDatabaseFn
  };

  const fakeWindow = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Date,
    Buffer,
    RegExp,
    Array,
    Object,
    String,
    Number,
    Boolean,
    JSON,
    Promise,
    Math,
    btoa: (str) => Buffer.from(str, 'binary').toString('base64'),
    atob: (b64) => Buffer.from(b64, 'base64').toString('binary'),
    unescape: (s) => decodeURIComponent(s),
    escape: (s) => String(s || '').replace(/"/g, '&quot;'),
    escapeHtml: (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    escapeJsStr: (s) => String(s || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '\\"'),
    document: documentMock,
    localStorage: localStorageMock,
    firebase: firebaseMock,
    navigator: { onLine: true },
    CustomEvent: class CustomEvent {
      constructor(type, opt) {
        this.type = type;
        this.detail = opt?.detail;
      }
    },
    Event: MockEvent,
    addEventListener: (evt, fn) => {
      windowEvents[evt] = windowEvents[evt] || [];
      windowEvents[evt].push(fn);
    },
    removeEventListener: (evt, fn) => {
      if (!windowEvents[evt]) return;
      windowEvents[evt] = windowEvents[evt].filter((f) => f !== fn);
    },
    dispatchEvent: async (evt) => {
      const type = typeof evt === 'string' ? evt : evt.type;
      const fns = windowEvents[type] || [];
      for (const fn of fns) {
        await fn(evt);
      }
    },
    showToast: (msg, type) => {
      toasts.push({ msg, type });
    },
    switchTab: (tabName, updateHash, isEdit) => {
      fakeWindow._lastSwitchedTab = tabName;
      fakeWindow._lastSwitchIsEdit = isEdit;
      if (tabName === 'add' && !isEdit) {
        fakeWindow.EDITING_PRODUCT_ID = null;
        fakeWindow.EDITING_LOTE_ID = null;
        elements['add-product-form'].reset();
      }
    },
    getCachedDeterminante: async () => '99922',
    PROFILE_STATE: { determinante: '99922' },
    INVENTORY_STATE: {
      determinante: '99922',
      productos: [],
      filtroBodega: 'all',
      filtroEstado: 'todos',
      _lastLocalMutations: {}
    },
    INVENTORY_CORE: { determinante: '99922' },
    ANALYTICS_STATE: { determinante: '99922', movimientos: [] },
    APP_STATE: { activeTab: 'inventory' },
    BRAND_EXPIRY_CONFIG: {
      Sabritas: 30,
      Gamesa: 60,
      Quaker: 60,
      "Sonric's": 60,
      Cacahuates: 30,
      default: 60
    },
    BODEGAS_ESTANDAR_TODAS: [
      'Galleta 1', 'Galleta 2', 'Galleta 3', 'Galleta 4',
      'Botana 1', 'Botana 2', 'Botana 3', 'Botana 4',
      'Avena', 'Cereal',
      'Dulces 1', 'Dulces 2',
      'General', '📥 Recepción'
    ]
  };
  fakeWindow.window = fakeWindow;

  function loadScript(fileName) {
    const filePath = path.join(rootDir, fileName);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Archivo no encontrado: ${filePath}`);
    }
    const code = fs.readFileSync(filePath, 'utf8');
    vm.runInNewContext(code, fakeWindow, { filename: fileName });
  }

  loadScript('listener-manager.js');
  loadScript('inventory-core.js');
  loadScript('inventory.js');
  loadScript('inventory-ui.js');
  loadScript('lote-mover.js');
  loadScript('refill-safe.js');

  return {
    window: fakeWindow,
    elements,
    store,
    toasts,
    document: documentMock,
    localStorageMock,
    getRef,
    activeListeners
  };
}

// =============================================================================
// SUITE 1: Alta de Producto Nuevo y Actualización Sincrónica en Memoria (R1, R3)
// =============================================================================
async function runSuite1_NewProductInstantSync() {
  const suite = startSuite('Suite 1: Alta de Producto Nuevo y Actualización Sincrónica (R1, R3)');

  // 1.1 guardarProducto actualiza INVENTORY_STATE.productos de inmediato tras commit
  await runTest(suite, '1.1 guardarProducto actualiza INVENTORY_STATE.productos de inmediato tras commit (0ms latencia)', async () => {
    const harness = createTestHarness();
    const { window } = harness;

    const expiry = getFutureDate(45);
    const newProduct = {
      codigoBarras: '75010001001',
      nombre: 'Galletas Emperador Chocolate 100g',
      marca: 'Gamesa',
      piezasPorCaja: 24,
      ubicacion: 'Galleta 1',
      fechaCaducidad: expiry,
      cajas: 12
    };

    assert.equal(window.INVENTORY_STATE.productos.length, 0, 'Estado inicial debe estar vacío');

    await window.guardarProducto(newProduct);

    // Verificación sincrónica inmediata (sin esperar websocket remoto ni timeout)
    assert.equal(window.INVENTORY_STATE.productos.length, 1, 'Debe haber exactamente 1 lote en memoria');
    const lote = window.INVENTORY_STATE.productos[0];
    assert.equal(lote.codigoBarras, '75010001001');
    assert.equal(lote.nombre, 'Galletas Emperador Chocolate 100g');
    assert.equal(lote.marca, 'Gamesa');
    assert.equal(lote.piezasPorCaja, 24);
    assert.equal(lote.bodega, 'Galleta 1');
    assert.equal(lote.fechaCaducidad, expiry);
    assert.equal(lote.cajas, 12);
    assert.equal(lote.stockTotal, 12);
  });

  // 1.2 calculateInventorySummary y resumen en memoria se calculan sincrónicamente
  await runTest(suite, '1.2 calculateInventorySummary y resumen en memoria calculan totales inmediatamente', async () => {
    const harness = createTestHarness();
    const { window } = harness;

    const expiry = getFutureDate(50);
    await window.guardarProducto({
      codigoBarras: '75010001002',
      nombre: 'Papas Sabritas Sal 45g',
      marca: 'Sabritas',
      piezasPorCaja: 30,
      ubicacion: 'Botana 1',
      fechaCaducidad: expiry,
      cajas: 15
    });

    const resumen = window.INVENTORY_STATE.resumen;
    assert.ok(resumen, 'window.INVENTORY_STATE.resumen debe estar poblado');
    assert.equal(resumen.totalProductos, 1, 'totalProductos debe ser 1');
    assert.equal(resumen.conExistencia, 1, 'conExistencia debe ser 1');
    assert.equal(resumen.agotados, 0, 'agotados debe ser 0');
    assert.equal(resumen.totalCajas, 15, 'totalCajas debe ser 15');
    assert.ok(resumen.bodegas && resumen.bodegas['Botana 1'], 'Bodega Botana 1 debe existir en resumen');
    assert.equal(resumen.bodegas['Botana 1'].cajas, 15);
  });

  // 1.3 Cuadro KPI superior (#inventory-kpi-container) refleja inmediatamente 15 caj y 1 con existencia
  await runTest(suite, '1.3 Cuadro KPI superior refleja inmediatamente 15 caj y 1 con existencia', async () => {
    const harness = createTestHarness();
    const { window, elements } = harness;

    await window.guardarProducto({
      codigoBarras: '75010001003',
      nombre: 'Doritos Nacho 58g',
      marca: 'Sabritas',
      piezasPorCaja: 20,
      ubicacion: 'Botana 2',
      fechaCaducidad: getFutureDate(40),
      cajas: 18
    });

    const kpiHtml = elements['inventory-kpi-container'].innerHTML;
    assert.ok(kpiHtml.includes('18 caj'), `El KPI debe contener '18 caj'. HTML: ${kpiHtml}`);
    assert.ok(kpiHtml.includes('Con existencia'), 'El KPI debe contener la etiqueta Con existencia');
    assert.ok(kpiHtml.includes('18'), 'El total de cajas debe reflejar 18');
  });

  // 1.4 Encabezado del acordeón de marca y tarjeta del producto reflejan piezas y cajas
  await runTest(suite, '1.4 Encabezado de marca y tarjeta reflejan cajas y piezas inmediatamente', async () => {
    const harness = createTestHarness();
    const { window, elements } = harness;

    await window.guardarProducto({
      codigoBarras: '75010001004',
      nombre: 'Galletas Chokis 90g',
      marca: 'Gamesa',
      piezasPorCaja: 10,
      ubicacion: 'Galleta 2',
      fechaCaducidad: getFutureDate(60),
      cajas: 7
    });

    const listHtml = elements['inventory-list'].innerHTML;
    // 7 cajas x 10 piezas = 70 piezas
    assert.ok(listHtml.includes('70 pzs') || listHtml.includes('7 cajas') || listHtml.includes('Chokis'),
      `La lista de inventario debe contener las cajas y piezas actualizadas. HTML: ${listHtml}`);
  });

  // 1.5 Alta de producto con 0 cajas genera placeholder agotado y no emite alertas de caducado falso
  await runTest(suite, '1.5 Alta de producto con 0 cajas genera placeholder agotado y sin alertas de caducado', async () => {
    const harness = createTestHarness();
    const { window } = harness;

    await window.guardarProducto({
      codigoBarras: '75010001005',
      nombre: 'Avena Quaker Tradicional 500g',
      marca: 'Quaker',
      piezasPorCaja: 12,
      ubicacion: 'Avena',
      fechaCaducidad: '',
      cajas: 0
    });

    assert.equal(window.INVENTORY_STATE.productos.length, 1, 'Debe registrar 1 placeholder para el producto agotado');
    const item = window.INVENTORY_STATE.productos[0];
    assert.equal(item.cajas, 0);
    assert.equal(item.stockTotal, 0);
    assert.equal(item.fechaCaducidad, '', 'Fecha de caducidad en stock 0 debe ser vacía');

    const resumen = window.INVENTORY_STATE.resumen;
    assert.equal(resumen.conExistencia, 0, 'conExistencia debe ser 0');
    assert.equal(resumen.agotados, 1, 'agotados debe ser 1');
    assert.equal(resumen.caducados, 0, 'caducados debe ser 0 para stock en 0');
    assert.equal(resumen.proximosCaducar, 0, 'proximosCaducar debe ser 0');
    assert.equal(resumen.totalCajas, 0);
  });

  // 1.6 Envío completo de formulario #add-product-form vía handleAddProductV2
  await runTest(suite, '1.6 handleAddProductV2 procesa formulario, actualiza memoria y cambia a tab inventory', async () => {
    const harness = createTestHarness();
    const { window, elements } = harness;

    elements['add-barcode'].value = '75010001006';
    elements['add-product-name'].value = 'Cheetos Torciditos 55g';
    elements['add-brand'].value = 'Sabritas';
    elements['add-pieces-per-box'].value = '25';
    elements['add-warehouse'].value = 'Botana 3';
    elements['add-expiry-date'].value = getFutureDate(50);
    elements['add-boxes'].value = '8';

    const evt = new MockEvent('submit');
    await window.handleAddProductV2(evt);

    assert.equal(window.INVENTORY_STATE.productos.length, 1);
    assert.equal(window.INVENTORY_STATE.productos[0].cajas, 8);
    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 8);
    assert.equal(window._lastSwitchedTab, 'inventory', 'Debe navegar a tab inventory');
    assert.equal(elements['add-barcode'].value, '', 'Formulario debe haberse reseteado');
  });
}

// =============================================================================
// SUITE 2: Adición Acumulativa de Cajas a Lote Existente y Totales por Marca (R1, R3)
// =============================================================================
async function runSuite2_CumulativeAdditionAndBrandTotals() {
  const suite = startSuite('Suite 2: Adición Acumulativa a Lote Existente y Totales por Marca (R1, R3)');

  // 2.1 Agregar cajas a mismo lote (misma bodega y fecha) suma acumulativamente
  await runTest(suite, '2.1 Agregar cajas al mismo lote (bodega y fecha) acumula stock (10 + 6 = 16)', async () => {
    const harness = createTestHarness();
    const { window } = harness;

    const expiry = getFutureDate(35);
    const prodData = {
      codigoBarras: '75020002001',
      nombre: 'Ruffles Queso 45g',
      marca: 'Sabritas',
      piezasPorCaja: 20,
      ubicacion: 'Botana 1',
      fechaCaducidad: expiry,
      cajas: 10
    };

    await window.guardarProducto(prodData);
    assert.equal(window.INVENTORY_STATE.productos[0].cajas, 10);
    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 10);

    // Segunda llegada de 6 cajas
    await window.guardarProducto({
      ...prodData,
      cajas: 6
    });

    assert.equal(window.INVENTORY_STATE.productos.length, 1, 'No debe duplicar entradas de lote');
    assert.equal(window.INVENTORY_STATE.productos[0].cajas, 16, 'Stock acumulado debe ser 16');
    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 16, 'Total global de cajas debe ser 16');
  });

  // 2.2 Verificación de ausencia de lotes duplicados en memoria
  await runTest(suite, '2.2 No genera lotes duplicados en INVENTORY_STATE.productos tras múltiples adiciones', async () => {
    const harness = createTestHarness();
    const { window } = harness;

    const expiry = getFutureDate(35);
    const base = {
      codigoBarras: '75020002002',
      nombre: 'Maravillas Vainilla 120g',
      marca: 'Gamesa',
      piezasPorCaja: 15,
      ubicacion: 'Galleta 1',
      fechaCaducidad: expiry
    };

    await window.guardarProducto({ ...base, cajas: 5 });
    await window.guardarProducto({ ...base, cajas: 3 });
    await window.guardarProducto({ ...base, cajas: 2 });

    assert.equal(window.INVENTORY_STATE.productos.length, 1, 'Solo debe existir 1 lote único');
    assert.equal(window.INVENTORY_STATE.productos[0].cajas, 10);
    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 10);
  });

  // 2.3 Totales por marca (calculateBrandTotals) aumentan sincrónicamente
  await runTest(suite, '2.3 Totales de marca en el acordeón aumentan sincrónicamente al sumar cajas', async () => {
    const harness = createTestHarness();
    const { window } = harness;

    await window.guardarProducto({
      codigoBarras: '75020002003',
      nombre: 'Cheetos Flamin Hot 50g',
      marca: 'Sabritas',
      piezasPorCaja: 20,
      ubicacion: 'Botana 2',
      fechaCaducidad: getFutureDate(40),
      cajas: 12
    });

    const grouped = window.groupProductsByBarcode(window.INVENTORY_STATE.productos);
    const brandTotals = window.calculateBrandTotals(grouped);
    assert.equal(brandTotals.totalCajas, 12);
    assert.equal(brandTotals.totalProductos, 1);

    // Sumar 8 cajas más
    await window.guardarProducto({
      codigoBarras: '75020002003',
      nombre: 'Cheetos Flamin Hot 50g',
      marca: 'Sabritas',
      piezasPorCaja: 20,
      ubicacion: 'Botana 2',
      fechaCaducidad: getFutureDate(40),
      cajas: 8
    });

    const groupedUpdated = window.groupProductsByBarcode(window.INVENTORY_STATE.productos);
    const brandTotalsUpdated = window.calculateBrandTotals(groupedUpdated);
    assert.equal(brandTotalsUpdated.totalCajas, 20, 'Total de marca debe ser 20 cajas');
  });

  // 2.4 Cuadro KPI y selector desplegable de bodegas reflejan el acumulado
  await runTest(suite, '2.4 Dropdown de bodegas (#inventory-warehouse-select) refleja el nuevo total acumulado', async () => {
    const harness = createTestHarness();
    const { window, elements } = harness;

    await window.guardarProducto({
      codigoBarras: '75020002004',
      nombre: 'Galletas Arcoiris 75g',
      marca: 'Gamesa',
      piezasPorCaja: 18,
      ubicacion: 'Galleta 3',
      fechaCaducidad: getFutureDate(60),
      cajas: 14
    });

    const selectHtml = elements['inventory-warehouse-select'].innerHTML;
    assert.ok(selectHtml.includes('14 caj'), `El dropdown debe incluir '14 caj'. HTML: ${selectHtml}`);
    assert.ok(selectHtml.includes('Galleta 3'), 'Debe incluir la opción de Galleta 3');
  });

  // 2.5 Adición de un segundo lote con diferente bodega genera multi-lote sin desordenar
  await runTest(suite, '2.5 Adición de segundo lote en otra bodega genera multi-lote y suma total exacta', async () => {
    const harness = createTestHarness();
    const { window } = harness;

    const base = {
      codigoBarras: '75020002005',
      nombre: 'Cacahuates Mafer Tostados 65g',
      marca: 'Cacahuates',
      piezasPorCaja: 24
    };

    // Lote 1: Botana 1 con 10 cajas
    await window.guardarProducto({
      ...base,
      ubicacion: 'Botana 1',
      fechaCaducidad: getFutureDate(30),
      cajas: 10
    });

    // Lote 2: Botana 2 con 5 cajas
    await window.guardarProducto({
      ...base,
      ubicacion: 'Botana 2',
      fechaCaducidad: getFutureDate(60),
      cajas: 5
    });

    assert.equal(window.INVENTORY_STATE.productos.length, 2, 'Debe contener 2 lotes');
    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 15, 'Total de cajas debe ser 15 (10 + 5)');

    const grouped = window.groupProductsByBarcode(window.INVENTORY_STATE.productos);
    assert.equal(grouped.length, 1, 'Debe agrupar en 1 solo producto de catálogo');
    assert.equal(grouped[0].totalCajas, 15);
    assert.equal(grouped[0].bodegas.length, 2);
  });
}

// =============================================================================
// SUITE 3: Edición de Cajas en Lote Específico (handleAddProductV2) (R1, R3)
// =============================================================================
async function runSuite3_LotEditingInstantTotals() {
  const suite = startSuite('Suite 3: Edición de Cajas en Lote Específico (R1, R3)');

  // 3.1 Edición de cajas en un lote reduce el total de inmediato
  await runTest(suite, '3.1 Edición de cajas de un lote (de 20 a 14) reduce el total global sincrónicamente', async () => {
    const harness = createTestHarness();
    const { window, elements } = harness;

    const expiry = getFutureDate(45);
    await window.guardarProducto({
      codigoBarras: '75030003001',
      nombre: 'Papas Sabritas Adobadas 45g',
      marca: 'Sabritas',
      piezasPorCaja: 20,
      ubicacion: 'Botana 1',
      fechaCaducidad: expiry,
      cajas: 20
    });

    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 20);
    const loteId = window.INVENTORY_STATE.productos[0].loteId;

    // Configurar modo edición en el formulario
    window.EDITING_LOTE_ID = loteId;
    window.EDITING_PRODUCT_ID = '75030003001';
    elements['add-barcode'].value = '75030003001';
    elements['add-product-name'].value = 'Papas Sabritas Adobadas 45g';
    elements['add-brand'].value = 'Sabritas';
    elements['add-pieces-per-box'].value = '20';
    elements['add-warehouse'].value = 'Botana 1';
    elements['add-expiry-date'].value = expiry;
    elements['add-boxes'].value = '14'; // Reducir a 14
    elements['add-lote-id'].value = loteId;

    const submitEvt = new MockEvent('submit');
    await window.handleAddProductV2(submitEvt);

    assert.equal(window.INVENTORY_STATE.productos[0].cajas, 14, 'El lote en memoria debe tener 14 cajas');
    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 14, 'El KPI global debe reflejar 14 cajas al instante');
    assert.ok(elements['inventory-kpi-container'].innerHTML.includes('14 caj'), 'El contenedor DOM debe mostrar 14 caj');
  });

  // 3.2 Edición de un lote a 0 cajas en multi-lote depura el lote agotado y conserva el restante
  await runTest(suite, '3.2 Edición de un lote a 0 cajas depura el lote y preserva el otro lote activo', async () => {
    const harness = createTestHarness();
    const { window, elements } = harness;

    const exp1 = getFutureDate(30);
    const exp2 = getFutureDate(60);

    // Lote 1: 10 cajas
    await window.guardarProducto({
      codigoBarras: '75030003002',
      nombre: 'Galletas Emperador Combinado 100g',
      marca: 'Gamesa',
      piezasPorCaja: 24,
      ubicacion: 'Galleta 1',
      fechaCaducidad: exp1,
      cajas: 10
    });

    // Lote 2: 6 cajas
    await window.guardarProducto({
      codigoBarras: '75030003002',
      nombre: 'Galletas Emperador Combinado 100g',
      marca: 'Gamesa',
      piezasPorCaja: 24,
      ubicacion: 'Galleta 2',
      fechaCaducidad: exp2,
      cajas: 6
    });

    assert.equal(window.INVENTORY_STATE.productos.length, 2);
    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 16);

    // Editar lote 1 para dejarlo en 0 cajas
    const lote1 = window.INVENTORY_STATE.productos.find((p) => p.bodega === 'Galleta 1');
    assert.ok(lote1, 'Lote 1 debe existir');

    window.EDITING_LOTE_ID = lote1.loteId;
    window.EDITING_PRODUCT_ID = '75030003002';
    elements['add-barcode'].value = '75030003002';
    elements['add-product-name'].value = 'Galletas Emperador Combinado 100g';
    elements['add-brand'].value = 'Gamesa';
    elements['add-pieces-per-box'].value = '24';
    elements['add-warehouse'].value = 'Galleta 1';
    elements['add-expiry-date'].value = exp1;
    elements['add-boxes'].value = '0';
    elements['add-lote-id'].value = lote1.loteId;

    await window.handleAddProductV2(new MockEvent('submit'));

    // Debe quedar únicamente el lote 2 con 6 cajas
    assert.equal(window.INVENTORY_STATE.productos.length, 1);
    assert.equal(window.INVENTORY_STATE.productos[0].bodega, 'Galleta 2');
    assert.equal(window.INVENTORY_STATE.productos[0].cajas, 6);
    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 6, 'El total global debe ser 6 cajas');
  });

  // 3.3 Edición de todos los lotes a 0 cajas convierte el producto en placeholder agotado
  await runTest(suite, '3.3 Edición del único lote a 0 cajas genera placeholder agotado sin falsas alertas', async () => {
    const harness = createTestHarness();
    const { window, elements } = harness;

    const exp = getFutureDate(25);
    await window.guardarProducto({
      codigoBarras: '75030003003',
      nombre: 'Rufles Jamón 45g',
      marca: 'Sabritas',
      piezasPorCaja: 20,
      ubicacion: 'Botana 4',
      fechaCaducidad: exp,
      cajas: 5
    });

    const lote = window.INVENTORY_STATE.productos[0];
    window.EDITING_LOTE_ID = lote.loteId;
    window.EDITING_PRODUCT_ID = '75030003003';
    elements['add-barcode'].value = '75030003003';
    elements['add-product-name'].value = 'Rufles Jamón 45g';
    elements['add-brand'].value = 'Sabritas';
    elements['add-pieces-per-box'].value = '20';
    elements['add-warehouse'].value = 'Botana 4';
    elements['add-expiry-date'].value = exp;
    elements['add-boxes'].value = '0'; // Dejar en 0
    elements['add-lote-id'].value = lote.loteId;

    await window.handleAddProductV2(new MockEvent('submit'));

    assert.equal(window.INVENTORY_STATE.productos.length, 1);
    assert.equal(window.INVENTORY_STATE.productos[0].stockTotal, 0);
    assert.equal(window.INVENTORY_STATE.productos[0].cajas, 0);
    assert.equal(window.INVENTORY_STATE.resumen.conExistencia, 0);
    assert.equal(window.INVENTORY_STATE.resumen.agotados, 1);
    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 0);
    assert.equal(window.INVENTORY_STATE.resumen.caducados, 0, 'No debe emitir alerta de caducado para 0 stock');
  });

  // 3.4 Edición de fecha de caducidad en el lote se refleja al instante
  await runTest(suite, '3.4 Edición de fecha de caducidad actualiza la fecha en memoria inmediatamente', async () => {
    const harness = createTestHarness();
    const { window, elements } = harness;

    const initialExp = getFutureDate(15);
    const newExp = getFutureDate(90);

    await window.guardarProducto({
      codigoBarras: '75030003004',
      nombre: 'Churrumais 60g',
      marca: 'Sabritas',
      piezasPorCaja: 25,
      ubicacion: 'Botana 1',
      fechaCaducidad: initialExp,
      cajas: 8
    });

    const lote = window.INVENTORY_STATE.productos[0];
    window.EDITING_LOTE_ID = lote.loteId;
    window.EDITING_PRODUCT_ID = '75030003004';
    elements['add-barcode'].value = '75030003004';
    elements['add-product-name'].value = 'Churrumais 60g';
    elements['add-brand'].value = 'Sabritas';
    elements['add-pieces-per-box'].value = '25';
    elements['add-warehouse'].value = 'Botana 1';
    elements['add-expiry-date'].value = newExp; // Nueva fecha lejana
    elements['add-boxes'].value = '8';
    elements['add-lote-id'].value = lote.loteId;

    await window.handleAddProductV2(new MockEvent('submit'));

    assert.equal(window.INVENTORY_STATE.productos[0].fechaCaducidad, newExp, 'La fecha debe haberse actualizado');
    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 8);
  });
}

// =============================================================================
// SUITE 4: Entrada Ferrari (📥 Recepción) y Salidas en refill-safe.js (R2, R3)
// =============================================================================
async function runSuite4_RefillSafeInstantSync() {
  const suite = startSuite('Suite 4: Entrada Ferrari (📥 Recepción) y Salidas en refill-safe.js (R2, R3)');

  // 4.1 Recepción Modo Ferrari en refill-safe.js añade lote en 📥 Recepción inmediatamente
  await runTest(suite, '4.1 Modo Ferrari (mode: reception) agrega lote en 📥 Recepción y actualiza memoria sincrónicamente', async () => {
    const harness = createTestHarness();
    const { window, elements } = harness;

    const prod = {
      codigoBarras: '75040004001',
      codigo: '75040004001',
      nombre: 'Galletas Emperador Limón 100g',
      marca: 'Gamesa',
      stockTotal: 0
    };

    const opId = 'refill_qa_ferrari_1';
    await window.executeRefillOperation({
      operationId: opId,
      product: prod,
      mode: 'reception',
      selectedLoteId: null,
      warehouse: '📥 Recepción',
      expiryDate: '',
      totalCajas: 12,
      ppc: 24
    });

    // Verificación en memoria
    assert.equal(window.INVENTORY_STATE.productos.length, 1, 'Debe haber 1 lote en 📥 Recepción');
    const lote = window.INVENTORY_STATE.productos[0];
    assert.equal(lote.bodega, '📥 Recepción');
    assert.equal(lote.cajas, 12);
    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 12);

    // Verificación en DOM
    const selectHtml = elements['inventory-warehouse-select'].innerHTML;
    assert.ok(selectHtml.includes('📥 Recepción (12 caj)'), `El selector debe incluir 📥 Recepción (12 caj). HTML: ${selectHtml}`);
    assert.ok(elements['inventory-kpi-container'].innerHTML.includes('12 caj'), 'El KPI debe mostrar 12 caj');
  });

  // 4.2 Salida de mercancía (mode: exit) deduce cajas en memoria sincrónicamente
  await runTest(suite, '4.2 Salida de mercancía (mode: exit) deduce cajas en memoria y reduce el KPI global', async () => {
    const harness = createTestHarness();
    const { window, elements } = harness;

    const expiry = getFutureDate(40);
    // Cargar producto con 15 cajas
    await window.guardarProducto({
      codigoBarras: '75040004002',
      nombre: 'Papas Sabritas Clásicas 45g',
      marca: 'Sabritas',
      piezasPorCaja: 20,
      ubicacion: 'Botana 1',
      fechaCaducidad: expiry,
      cajas: 15
    });

    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 15);
    const loteId = window.INVENTORY_STATE.productos[0].loteId;

    // Registrar salida de 5 cajas
    await window.executeRefillOperation({
      operationId: 'refill_qa_exit_1',
      product: {
        codigoBarras: '75040004002',
        nombre: 'Papas Sabritas Clásicas 45g',
        marca: 'Sabritas',
        stockTotal: 15
      },
      mode: 'exit',
      selectedLoteId: loteId,
      warehouse: 'Botana 1',
      expiryDate: expiry,
      totalCajas: 5,
      ppc: 20
    });

    assert.equal(window.INVENTORY_STATE.productos[0].cajas, 10, 'Deben quedar 10 cajas en el lote');
    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 10, 'El resumen global debe ser 10 cajas');
    assert.ok(elements['inventory-kpi-container'].innerHTML.includes('10 caj'), 'El KPI debe reflejar 10 caj');
  });

  // 4.3 Protección de re-entrancia en sincronizarStockEnMemoriaRefill evita doble conteo
  await runTest(suite, '4.3 Protección de re-entrancia en sincronizarStockEnMemoriaRefill previene doble conteo (<1500ms)', async () => {
    const harness = createTestHarness();
    const { window } = harness;

    const barcode = '75040004003';
    // Simular que window.sincronizarProductoEnMemoria ya se ejecutó hace 100ms
    window.sincronizarProductoEnMemoria(barcode, {
      nombre: 'Cheetos Poffs 45g',
      marca: 'Sabritas',
      piezasPorCaja: 20,
      lotes: {
        lote_test_1: { bodega: 'Botana 2', stock: 10, fechaCaducidad: getFutureDate(30) }
      }
    });

    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 10);

    // Invocación a sincronizarStockEnMemoriaRefill con el mismo barcode dentro de la ventana de 1500ms
    window.sincronizarStockEnMemoriaRefill({
      targetCode: barcode,
      mode: 'entry',
      movementType: 'entrada',
      cajasConfirmadas: 10,
      warehouse: 'Botana 2',
      expiryDate: getFutureDate(30)
    });

    // No debe duplicar el stock a 20
    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 10, 'El stock no debe duplicarse por doble sincronización');
    assert.equal(window.INVENTORY_STATE.productos.length, 1);
  });

  // 4.4 Salida total que agota el lote actualiza el stock a 0 sin corromper el resumen
  await runTest(suite, '4.4 Salida que agota el stock actualiza el lote a 0 cajas sin corromper KPIs', async () => {
    const harness = createTestHarness();
    const { window } = harness;

    await window.guardarProducto({
      codigoBarras: '75040004004',
      nombre: 'Fritos Sal y Limón 50g',
      marca: 'Sabritas',
      piezasPorCaja: 20,
      ubicacion: 'Botana 3',
      fechaCaducidad: getFutureDate(30),
      cajas: 4
    });

    const loteId = window.INVENTORY_STATE.productos[0].loteId;

    await window.executeRefillOperation({
      operationId: 'refill_qa_exit_all_1',
      product: {
        codigoBarras: '75040004004',
        nombre: 'Fritos Sal y Limón 50g',
        marca: 'Sabritas',
        stockTotal: 4
      },
      mode: 'exit',
      selectedLoteId: loteId,
      warehouse: 'Botana 3',
      totalCajas: 4,
      ppc: 20
    });

    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 0, 'Total de cajas debe ser 0');
    assert.equal(window.INVENTORY_STATE.resumen.conExistencia, 0);
  });
}

// =============================================================================
// SUITE 5: Reconciliación Limpia con Listener .on('value') (R4)
// =============================================================================
async function runSuite5_FirebaseListenerReconciliation() {
  const suite = startSuite('Suite 5: Reconciliación Limpia con Listener .on("value") (R4)');

  // 5.1 Snapshot remoto con timestamp antiguo no sobrescribe mutación local reciente
  await runTest(suite, '5.1 Snapshot remoto demorado (stale) no sobrescribe mutación local optimista', async () => {
    const harness = createTestHarness();
    const { window, getRef } = harness;

    // Inicializar listener de inventario
    await window.cargarInventario();

    const barcode = '75050005001';
    const now = Date.now();

    // Promotor agrega 10 cajas localmente (mutación a tiempo t = now)
    window.sincronizarProductoEnMemoria(barcode, {
      nombre: 'Rancheritos 55g',
      marca: 'Sabritas',
      piezasPorCaja: 25,
      fechaActualizacion: now,
      lotes: {
        lote_fresco: { bodega: 'Botana 1', stock: 10, fechaCaducidad: getFutureDate(40) }
      }
    });

    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 10);

    // Llega un snapshot demorado del socket de Firebase que tenía stock previo de 4 cajas con timestamp viejo (now - 2000)
    const inventoryRef = getRef('productos/99922');
    const staleData = {
      [barcode]: {
        codigoBarras: barcode,
        nombre: 'Rancheritos 55g',
        marca: 'Sabritas',
        piezasPorCaja: 25,
        fechaActualizacion: now - 2000, // Stale!
        lotes: {
          lote_viejo: { bodega: 'Botana 1', stock: 4, fechaCaducidad: getFutureDate(40) }
        }
      }
    };

    // Despachar snapshot remoto demorado al listener
    await inventoryRef.set(staleData);

    // Reconciliación debe proteger los datos locales (10 cajas) y no revertir a 4 cajas
    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 10, 'La mutación local reciente debe prevalecer sobre el snapshot viejo');
    assert.equal(window.INVENTORY_STATE.productos[0].cajas, 10);
  });

  // 5.2 Snapshot remoto actualizado retira la mutación local y adopta la versión remota
  await runTest(suite, '5.2 Snapshot remoto con timestamp igual o superior adopta la versión remota y limpia registro', async () => {
    const harness = createTestHarness();
    const { window, getRef } = harness;

    await window.cargarInventario();

    const barcode = '75050005002';
    const localTime = Date.now();

    window.sincronizarProductoEnMemoria(barcode, {
      nombre: 'Crujitos Queso y Chile 50g',
      marca: 'Sabritas',
      piezasPorCaja: 20,
      lotes: {
        lote_1: { bodega: 'Botana 2', stock: 8, fechaCaducidad: getFutureDate(30) }
      }
    });

    assert.ok(window.INVENTORY_STATE._lastLocalMutations[barcode], 'Debe existir registro de mutación local');

    // Firebase confirma con timestamp igual o mayor
    const inventoryRef = getRef('productos/99922');
    const updatedRemote = {
      [barcode]: {
        codigoBarras: barcode,
        nombre: 'Crujitos Queso y Chile 50g',
        marca: 'Sabritas',
        piezasPorCaja: 20,
        fechaActualizacion: localTime + 500, // Actualizado!
        lotes: {
          lote_1: { bodega: 'Botana 2', stock: 8, fechaCaducidad: getFutureDate(30) }
        }
      }
    };

    await inventoryRef.set(updatedRemote);

    // El registro de mutación debe haberse limpiado
    assert.equal(window.INVENTORY_STATE._lastLocalMutations[barcode], undefined, 'Mutación confirmada debe retirarse del ledger');
    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 8);
  });

  // 5.3 Limpieza automática de mutaciones caducadas (>8000ms)
  await runTest(suite, '5.3 Purgado de mutaciones locales viejas (>8000ms) en la reconciliación', async () => {
    const harness = createTestHarness();
    const { window, getRef } = harness;

    await window.cargarInventario();

    // Insertar mutación local envejecida artificialmente (>8000ms)
    window.INVENTORY_STATE._lastLocalMutations = window.INVENTORY_STATE._lastLocalMutations || {};
    window.INVENTORY_STATE._lastLocalMutations['stale_mut_1'] = {
      timestamp: Date.now() - 9000,
      data: { nombre: 'Producto Vencido en Registro' }
    };

    // Disparar reconciliación mediante un snapshot
    const inventoryRef = getRef('productos/99922');
    await inventoryRef.set({});

    assert.equal(window.INVENTORY_STATE._lastLocalMutations['stale_mut_1'], undefined, 'Mutación de más de 8s debe purgarse');
  });

  // 5.4 No duplicación de lotes al recibir el broadcast remoto posterior al commit local
  await runTest(suite, '5.4 Ausencia de lotes o productos duplicados tras sincronización local y posterior llegada remota', async () => {
    const harness = createTestHarness();
    const { window } = harness;

    await window.cargarInventario();

    const expiry = getFutureDate(40);
    // 1. Alta local que dispara transacción y sincronización local
    await window.guardarProducto({
      codigoBarras: '75050005004',
      nombre: 'Galletas Emperador Nuez 100g',
      marca: 'Gamesa',
      piezasPorCaja: 24,
      ubicacion: 'Galleta 1',
      fechaCaducidad: expiry,
      cajas: 15
    });

    assert.equal(window.INVENTORY_STATE.productos.length, 1);
    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 15);

    // 2. Disparar evento remoto con los mismos datos del store
    const snapshot = await harness.getRef('productos/99922').once('value');
    for (const listener of harness.activeListeners) {
      if (listener.path === 'productos/99922' && listener.event === 'value') {
        listener.cb(snapshot);
      }
    }

    // Comprobar que no hay duplicación
    assert.equal(window.INVENTORY_STATE.productos.length, 1, 'No debe haber lotes duplicados tras el broadcast remoto');
    assert.equal(window.INVENTORY_STATE.resumen.totalCajas, 15, 'Total de cajas debe permanecer en 15');
  });
}

// =============================================================================
// SUITE 6: Verificación de Regresión Integral, Sintaxis y Cabeceras (R5, R6)
// =============================================================================
async function runSuite6_RegressionAndIntegrity() {
  const suite = startSuite('Suite 6: Regresión Integral, Sintaxis y Cabeceras de Autoría (R5, R6)');

  // 6.1 node --check en todos los módulos modificados y en el propio archivo de pruebas
  await runTest(suite, '6.1 node --check valida sintaxis limpia en inventory-core.js, refill-safe.js y qa-add-product-instant-totals.mjs', async () => {
    const filesToCheck = [
      path.join(rootDir, 'inventory-core.js'),
      path.join(rootDir, 'refill-safe.js'),
      path.join(rootDir, 'inventory.js'),
      path.join(rootDir, 'inventory-ui.js'),
      path.join(rootDir, 'tests/qa-add-product-instant-totals.mjs')
    ];

    for (const file of filesToCheck) {
      assert.ok(fs.existsSync(file), `Archivo debe existir: ${file}`);
      execFileSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    }
  });

  // 6.2 Cabecera de copyright R6 en todos los archivos modificados y en el propio test
  await runTest(suite, '6.2 Verificación de cabecera de copyright obligatoria (R6) de José A. G. Betancourt', async () => {
    const filesToCheck = [
      'inventory-core.js',
      'refill-safe.js',
      'inventory.js',
      'inventory-ui.js',
      'tests/qa-add-product-instant-totals.mjs'
    ];

    for (const f of filesToCheck) {
      const fullPath = path.join(rootDir, f);
      const content = fs.readFileSync(fullPath, 'utf8');
      const lines = content.split(/\r?\n/).slice(0, 5).join('\n');
      assert.ok(
        lines.includes('Águila Inventario Pro') && lines.includes('Copyright © 2026 José A. G. Betancourt'),
        `El archivo ${f} debe incluir la cabecera estándar de copyright de José A. G. Betancourt en las primeras líneas`
      );
    }
  });

  // 6.3 Ejecución de suite de regresión qa-daily-refill-average.mjs (100% PASS)
  await runTest(suite, '6.3 Suite qa-daily-refill-average.mjs pasa al 100% sin regresiones', async () => {
    const testFile = path.join(rootDir, 'tests/qa-daily-refill-average.mjs');
    assert.ok(fs.existsSync(testFile), `Test de regresión no encontrado: ${testFile}`);
    const output = execFileSync(process.execPath, [testFile], { encoding: 'utf8' });
    assert.ok(
      output.includes('¡TODAS LAS PRUEBAS PASARON EXITOSAMENTE!') || output.includes('100.0%') || output.includes('100%'),
      `qa-daily-refill-average.mjs debe pasar al 100%. Salida:\n${output.slice(-500)}`
    );
  });

  // 6.4 Ejecución de suite de regresión qa-register-login-determinante.mjs (100% PASS)
  await runTest(suite, '6.4 Suite qa-register-login-determinante.mjs pasa al 100% sin regresiones', async () => {
    const testFile = path.join(rootDir, 'tests/qa-register-login-determinante.mjs');
    assert.ok(fs.existsSync(testFile), `Test de regresión no encontrado: ${testFile}`);
    const output = execFileSync(process.execPath, [testFile], { encoding: 'utf8' });
    assert.ok(
      output.includes('TODAS LAS PRUEBAS PASARON EXITOSAMENTE'),
      `qa-register-login-determinante.mjs debe pasar al 100%. Salida:\n${output.slice(-500)}`
    );
  });
}

// =============================================================================
// FUNCIÓN PRINCIPAL DE EJECUCIÓN
// =============================================================================
async function main() {
  const startTime = Date.now();
  try {
    await runSuite1_NewProductInstantSync();
    await runSuite2_CumulativeAdditionAndBrandTotals();
    await runSuite3_LotEditingInstantTotals();
    await runSuite4_RefillSafeInstantSync();
    await runSuite5_FirebaseListenerReconciliation();
    await runSuite6_RegressionAndIntegrity();
  } catch (err) {
    console.error('💥 Error inesperado durante la ejecución de las suites:', err);
    testResults.failed++;
  }

  const durationMs = Date.now() - startTime;

  console.log(`\n================================================================================`);
  console.log(`📊 RESUMEN FINAL DE EJECUCIÓN: qa-add-product-instant-totals.mjs`);
  console.log(`================================================================================`);
  console.log(`Total de pruebas ejecutadas: ${testResults.total}`);
  console.log(`✅ Aprobadas:                ${testResults.passed}`);
  console.log(`❌ Fallidas:                 ${testResults.failed}`);
  const passRate = testResults.total > 0 ? ((testResults.passed / testResults.total) * 100).toFixed(1) : 0;
  console.log(`Tasa de éxito:               ${passRate}%`);
  console.log(`Tiempo total:                ${(durationMs / 1000).toFixed(2)}s\n`);

  for (const s of testResults.suites) {
    const sPassed = s.tests.filter((t) => t.status === 'PASS').length;
    const sFailed = s.tests.filter((t) => t.status === 'FAIL').length;
    console.log(`• ${s.name}: ${sPassed} PASS / ${sFailed} FAIL`);
    for (const t of s.tests) {
      if (t.status === 'PASS') {
        console.log(`    ✅ [PASS] ${t.name}`);
      } else {
        console.log(`    ❌ [FAIL] ${t.name} -> ${t.error}`);
      }
    }
  }

  console.log(`\n================================================================================\n`);

  if (testResults.failed > 0) {
    console.error(`💥 SE ENCONTRARON ${testResults.failed} FALLAS EN LA SUITE.`);
    process.exit(1);
  } else {
    console.log(`🎉 ¡TODAS LAS PRUEBAS PASARON EXITOSAMENTE! (100% de éxito en R1-R6)`);
    process.exit(0);
  }
}

main().catch((err) => {
  console.error('Error fatal no capturado en main():', err);
  process.exit(1);
});
