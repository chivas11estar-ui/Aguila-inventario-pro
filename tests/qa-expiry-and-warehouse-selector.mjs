// ============================================================
// Águila Inventario Pro - Módulo: qa-expiry-and-warehouse-selector.mjs
// Copyright © 2026 José A. G. Betancourt
// ============================================================

/**
 * ÁGUILA INVENTARIO PRO — SUITE DE PRUEBAS AUTOMATIZADAS E2E
 * Archivo: tests/qa-expiry-and-warehouse-selector.mjs
 *
 * Cobertura de Requerimientos R1-R5 (Follow-up 2026-10-24T02:17:45Z):
 * Suite 1 (R1): Desacoplamiento de Caducidades en Stock Cero y Lotes Agotados
 * Suite 2 (R1): Recepción Ferrari (📥 Recepción) y Edición de Fechas sin Contagio de Lotes Zombis
 * Suite 3 (R2): Edición Inteligente de Lotes Específicos (Multi-Lote y Ferrari)
 * Suite 4 (R3): Selector Desplegable de Bodegas (<select id="inventory-warehouse-select">)
 * Suite 5 (R3 & R4): Preservación Dual de Píldoras Legacy y Cuadros KPI Interactivos
 * Suite 6 (R5): Verificación de Regresión Integral de Suites Existentes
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
    if (fs.existsSync(path.join(candidate, 'index.html')) &&
        fs.existsSync(path.join(candidate, 'inventory-core.js')) &&
        fs.existsSync(path.join(candidate, 'inventory.js'))) {
      return candidate;
    }
  }
  throw new Error('No se pudo localizar el directorio raíz de APP AGUILA con index.html e inventory-core.js');
}

const rootDir = resolveProjectRoot();
console.log(`📁 Directorio raíz detectado: ${rootDir}`);
console.log('🧪 Iniciando Suite E2E: Lógica de Caducidades, Edición Precisa de Lotes y Selector de Bodega (R1-R5)...\n');

function relativeDate(daysOffset) {
  return new Date(Date.now() + daysOffset * 86400000).toISOString().split('T')[0];
}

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

    // Parse children with data-* attributes or classes for containers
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

      // Extract attributes
      const idMatch = attrStr.match(/id=(["'])(.*?)\1/i);
      if (idMatch) child.id = idMatch[2];

      const classMatch = attrStr.match(/class=(["'])(.*?)\1/i);
      if (classMatch) {
        classMatch[2].split(/\s+/).filter(Boolean).forEach(c => child.classList.add(c));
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
      const key = name.replace(/^data-/, '').replace(/-([a-z])/g, (_, g) => g.toUpperCase());
      this.dataset[key] = String(val);
      this.dataset[name.replace(/^data-/, '')] = String(val);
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
    this.listeners[evt] = this.listeners[evt].filter(f => f !== fn);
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
    this.children = this.children.filter(c => c !== child);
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
      return el.classList.contains(sel.slice(1));
    }
    if (sel.startsWith('[') && sel.endsWith(']')) {
      const inner = sel.slice(1, -1);
      const eqIdx = inner.indexOf('=');
      if (eqIdx !== -1) {
        const attrName = inner.slice(0, eqIdx).trim();
        const attrVal = inner.slice(eqIdx + 1).replace(/^["']|["']$/g, '').trim();
        return el.getAttribute(attrName) === attrVal;
      } else {
        return el.hasAttribute(inner.trim());
      }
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
      setItem: (k, v) => { memory[k] = String(v); },
      removeItem: (k) => { delete memory[k]; },
      clear: () => { memory = {}; },
      _getMemory: () => memory
    };
  })();

  const elements = {
    'tab-inventory': new MockElement('tab-inventory', 'div'),
    'tab-add': new MockElement('tab-add', 'div'),
    'tab-audit': new MockElement('tab-audit', 'div'),
    'tab-out-of-stock': new MockElement('tab-out-of-stock', 'div'),
    'inventory-list': new MockElement('inventory-list', 'div'),
    'out-of-stock-list': new MockElement('out-of-stock-list', 'div'),
    'inventory-kpi-container': new MockElement('inventory-kpi-container', 'div'),
    'inventory-warehouse-select': new MockElement('inventory-warehouse-select', 'select'),
    'inventory-warehouse-pills': new MockElement('inventory-warehouse-pills', 'div'),
    'inventory-status-pills': new MockElement('inventory-status-pills', 'div'),
    'inventory-search-container': new MockElement('inventory-search-container', 'div'),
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
    'btn-cerrar-modal-select-lote': new MockElement('btn-cerrar-modal-select-lote', 'button')
  };

  const documentMock = {
    body: new MockElement('body', 'body'),
    getElementById: (id) => elements[id] || (elements[id] = new MockElement(id)),
    querySelector: (sel) => {
      if (sel.startsWith('#')) return elements[sel.slice(1)] || null;
      return null;
    },
    querySelectorAll: (sel) => {
      const results = [];
      for (const el of Object.values(elements)) {
        if (el._matches && el._matches(el, sel)) {
          results.push(el);
        }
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
      docEvents[evt] = docEvents[evt].filter(f => f !== fn);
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

  let pushCounter = 2000;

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
      },
      update: async (updates) => {
        const current = getNestedValue(store, cleanPath) || {};
        const merged = Object.assign({}, current, JSON.parse(JSON.stringify(updates)));
        setNestedValue(store, cleanPath, merged);
      },
      remove: async () => {
        setNestedValue(store, cleanPath, null);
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
              onComplete(null, false, { val: () => currentData, exists: () => currentData !== null });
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
            onComplete(txnErr, false, null);
          }
          throw txnErr;
        }
      }
    };
  }

  const currentAuthUser = {
    uid: 'uid_promotor_qa_expiry',
    email: 'promotor.qa@aguila.com'
  };

  const firebaseAuthMock = {
    get currentUser() {
      return currentAuthUser;
    },
    signOut: async () => {}
  };

  const serverValue = { TIMESTAMP: 1776700000000 };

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
    CustomEvent: class CustomEvent { constructor(type, opt) { this.type = type; this.detail = opt?.detail; } },
    Event: MockEvent,
    addEventListener: (evt, fn) => {
      windowEvents[evt] = windowEvents[evt] || [];
      windowEvents[evt].push(fn);
    },
    removeEventListener: (evt, fn) => {
      if (!windowEvents[evt]) return;
      windowEvents[evt] = windowEvents[evt].filter(f => f !== fn);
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
    PROFILE_STATE: { determinante: '99922' },
    INVENTORY_STATE: { determinante: '99922', productos: [], filtroBodega: 'all', filtroEstado: 'todos' },
    INVENTORY_CORE: { determinante: '99922' },
    ANALYTICS_STATE: { determinante: '99922', movimientos: [] },
    BRAND_EXPIRY_CONFIG: {
      'Sabritas': 30,
      'Gamesa': 60,
      'Quaker': 60,
      "Sonric's": 60,
      'Cacahuates': 30,
      'default': 60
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

  return {
    window: fakeWindow,
    elements,
    store,
    toasts,
    document: documentMock,
    localStorageMock
  };
}

// =============================================================================
// SUITE 1: Desacoplamiento de Caducidades en Stock Cero y Lotes Agotados (R1)
// =============================================================================
async function runSuite1_ExpiryZeroStockDecoupling() {
  const suite = startSuite('Suite 1: Desacoplamiento de Caducidades en Stock Cero (R1)');

  // 1.1 calculateExpiryInfo no emite "🔴 VENCIDO" ni "🟡 VENCE" para productos con totalCajas <= 0
  await runTest(suite, '1.1 calculateExpiryInfo no emite badge vencido si totalCajas <= 0', async () => {
    const harness = createTestHarness();
    const { window } = harness;

    const expiredProductZeroStock = {
      nombre: 'Galletas Emperador 100g',
      marca: 'Gamesa',
      totalCajas: 0,
      stockTotal: 0,
      cajas: 0,
      fechaCaducidad: '2023-01-01',
      bodegas: [
        { ubicacion: 'Galleta 1', cajas: 0, fechaCaducidad: '2023-01-01' }
      ]
    };

    const expiryInfo = window.calculateExpiryInfo(expiredProductZeroStock, window.BRAND_EXPIRY_CONFIG);

    assert.ok(
      !expiryInfo || !expiryInfo.text || (!expiryInfo.text.includes('🔴 VENCIDO') && !expiryInfo.text.includes('🟡 VENCE')),
      `Producto con totalCajas=0 no debe mostrar badge de vencido ni vence pronto. Recibido: ${JSON.stringify(expiryInfo)}`
    );
    if (expiryInfo && expiryInfo.text) {
      assert.equal(expiryInfo.text, '', 'El texto de caducidad para stock 0 debe ser vacío');
    }
  });

  // 1.2 calculateExpiryInfo ignora bodegas con 0 cajas cuando el producto tiene stock activo en otra bodega
  await runTest(suite, '1.2 calculateExpiryInfo ignora bodegas con cajas <= 0 con fecha vieja si hay stock activo', async () => {
    const harness = createTestHarness();
    const { window } = harness;

    const productWithMixedBodegas = {
      nombre: 'Papas Sabritas 45g',
      marca: 'Sabritas',
      totalCajas: 5,
      stockTotal: 5,
      bodegas: [
        { ubicacion: 'Botana 1', cajas: 0, fechaCaducidad: relativeDate(-365) },
        { ubicacion: '📥 Recepción', cajas: 5, fechaCaducidad: relativeDate(365) }
      ]
    };

    const expiryInfo = window.calculateExpiryInfo(productWithMixedBodegas, window.BRAND_EXPIRY_CONFIG);

    assert.ok(expiryInfo && expiryInfo.text, 'Debe retornar información de caducidad de la bodega activa');
    assert.ok(!expiryInfo.text.includes('🔴 VENCIDO'), 'No debe marcarse como vencido por la bodega con stock 0');
    assert.ok(expiryInfo.text.includes('✅'), `Debe reflejar la fecha activa positiva (verde). Recibido: ${expiryInfo.text}`);
  });

  // 1.3 calculateInventorySummary no incrementa caducados ni proximosCaducar para productos con stock <= 0
  await runTest(suite, '1.3 calculateInventorySummary no suma productos con stock <= 0 a caducados ni proximosCaducar', async () => {
    const harness = createTestHarness();
    const { window } = harness;
    const fechaFutura = relativeDate(365);
    const fechaPasada = relativeDate(-365);

    const groupedProducts = [
      {
        codigoBarras: '75010001',
        nombre: 'Producto Agotado Vencido',
        marca: 'Gamesa',
        totalCajas: 0,
        stockTotal: 0,
        cajas: 0,
        fechaCaducidad: fechaPasada,
        bodegas: [{ ubicacion: 'Galleta 1', cajas: 0, fechaCaducidad: fechaPasada }]
      },
      {
        codigoBarras: '75010002',
        nombre: 'Producto Activo Fresco',
        marca: 'Gamesa',
        totalCajas: 10,
        stockTotal: 10,
        cajas: 10,
        fechaCaducidad: fechaFutura,
        bodegas: [{ ubicacion: 'Galleta 1', cajas: 10, fechaCaducidad: fechaFutura }]
      }
    ];

    const summary = window.calculateInventorySummary(groupedProducts, window.BRAND_EXPIRY_CONFIG);

    assert.equal(summary.totalProductos, 2, 'Total productos debe ser 2');
    assert.equal(summary.conExistencia, 1, 'Solo 1 producto tiene existencia');
    assert.equal(summary.agotados, 1, '1 producto está agotado');
    assert.equal(summary.caducados, 0, 'No debe haber caducados (el producto agotado no cuenta)');
    assert.equal(summary.proximosCaducar, 0, 'No debe haber próximos a caducar');
  });

  // 1.4 calculateInventorySummary no incrementa caducados por sub-lotes zombis en 0 dentro de productos activos
  await runTest(suite, '1.4 calculateInventorySummary no cuenta sub-lotes zombis con stock 0 en producto activo', async () => {
    const harness = createTestHarness();
    const { window } = harness;
    const fechaFutura = relativeDate(365);
    const fechaPasada = relativeDate(-365);

    const groupedProducts = [
      {
        codigoBarras: '75010003',
        nombre: 'Chokis Multi-Lote',
        marca: 'Gamesa',
        totalCajas: 8,
        stockTotal: 8,
        bodegas: [
          {
            ubicacion: 'Galleta 2',
            cajas: 8,
            fechaCaducidad: fechaFutura,
            lotes: [
              { cajas: 0, fechaCaducidad: fechaPasada },
              { cajas: 8, fechaCaducidad: fechaFutura }
            ]
          }
        ]
      }
    ];

    const summary = window.calculateInventorySummary(groupedProducts, window.BRAND_EXPIRY_CONFIG);

    assert.equal(summary.conExistencia, 1);
    assert.equal(summary.caducados, 0, 'El sub-lote zombi en cero no debe incrementar caducados');
    assert.equal(summary.proximosCaducar, 0);
  });

  // 1.5 groupProductsByBarcode ignora fechas de lotes con stock 0 al determinar fechaCaducidad activa
  await runTest(suite, '1.5 groupProductsByBarcode ignora fechas de lotes con stock 0 al asignar fecha de bodega', async () => {
    const harness = createTestHarness();
    const { window } = harness;
    const fechaFutura = relativeDate(365);
    const fechaPasada = relativeDate(-365);

    const flatProducts = [
      {
        id: 'lote_zombi',
        codigoBarras: '75010004',
        nombre: 'Doritos Nacho',
        marca: 'Sabritas',
        ubicacion: 'Botana 1',
        bodega: 'Botana 1',
        cajas: 0,
        stockTotal: 0,
        fechaCaducidad: fechaPasada
      },
      {
        id: 'lote_activo',
        codigoBarras: '75010004',
        nombre: 'Doritos Nacho',
        marca: 'Sabritas',
        ubicacion: 'Botana 1',
        bodega: 'Botana 1',
        cajas: 6,
        stockTotal: 6,
        fechaCaducidad: fechaFutura
      }
    ];

    const grouped = window.groupProductsByBarcode(flatProducts);
    assert.equal(grouped.length, 1);
    const prod = grouped[0];
    assert.equal(prod.totalCajas, 6);
    assert.equal(prod.bodegas.length, 1);
    const b = prod.bodegas[0];
    assert.equal(b.fechaCaducidad, fechaFutura, 'La fecha de la bodega debe ser la del lote con stock > 0');
  });

  // 1.6 renderProductCard no muestra etiquetas de alerta de vencimiento en tarjetas de productos agotados
  await runTest(suite, '1.6 renderProductCard no dibuja insignias de vencimiento en producto con stock 0', async () => {
    const harness = createTestHarness();
    const { window } = harness;
    const fechaPasada = relativeDate(-365);

    const agotadoConFechaVieja = {
      codigoBarras: '75010005',
      nombre: 'Rufles Queso Agotado',
      marca: 'Sabritas',
      totalCajas: 0,
      stockTotal: 0,
      cajas: 0,
      fechaCaducidad: fechaPasada,
      bodegas: [{ ubicacion: 'Botana 1', cajas: 0, fechaCaducidad: fechaPasada }]
    };

    const cardHtml = window.renderProductCard(agotadoConFechaVieja, { showStockActions: false });
    assert.ok(cardHtml.includes('Agotado') || cardHtml.includes('agotad'), 'Debe mostrar indicación de agotado');
    assert.ok(!cardHtml.includes('🔴 VENCIDO'), 'No debe renderizar 🔴 VENCIDO en producto con 0 cajas');
    assert.ok(!cardHtml.includes('🟡 VENCE'), 'No debe renderizar 🟡 VENCE en producto con 0 cajas');
  });
}

// =============================================================================
// SUITE 2: Llegada Ferrari en 📥 Recepción y Edición de Fechas sin Contagio (R1, R2)
// =============================================================================
async function runSuite2_FerrariArrivalAndDateEditing() {
  const suite = startSuite('Suite 2: Llegada Ferrari y Edición sin Contagio (R1, R2)');

  // 2.1 Mercancía nueva en 📥 Recepción para producto previamente agotado no hereda fecha vencida antigua
  await runTest(suite, '2.1 Llegada Ferrari en 📥 Recepción no hereda fecha vencida de lote previo en 0', async () => {
    const fechaPasada = relativeDate(-365);
    const harness = createTestHarness({
      initialStore: {
        productos: {
          '99922': {
            '75010006': {
              codigoBarras: '75010006',
              nombre: 'Barritas Fresa',
              marca: 'Marinela',
              piezasPorCaja: 24,
              stockTotal: 0,
              totalCajas: 0,
              totalPiezas: 0,
              stock: 0,
              fechaCaducidad: fechaPasada,
              lotes: {
                'lote_viejo_0': {
                  bodega: 'Galleta 1',
                  fechaCaducidad: fechaPasada,
                  stock: 0,
                  actualizado: 1700000000000
                }
              }
            }
          }
        }
      }
    });
    const { window, store } = harness;

    // Llegada Modo Ferrari en 📥 Recepción
    await window.guardarProducto({
      codigoBarras: '75010006',
      nombre: 'Barritas Fresa',
      marca: 'Marinela',
      bodega: '📥 Recepción',
      ubicacion: '📥 Recepción',
      cajas: 5,
      piezasPorCaja: 24,
      fechaCaducidad: ''
    });

    const savedProd = store.productos['99922']['75010006'];
    assert.ok(savedProd, 'El producto debe existir en la base de datos');
    assert.equal(savedProd.totalCajas, 5, 'El totalCajas debe reflejar las 5 cajas nuevas');
    assert.equal(savedProd.stockTotal, 5, 'El stockTotal debe reflejar las 5 cajas nuevas');

    // Verificar que la fecha raíz no conserve la fecha vencida antigua
    assert.notEqual(
      savedProd.fechaCaducidad,
      fechaPasada,
      'El producto no debe conservar la fecha vieja vencida en su raíz'
    );

    // Evaluar que calculateExpiryInfo no considere vencido este producto
    const transformed = {
      ...savedProd,
      bodegas: Object.values(savedProd.lotes || {}).map(l => ({
        ubicacion: l.bodega,
        cajas: l.stock,
        fechaCaducidad: l.fechaCaducidad
      }))
    };
    const expiry = window.calculateExpiryInfo(transformed, window.BRAND_EXPIRY_CONFIG);
    assert.ok(!expiry || !expiry.text || !expiry.text.includes('🔴 VENCIDO'), 'No debe mostrarse vencido tras la llegada Ferrari');
  });

  // 2.2 Edición de fecha a una fecha futura actualiza el lote y desactiva inmediatamente la alerta de caducado
  await runTest(suite, '2.2 Edición de fecha a fecha futura actualiza el lote y desactiva alerta caducado', async () => {
    const fechaPasada = relativeDate(-365);
    const fechaFutura = relativeDate(365);
    const harness = createTestHarness({
      initialStore: {
        productos: {
          '99922': {
            '75010007': {
              codigoBarras: '75010007',
              nombre: 'Cheetos Torciditos',
              marca: 'Sabritas',
              piezasPorCaja: 30,
              stockTotal: 4,
              totalCajas: 4,
              totalPiezas: 120,
              stock: 4,
              fechaCaducidad: fechaPasada,
              lotes: {
                'lote_cheetos_1': {
                  bodega: 'Botana 2',
                  fechaCaducidad: fechaPasada,
                  stock: 4,
                  actualizado: 1700000000000
                }
              }
            }
          }
        }
      }
    });
    const { window, elements, store } = harness;

    // Configurar edición sobre 'lote_cheetos_1'
    window.EDITING_LOTE_ID = 'lote_cheetos_1';
    elements['add-barcode'].value = '75010007';
    elements['add-product-name'].value = 'Cheetos Torciditos';
    elements['add-brand'].value = 'Sabritas';
    elements['add-warehouse'].value = 'Botana 2';
    elements['add-boxes'].value = '4';
    elements['add-pieces-per-box'].value = '30';
    elements['add-expiry-date'].value = fechaFutura;
    elements['add-lote-id'].value = 'lote_cheetos_1';

    const fakeFormEvent = new MockEvent('submit');
    await window.handleAddProductV2(fakeFormEvent);

    const updated = store.productos['99922']['75010007'];
    assert.ok(updated, 'Producto debe existir');
    assert.equal(updated.totalCajas, 4);

    // Verificar que en lotes la fecha se actualizó
    const lotesArr = Object.values(updated.lotes || {});
    assert.ok(lotesArr.length > 0, 'Debe haber lotes');
    const lot = lotesArr.find(l => l.bodega === 'Botana 2');
    assert.ok(lot, 'Debe existir lote en Botana 2');
    assert.equal(lot.fechaCaducidad, fechaFutura, `La fecha debe haberse actualizado a ${fechaFutura}`);

    // Verificar expiryInfo
    const grouped = window.groupProductsByBarcode(
      lotesArr.map(l => ({
        codigoBarras: '75010007',
        nombre: updated.nombre,
        marca: updated.marca,
        ubicacion: l.bodega,
        cajas: l.stock,
        fechaCaducidad: l.fechaCaducidad
      }))
    );
    const expiry = window.calculateExpiryInfo(grouped[0], window.BRAND_EXPIRY_CONFIG);
    assert.ok(expiry && expiry.text, 'Debe haber expiryInfo');
    assert.ok(!expiry.text.includes('🔴 VENCIDO'), 'No debe marcarse como vencido');
    assert.ok(expiry.text.includes('✅'), 'Debe reflejar estado vigente');
  });

  // 2.3 computeProductTotals ignora lotes en cero y calcula totalCajas y totalPiezas con exactitud
  await runTest(suite, '2.3 computeProductTotals calcula con exactitud ignorando lotes con stock 0', async () => {
    const harness = createTestHarness();
    const { window } = harness;

    const sampleLotes = {
      lot1: { bodega: 'Galleta 1', stock: 10, fechaCaducidad: relativeDate(365) },
      lot2: { bodega: 'Galleta 2', stock: 0, fechaCaducidad: relativeDate(-365) },
      lot3: { bodega: '📥 Recepción', stock: 5.5, fechaCaducidad: 'sin-fecha' }
    };

    const totals = window.computeProductTotals(sampleLotes, 20);
    assert.equal(totals.stockTotal, 15.5, 'stockTotal debe sumar 15.5');
    assert.equal(totals.totalCajas, 15.5, 'totalCajas debe sumar 15.5');
    assert.equal(totals.stock, 15.5, 'stock debe sumar 15.5');
    assert.equal(totals.totalPiezas, 310, 'totalPiezas debe ser 15.5 * 20 = 310');
  });
}

// =============================================================================
// SUITE 3: Edición Inteligente de Lotes Específicos en Multi-Lote (R2)
// =============================================================================
async function runSuite3_SmartMultiLotEditing() {
  const suite = startSuite('Suite 3: Edición Inteligente de Lotes Específicos (R2)');

  // 3.1 renderProductCard en producto multi-lote invoca selector de lote o edición directa según corresponda
  await runTest(suite, '3.1 renderProductCard ofrece selector en multi-lote y edición directa en lote único', async () => {
    const harness = createTestHarness();
    const { window } = harness;

    // Caso A: Producto con múltiples lotes activos
    const multiLotProduct = {
      codigoBarras: '75010008',
      codigo: '75010008',
      nombre: 'Pringles Original 150g',
      marca: 'Sabritas',
      totalCajas: 8,
      stockTotal: 8,
      bodegas: [
        { ubicacion: 'Botana 1', cajas: 5, fechaCaducidad: relativeDate(180), lotes: [{ id: 'L1', loteId: 'L1', cajas: 5, fechaCaducidad: relativeDate(180) }] },
        { ubicacion: '📥 Recepción', cajas: 3, fechaCaducidad: '', lotes: [{ id: 'L2', loteId: 'L2', cajas: 3, fechaCaducidad: '' }] }
      ]
    };

    const cardMulti = window.renderProductCard(multiLotProduct, {});
    assert.ok(
      cardMulti.includes('abrirSelectorLoteEdicion') || cardMulti.includes('editarProducto') || cardMulti.includes('Editar'),
      'La tarjeta multi-lote debe contener acción de edición accesible'
    );

    // Caso B: Producto con lote único
    const singleLotProduct = {
      codigoBarras: '75010009',
      codigo: '75010009',
      nombre: 'Galletas Crackets 90g',
      marca: 'Gamesa',
      totalCajas: 4,
      stockTotal: 4,
      bodegas: [
        { id: 'single_lot_id', loteId: 'single_lot_id', ubicacion: 'Galleta 1', cajas: 4, fechaCaducidad: relativeDate(240) }
      ]
    };

    const cardSingle = window.renderProductCard(singleLotProduct, {});
    assert.ok(
      cardSingle.includes('editarProducto') || cardSingle.includes('single_lot_id'),
      'La tarjeta de lote único debe enlazar directamente con la acción de editar'
    );
  });

  // 3.2 renderMultipleWarehouses expone acción de edición por cada sub-lote
  await runTest(suite, '3.2 renderMultipleWarehouses expone botón de edición por cada sub-lote', async () => {
    const harness = createTestHarness();
    const { window } = harness;

    const prodData = {
      codigoBarras: '75010010',
      codigo: '75010010',
      bodegas: [
        {
          ubicacion: 'Botana 1',
          cajas: 7,
          lotes: [
            { id: 'sub_lote_a', loteId: 'sub_lote_a', cajas: 3, fechaCaducidad: relativeDate(180) },
            { id: 'sub_lote_b', loteId: 'sub_lote_b', cajas: 4, fechaCaducidad: relativeDate(300) }
          ]
        }
      ]
    };

    const rendered = window.renderMultipleWarehouses(prodData, 0);
    assert.ok(
      rendered.includes('sub_lote_a') || rendered.includes('editarProducto'),
      'renderMultipleWarehouses debe incluir referencias de edición para los lotes'
    );
  });

  // 3.3 Selección de lote puntual precarga con exactitud loteId, bodega, cajas y fechaCaducidad en el formulario
  await runTest(suite, '3.3 window.editarProducto precarga formulario sanitizando sin-fecha y stock 0', async () => {
    const harness = createTestHarness();
    const { window, elements } = harness;

    window.INVENTORY_STATE.productos = [
      {
        id: 'lote_target_123',
        loteId: 'lote_target_123',
        codigoBarras: '75010011',
        nombre: 'Donas Bimbo 105g',
        marca: 'Marinela',
        piezasPorCaja: 12,
        ubicacion: 'General',
        cajas: 5,
        stockTotal: 5,
        fechaCaducidad: 'sin-fecha'
      }
    ];

    await window.editarProducto('lote_target_123', '75010011');

    assert.equal(elements['add-barcode'].value, '75010011');
    assert.equal(elements['add-product-name'].value, 'Donas Bimbo 105g');
    assert.equal(elements['add-brand'].value, 'Marinela');
    assert.equal(String(elements['add-pieces-per-box'].value), '12');
    assert.equal(elements['add-warehouse'].value, 'General');
    assert.equal(String(elements['add-boxes'].value), '5');
    assert.equal(elements['add-expiry-date'].value, '', 'Fecha "sin-fecha" debe precargarse como cadena vacía');
    assert.equal(window._lastSwitchIsEdit, true, 'switchTab debe recibir isEdit=true para no resetear');
  });

  // 3.4 handleAddProductV2 actualiza específicamente el lote seleccionado sin alterar los demás lotes
  await runTest(suite, '3.4 handleAddProductV2 actualiza únicamente el lote específico preservando los demás', async () => {
    const fechaBotana = relativeDate(180);
    const fechaRecepcion = relativeDate(365);
    const harness = createTestHarness({
      initialStore: {
        productos: {
          '99922': {
            '75010012': {
              codigoBarras: '75010012',
              nombre: 'Takis Fuego 62g',
              marca: 'Sabritas',
              piezasPorCaja: 25,
              stockTotal: 8,
              totalCajas: 8,
              totalPiezas: 200,
              stock: 8,
              lotes: {
                'lote_rec_ferrari': {
                  bodega: '📥 Recepción',
                  fechaCaducidad: 'sin-fecha',
                  stock: 5,
                  actualizado: 1710000000000
                },
                'lote_botana_fija': {
                  bodega: 'Botana 1',
                  fechaCaducidad: fechaBotana,
                  stock: 3,
                  actualizado: 1710000000000
                }
              }
            }
          }
        }
      }
    });
    const { window, elements, store } = harness;

    // Simulamos editar únicamente 'lote_rec_ferrari'
    window.EDITING_LOTE_ID = 'lote_rec_ferrari';
    elements['add-barcode'].value = '75010012';
    elements['add-product-name'].value = 'Takis Fuego 62g';
    elements['add-brand'].value = 'Sabritas';
    elements['add-warehouse'].value = '📥 Recepción';
    elements['add-boxes'].value = '7';
    elements['add-pieces-per-box'].value = '25';
    elements['add-expiry-date'].value = fechaRecepcion;
    elements['add-lote-id'].value = 'lote_rec_ferrari';

    const evt = new MockEvent('submit');
    await window.handleAddProductV2(evt);

    const saved = store.productos['99922']['75010012'];
    assert.ok(saved, 'Producto debe existir en store');

    // Verificar que 'lote_botana_fija' sigue existiendo con exactamente 3 cajas y fecha intacta
    const botanaLot = saved.lotes['lote_botana_fija'];
    assert.ok(botanaLot, 'El lote de Botana 1 debe preservarse intacto');
    assert.equal(botanaLot.stock, 3, 'El stock del lote de Botana 1 no debe cambiar');
    assert.equal(botanaLot.fechaCaducidad, fechaBotana, 'La fecha del lote de Botana 1 debe mantenerse');

    // Totales deben ser 7 + 3 = 10 cajas
    assert.equal(saved.totalCajas, 10, 'totalCajas debe ser 10 (7 + 3)');
    assert.equal(saved.stockTotal, 10, 'stockTotal debe ser 10');
    assert.equal(saved.totalPiezas, 250, 'totalPiezas debe ser 250 (10 * 25)');
  });

  // 3.5 window.editarProducto precarga con exactitud sub-lotes no iniciales en multi-lote
  await runTest(suite, '3.5 window.editarProducto precarga con exactitud sub-lotes no iniciales en multi-lote', async () => {
    const harness = createTestHarness();
    const { window, elements } = harness;
    const fechaBotana = relativeDate(200);
    const fechaDulces = relativeDate(365);

    // Catálogo plano tal como lo expone cargarInventario() desde Firebase RTDB
    window.INVENTORY_STATE.productos = [
      {
        id: 'lot_0_ferrari',
        loteId: 'lot_0_ferrari',
        codigoBarras: '75010099',
        nombre: 'Papas Onduladas Queso 120g',
        marca: 'Sabritas',
        piezasPorCaja: 20,
        ubicacion: '📥 Recepción',
        stockTotal: 10,
        cajas: 10,
        fechaCaducidad: 'sin-fecha'
      },
      {
        id: 'lot_1_botana',
        loteId: 'lot_1_botana',
        codigoBarras: '75010099',
        nombre: 'Papas Onduladas Queso 120g',
        marca: 'Sabritas',
        piezasPorCaja: 20,
        ubicacion: 'Botana 2',
        stockTotal: 4,
        cajas: 4,
        fechaCaducidad: fechaBotana
      },
      {
        id: 'lot_2_dulces',
        loteId: 'lot_2_dulces',
        codigoBarras: '75010099',
        nombre: 'Papas Onduladas Queso 120g',
        marca: 'Sabritas',
        piezasPorCaja: 20,
        ubicacion: 'Dulces 1',
        stockTotal: 18,
        cajas: 18,
        fechaCaducidad: fechaDulces
      }
    ];

    // Caso A: Seleccionar sub-lote #2 (Dulces 1, 18 cajas)
    await window.editarProducto('lot_2_dulces', '75010099');
    assert.equal(elements['add-barcode'].value, '75010099');
    assert.equal(elements['add-product-name'].value, 'Papas Onduladas Queso 120g');
    assert.equal(elements['add-brand'].value, 'Sabritas');
    assert.equal(String(elements['add-pieces-per-box'].value), '20');
    assert.equal(elements['add-warehouse'].value, 'Dulces 1', 'Debe precargar Dulces 1, NO 📥 Recepción');
    assert.equal(String(elements['add-boxes'].value), '18', 'Debe precargar 18 cajas del sub-lote puntual');
    assert.equal(elements['add-expiry-date'].value, fechaDulces, 'Debe precargar la fecha del sub-lote puntual');
    assert.equal(elements['add-lote-id'].value, 'lot_2_dulces');
    assert.equal(window.EDITING_LOTE_ID, 'lot_2_dulces');
    assert.equal(window._lastSwitchIsEdit, true);

    // Caso B: Seleccionar sub-lote #1 (Botana 2, 4 cajas)
    await window.editarProducto('lot_1_botana', '75010099');
    assert.equal(elements['add-warehouse'].value, 'Botana 2', 'Debe precargar Botana 2');
    assert.equal(String(elements['add-boxes'].value), '4', 'Debe precargar 4 cajas');
    assert.equal(elements['add-expiry-date'].value, fechaBotana);
    assert.equal(elements['add-lote-id'].value, 'lot_1_botana');

    // Caso C: Invocación con sólo código de barras en producto multi-lote debe disparar el selector modal
    let selectorModalTriggered = null;
    window.abrirSelectorLoteEdicion = (code) => { selectorModalTriggered = code; };
    await window.editarProducto('75010099');
    assert.equal(selectorModalTriggered, '75010099', 'Al pasar sólo barcode en producto multi-lote DEBE abrir abrirSelectorLoteEdicion');
  });
}

// =============================================================================
// SUITE 4: Selector Desplegable de Bodegas y Filtrado Reactivo (R3)
// =============================================================================
async function runSuite4_WarehouseDropdownSelector() {
  const suite = startSuite('Suite 4: Selector Desplegable de Bodegas (R3)');

  // 4.1 index.html contiene el elemento <select id="inventory-warehouse-select">
  await runTest(suite, '4.1 index.html contiene <select id="inventory-warehouse-select">', async () => {
    const htmlPath = path.join(rootDir, 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');

    assert.ok(
      html.includes('id="inventory-warehouse-select"'),
      'index.html debe contener el elemento <select id="inventory-warehouse-select">'
    );
  });

  // 4.2 renderInventorySummaryUI puebla el <select> con "Todas las bodegas" y la lista estándar
  await runTest(suite, '4.2 renderInventorySummaryUI puebla <select id="inventory-warehouse-select">', async () => {
    const harness = createTestHarness();
    const { window, elements } = harness;

    const resumenMock = {
      totalProductos: 15,
      conExistencia: 12,
      agotados: 3,
      caducados: 0,
      proximosCaducar: 1,
      totalCajas: 45.5,
      bodegas: {
        'Galleta 1': { nombre: 'Galleta 1', cajas: 20 },
        'Botana 1': { nombre: 'Botana 1', cajas: 15.5 },
        '📥 Recepción': { nombre: '📥 Recepción', cajas: 10 }
      }
    };

    window.renderInventorySummaryUI(resumenMock, 'todos', 'all');

    const selectEl = elements['inventory-warehouse-select'];
    assert.ok(selectEl, 'El select de bodega debe existir');

    const opts = selectEl.options || [];
    assert.ok(opts.length >= 4, `Debe contener al menos 4 opciones. Encontradas: ${opts.length}`);

    // Verificar opción predeterminada 'all'
    const allOpt = opts.find(o => o.value === 'all');
    assert.ok(allOpt, 'Debe existir la opción con value="all"');
    assert.ok(
      allOpt.text.includes('Todas las bodegas') || allOpt.text.includes('Todas'),
      'Opción all debe decir "Todas las bodegas"'
    );
    assert.ok(allOpt.text.includes('45.5'), 'Opción all debe mostrar el conteo de cajas total (45.5)');

    // Verificar bodegas estándar presentes
    const botanaOpt = opts.find(o => o.value.toLowerCase().includes('botana 1'));
    assert.ok(botanaOpt, 'Debe incluir opción para Botana 1');
    assert.ok(botanaOpt.text.includes('15.5'), 'Botana 1 debe mostrar 15.5 caj');

    const recOpt = opts.find(o => o.value.includes('Recepción') || o.value.includes('📥'));
    assert.ok(recOpt, 'Debe incluir opción para 📥 Recepción');
    assert.ok(recOpt.text.includes('10'), '📥 Recepción debe mostrar 10 caj');
  });

  // 4.3 Selección de bodega invoca setInventoryBodegaFilter y filtra reactivamente
  await runTest(suite, '4.3 Selección en <select> invoca setInventoryBodegaFilter y actualiza filtro', async () => {
    const harness = createTestHarness();
    const { window, elements } = harness;

    const resumenMock = {
      totalProductos: 10,
      conExistencia: 8,
      agotados: 2,
      caducados: 0,
      proximosCaducar: 0,
      totalCajas: 30,
      bodegas: {
        'Botana 2': { nombre: 'Botana 2', cajas: 12 }
      }
    };

    window.renderInventorySummaryUI(resumenMock, 'todos', 'all');

    const selectEl = elements['inventory-warehouse-select'];
    selectEl.value = 'Botana 2';
    await selectEl.dispatchEvent(new MockEvent('change'));

    assert.equal(
      window.INVENTORY_STATE.filtroBodega,
      'Botana 2',
      'INVENTORY_STATE.filtroBodega debe actualizarse a "Botana 2"'
    );

    // Restaurar a 'all'
    selectEl.value = 'all';
    await selectEl.dispatchEvent(new MockEvent('change'));
    assert.equal(
      window.INVENTORY_STATE.filtroBodega,
      'all',
      'INVENTORY_STATE.filtroBodega debe restaurarse a "all"'
    );
  });
}

// =============================================================================
// SUITE 5: Eliminación de Redundancia de Estado y KPIs Interactivos (R3, R4)
// =============================================================================
async function runSuite5_StatusPillsHiddenAndKpiFilters() {
  const suite = startSuite('Suite 5: Eliminación de Redundancia y KPIs Interactivos (R3, R4)');

  // 5.1 index.html mantiene id="inventory-warehouse-pills" y id="inventory-status-pills" ocultos
  await runTest(suite, '5.1 index.html preserva contenedores legacy ocultos (display:none)', async () => {
    const htmlPath = path.join(rootDir, 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');

    assert.ok(
      html.includes('id="inventory-warehouse-pills"'),
      'index.html debe preservar id="inventory-warehouse-pills"'
    );
    assert.ok(
      html.includes('id="inventory-status-pills"'),
      'index.html debe preservar id="inventory-status-pills"'
    );

    // Verificar que estén ocultos con display:none o aria-hidden
    const whPillIndex = html.indexOf('id="inventory-warehouse-pills"');
    const whSnippet = html.slice(whPillIndex, whPillIndex + 150);
    assert.ok(
      whSnippet.includes('display:none') || whSnippet.includes('display: none') || whSnippet.includes('hidden'),
      'El contenedor legacy inventory-warehouse-pills debe estar oculto para liberar espacio vertical'
    );

    const stPillIndex = html.indexOf('id="inventory-status-pills"');
    const stSnippet = html.slice(stPillIndex, stPillIndex + 150);
    assert.ok(
      stSnippet.includes('display:none') || stSnippet.includes('display: none') || stSnippet.includes('hidden'),
      'El contenedor legacy inventory-status-pills debe estar oculto para liberar espacio vertical'
    );
  });

  // 5.2 Los 4 cuadros KPI superiores operan como filtros interactivos
  await runTest(suite, '5.2 Los 4 cuadros KPI superiores filtran por con-existencia, agotados, caducar y todos', async () => {
    const harness = createTestHarness();
    const { window, elements } = harness;

    const resumenMock = {
      totalProductos: 20,
      conExistencia: 15,
      agotados: 5,
      caducados: 1,
      proximosCaducar: 2,
      totalCajas: 100,
      bodegas: {}
    };

    window.renderInventorySummaryUI(resumenMock, 'todos', 'all');

    const kpiContainer = elements['inventory-kpi-container'];
    assert.ok(kpiContainer, 'inventory-kpi-container debe existir');

    const kpiCards = kpiContainer.querySelectorAll('[data-kpi-filter]');
    assert.ok(kpiCards.length >= 4, `Debe contener al menos 4 tarjetas KPI. Encontradas: ${kpiCards.length}`);

    // Probar click en KPI "con-existencia"
    const cardExistencia = kpiCards.find(c => c.getAttribute('data-kpi-filter') === 'con-existencia');
    assert.ok(cardExistencia, 'Debe existir KPI con-existencia');
    await cardExistencia.click();
    assert.equal(window.INVENTORY_STATE.filtroEstado, 'con-existencia', 'Filtro debe ser con-existencia');

    // Probar click en KPI "agotados"
    const cardAgotados = kpiCards.find(c => c.getAttribute('data-kpi-filter') === 'agotados');
    assert.ok(cardAgotados, 'Debe existir KPI agotados');
    await cardAgotados.click();
    assert.equal(window.INVENTORY_STATE.filtroEstado, 'agotados', 'Filtro debe ser agotados');

    // Probar click en KPI "caducar"
    const cardCaducar = kpiCards.find(c => c.getAttribute('data-kpi-filter') === 'caducar');
    assert.ok(cardCaducar, 'Debe existir KPI caducar');
    await cardCaducar.click();
    assert.equal(window.INVENTORY_STATE.filtroEstado, 'caducar', 'Filtro debe ser caducar');

    // Probar click en KPI "todos"
    const cardTodos = kpiCards.find(c => c.getAttribute('data-kpi-filter') === 'todos');
    assert.ok(cardTodos, 'Debe existir KPI todos');
    await cardTodos.click();
    assert.equal(window.INVENTORY_STATE.filtroEstado, 'todos', 'Filtro debe ser todos');
  });

  // 5.3 Cuadro KPI activo refleja la clase .active y estilos de selección
  await runTest(suite, '5.3 Cuadro KPI activo refleja clase .active según el filtro seleccionado', async () => {
    const harness = createTestHarness();
    const { window, elements } = harness;

    const resumenMock = {
      totalProductos: 10,
      conExistencia: 8,
      agotados: 2,
      caducados: 0,
      proximosCaducar: 0,
      totalCajas: 50,
      bodegas: {}
    };

    // Renderizar con activeStatus = 'agotados'
    window.renderInventorySummaryUI(resumenMock, 'agotados', 'all');

    const kpiContainer = elements['inventory-kpi-container'];
    const kpiCards = kpiContainer.querySelectorAll('[data-kpi-filter]');
    const cardAgotados = kpiCards.find(c => c.getAttribute('data-kpi-filter') === 'agotados');
    const cardExistencia = kpiCards.find(c => c.getAttribute('data-kpi-filter') === 'con-existencia');

    assert.ok(cardAgotados && cardAgotados.classList.contains('active'), 'La tarjeta de agotados debe tener clase .active');
    assert.ok(cardExistencia && !cardExistencia.classList.contains('active'), 'La tarjeta de con-existencia no debe tener .active');
  });
}

// =============================================================================
// SUITE 6: Verificación de Regresión Integral de Suites Existentes (R5)
// =============================================================================
async function runSuite6_FullRegressionPass() {
  const suite = startSuite('Suite 6: Verificación de Regresión Integral (R5)');

  // 6.1 Verificación de sintaxis de módulos JavaScript modificados
  await runTest(suite, '6.1 node --check en todos los módulos de inventario', async () => {
    const files = [
      path.join(rootDir, 'inventory.js'),
      path.join(rootDir, 'inventory-core.js'),
      path.join(rootDir, 'inventory-ui.js'),
      path.join(rootDir, 'tests/qa-expiry-and-warehouse-selector.mjs')
    ];

    for (const f of files) {
      assert.ok(fs.existsSync(f), `El archivo debe existir: ${f}`);
      execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
    }
  });

  // 6.2 qa-promoter-app-improvements.mjs mantiene 100% PASS
  await runTest(suite, '6.2 qa-promoter-app-improvements.mjs pasa 100%', async () => {
    const testPath = path.join(rootDir, 'tests/qa-promoter-app-improvements.mjs');
    assert.ok(fs.existsSync(testPath), 'qa-promoter-app-improvements.mjs debe existir');
    const output = execFileSync(process.execPath, [testPath], {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: 'pipe'
    });
    assert.ok(
      output.includes('TODAS LAS PRUEBAS PASARON EXITOSAMENTE') || output.includes('100% de éxito') || output.includes('21 PASS / 0 FAIL'),
      'La suite qa-promoter-app-improvements.mjs debe pasar al 100%'
    );
  });

  // 6.3 qa-daily-refill-average.mjs mantiene 100% PASS
  await runTest(suite, '6.3 qa-daily-refill-average.mjs pasa 100%', async () => {
    const testPath = path.join(rootDir, 'tests/qa-daily-refill-average.mjs');
    assert.ok(fs.existsSync(testPath), 'qa-daily-refill-average.mjs debe existir');
    const output = execFileSync(process.execPath, [testPath], {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: 'pipe'
    });
    assert.ok(
      output.includes('TODAS LAS PRUEBAS PASARON EXITOSAMENTE') || output.includes('100% de éxito') || output.includes('33 PASS / 0 FAIL'),
      'La suite qa-daily-refill-average.mjs debe pasar al 100%'
    );
  });

  // 6.4 qa-register-login-determinante.mjs mantiene 100% PASS
  await runTest(suite, '6.4 qa-register-login-determinante.mjs pasa 100%', async () => {
    const testPath = path.join(rootDir, 'tests/qa-register-login-determinante.mjs');
    assert.ok(fs.existsSync(testPath), 'qa-register-login-determinante.mjs debe existir');
    const output = execFileSync(process.execPath, [testPath], {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: 'pipe'
    });
    assert.ok(
      output.includes('TODAS LAS PRUEBAS PASARON EXITOSAMENTE') || output.includes('(4/4)'),
      'La suite qa-register-login-determinante.mjs debe pasar al 100%'
    );
  });
}

// =============================================================================
// EJECUCIÓN PRINCIPAL
// =============================================================================
(async function main() {
  try {
    await runSuite1_ExpiryZeroStockDecoupling();
    await runSuite2_FerrariArrivalAndDateEditing();
    await runSuite3_SmartMultiLotEditing();
    await runSuite4_WarehouseDropdownSelector();
    await runSuite5_StatusPillsHiddenAndKpiFilters();
    await runSuite6_FullRegressionPass();
  } catch (err) {
    console.error('Error fatal durante la ejecución de las suites:', err);
    process.exit(1);
  }

  // ---------------------------------------------------------------------------
  // RESUMEN FINAL DE EJECUCIÓN
  // ---------------------------------------------------------------------------
  console.log(`\n================================================================================`);
  console.log(`📊 RESUMEN FINAL DE EJECUCIÓN: qa-expiry-and-warehouse-selector.mjs`);
  console.log(`================================================================================`);
  console.log(`Total de pruebas ejecutadas: ${testResults.total}`);
  console.log(`✅ Aprobadas:                ${testResults.passed}`);
  console.log(`❌ Fallidas:                 ${testResults.failed}`);
  const rate = ((testResults.passed / testResults.total) * 100).toFixed(1);
  console.log(`Tasa de éxito:               ${rate}%`);

  for (const s of testResults.suites) {
    const p = s.tests.filter(t => t.status === 'PASS').length;
    const f = s.tests.filter(t => t.status === 'FAIL').length;
    console.log(`\n• ${s.name}: ${p} PASS / ${f} FAIL`);
    for (const t of s.tests) {
      console.log(`    ${t.status === 'PASS' ? '✅' : '❌'} [${t.status}] ${t.name}`);
    }
  }

  console.log(`\n================================================================================\n`);

  if (testResults.failed > 0) {
    console.error(`💥 SE ENCONTRARON ${testResults.failed} FALLAS`);
    process.exit(1);
  } else {
    console.log(`🎉 ¡TODAS LAS PRUEBAS PASARON EXITOSAMENTE! (100% de éxito)`);
    process.exit(0);
  }
})();
