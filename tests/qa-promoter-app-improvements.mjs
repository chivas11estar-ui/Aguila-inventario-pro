// ============================================================
// Águila Inventario Pro - Módulo: tests/qa-promoter-app-improvements.mjs
// Copyright © 2026 José A. G. Betancourt
// ============================================================

/**
 * ÁGUILA INVENTARIO PRO — SUITE DE PRUEBAS DE MEJORAS PARA PROMOTORES
 * Archivo: tests/qa-promoter-app-improvements.mjs
 *
 * Cobertura de Requerimientos:
 * 1. Suite 1: Registro acumulativo de mercancía y sincronización de totales (R1)
 * 2. Suite 2: Traspasos seguros entre bodegas y reversión ante fallos (R1)
 * 3. Suite 3: Vista de mercancía, KPIs de inventario, desglose por bodega y filtros rápidos (R2)
 * 4. Suite 4: Identidad 100% independiente, limpieza de listeners y aislamiento por tienda (R3/R4)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Detectar directorio base del proyecto (soporta ejecución desde raíz o desde APP AGUILA)
function resolveProjectRoot() {
  const candidates = [
    process.cwd(),
    path.join(process.cwd(), 'APP AGUILA'),
    path.resolve(__dirname, '..'),
    path.resolve(__dirname, '../APP AGUILA')
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'index.html')) &&
        fs.existsSync(path.join(candidate, 'inventory-core.js'))) {
      return candidate;
    }
  }
  throw new Error('No se pudo localizar el directorio raíz de APP AGUILA con index.html e inventory-core.js');
}

const rootDir = resolveProjectRoot();
console.log(`📁 Directorio raíz detectado: ${rootDir}`);
console.log('🧪 Iniciando Suite E2E: Mejoras para Promotores (Águila Inventario Pro)...\n');

// Estructura de resultados
const testResults = {
  total: 0,
  passed: 0,
  failed: 0,
  suites: []
};

// Helper para generar fechas relativas en formato YYYY-MM-DD
function relativeDate(daysOffset) {
  return new Date(Date.now() + daysOffset * 86400000).toISOString().split('T')[0];
}

// Helper para registrar suite
function startSuite(suiteName) {
  console.log(`\n================================================================================`);
  console.log(`🔷 ${suiteName}`);
  console.log(`================================================================================`);
  const suiteRecord = { name: suiteName, tests: [] };
  testResults.suites.push(suiteRecord);
  return suiteRecord;
}

// Helper para ejecutar caso de prueba de forma aislada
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
function createPromoterHarness(options = {}) {
  const store = JSON.parse(JSON.stringify(options.initialStore || {}));
  const toasts = [];
  const windowEvents = {};
  const docEvents = {};
  const activeListeners = [];
  const hooks = {
    mockTransactionError: null,
    mockTransactionAbort: false,
    onTransactionCommit: null
  };

  // 1. Mock LocalStorage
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

  // 2. Mock DOM Elements
  class MockElement {
    constructor(id, tagName = 'div') {
      this.id = id;
      this.tagName = tagName.toUpperCase();
      this.value = '';
      this.textContent = '';
      this.innerText = '';
      this.innerHTML = '';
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
      this.style = {};
      this.disabled = false;
      this.dataset = {};
      this.listeners = {};
      this.children = [];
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
      const fns = this.listeners[type] || [];
      for (const fn of fns) {
        await fn(evt);
      }
    }
    reset() {
      this.value = '';
      for (const child of this.children) {
        child.value = '';
      }
    }
    appendChild(child) {
      this.children.push(child);
    }
    remove() {
      this._removed = true;
    }
    querySelector(selector) {
      if (selector === '#lote-mover-ok') {
        let btn = this.children.find(c => c.id === 'lote-mover-ok');
        if (!btn) {
          btn = new MockElement('lote-mover-ok', 'button');
          this.appendChild(btn);
        }
        return btn;
      }
      return null;
    }
  }

  const elements = {
    'tab-inventory': new MockElement('tab-inventory', 'div'),
    'tab-add': new MockElement('tab-add', 'div'),
    'tab-audit': new MockElement('tab-audit', 'div'),
    'tab-out-of-stock': new MockElement('tab-out-of-stock', 'div'),
    'inventory-list': new MockElement('inventory-list', 'div'),
    'out-of-stock-list': new MockElement('out-of-stock-list', 'div'),
    'inventory-kpi-container': new MockElement('inventory-kpi-container', 'div'),
    'inventory-warehouse-pills': new MockElement('inventory-warehouse-pills', 'div'),
    'inventory-status-pills': new MockElement('inventory-status-pills', 'div'),
    'inventory-store-badge': new MockElement('inventory-store-badge', 'span'),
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
    'btn-add-product': new MockElement('btn-add-product', 'button'),
    'audit-boxes': new MockElement('audit-boxes', 'input'),
    'audit-expiry-date': new MockElement('audit-expiry-date', 'input'),
    'audit-form': new MockElement('audit-form', 'form')
  };

  const documentMock = {
    getElementById: (id) => elements[id] || (elements[id] = new MockElement(id)),
    querySelector: (sel) => {
      if (sel.startsWith('#')) return elements[sel.slice(1)] || null;
      if (sel === '#audit-form button[type="submit"]') return new MockElement('btn-audit-submit', 'button');
      return null;
    },
    querySelectorAll: (sel) => [],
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

  // Helper de navegación en árbol de store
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

  let pushCounter = 1000;

  // 3. Mock Firebase Reference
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
        if (hooks.mockTransactionError) throw hooks.mockTransactionError;
        setNestedValue(store, cleanPath, val);
      },
      update: async (updates) => {
        if (hooks.mockTransactionError) throw hooks.mockTransactionError;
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
        // Disparar valor inicial asíncronamente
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
        if (hooks.mockTransactionError) {
          const err = hooks.mockTransactionError;
          if (typeof onComplete === 'function') onComplete(err, false, null);
          return Promise.reject(err);
        }

        const raw = getNestedValue(store, cleanPath);
        const currentData = raw !== undefined ? JSON.parse(JSON.stringify(raw)) : null;

        if (hooks.mockTransactionAbort) {
          if (typeof onComplete === 'function') {
            onComplete(null, false, { val: () => currentData, exists: () => currentData !== null });
          }
          return;
        }

        try {
          const updated = updateFn(currentData);
          if (updated === undefined) {
            // Abortado explícitamente por updateFn
            if (typeof onComplete === 'function') {
              onComplete(null, false, { val: () => currentData, exists: () => currentData !== null });
            }
            return;
          }

          setNestedValue(store, cleanPath, updated);
          if (hooks.onTransactionCommit) {
            hooks.onTransactionCommit(cleanPath, updated);
          }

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
    uid: 'uid_promotor_test_1',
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

  const firebaseDatabaseFn = (p) => firebaseDatabaseMock;
  firebaseDatabaseFn.ServerValue = serverValue;

  const firebaseMock = {
    auth: () => firebaseAuthMock,
    database: firebaseDatabaseFn
  };

  // 4. Fake Window Sandbox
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
    escapeHtml: (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    escapeJsStr: (s) => String(s || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '\\"'),
    document: documentMock,
    localStorage: localStorageMock,
    firebase: firebaseMock,
    navigator: { onLine: true },
    CustomEvent: class CustomEvent { constructor(type, opt) { this.type = type; this.detail = opt?.detail; } },
    Event: class Event { constructor(type) { this.type = type; } },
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
    getLocalISOString: () => '2026-10-21T02:00:00.000Z',
    PROFILE_STATE: { determinante: '99922' },
    INVENTORY_STATE: { determinante: '99922', productos: [] },
    INVENTORY_CORE: { determinante: '99922' },
    ANALYTICS_STATE: { determinante: '99922' }
  };
  fakeWindow.window = fakeWindow;

  // Carga e inyección controlada de módulos en VM
  function loadScript(fileName) {
    const filePath = path.join(rootDir, fileName);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Archivo no encontrado: ${filePath}`);
    }
    const code = fs.readFileSync(filePath, 'utf8');
    vm.runInNewContext(code, fakeWindow, { filename: fileName });
  }

  // Cargar módulos fundamentales
  loadScript('listener-manager.js');
  loadScript('inventory-core.js');
  loadScript('inventory.js');
  loadScript('inventory-ui.js');
  loadScript('lote-mover.js');
  loadScript('audit.js');

  return {
    window: fakeWindow,
    elements,
    store,
    toasts,
    hooks,
    activeListeners,
    localStorageMock
  };
}

// =============================================================================
// SUITE 1: Registro Acumulativo de Mercancía y Recálculo de Totales (R1)
// =============================================================================
async function runSuite1_CumulativeMerchandise() {
  const suite = startSuite('Suite 1: Registro Acumulativo de Mercancía y Totales (R1)');

  // 1.1: Suma acumulativa a lote existente (misma bodega y misma fecha de caducidad)
  await runTest(suite, '1.1 Alta acumulativa a lote existente (misma bodega y fecha)', async () => {
    const harness = createPromoterHarness();
    const { window, store } = harness;
    const fechaCaducidad = relativeDate(365);

    // Inicializar producto con 10 cajas en "Galleta 1" (caducidad futura, 24 piezas/caja)
    await window.guardarProducto({
      codigoBarras: '7501000123456',
      nombre: 'Galletas Emperador Chocolate 100g',
      marca: 'Gamesa',
      ubicacion: 'Galleta 1',
      bodega: 'Galleta 1',
      cajas: 10,
      piezasPorCaja: 24,
      fechaCaducidad
    });

    // Segunda llegada: promotor agrega 5.5 cajas adicionales al MISMO lote
    await window.guardarProducto({
      codigoBarras: '7501000123456',
      nombre: 'Galletas Emperador Chocolate 100g',
      marca: 'Gamesa',
      ubicacion: 'Galleta 1',
      bodega: 'Galleta 1',
      cajas: 5.5,
      piezasPorCaja: 24,
      fechaCaducidad
    });

    const prod = store.productos['99922']['7501000123456'];
    assert.ok(prod, 'El producto debe persistir en la determinante 99922');

    const lotesList = Object.values(prod.lotes || {});
    assert.equal(lotesList.length, 1, 'Debe mantenerse exactamente 1 lote en la bodega con la misma fecha');
    assert.equal(lotesList[0].stock, 15.5, 'El stock del lote debe sumar 15.5 (10 + 5.5)');

    // Verificación estricta de totales sincronizados a nivel producto
    assert.equal(prod.stockTotal, 15.5, 'prod.stockTotal debe ser 15.5');
    assert.equal(prod.totalCajas, 15.5, 'prod.totalCajas debe estar presente y ser 15.5');
    assert.equal(prod.totalPiezas, 372, 'prod.totalPiezas debe ser 372 (15.5 cajas * 24 pzs)');
    assert.equal(prod.stock, 15.5, 'prod.stock escalar debe ser 15.5');
  });

  // 1.2: Lotes diferenciados para fechas de caducidad distintas en la misma bodega
  await runTest(suite, '1.2 Fechas distintas en la misma bodega crean lotes independientes', async () => {
    const harness = createPromoterHarness();
    const { window, store } = harness;
    const fechaLote1 = relativeDate(180);
    const fechaLote2 = relativeDate(365);

    // Lote 1: 8 cajas, caduca en +180 días
    await window.guardarProducto({
      codigoBarras: '7501000999999',
      nombre: 'Papas Sabritas Sal 45g',
      marca: 'Sabritas',
      ubicacion: 'Botana 1',
      bodega: 'Botana 1',
      cajas: 8,
      piezasPorCaja: 20,
      fechaCaducidad: fechaLote1
    });

    // Lote 2: 4 cajas, caduca en +365 días (misma bodega, distinta fecha)
    await window.guardarProducto({
      codigoBarras: '7501000999999',
      nombre: 'Papas Sabritas Sal 45g',
      marca: 'Sabritas',
      ubicacion: 'Botana 1',
      bodega: 'Botana 1',
      cajas: 4,
      piezasPorCaja: 20,
      fechaCaducidad: fechaLote2
    });

    const prod = store.productos['99922']['7501000999999'];
    const lotes = Object.values(prod.lotes || {});
    assert.equal(lotes.length, 2, 'Deben existir 2 lotes independientes en Botana 1');

    const lote1 = lotes.find(l => l.fechaCaducidad === fechaLote1);
    const lote2 = lotes.find(l => l.fechaCaducidad === fechaLote2);
    assert.ok(lote1 && lote2, 'Ambos lotes con sus respectivas fechas deben existir');
    assert.equal(lote1.stock, 8, 'Lote 1 debe conservar 8 cajas');
    assert.equal(lote2.stock, 4, 'Lote 2 debe tener 4 cajas');

    assert.equal(prod.stockTotal, 12, 'stockTotal debe sumar 12 cajas');
    assert.equal(prod.totalCajas, 12, 'totalCajas debe ser 12');
    assert.equal(prod.totalPiezas, 240, 'totalPiezas debe ser 240 (12 * 20)');
  });

  // 1.3: Lotes diferenciados para bodegas distintas
  await runTest(suite, '1.3 Bodegas distintas para el mismo producto no colisionan', async () => {
    const harness = createPromoterHarness();
    const { window, store } = harness;
    const fechaCaducidad = relativeDate(180);

    await window.guardarProducto({
      codigoBarras: '7501000555555',
      nombre: 'Doritos Nacho 58g',
      marca: 'Sabritas',
      ubicacion: 'Botana 1',
      bodega: 'Botana 1',
      cajas: 6,
      piezasPorCaja: 15,
      fechaCaducidad
    });

    await window.guardarProducto({
      codigoBarras: '7501000555555',
      nombre: 'Doritos Nacho 58g',
      marca: 'Sabritas',
      ubicacion: 'Botana 2',
      bodega: 'Botana 2',
      cajas: 9,
      piezasPorCaja: 15,
      fechaCaducidad
    });

    const prod = store.productos['99922']['7501000555555'];
    const lotes = Object.values(prod.lotes || {});
    assert.equal(lotes.length, 2, 'Deben existir 2 lotes (uno en Botana 1 y otro en Botana 2)');
    assert.equal(prod.stockTotal, 15, 'Total debe ser 15 cajas (6 + 9)');
    assert.equal(prod.totalPiezas, 225, 'Total piezas debe ser 225 (15 * 15)');
  });

  // 1.4: Preservación de stock legacy sin mapa de lotes
  await runTest(suite, '1.4 Migración acumulativa de productos legacy sin mapa de lotes', async () => {
    const harness = createPromoterHarness();
    const { window, store } = harness;

    // Sembrar producto legacy en RTDB con stock previo pero sin nodo `lotes`
    store.productos = store.productos || {};
    store.productos['99922'] = store.productos['99922'] || {};
    store.productos['99922']['7501000888888'] = {
      codigoBarras: '7501000888888',
      nombre: 'Producto Legacy Sin Lotes',
      marca: 'Gamesa',
      piezasPorCaja: 10,
      stockTotal: 14,
      cajas: 14
    };

    // Agregar mercancía nueva: 6 cajas
    await window.guardarProducto({
      codigoBarras: '7501000888888',
      nombre: 'Producto Legacy Sin Lotes',
      marca: 'Gamesa',
      ubicacion: 'General',
      bodega: 'General',
      cajas: 6,
      piezasPorCaja: 10,
      fechaCaducidad: relativeDate(365)
    });

    const prod = store.productos['99922']['7501000888888'];
    // El stock legacy de 14 NO debe ser destruido; debe acumularse a 20 (14 + 6)
    assert.equal(prod.stockTotal, 20, 'El stock total debe ser 20 preservando el histórico legacy (14 + 6)');
    assert.equal(prod.totalCajas, 20, 'totalCajas debe ser 20');
    assert.equal(prod.totalPiezas, 200, 'totalPiezas debe ser 200 (20 * 10)');
  });

  // 1.5: Resistencia a colisión en generarLoteId con nombres largos de bodega
  await runTest(suite, '1.5 Unicidad estricta en generarLoteId sin colisión por truncamiento', async () => {
    const harness = createPromoterHarness();
    const { window } = harness;

    assert.equal(typeof window.generarLoteId, 'function', 'generarLoteId debe estar definida en window');

    // Bodega con nombre largo de más de 25 caracteres
    const bodegaLarga = 'Bodega Secundaria Desborde Galletas';
    const idFecha1 = window.generarLoteId(bodegaLarga, relativeDate(180));
    const idFecha2 = window.generarLoteId(bodegaLarga, relativeDate(365));

    assert.notEqual(
      idFecha1,
      idFecha2,
      `generarLoteId no debe generar la misma clave para fechas distintas con bodega larga (bug truncamiento a 30 chars). id1: ${idFecha1}, id2: ${idFecha2}`
    );
  });

  // 1.6: Aislamiento de modo edición (EDITING_PRODUCT_ID no contamina llegadas ordinarias)
  await runTest(suite, '1.6 Aislamiento de modo edición al registrar nueva mercancía', async () => {
    const harness = createPromoterHarness();
    const { window, store } = harness;
    const fechaCaducidad = relativeDate(365);

    // Crear producto previo con 10 cajas
    await window.guardarProducto({
      codigoBarras: '7501000111111',
      nombre: 'Galleta Canelitas 90g',
      marca: 'Gamesa',
      ubicacion: 'Galleta 1',
      bodega: 'Galleta 1',
      cajas: 10,
      piezasPorCaja: 20,
      fechaCaducidad
    });

    // Simular que quedó activo un EDITING_PRODUCT_ID residual
    window.EDITING_PRODUCT_ID = 'producto_fantasma_edicion';

    // Llegada ordinaria de 5 cajas al lote existente
    await window.guardarProducto({
      codigoBarras: '7501000111111',
      nombre: 'Galleta Canelitas 90g',
      marca: 'Gamesa',
      ubicacion: 'Galleta 1',
      bodega: 'Galleta 1',
      cajas: 5,
      piezasPorCaja: 20,
      fechaCaducidad
    });

    const prod = store.productos['99922']['7501000111111'];
    assert.equal(prod.stockTotal, 15, 'El stock debe acumularse a 15 y no sobrescribirse por fuga de modo edición');
  });
}

// =============================================================================
// SUITE 2: Traspasos Seguros entre Bodegas y Reversión ante Fallos (R1)
// =============================================================================
async function runSuite2_WarehouseTransfers() {
  const suite = startSuite('Suite 2: Traspasos Seguros entre Bodegas y Reversión (R1)');

  // 2.1: Traspaso atómico exitoso entre bodegas
  await runTest(suite, '2.1 Traspaso atómico descuenta origen e incrementa destino', async () => {
    const harness = createPromoterHarness();
    const { window, store } = harness;
    const fechaCaducidad = relativeDate(180);

    // Crear producto con lote en "Botana 1" (10 cajas) y en "Botana 2" (3 cajas)
    await window.guardarProducto({
      codigoBarras: '7501000777777',
      nombre: 'Cheetos Torciditos 55g',
      marca: 'Sabritas',
      ubicacion: 'Botana 1',
      bodega: 'Botana 1',
      cajas: 10,
      piezasPorCaja: 25,
      fechaCaducidad
    });

    await window.guardarProducto({
      codigoBarras: '7501000777777',
      nombre: 'Cheetos Torciditos 55g',
      marca: 'Sabritas',
      ubicacion: 'Botana 2',
      bodega: 'Botana 2',
      cajas: 3,
      piezasPorCaja: 25,
      fechaCaducidad
    });

    const prodAntes = store.productos['99922']['7501000777777'];
    const loteOrigenKey = Object.keys(prodAntes.lotes).find(k => prodAntes.lotes[k].bodega === 'Botana 1');
    const loteOrigen = { loteId: loteOrigenKey, ...prodAntes.lotes[loteOrigenKey] };

    // Mover 4 cajas de Botana 1 a Botana 2
    const moverFn = window.ejecutarMovimientoLote || window.moverLoteDirecto;
    assert.equal(typeof moverFn, 'function', 'Debe existir una función programática para ejecutar movimientos de lote');

    await moverFn(prodAntes, loteOrigen, 'Botana 2', 4);

    const prodDespues = store.productos['99922']['7501000777777'];
    const loteOrgDesp = Object.values(prodDespues.lotes).find(l => l.bodega === 'Botana 1');
    const loteDestDesp = Object.values(prodDespues.lotes).find(l => l.bodega === 'Botana 2');

    assert.equal(loteOrgDesp.stock, 6, 'Lote origen debe quedar con 6 cajas (10 - 4)');
    assert.equal(loteDestDesp.stock, 7, 'Lote destino debe quedar con 7 cajas (3 + 4)');
    assert.equal(prodDespues.stockTotal, 13, 'Stock total del producto debe conservarse en 13 cajas');
    assert.equal(prodDespues.totalCajas, 13, 'totalCajas debe ser 13');
    assert.equal(prodDespues.totalPiezas, 325, 'totalPiezas debe ser 325 (13 * 25)');
  });

  // 2.2: Reversión total ante fallo en destino (cero pérdidas)
  await runTest(suite, '2.2 Protección ante fallo en destino: lote origen conserva 100% de stock', async () => {
    const harness = createPromoterHarness();
    const { window, store, hooks } = harness;

    await window.guardarProducto({
      codigoBarras: '7501000333333',
      nombre: 'Ruffles Queso 50g',
      marca: 'Sabritas',
      ubicacion: 'Botana 1',
      bodega: 'Botana 1',
      cajas: 10,
      piezasPorCaja: 20,
      fechaCaducidad: relativeDate(180)
    });

    const prodAntes = store.productos['99922']['7501000333333'];
    const loteOrigenKey = Object.keys(prodAntes.lotes)[0];
    const loteOrigen = { loteId: loteOrigenKey, ...prodAntes.lotes[loteOrigenKey] };

    // Simular error de persistencia o rechazo en RTDB
    hooks.mockTransactionError = new Error('PERMISSION_DENIED_SIMULATED');

    const moverFn = window.ejecutarMovimientoLote || window.moverLoteDirecto;
    assert.equal(typeof moverFn, 'function', 'Debe existir una función programática para ejecutar movimientos de lote');

    let errorCapturado = null;
    try {
      await moverFn(prodAntes, loteOrigen, 'Botana 2', 4);
    } catch (e) {
      errorCapturado = e;
    }

    assert.ok(errorCapturado, 'La operación debe fallar y rechazar la promesa ante error de base de datos');

    // Desactivar hook de error y verificar estado en RTDB
    hooks.mockTransactionError = null;
    const prodPostFallo = store.productos['99922']['7501000333333'];
    const loteOrgPost = Object.values(prodPostFallo.lotes).find(l => l.bodega === 'Botana 1');

    assert.equal(loteOrgPost.stock, 10, 'El lote origen debe conservar sus 10 cajas íntegras sin descuentos parciales');
    assert.equal(prodPostFallo.stockTotal, 10, 'El stock total debe continuar en 10 cajas (cero mercancía perdida)');
  });

  // 2.3: Rechazo por stock insuficiente en origen
  await runTest(suite, '2.3 Rechazo controlado ante intento de mover más stock del disponible', async () => {
    const harness = createPromoterHarness();
    const { window, store } = harness;

    await window.guardarProducto({
      codigoBarras: '7501000444444',
      nombre: 'Galletas Chokis 80g',
      marca: 'Gamesa',
      ubicacion: 'Galleta 1',
      bodega: 'Galleta 1',
      cajas: 3,
      piezasPorCaja: 12,
      fechaCaducidad: relativeDate(180)
    });

    const prod = store.productos['99922']['7501000444444'];
    const loteKey = Object.keys(prod.lotes)[0];
    const loteOrigen = { loteId: loteKey, ...prod.lotes[loteKey] };

    const moverFn = window.ejecutarMovimientoLote || window.moverLoteDirecto;
    assert.equal(typeof moverFn, 'function', 'Debe existir función programática de movimiento');

    let fallo = false;
    try {
      await moverFn(prod, loteOrigen, 'Galleta 2', 5); // 5 > 3 disponible
    } catch (err) {
      fallo = true;
    }

    assert.ok(fallo, 'Debe abortar o rechazar si la cantidad solicitada excede el stock disponible');
    const prodVerif = store.productos['99922']['7501000444444'];
    assert.equal(prodVerif.stockTotal, 3, 'El stock no debe modificarse');
  });

  // 2.4: Homogeneización de fechas vacías ('sin-fecha' vs '')
  await runTest(suite, '2.4 Normalización coherente de fecha caducidad vacía o sin-fecha', async () => {
    const harness = createPromoterHarness();
    const { window, store } = harness;

    await window.guardarProducto({
      codigoBarras: '7501000666666',
      nombre: 'Producto Sin Caducidad',
      marca: 'Sabritas',
      ubicacion: 'Botana 1',
      bodega: 'Botana 1',
      cajas: 5,
      piezasPorCaja: 10,
      fechaCaducidad: ''
    });

    const prod = store.productos['99922']['7501000666666'];
    const loteKey = Object.keys(prod.lotes)[0];
    const loteOrigen = { loteId: loteKey, ...prod.lotes[loteKey] };

    const moverFn = window.ejecutarMovimientoLote || window.moverLoteDirecto;
    assert.equal(typeof moverFn, 'function', 'Debe existir función de movimiento');

    await moverFn(prod, loteOrigen, 'Botana 2', 2);

    const prodPost = store.productos['99922']['7501000666666'];
    const lotes = Object.values(prodPost.lotes);
    assert.equal(lotes.length, 2, 'Deben existir 2 lotes en bodegas distintas');
    assert.equal(prodPost.stockTotal, 5, 'El stock total debe mantenerse en 5');
  });
}

// =============================================================================
// SUITE 3: Vista de Mercancía, Resumen por Bodega y Filtros Rápidos (R2)
// =============================================================================
async function runSuite3_MerchandiseViewAndFilters() {
  const suite = startSuite('Suite 3: Resumen por Bodega, KPIs y Filtros Rápidos (R2)');

  // 3.1: Cálculo global de métricas con calculateInventorySummary
  await runTest(suite, '3.1 Cálculo exacto de indicadores de inventario (calculateInventorySummary)', async () => {
    const harness = createPromoterHarness();
    const { window } = harness;

    assert.equal(
      typeof window.calculateInventorySummary,
      'function',
      'calculateInventorySummary debe estar definida en window (inventory.js)'
    );

    const fechaProxima = new Date(Date.now() + 5 * 86400000).toISOString().split('T')[0];
    const mockGroupedProducts = [
      {
        codigoBarras: '101',
        nombre: 'Prod Con Stock',
        marca: 'Gamesa',
        totalCajas: 10,
        bodegas: [{ ubicacion: 'Galleta 1', cajas: 10, fechaCaducidad: relativeDate(365) }]
      },
      {
        codigoBarras: '102',
        nombre: 'Prod Proximo a Caducar',
        marca: 'Sabritas',
        totalCajas: 5,
        bodegas: [{ ubicacion: 'Botana 1', cajas: 5, fechaCaducidad: fechaProxima }]
      },
      {
        codigoBarras: '103',
        nombre: 'Prod Agotado',
        marca: 'Sabritas',
        totalCajas: 0,
        bodegas: []
      },
      {
        codigoBarras: '104',
        nombre: 'Prod Caducado',
        marca: 'Quaker',
        totalCajas: 3,
        bodegas: [{ ubicacion: 'Galleta 2', cajas: 3, fechaCaducidad: relativeDate(-90) }] // Pasado
      }
    ];

    const resumen = window.calculateInventorySummary(mockGroupedProducts);

    assert.equal(resumen.totalProductos, 4, 'totalProductos debe ser 4');
    assert.equal(resumen.conExistencia, 3, 'conExistencia debe ser 3 (101, 102, 104)');
    assert.equal(resumen.agotados, 1, 'agotados debe ser 1 (103)');
    assert.equal(resumen.proximosCaducar, 1, 'proximosCaducar debe ser 1 (102)');
    assert.equal(resumen.caducados, 1, 'caducados debe ser 1 (104)');
    assert.equal(resumen.totalCajas, 18, 'totalCajas debe ser 18 (10 + 5 + 3)');
  });

  // 3.2: Desglose por bodega en el resumen
  await runTest(suite, '3.2 Desglose y mapa de bodegas calculado con exactitud', async () => {
    const harness = createPromoterHarness();
    const { window } = harness;

    assert.equal(
      typeof window.calculateInventorySummary,
      'function',
      'calculateInventorySummary debe estar definida en window (inventory.js)'
    );

    const mockGroupedProducts = [
      {
        codigoBarras: '201',
        nombre: 'Papas 1',
        marca: 'Sabritas',
        totalCajas: 12,
        bodegas: [
          { ubicacion: 'Botana 1', cajas: 8 },
          { ubicacion: '📥 Recepción', cajas: 4 }
        ]
      },
      {
        codigoBarras: '202',
        nombre: 'Papas 2',
        marca: 'Sabritas',
        totalCajas: 6,
        bodegas: [
          { ubicacion: 'Botana 1', cajas: 6 }
        ]
      }
    ];

    const resumen = window.calculateInventorySummary(mockGroupedProducts);
    assert.ok(resumen.bodegas, 'El resumen debe contener el mapa bodegas');

    const botana1 = resumen.bodegas['Botana 1'];
    assert.ok(botana1, 'Debe registrar la bodega Botana 1');
    assert.equal(botana1.cajas, 14, 'Botana 1 debe sumar 14 cajas (8 + 6)');
    assert.equal(botana1.productosCount, 2, 'Botana 1 debe contener 2 productos');

    const recepcion = resumen.bodegas['📥 Recepción'] || resumen.bodegas['Recepcion'];
    assert.ok(recepcion, 'Debe registrar la bodega Recepción');
    assert.equal(recepcion.cajas, 4, 'Recepción debe tener 4 cajas');
  });

  // 3.3: Filtros interactivos por estado (Todos, Con existencia, Agotados, Caducar)
  await runTest(suite, '3.3 Filtros interactivos rápidos por estado en INVENTORY_STATE', async () => {
    const harness = createPromoterHarness();
    const { window } = harness;

    assert.equal(
      typeof window.setInventoryStatusFilter,
      'function',
      'setInventoryStatusFilter debe estar expuesta en window (inventory.js)'
    );

    // Preparar estado de inventario
    const fechaProximaCaducidad = new Date(Date.now() + 5 * 86400000).toISOString().split('T')[0];
    window.INVENTORY_STATE.productos = [
      { id: '1', nombre: 'Con Stock 1', cajas: 5, totalCajas: 5, codigoBarras: 'A1', bodega: 'Galleta 1' },
      { id: '2', nombre: 'Agotado 1', cajas: 0, totalCajas: 0, codigoBarras: 'A2', bodega: 'Galleta 1' },
      { id: '3', nombre: 'Por Caducar 1', cajas: 3, totalCajas: 3, codigoBarras: 'A3', bodega: 'Galleta 1', fechaCaducidad: fechaProximaCaducidad }
    ];

    // 1. Filtrar por con-existencia
    window.setInventoryStatusFilter('con-existencia');
    assert.equal(window.INVENTORY_STATE.filtroEstado, 'con-existencia');

    // 2. Filtrar por agotados
    window.setInventoryStatusFilter('agotados');
    assert.equal(window.INVENTORY_STATE.filtroEstado, 'agotados');

    // 3. Filtrar por todos
    window.setInventoryStatusFilter('todos');
    assert.equal(window.INVENTORY_STATE.filtroEstado, 'todos');
  });

  // 3.4: Filtro por bodega seleccionada
  await runTest(suite, '3.4 Selector y filtro por bodega específica en INVENTORY_STATE', async () => {
    const harness = createPromoterHarness();
    const { window } = harness;

    assert.equal(
      typeof window.setInventoryBodegaFilter,
      'function',
      'setInventoryBodegaFilter debe estar expuesta en window (inventory.js)'
    );

    window.setInventoryBodegaFilter('Galleta 2');
    assert.equal(window.INVENTORY_STATE.filtroBodega, 'Galleta 2', 'Debe actualizar filtroBodega');

    window.setInventoryBodegaFilter('all');
    assert.equal(window.INVENTORY_STATE.filtroBodega, 'all', 'Debe permitir restaurar a all');
  });

  // 3.5: Verificación de contenedores semánticos en index.html
  await runTest(suite, '3.5 Contenedores de KPIs y píldoras existen en index.html', async () => {
    const htmlPath = path.join(rootDir, 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');

    assert.ok(
      html.includes('id="inventory-kpi-container"'),
      'index.html debe contener el elemento #inventory-kpi-container'
    );
    assert.ok(
      html.includes('id="inventory-warehouse-pills"'),
      'index.html debe contener el elemento #inventory-warehouse-pills'
    );
    assert.ok(
      html.includes('id="inventory-status-pills"'),
      'index.html debe contener el elemento #inventory-status-pills'
    );
  });
}

// =============================================================================
// SUITE 4: Identidad 100% Independiente, Listeners y Aislamiento (R3/R4)
// =============================================================================
async function runSuite4_IdentityAndStoreIsolation() {
  const suite = startSuite('Suite 4: Identidad Independiente, Listeners y Aislamiento (R3/R4)');

  // 4.1: Escaneo estático en index.html por cero menciones a "PepsiCo" o marcas institucionales
  await runTest(suite, '4.1 Ausencia de marcas institucionales PepsiCo en index.html', async () => {
    const htmlPath = path.join(rootDir, 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');

    // Verificar meta description
    const metaDescMatch = html.match(/<meta[^>]*name=["']description["'][^>]*content=["'](.*?)["']/i);
    assert.ok(metaDescMatch, 'index.html debe tener meta description');
    assert.ok(
      !/pepsico/i.test(metaDescMatch[1]),
      `La meta description no debe mencionar PepsiCo. Actual: "${metaDescMatch[1]}"`
    );

    // Verificar placeholders de productos
    assert.ok(
      !/placeholder=["'][^"']*pepsi[^"']*["']/i.test(html),
      'index.html no debe incluir placeholders corporativos como "Ej: Pepsi 1L"'
    );
  });

  // 4.2: Escaneo en manifest.json
  await runTest(suite, '4.2 Identidad independiente y neutral en manifest.json', async () => {
    const manifestPath = path.join(rootDir, 'manifest.json');
    const manifestContent = fs.readFileSync(manifestPath, 'utf8');
    const manifest = JSON.parse(manifestContent);

    assert.ok(
      !/pepsico/i.test(manifest.name || ''),
      'manifest.name no debe mencionar PepsiCo'
    );
    assert.ok(
      !/pepsico/i.test(manifest.description || ''),
      'manifest.description no debe mencionar PepsiCo'
    );
  });

  // 4.3: Ciclo de vida y limpieza de listeners en cargarInventario()
  await runTest(suite, '4.3 Cargar inventario reiteradamente desuscribe el listener anterior', async () => {
    const harness = createPromoterHarness();
    const { window, activeListeners } = harness;

    assert.equal(typeof window.cargarInventario, 'function', 'cargarInventario debe existir en window');

    // Ejecutar cargarInventario 4 veces seguidas
    await window.cargarInventario();
    await window.cargarInventario();
    await window.cargarInventario();
    await window.cargarInventario();

    // Contar cuántos listeners activos existen en la ruta de productos
    const productListeners = activeListeners.filter(l => l.path.startsWith('productos/99922'));
    assert.ok(
      productListeners.length <= 1,
      `No deben acumularse listeners duplicados en productos/99922. Activos: ${productListeners.length}`
    );
  });

  // 4.4: LISTENERS_MANAGER.reset() tras destroy() en cierre de sesión
  await runTest(suite, '4.4 LISTENERS_MANAGER provee método reset() tras destroy', async () => {
    const harness = createPromoterHarness();
    const { window } = harness;

    assert.ok(window.LISTENERS_MANAGER, 'LISTENERS_MANAGER debe estar disponible');
    assert.equal(typeof window.LISTENERS_MANAGER.reset, 'function', 'LISTENERS_MANAGER debe implementar reset()');

    window.LISTENERS_MANAGER.destroy();
    assert.equal(window.LISTENERS_MANAGER._isDestroyed, true, '_isDestroyed debe ser true tras destroy()');

    window.LISTENERS_MANAGER.reset();
    assert.equal(window.LISTENERS_MANAGER._isDestroyed, false, 'reset() debe restablecer _isDestroyed a false');
  });

  // 4.5: Reglas de seguridad database.rules.json: aislamiento estricto por determinante
  await runTest(suite, '4.5 database.rules.json valida pertenencia de determinante', async () => {
    const rulesPath = path.join(rootDir, 'database.rules.json');
    const rulesContent = fs.readFileSync(rulesPath, 'utf8');
    const rules = JSON.parse(rulesContent);

    assert.equal(rules.rules['.read'], false, 'Lectura global raíz debe ser false');
    assert.equal(rules.rules['.write'], false, 'Escritura global raíz debe ser false');

    const prodRules = rules.rules.productos['$determinante'];
    assert.ok(prodRules, 'Debe existir regla bajo productos/$determinante');
    assert.ok(
      prodRules['.read'].includes('$determinante') && prodRules['.read'].includes('auth.uid'),
      'Lectura de productos debe requerir auth y validar $determinante del usuario'
    );
    assert.ok(
      prodRules['.write'].includes('$determinante') && prodRules['.write'].includes('auth.uid'),
      'Escritura de productos debe requerir auth y validar $determinante del usuario'
    );

    const auditRules = rules.rules.auditorias['$determinante'];
    assert.ok(auditRules, 'Debe existir regla bajo auditorias/$determinante');
    assert.ok(
      auditRules['.read'].includes('$determinante') && auditRules['.read'].includes('auth.uid'),
      'Lectura de auditorias debe validar determinante y auth'
    );
  });

  // 4.6: Validación de determinante antes de operaciones de auditoría (guard contra undefined/null)
  await runTest(suite, '4.6 Operaciones de auditoría bloquean push sin determinante asignada', async () => {
    const harness = createPromoterHarness({
      initialStorage: { determinante: '' }
    });
    const { window, store, toasts } = harness;
    window.PROFILE_STATE = { determinante: null };
    window.INVENTORY_CORE = { determinante: null };

    // Simular intento de registrar conteo sin determinante
    if (typeof window.registrarConteo === 'function') {
      window.currentAuditProduct = { codigoBarras: '12345678', nombre: 'Test', lotes: [] };
      harness.elements['audit-boxes'].value = '5';
      await window.registrarConteo();

      const auditEntries = Object.keys(store.auditorias || {});
      assert.ok(
        !auditEntries.includes('null') && !auditEntries.includes('undefined') && !auditEntries.includes(''),
        'No deben crearse nodos de auditoría con determinante vacía, null o undefined'
      );
    }
  });
}

// =============================================================================
// RUNNER PRINCIPAL Y REPORTE
// =============================================================================
async function main() {
  console.log(`🕒 Inicio: ${new Date().toISOString()}`);

  try {
    await runSuite1_CumulativeMerchandise();
    await runSuite2_WarehouseTransfers();
    await runSuite3_MerchandiseViewAndFilters();
    await runSuite4_IdentityAndStoreIsolation();
  } catch (uncaught) {
    console.error('\n💥 Error imprevisto en la ejecución de la suite:', uncaught);
    process.exit(1);
  }

  console.log('\n================================================================================');
  console.log('📊 RESUMEN FINAL DE EJECUCIÓN');
  console.log('================================================================================');
  console.log(`Total de pruebas ejecutadas: ${testResults.total}`);
  console.log(`✅ Aprobadas:                ${testResults.passed}`);
  console.log(`❌ Fallidas:                 ${testResults.failed}`);
  const passRate = ((testResults.passed / testResults.total) * 100).toFixed(1);
  console.log(`Tasa de éxito:               ${passRate}%\n`);

  for (const s of testResults.suites) {
    const sPassed = s.tests.filter(t => t.status === 'PASS').length;
    const sFailed = s.tests.filter(t => t.status === 'FAIL').length;
    console.log(`\n• ${s.name}: ${sPassed} PASS / ${sFailed} FAIL`);
    for (const t of s.tests) {
      if (t.status === 'PASS') {
        console.log(`    ✅ [PASS] ${t.name}`);
      } else {
        console.log(`    ❌ [FAIL] ${t.name}`);
        console.log(`         Razón: ${t.error.split('\n')[0]}`);
      }
    }
  }
  console.log('\n================================================================================\n');

  if (testResults.failed > 0) {
    console.log(`⚠️ Se detectaron ${testResults.failed} fallas en la verificación (esperado en Dual Track antes de la finalización de Workers M1, M2 y M3).`);
    process.exit(1);
  } else {
    console.log('🎉 ¡TODAS LAS PRUEBAS PASARON EXITOSAMENTE!');
    process.exit(0);
  }
}

main();
