/**
 * ÁGUILA INVENTARIO PRO — SUITE DE PRUEBAS AUTOMATIZADAS
 * Archivo: tests/qa-daily-refill-average.mjs
 *
 * Cobertura de Requerimientos:
 * R1. Carga inicial única en auth.js, actualización instantánea en memoria tras refill y recarga de estadísticas con debounce (sin fingir carga fresca)
 * R2. Promedio diario (divisor fijo de 30 días del mes) y precisión de 1 decimal en toda la UI
 * R3. Normalización de fechas en movimientos ({ fecha: numeric }) y verificación integral
 */

import assert from 'node:assert/strict';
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
        fs.existsSync(path.join(candidate, 'analytics.js'))) {
      return candidate;
    }
  }
  throw new Error('No se pudo localizar el directorio raíz de APP AGUILA');
}

const rootDir = resolveProjectRoot();
console.log(`📁 Directorio raíz detectado: ${rootDir}`);
console.log('🧪 Iniciando Suite: Promedio Diario Inteligente y Actualización en Memoria (R1, R2, R3)...\n');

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
// HARNESS DE SIMULACIÓN EN MEMORIA
// -----------------------------------------------------------------------------
function createDailyAverageHarness(options = {}) {
  const store = JSON.parse(JSON.stringify(options.initialStore || {}));
  const toasts = [];
  const telemetry = {
    readsByPath: {},
    writesByPath: {},
    totalNetworkReads: 0
  };

  const trackRead = (p) => {
    telemetry.readsByPath[p] = (telemetry.readsByPath[p] || 0) + 1;
    telemetry.totalNetworkReads++;
  };

  const trackWrite = (p) => {
    telemetry.writesByPath[p] = (telemetry.writesByPath[p] || 0) + 1;
  };

  function getNestedValue(obj, p) {
    if (!p) return obj;
    const parts = p.split('/').filter(Boolean);
    let curr = obj;
    for (const part of parts) {
      if (curr === null || curr === undefined) return undefined;
      curr = curr[part];
    }
    return curr;
  }

  function setNestedValue(obj, p, val) {
    const parts = p.split('/').filter(Boolean);
    let curr = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i];
      if (!curr[part] || typeof curr[part] !== 'object') {
        curr[part] = {};
      }
      curr = curr[part];
    }
    const lastKey = parts[parts.length - 1];
    if (val === null || val === undefined) {
      delete curr[lastKey];
    } else {
      curr[lastKey] = JSON.parse(JSON.stringify(val));
    }
  }

  let pushCounter = 5000;

  const assertNoUndefined = (obj, p = '') => {
    if (obj && typeof obj === 'object') {
      for (const [k, v] of Object.entries(obj)) {
        if (v === undefined) throw new Error(`Firebase RTDB Error: value at ${p ? p + '.' : ''}${k} contains undefined`);
        if (v && typeof v === 'object') assertNoUndefined(v, `${p ? p + '.' : ''}${k}`);
      }
    }
  };

  function getRef(pathStr) {
    const cleanPath = (pathStr || '').replace(/^\/+|\/+$/g, '');

    return {
      path: cleanPath,
      child: (sub) => getRef(`${cleanPath}/${sub}`),
      once: async () => {
        trackRead(cleanPath);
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
        assertNoUndefined(val, cleanPath);
        trackWrite(cleanPath);
        setNestedValue(store, cleanPath, val);
      },
      update: async (updates) => {
        assertNoUndefined(updates, cleanPath);
        trackWrite(cleanPath);
        const current = getNestedValue(store, cleanPath) || {};
        const merged = Object.assign({}, current, JSON.parse(JSON.stringify(updates)));
        setNestedValue(store, cleanPath, merged);
      },
      remove: async () => {
        trackWrite(cleanPath);
        setNestedValue(store, cleanPath, null);
      },
      on: (event, cb) => {
        if (event === 'value' && typeof cb === 'function') {
          trackRead(cleanPath);
          const raw = getNestedValue(store, cleanPath);
          const val = raw !== undefined ? JSON.parse(JSON.stringify(raw)) : null;
          const snap = {
            exists: () => val !== null && val !== undefined,
            val: () => val,
            key: cleanPath.split('/').pop(),
            forEach: (itemCb) => {
              if (val && typeof val === 'object') {
                for (const [k, v] of Object.entries(val)) {
                  itemCb({
                    key: k,
                    val: () => v,
                    exists: () => v !== null && v !== undefined
                  });
                }
              }
            }
          };
          cb(snap);
        }
      },
      off: () => {},
      push: (val) => {
        if (val !== undefined) assertNoUndefined(val, cleanPath);
        trackWrite(cleanPath);
        const id = 'push_' + (++pushCounter);
        const childRef = getRef(`${cleanPath}/${id}`);
        if (val !== undefined) {
          setNestedValue(store, `${cleanPath}/${id}`, val);
        }
        return childRef;
      },
      transaction: async (updateFn, onComplete) => {
        trackRead(cleanPath);
        trackWrite(cleanPath);
        const current = getNestedValue(store, cleanPath);
        const copy = current !== undefined ? JSON.parse(JSON.stringify(current)) : null;
        const result = updateFn(copy);
        if (result === undefined) {
          if (typeof onComplete === 'function') {
            onComplete(null, false, { val: () => null });
          }
          return { committed: false, snapshot: null };
        }
        assertNoUndefined(result, cleanPath);
        setNestedValue(store, cleanPath, result);
        const snap = { val: () => JSON.parse(JSON.stringify(result)) };
        if (typeof onComplete === 'function') {
          onComplete(null, true, snap);
        }
        return {
          committed: true,
          snapshot: snap
        };
      },
      orderByChild: (field) => ({
        limitToLast: (limit) => ({
          once: async () => {
            trackRead(cleanPath);
            const raw = getNestedValue(store, cleanPath);
            const items = [];
            if (raw && typeof raw === 'object') {
              for (const [k, v] of Object.entries(raw)) {
                items.push({ key: k, val: v });
              }
              items.sort((a, b) => {
                const va = a.val?.[field] ?? 0;
                const vb = b.val?.[field] ?? 0;
                return va < vb ? -1 : va > vb ? 1 : 0;
              });
            }
            const sliced = items.slice(-limit);
            return {
              val: () => {
                const obj = {};
                sliced.forEach(item => { obj[item.key] = item.val; });
                return obj;
              },
              forEach: (cb) => {
                sliced.forEach(item => {
                  cb({
                    key: item.key,
                    val: () => item.val
                  });
                });
              }
            };
          }
        })
      })
    };
  }

  // Mock DOM
  class MockElement {
    constructor(id, tagName = 'div') {
      this.id = id;
      this.tagName = tagName.toUpperCase();
      this.value = '';
      this.textContent = '';
      this.innerHTML = '';
      this.style = {};
      this.dataset = {};
      this.listeners = {};
      const classes = new Set();
      this.classList = {
        add: (...t) => t.forEach(c => classes.add(c)),
        remove: (...t) => t.forEach(c => classes.delete(c)),
        contains: (c) => classes.has(c)
      };
    }
    addEventListener(evt, fn) {
      this.listeners[evt] = this.listeners[evt] || [];
      this.listeners[evt].push(fn);
    }
    querySelector() { return null; }
    querySelectorAll() { return []; }
    focus() {}
  }

  const domElements = new Map();
  function getOrCreateElement(id, tagName = 'div') {
    if (!domElements.has(id)) {
      domElements.set(id, new MockElement(id, tagName));
    }
    return domElements.get(id);
  }

  let authStateListeners = [];
  let currentAuthUser = options.currentUser !== undefined ? options.currentUser : { uid: 'usr_test_1', email: 'promotor@aguila.com' };

  class MockEvent {
    constructor(type, eventInitDict = {}) {
      this.type = type;
      this.bubbles = !!eventInitDict.bubbles;
      this.cancelable = !!eventInitDict.cancelable;
    }
  }

  const sandbox = {
    console: {
      log: (...args) => { if (process.env.DEBUG_TESTS) console.log(...args); },
      warn: (...args) => { if (process.env.DEBUG_TESTS) console.warn(...args); },
      error: (...args) => { if (process.env.DEBUG_TESTS) console.error(...args); }
    },
    setTimeout: (fn, ms) => setTimeout(fn, ms || 0),
    clearTimeout: (id) => clearTimeout(id),
    Date: Date,
    Math: Math,
    JSON: JSON,
    Set: Set,
    Map: Map,
    Array: Array,
    Object: Object,
    Number: Number,
    String: String,
    Boolean: Boolean,
    RegExp: RegExp,
    Promise: Promise,
    Event: MockEvent,
    CustomEvent: class MockCustomEvent extends MockEvent {
      constructor(type, eventInitDict = {}) {
        super(type, eventInitDict);
        this.detail = eventInitDict.detail;
      }
    },
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
    localStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {}
    },
    document: {
      getElementById: (id) => getOrCreateElement(id),
      createElement: (tag) => new MockElement('mock-' + Math.random(), tag),
      body: new MockElement('body'),
      documentElement: new MockElement('html'),
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => true,
      querySelector: (selector) => {
        if (selector?.startsWith('#')) {
          return getOrCreateElement(selector.slice(1));
        }
        return null;
      },
      querySelectorAll: () => []
    },
    window: {},
    navigator: { vibrate: () => {} },
    showToast: (msg, type) => { toasts.push({ msg, type }); },
    firebase: {
      auth: () => ({
        get currentUser() { return currentAuthUser; },
        signInWithEmailAndPassword: async (email, password) => {
          currentAuthUser = { uid: 'usr_test_1', email };
          authStateListeners.forEach(fn => fn(currentAuthUser));
          return { user: currentAuthUser };
        },
        signOut: async () => {
          currentAuthUser = null;
          authStateListeners.forEach(fn => fn(null));
        },
        onAuthStateChanged: (fn) => {
          authStateListeners.push(fn);
          return () => {
            authStateListeners = authStateListeners.filter(l => l !== fn);
          };
        }
      }),
      database: Object.assign(() => ({
        ref: (p) => getRef(p)
      }), {
        ServerValue: { TIMESTAMP: 1730000000000 }
      })
    }
  };

  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.window.showToast = sandbox.showToast;
  sandbox.window.escapeHtml = (str) => String(str || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]);
  sandbox.escapeJsStr = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '\\"');
  sandbox.window.escapeJsStr = sandbox.escapeJsStr;
  sandbox.btoa = (str) => Buffer.from(String(str || ''), 'binary').toString('base64');
  sandbox.atob = (b64) => Buffer.from(String(b64 || ''), 'base64').toString('binary');
  sandbox.window.btoa = sandbox.btoa;
  sandbox.window.atob = sandbox.atob;
  sandbox.window.dispatchEvent = () => true;
  sandbox.window.addEventListener = () => {};
  sandbox.window.removeEventListener = () => {};

  // Determinante inicial por omisión
  sandbox.INVENTORY_CORE = { determinante: '99922' };
  sandbox.PROFILE_STATE = { determinante: '99922' };
  sandbox.window.getCachedDeterminante = async () => '99922';
  sandbox.getCachedDeterminante = sandbox.window.getCachedDeterminante;

  vm.createContext(sandbox);

  // Cargar módulos base
  const modulesToLoad = [
    'date-utils.js',
    'inventory-core.js',
    'inventory.js',
    'inventory-ui.js',
    'analytics.js',
    'analytics-ui.js',
    'refill-safe.js',
    'lote-mover.js',
    'auth.js'
  ];

  for (const mod of modulesToLoad) {
    const fullPath = path.join(rootDir, mod);
    if (fs.existsSync(fullPath)) {
      const code = fs.readFileSync(fullPath, 'utf8');
      vm.runInContext(code, sandbox, { filename: mod });
    }
  }

  return {
    sandbox,
    store,
    telemetry,
    toasts,
    domElements
  };
}

// -----------------------------------------------------------------------------
// Helper para generar claves de fecha YYYY-MM-DD
// -----------------------------------------------------------------------------
function getDaysAgoDateString(daysAgo, baseDate = new Date()) {
  const d = new Date(baseDate);
  d.setDate(baseDate.getDate() - daysAgo);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// =============================================================================
// EJECUCIÓN DE PRUEBAS
// =============================================================================
(async function main() {
  // ---------------------------------------------------------------------------
  // SUITE 1: Exactitud Matemática del Divisor Inteligente y Precisión de 1 Decimal (R2)
  // ---------------------------------------------------------------------------
  const s1 = startSuite('Suite 1: Exactitud Matemática del Divisor Fijo de 30 Días y Precisión de 1 Decimal (R2)');

  await runTest(s1, '1.1 Día 1: primer movimiento registrado hoy (10 piezas) calcula promedio diario = 0.3 y divisor = 30', async () => {
    const { sandbox } = createDailyAverageHarness();
    const hoyStr = sandbox.getLocalDateString(new Date());

    sandbox.ANALYTICS_STATE.movimientos = [
      {
        tipo: 'salida',
        productoNombre: 'Emperador Chocolate',
        productoCodigo: '75010001',
        marca: 'Gamesa',
        piezasMovidas: 10,
        cajasMovidas: 1,
        fecha: hoyStr
      }
    ];

    sandbox.procesarMetricas(hoyStr);

    const stats = sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct['75010001'];
    assert.ok(stats, 'Debe existir estadísticas para el producto 75010001');
    assert.equal(stats.daily, 0.3, 'El promedio diario en Día 1 debe ser exactamente 0.3 (10 / 30)');
    assert.equal(stats.activeDays, 30, 'El divisor debe ser exactamente 30 en Día 1');
    assert.equal(stats.monthly, 10, 'Total mensual de piezas debe ser 10');
    assert.equal(stats.weekly, 2, 'Ritmo semanal debe ser 2 (0.3 * 7 redondeado)');
  });

  await runTest(s1, '1.2 Divisor fijo de 30 días: cualquier antigüedad hasta 30 días da el mismo promedio diario', async () => {
    const { sandbox } = createDailyAverageHarness();
    const hoy = new Date();
    const hoyStr = sandbox.getLocalDateString(hoy);

    // Para cada N de 1 a 30 días activos:
    // Un registro de 10 piezas en el día N-1 antes de hoy (ventana de N días calendario)
    for (let N = 1; N <= 30; N++) {
      const earliestStr = getDaysAgoDateString(N - 1, hoy);
      const activeDays = sandbox.calculateActiveCalendarDays(earliestStr, hoyStr);
      assert.equal(activeDays, N, `Para fecha ${earliestStr} contra ${hoyStr}, activeDays debe ser ${N}`);

      const code = `PROD_${N}`;
      sandbox.ANALYTICS_STATE.movimientos = [
        {
          tipo: 'salida',
          productoNombre: `Producto ${N}`,
          productoCodigo: code,
          marca: 'Gamesa',
          piezasMovidas: 10,
          cajasMovidas: 1,
          fecha: earliestStr
        }
      ];

      sandbox.procesarMetricas(hoyStr);
      const res = sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct[code];
      const expectedDaily = Math.round((10 / 30) * 10) / 10;
      assert.equal(res.daily, expectedDaily, `Día ${N}: 10/30 esperado=${expectedDaily}, calculado=${res.daily}`);
      assert.equal(res.activeDays, 30, `Día ${N}: activeDays esperado=30, calculado=${res.activeDays}`);
    }
  });

  await runTest(s1, '1.3 Límite superior: movimientos con antigüedad > 30 días no exceden divisor de 30 días', async () => {
    const { sandbox } = createDailyAverageHarness();
    const hoy = new Date();
    const hoyStr = sandbox.getLocalDateString(hoy);

    // 1. Clamping en la función utilitaria de días activos
    const fechaAntigua = getDaysAgoDateString(45, hoy);
    const activeDays = sandbox.calculateActiveCalendarDays(fechaAntigua, hoyStr);
    assert.equal(activeDays, 30, 'activeDays para movimientos más antiguos que 30 días debe estar topado a 30');

    // 2. Movimiento en el límite de la ventana de 30 días (hace 29 días, total 30 días activos)
    const fechaLimite30 = getDaysAgoDateString(29, hoy);
    sandbox.ANALYTICS_STATE.movimientos = [
      {
        tipo: 'salida',
        productoNombre: 'Chokis Clásica',
        productoCodigo: '75010002',
        marca: 'Gamesa',
        piezasMovidas: 60,
        fecha: fechaLimite30
      }
    ];

    sandbox.procesarMetricas(hoyStr);
    const stats = sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct['75010002'];
    assert.equal(stats.activeDays, 30, 'El divisor máximo debe ser 30');
    assert.equal(stats.daily, 2.0, '60 / 30 = 2.0');
  });

  await runTest(s1, '1.4 Productos de baja rotación (<15 piezas mensuales) conservan precisión decimal sin truncar a 0', async () => {
    const { sandbox } = createDailyAverageHarness();
    const hoy = new Date();
    const hoyStr = sandbox.getLocalDateString(hoy);
    const fecha30Dias = getDaysAgoDateString(29, hoy);

    // Producto A: 10 piezas en 30 días -> 10 / 30 = 0.333... -> 0.3 pzs/día (antes daba 0)
    // Producto B: 4 piezas en 30 días -> 4 / 30 = 0.133... -> 0.1 pzs/día (antes daba 0)
    // Producto C: 1 pieza en el día 1 -> 1 / 30 = 0.0 pzs/día
    sandbox.ANALYTICS_STATE.movimientos = [
      {
        tipo: 'salida',
        productoNombre: 'Producto Lento 10',
        productoCodigo: 'LENTO_10',
        marca: 'Gamesa',
        piezasMovidas: 10,
        fecha: fecha30Dias
      },
      {
        tipo: 'salida',
        productoNombre: 'Producto Lento 4',
        productoCodigo: 'LENTO_4',
        marca: 'Gamesa',
        piezasMovidas: 4,
        fecha: fecha30Dias
      },
      {
        tipo: 'salida',
        productoNombre: 'Producto Nuevo 1',
        productoCodigo: 'NUEVO_1',
        marca: 'Gamesa',
        piezasMovidas: 1,
        fecha: hoyStr
      }
    ];

    sandbox.procesarMetricas(hoyStr);

    const stats10 = sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct['lento_10'];
    const stats4 = sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct['lento_4'];
    const stats1 = sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct['nuevo_1'];

    assert.equal(stats10.daily, 0.3, '10 pzs en 30 días debe ser 0.3 pzs/día, no 0');
    assert.equal(stats4.daily, 0.1, '4 pzs en 30 días debe ser 0.1 pzs/día, no 0');
    assert.equal(stats1.daily, 0, '1 pz en día 1 debe ser 0 pzs/día (1 / 30 = 0.0)');
  });

  await runTest(s1, '1.5 Producto sin movimientos en la ventana de análisis reporta 0 pzs/día limpiamente', async () => {
    const { sandbox } = createDailyAverageHarness();
    const hoyStr = sandbox.getLocalDateString(new Date());
    sandbox.ANALYTICS_STATE.movimientos = [];
    sandbox.procesarMetricas(hoyStr);

    const fallbackStats = sandbox.calculateProductStatsFromMovements('SIN_VENTAS', 'Sin Ventas', []);
    assert.equal(fallbackStats.daily, 0, 'Producto sin ventas debe arrojar 0 diario');
    assert.equal(fallbackStats.monthly, 0, 'Producto sin ventas debe arrojar 0 mensual');
  });

  await runTest(s1, '1.6 Aislamiento estricto de códigos y nombres vacíos en calculateProductStatsFromMovements', async () => {
    const { sandbox } = createDailyAverageHarness();
    const hoyStr = sandbox.getLocalDateString(new Date());

    const movimientos = [
      {
        tipo: 'salida',
        productoNombre: 'Papas Sal',
        productoCodigo: '',
        piezasMovidas: 50,
        fecha: hoyStr
      },
      {
        tipo: 'salida',
        productoNombre: '',
        productoCodigo: '7509999',
        piezasMovidas: 30,
        fecha: hoyStr
      }
    ];

    // Buscar "Galletas Marías" que no tiene código de barras (ambos tienen productoCodigo = '')
    // NO debe absorber las 50 piezas de "Papas Sal"
    const statsMarías = sandbox.calculateProductStatsFromMovements('', 'Galletas Marías', movimientos);
    assert.equal(statsMarías.monthly, 0, 'Producto con código vacío no debe absorber otros movimientos con código vacío');
    assert.equal(statsMarías.daily, 0, 'Promedio diario debe ser 0');

    // Buscar código '7501111' sin nombre
    // NO debe absorber las 30 piezas de '7509999' que tiene nombre vacío
    const statsCode = sandbox.calculateProductStatsFromMovements('7501111', '', movimientos);
    assert.equal(statsCode.monthly, 0, 'Código distinto con nombre vacío no debe absorber otros con nombre vacío');
  });

  await runTest(s1, '1.7 Robustez de utilidades de fecha: isoToLocalDate maneja valores null, undefined e inválidos sin corromper', async () => {
    const { sandbox } = createDailyAverageHarness();
    assert.equal(sandbox.isoToLocalDate(null), '', 'null debe retornar string vacío');
    assert.equal(sandbox.isoToLocalDate(undefined), '', 'undefined debe retornar string vacío');
    assert.equal(sandbox.isoToLocalDate(''), '', 'string vacío debe retornar string vacío');
    assert.equal(sandbox.isoToLocalDate('fecha-no-valida-xyz'), '', 'fecha inválida debe retornar string vacío y no NaN-NaN-NaN');
    assert.equal(sandbox.calculateActiveCalendarDays('fecha-no-valida-xyz', '2026-10-22'), 1, 'Clave inválida debe arrojar clamp defensivo 1');
  });

  await runTest(s1, '1.8 Manejo robusto de entradas booleanas y timestamps negativos en utilidades de fecha', async () => {
    const { sandbox } = createDailyAverageHarness();
    assert.equal(sandbox.isoToLocalDate(true), '', 'true debe retornar string vacío');
    assert.equal(sandbox.isoToLocalDate(false), '', 'false debe retornar string vacío');
    assert.equal(sandbox.isoToLocalDate(-10), '', 'timestamp negativo debe retornar string vacío');
    assert.equal(sandbox.isoToLocalDate(0), '', 'timestamp 0 debe retornar string vacío');
    assert.equal(sandbox.isoToLocalDate(NaN), '', 'NaN debe retornar string vacío');
    assert.equal(sandbox.calculateActiveCalendarDays(true, '2026-10-22'), 1, 'earliestDateKey booleano debe retornar 1');
    assert.equal(sandbox.calculateActiveCalendarDays(false, '2026-10-22'), 1, 'earliestDateKey booleano debe retornar 1');
    assert.equal(sandbox.calculateActiveCalendarDays('2026-10-22', 'fecha-invalida'), 1, 'todayDateKey inválido debe retornar 1');
  });

  await runTest(s1, '1.9 Fallback automático de piezasMovidas cuando falta el campo numérico (cajasMovidas * piezasPorCaja)', async () => {
    const { sandbox } = createDailyAverageHarness();
    const hoyStr = sandbox.getLocalDateString(new Date());

    sandbox.ANALYTICS_STATE.movimientos = [
      {
        tipo: 'salida',
        productoNombre: 'Emperador Vainilla',
        productoCodigo: 'EMP_VAI',
        marca: 'Gamesa',
        cajasMovidas: 2,
        piezasPorCaja: 24,
        // piezasMovidas omitido deliberadamente
        fecha: hoyStr
      }
    ];

    sandbox.procesarMetricas(hoyStr);

    const stats = sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct['emp_vai'];
    assert.ok(stats, 'Debe existir registro en analyticsPerProduct');
    assert.equal(stats.monthly, 48, 'Debe derivar 48 piezas de 2 cajas * 24 ppc');
    assert.equal(stats.daily, 1.6, 'Promedio diario debe ser 1.6 pzs/día (48 / 30)');
    assert.equal(sandbox.ANALYTICS_STATE.resumen.piezasMovidasHoy, 48, 'piezasMovidasHoy debe reflejar 48 piezas derivadas');
  });

  await runTest(s1, '1.10 calculateActiveCalendarDays procesa strings ISO con timestamp y objetos Date sin degradar a 1', async () => {
    const { sandbox } = createDailyAverageHarness();
    const hoyStr = '2026-10-22';

    // String ISO con timestamp
    assert.equal(sandbox.calculateActiveCalendarDays('2026-10-10T12:00:00.000Z', hoyStr), 13, 'Debe calcular 13 días activos para fecha ISO con hora');

    // Objeto Date
    const d10DaysAgo = new Date('2026-10-12T00:00:00');
    assert.equal(sandbox.calculateActiveCalendarDays(d10DaysAgo, hoyStr), 11, 'Debe calcular 11 días para Date object');

    // Timestamp numérico ms
    const ms15DaysAgo = new Date('2026-10-07T12:00:00').getTime();
    assert.equal(sandbox.calculateActiveCalendarDays(ms15DaysAgo, hoyStr), 16, 'Debe calcular 16 días para epoch ms');
  });

  // ---------------------------------------------------------------------------
  // SUITE 2: Consistencia Visual en Toda la UI (R2)
  // ---------------------------------------------------------------------------
  const s2 = startSuite('Suite 2: Consistencia Visual en Toda la UI: Stock, Top 3 por Marca, Buscador y Excel (R2)');

  await runTest(s2, '2.1 Tarjetas de Stock (inventory-ui.js) muestran el promedio diario con hasta 1 decimal', async () => {
    const { sandbox } = createDailyAverageHarness();
    const hoyStr = sandbox.getLocalDateString(new Date());

    sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct = {
      '75010001': { daily: 3.3, weekly: 23, monthly: 100 },
      '75010002': { daily: 0.3, weekly: 2, monthly: 10 }
    };

    const card1 = sandbox.renderProductCard({
      codigoBarras: '75010001',
      nombre: 'Emperador Chocolate',
      marca: 'Gamesa',
      piezasPorCaja: 24,
      totalCajas: 10,
      piezas: 240,
      bodegas: [{ bodega: 'Galleta 1', stock: 10 }]
    }, { isOutOfStock: false });

    const card2 = sandbox.renderProductCard({
      codigoBarras: '75010002',
      nombre: 'Chokis Lenta',
      marca: 'Gamesa',
      piezasPorCaja: 12,
      totalCajas: 5,
      piezas: 60,
      bodegas: [{ bodega: 'Galleta 1', stock: 5 }]
    }, { isOutOfStock: false });

    assert.ok(card1.includes('>3.3</div>'), 'Tarjeta 1 debe mostrar 3.3 en Día');
    assert.ok(card1.includes('>23</div>'), 'Tarjeta 1 debe mostrar 23 en Sem');
    assert.ok(card1.includes('>100</div>'), 'Tarjeta 1 debe mostrar 100 en Mes');

    assert.ok(card2.includes('>0.3</div>'), 'Tarjeta 2 debe mostrar 0.3 en Día sin truncar a 0');
    assert.ok(card2.includes('>2</div>'), 'Tarjeta 2 debe mostrar 2 en Sem');
    assert.ok(card2.includes('>10</div>'), 'Tarjeta 2 debe mostrar 10 en Mes');
  });

  await runTest(s2, '2.2 Top 3 por Marca (analytics-ui.js) muestra el mismo promedio con 1 decimal y no trunca a 0', async () => {
    const { sandbox } = createDailyAverageHarness();
    const hoyStr = sandbox.getLocalDateString(new Date());
    const fecha30 = getDaysAgoDateString(29, new Date());

    sandbox.ANALYTICS_STATE.movimientos = [
      {
        tipo: 'salida',
        productoNombre: 'Chokis Oro',
        productoCodigo: 'CHOKIS_1',
        marca: 'Gamesa',
        piezasMovidas: 10,
        fecha: hoyStr // 10 pzs / 30 días = 0.3 pzs/día
      },
      {
        tipo: 'salida',
        productoNombre: 'Emperador Plata',
        productoCodigo: 'EMP_2',
        marca: 'Gamesa',
        piezasMovidas: 14,
        fecha: fecha30 // 30 días: 14 pzs / 30 días = 0.5 pzs/día (antes daba 0)
      }
    ];

    sandbox.procesarMetricas(hoyStr);
    const html = sandbox.createTopByBrandSection(sandbox.ANALYTICS_STATE.resumen.dailyAveragePiecesPerProduct);

    assert.ok(html.includes('0.3 pzs/dia'), 'Debe mostrar 0.3 pzs/dia para Chokis Oro');
    assert.ok(html.includes('0.5 pzs/dia'), 'Debe mostrar 0.5 pzs/dia para Emperador Plata sin truncar a 0');
  });

  await runTest(s2, '2.3 Buscador individual en Datos arroja exactamente el mismo promedio diario de 1 decimal', async () => {
    const { sandbox } = createDailyAverageHarness();
    const hoyStr = sandbox.getLocalDateString(new Date());
    const fecha30 = getDaysAgoDateString(29, new Date());

    sandbox.INVENTORY_STATE.productos = [
      {
        nombre: 'Galleta Marías',
        codigoBarras: '75010099',
        marca: 'Gamesa'
      }
    ];

    sandbox.ANALYTICS_STATE.movimientos = [
      {
        tipo: 'salida',
        productoNombre: 'Galleta Marías',
        productoCodigo: '75010099',
        marca: 'Gamesa',
        piezasMovidas: 14,
        fecha: fecha30
      }
    ];

    sandbox.procesarMetricas(hoyStr);

    const input = sandbox.document.getElementById('search-input');
    input.value = '75010099';

    sandbox.searchProduct();

    const resultsContainer = sandbox.document.getElementById('search-results-container');
    assert.ok(resultsContainer.innerHTML.includes('0.5'), 'El resultado de búsqueda debe mostrar 0.5 pzs/dia');
    assert.ok(resultsContainer.innerHTML.includes('pzs/dia'), 'Debe etiquetarse pzs/dia');
  });

  await runTest(s2, '2.4 Formato numérico de ventaDiaria en exportación Excel preserva 1 decimal (#,##0.0)', async () => {
    const { sandbox } = createDailyAverageHarness();

    // Cargar excel-report.js en el sandbox
    const excelCode = fs.readFileSync(path.join(rootDir, 'excel-report.js'), 'utf8');
    vm.runInContext(excelCode, sandbox, { filename: 'excel-report.js' });

    assert.ok(sandbox.AguilaExcel, 'AguilaExcel debe estar registrado');

    // Simular exportación con ExcelJS mock
    let capturedFormats = [];
    const mockExcelJS = {
      Workbook: class {
        constructor() {
          this.worksheets = [];
        }
        addWorksheet(name) {
          const ws = {
            name,
            getCell: (r, c) => ({
              set font(v) {},
              set fill(v) {},
              set alignment(v) {},
              set border(v) {},
              set numFmt(v) { capturedFormats.push(v); }
            }),
            getColumn: () => ({ width: 10, numFmt: '' }),
            getRow: () => ({ height: 20 }),
            mergeCells: () => {},
            addConditionalFormatting: () => {}
          };
          this.worksheets.push(ws);
          return ws;
        }
      }
    };

    sandbox.ExcelJS = mockExcelJS;
    const rows = [
      {
        producto: 'Emperador Limón',
        marca: 'Gamesa',
        codigo: '75010003',
        stockCajas: 10,
        stockPiezas: 240,
        ventaDiaria: 3.3,
        ventaSemanal: 23,
        ventaMensual: 100,
        diasInventario: 72,
        estadoN: 'OK',
        prioridad: 'Baja',
        accion: 'Mantener'
      }
    ];

    sandbox.AguilaExcel.construirLibro({ rows }, mockExcelJS);
    assert.ok(capturedFormats.includes('#,##0.0'), 'Debe aplicar numFmt "#,##0.0" para ventaDiaria');
  });

  await runTest(s2, '2.5 Tarjetas de Stock muestran promedios con 1 decimal en subtítulos de bodegas y código con fallback', async () => {
    const { sandbox } = createDailyAverageHarness();
    sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct = {
      'prod_cod_only': { daily: 4.666, weekly: 33, monthly: 140 }
    };

    const card = sandbox.renderProductCard({
      codigo: 'prod_cod_only',
      nombre: 'Galletas Variadas',
      marca: 'Gamesa',
      piezasPorCaja: 10,
      totalCajas: 3,
      piezas: 30,
      bodegas: [{ id: 'L1', bodega: 'Bodega Central', ubicacion: 'Bodega Central', cajas: 3 }]
    }, { isOutOfStock: false });

    assert.ok(card.includes('data-product-code="prod_cod_only"'), 'Debe usar fallback codigo en data-product-code');
    assert.ok(card.includes('>prod_cod_only</span>'), 'Debe mostrar prod_cod_only en lugar de N/A');
    assert.ok(card.includes('>4.7</div>'), 'Tarjeta debe mostrar 4.7 redondeado a 1 decimal');
    if (!card.includes('4.7 pzs/día')) {
      console.error('CARD CONTENT:\n', card);
    }
    assert.ok(card.includes('4.7 pzs/día'), 'Subtítulo de bodega única debe mostrar 4.7 pzs/día con 1 decimal');
  });

  // ---------------------------------------------------------------------------
  // SUITE 3: Carga Inicial Única en Login y Disponibilidad Inmediata en Stock (R1)
  // ---------------------------------------------------------------------------
  const s3 = startSuite('Suite 3: Carga Inicial Única en Login y Disponibilidad en Stock (R1)');

  await runTest(s3, '3.1 loadUserData ejecuta window.loadStats() una sola vez durante el inicio de sesión', async () => {
    let loadStatsCalls = 0;
    const { sandbox } = createDailyAverageHarness({
      initialStore: {
        usuarios: {
          usr_test_1: {
            email: 'promotor@aguila.com',
            determinante: '99922'
          }
        },
        movimientos: {
          '99922': {
            mov1: { tipo: 'salida', productoCodigo: '75010001', productoNombre: 'Emperador', piezasMovidas: 10, fecha: Date.now() }
          }
        }
      }
    });

    sandbox.loadStats = async () => {
      loadStatsCalls++;
      sandbox.ANALYTICS_STATE.resumen = sandbox.ANALYTICS_STATE.resumen || {};
      sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct = sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct || {};
      sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct['75010001'] = { daily: 10, weekly: 70, monthly: 10 };
    };
    sandbox.window.loadStats = sandbox.loadStats;

    await sandbox.loadUserData('usr_test_1');

    assert.equal(loadStatsCalls, 1, 'loadStats debe haberse ejecutado exactamente 1 vez durante loadUserData');
    assert.ok(sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct['75010001'], 'analyticsPerProduct debe estar disponible');
  });

  await runTest(s3, '3.2 Tarjetas de Stock se renderizan con promedios sin requerir abrir antes la pestaña Datos', async () => {
    const hoyStr = getDaysAgoDateString(0);
    const { sandbox } = createDailyAverageHarness({
      initialStore: {
        usuarios: {
          usr_test_1: { email: 'promotor@aguila.com', determinante: '99922' }
        },
        productos: {
          '99922': {
            '75010001': {
              codigoBarras: '75010001',
              nombre: 'Emperador Chocolate',
              piezasPorCaja: 24,
              stockTotal: 5,
              totalPiezas: 120,
              lotes: { L1: { bodega: 'Galleta 1', stock: 5 } }
            }
          }
        },
        movimientos: {
          '99922': {
            m1: {
              tipo: 'salida',
              productoCodigo: '75010001',
              productoNombre: 'Emperador Chocolate',
              piezasMovidas: 20,
              fecha: hoyStr
            }
          }
        }
      }
    });

    sandbox.ANALYTICS_STATE.determinante = '99922';
    // Carga inicial en arranque (como ocurre en auth.js)
    await sandbox.loadStats();

    // Renderizar tarjetas de Stock sin abrir pestaña de analítica
    const cardHtml = sandbox.renderProductCard({
      codigoBarras: '75010001',
      nombre: 'Emperador Chocolate',
      piezasPorCaja: 24,
      totalCajas: 5,
      totalPiezas: 120,
      bodegas: [{ bodega: 'Galleta 1', stock: 5 }]
    });

    assert.ok(cardHtml.includes('>0.7</div>'), 'Tarjeta de Stock debe mostrar el promedio calculado (0.7 pzs/día) desde el primer renderizado');
  });

  await runTest(s3, '3.3 Navegar a la pestaña Datos no vuelve a consultar Firebase si el estado está fresco (<60s)', async () => {
    const { sandbox, telemetry } = createDailyAverageHarness({
      initialStore: {
        usuarios: { usr_test_1: { determinante: '99922' } },
        movimientos: { '99922': {} }
      }
    });

    sandbox.ANALYTICS_STATE.determinante = '99922';
    await sandbox.loadStats();
    const readsAfterFirstLoad = telemetry.readsByPath['movimientos/99922'] || 0;
    assert.equal(readsAfterFirstLoad, 1, 'Debe haber 1 lectura inicial a movimientos');

    // Simular que el usuario abre la pestaña 'analytics' en app.js
    assert.equal(sandbox.ANALYTICS_STATE._dirty, false, '_dirty debe ser false tras cargar');
    await sandbox.loadStats(); // llamada sin force

    const readsAfterTabOpen = telemetry.readsByPath['movimientos/99922'] || 0;
    assert.equal(readsAfterTabOpen, 1, 'No debe disparar nuevas lecturas a Firebase al abrir la pestaña Datos');
  });

  await runTest(s3, '3.4 Cruce de medianoche (shift de hoyStr) invalida la caché de 60s y recalcula métricas limpiamente', async () => {
    const { sandbox, telemetry } = createDailyAverageHarness({
      initialStore: {
        usuarios: { usr_test_1: { determinante: '99922' } },
        movimientos: {
          '99922': {
            m1: { tipo: 'salida', productoCodigo: '75010001', piezasMovidas: 10, fecha: getDaysAgoDateString(1) }
          }
        }
      }
    });

    sandbox.ANALYTICS_STATE.determinante = '99922';
    // Carga inicial registrada ayer
    await sandbox.loadStats();
    assert.equal(telemetry.readsByPath['movimientos/99922'], 1);

    // Simular que el reloj cruzó la medianoche (la fecha del estado es de ayer)
    sandbox.ANALYTICS_STATE._lastLoadedDateKey = getDaysAgoDateString(1);
    sandbox.ANALYTICS_STATE._lastLoadedAt = Date.now() - 10000; // Hace solo 10 segundos (<60s)

    // loadStats sin force debe reconocer que _lastLoadedDateKey !== hoyStr y recargar
    await sandbox.loadStats(false);
    assert.equal(telemetry.readsByPath['movimientos/99922'], 2, 'Al cruzar medianoche debe recargar para resetear métricas del nuevo día');
    assert.equal(sandbox.ANALYTICS_STATE.resumen.totalRellenosHoy, 0, 'Rellenos de hoy en el nuevo día deben ser 0');
  });

  await runTest(s3, '3.5 Invocaciones concurrentes a loadStats reutilizan la promesa activa (evita lecturas duplicadas)', async () => {
    const { sandbox, telemetry } = createDailyAverageHarness({
      initialStore: {
        usuarios: { usr_test_1: { determinante: '99922' } },
        movimientos: { '99922': {} },
        auditorias: { '99922': {} }
      }
    });

    sandbox.PROFILE_STATE.determinante = '99922';
    sandbox.ANALYTICS_STATE.determinante = '99922';

    // Lanzar 3 llamadas paralelas a loadStats(true) al mismo tiempo
    await Promise.all([
      sandbox.loadStats(true),
      sandbox.loadStats(true),
      sandbox.loadStats(true)
    ]);

    assert.equal(telemetry.readsByPath['movimientos/99922'], 1, 'Llamadas concurrentes deben unificarse en 1 sola lectura a movimientos');
    assert.equal(telemetry.readsByPath['auditorias/99922'], 1, 'Llamadas concurrentes deben unificarse en 1 sola lectura a auditorias');
  });

  await runTest(s3, '3.6 Cambio de determinante de tienda invalida la caché de 60s y descarga datos de la nueva tienda', async () => {
    const { sandbox, telemetry } = createDailyAverageHarness({
      initialStore: {
        usuarios: {
          usr_test_1: { determinante: '99922' },
          usr_test_2: { determinante: '99923' }
        },
        movimientos: {
          '99922': { m1: { tipo: 'salida', productoCodigo: 'T22', piezasMovidas: 10, fecha: Date.now() } },
          '99923': { m2: { tipo: 'salida', productoCodigo: 'T23', piezasMovidas: 50, fecha: Date.now() } }
        },
        auditorias: { '99922': {}, '99923': {} }
      }
    });

    sandbox.PROFILE_STATE.determinante = '99922';
    sandbox.ANALYTICS_STATE.determinante = '99922';
    await sandbox.loadStats();
    assert.equal(telemetry.readsByPath['movimientos/99922'], 1);
    assert.ok(sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct['t22']);

    // Cambiar tienda a 99923 inmediatamente (<60s)
    sandbox.PROFILE_STATE.determinante = '99923';
    sandbox.ANALYTICS_STATE.determinante = '99923';
    await sandbox.loadStats(false); // llamada regular sin force

    assert.equal(telemetry.readsByPath['movimientos/99923'], 1, 'Debe descargar datos de la tienda 99923');
    assert.ok(sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct['t23'], 'Debe contener los productos de la tienda 99923');
    assert.equal(sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct['t22'], undefined, 'No debe retener productos de la tienda anterior');
  });

  // ---------------------------------------------------------------------------
  // SUITE 4: Actualización Instantánea en Memoria tras Relleno sin Redescargas (R1)
  // ---------------------------------------------------------------------------
  const s4 = startSuite('Suite 4: Actualización Instantánea en Memoria tras Relleno sin Descargas (R1)');

  await runTest(s4, '4.1 Confirmar salida en refill-safe actualiza en memoria sin disparar lecturas .once a Firebase', async () => {
    const hoyStr = getDaysAgoDateString(0);
    const { sandbox, telemetry } = createDailyAverageHarness({
      initialStore: {
        productos: {
          '99922': {
            '75010001': {
              codigoBarras: '75010001',
              nombre: 'Emperador Chocolate',
              piezasPorCaja: 24,
              stockTotal: 10,
              totalPiezas: 240,
              lotes: { L1: { bodega: 'Galleta 1', stock: 10 } }
            }
          }
        },
        movimientos: {
          '99922': {}
        }
      }
    });

    sandbox.PROFILE_STATE = { determinante: '99922' };
    sandbox.ANALYTICS_STATE.determinante = '99922';
    sandbox.ANALYTICS_STATE.movimientos = [];
    sandbox.ANALYTICS_STATE.resumen = { totalRellenosHoy: 0, cajasMovidasHoy: 0, analyticsPerProduct: {} };

    // Resetear contador de lecturas de red a movimientos
    const initialMovReads = telemetry.readsByPath['movimientos/99922'] || 0;

    // Ejecutar operación de relleno en refill-safe
    const product = {
      codigoBarras: '75010001',
      nombre: 'Emperador Chocolate',
      marca: 'Gamesa',
      piezasPorCaja: 24,
      stockTotal: 10
    };

    sandbox.INVENTORY_STATE.productos = [product];

    const opResult = await sandbox.executeRefillOperation({
      operationId: 'op_refill_1',
      product,
      mode: 'normal',
      selectedLoteId: 'L1',
      warehouse: 'Galleta 1',
      totalCajas: 2,
      ppc: 24
    });

    assert.equal(opResult.success, true, 'La operación debe ser exitosa');

    // 1. Validar que movimientos en memoria contiene la nueva transacción
    assert.equal(sandbox.ANALYTICS_STATE.movimientos.length, 1, 'Debe haber 1 movimiento en memoria');
    const m = sandbox.ANALYTICS_STATE.movimientos[0];
    assert.equal(m.tipo, 'salida');
    assert.equal(m.productoCodigo, '75010001');
    assert.equal(m.cajasMovidas, 2);
    assert.equal(m.piezasMovidas, 48);

    // 2. Validar actualización de KPIs en memoria
    const res = sandbox.ANALYTICS_STATE.resumen;
    assert.equal(res.totalRellenosHoy, 1, 'res.totalRellenosHoy debe ser 1');
    assert.equal(res.cajasMovidasHoy, 2, 'res.cajasMovidasHoy debe ser 2');
    assert.equal(res.piezasMovidasHoy, 48, 'res.piezasMovidasHoy debe ser 48');

    // 3. Validar actualización de promedio diario
    const prodStats = res.analyticsPerProduct['75010001'];
    assert.ok(prodStats, 'analyticsPerProduct debe tener el producto');
    assert.equal(prodStats.daily, 1.6, 'Día 1: promedio diario debe ser 1.6 pzs/día (48 / 30)');

    // 4. VERIFICACIÓN CRÍTICA DE ANCHO DE BANDA:
    // La confirmación del relleno no debe haber ejecutado NINGUNA lectura .once('value') a movimientos/99922
    const finalMovReads = telemetry.readsByPath['movimientos/99922'] || 0;
    assert.equal(finalMovReads, initialMovReads, 'NO debe haber descargas Firebase de movimientos tras un relleno');
  });

  await runTest(s4, '4.2 Entrada directa a anaquel actualiza promedios en memoria y marca _dirty=true para recarga con debounce', async () => {
    const { sandbox, telemetry } = createDailyAverageHarness({
      initialStore: {
        productos: { '99922': {} },
        movimientos: { '99922': {} }
      }
    });

    sandbox.PROFILE_STATE = { determinante: '99922' };
    sandbox.ANALYTICS_STATE.determinante = '99922';
    sandbox.ANALYTICS_STATE.movimientos = [];
    sandbox.ANALYTICS_STATE.resumen = { totalRellenosHoy: 0, cajasMovidasHoy: 0, analyticsPerProduct: {} };

    const product = {
      codigoBarras: '75010999',
      nombre: 'Arcoiris',
      marca: 'Gamesa',
      piezasPorCaja: 10,
      stockTotal: 0 // Provoca entrada directa a anaquel
    };

    const opResult = await sandbox.executeRefillOperation({
      operationId: 'op_refill_direct',
      product,
      mode: 'normal',
      totalCajas: 3,
      ppc: 10
    });

    assert.equal(opResult.success, true);
    assert.equal(sandbox.ANALYTICS_STATE.resumen.totalRellenosHoy, 1);
    assert.equal(sandbox.ANALYTICS_STATE.resumen.cajasMovidasHoy, 3);
    assert.equal(sandbox.ANALYTICS_STATE._dirty, true, '_dirty debe quedar true: el registro local no finge carga fresca de Firebase');
  });

  await runTest(s4, '4.3 Idempotencia en memoria: registrar dos veces la misma operationId no duplica métricas ni piezas', async () => {
    const { sandbox } = createDailyAverageHarness();
    sandbox.ANALYTICS_STATE.movimientos = [];
    sandbox.ANALYTICS_STATE.resumen = { totalRellenosHoy: 0, cajasMovidasHoy: 0, analyticsPerProduct: {} };

    const mov = {
      operationId: 'op_idempotente_1',
      tipo: 'salida',
      productoCodigo: '75010099',
      productoNombre: 'Arcoiris',
      cajasMovidas: 2,
      piezasMovidas: 20,
      fecha: Date.now()
    };

    sandbox.registrarMovimientoEnMemoria(mov);
    assert.equal(sandbox.ANALYTICS_STATE.movimientos.length, 1);
    assert.equal(sandbox.ANALYTICS_STATE.resumen.cajasMovidasHoy, 2);

    // Segundo registro con la misma operationId (ej. callback retrasado o reconexión)
    sandbox.registrarMovimientoEnMemoria({ ...mov, cajasMovidas: 2, piezasMovidas: 20 });
    assert.equal(sandbox.ANALYTICS_STATE.movimientos.length, 1, 'No debe duplicar el registro en el arreglo');
    assert.equal(sandbox.ANALYTICS_STATE.resumen.cajasMovidasHoy, 2, 'No debe inflar cajasMovidasHoy');
    assert.equal(sandbox.ANALYTICS_STATE.resumen.totalRellenosHoy, 1, 'No debe inflar totalRellenosHoy');
  });

  await runTest(s4, '4.4 Ventana de 30 días completa: >300 movimientos recientes no se recortan y el promedio sale correcto', async () => {
    const { sandbox } = createDailyAverageHarness();
    sandbox.ANALYTICS_STATE.movimientos = [];

    // 510 salidas de hoy (10 pzs c/u) + 1 salida vieja de hace 40 días.
    for (let i = 1; i <= 510; i++) {
      sandbox.registrarMovimientoEnMemoria({
        operationId: `op_mem_${i}`,
        tipo: 'salida',
        productoCodigo: 'PROD_MEM',
        productoNombre: 'Producto Memoria',
        cajasMovidas: 1,
        piezasMovidas: 10,
        fecha: Date.now()
      });
    }
    sandbox.registrarMovimientoEnMemoria({
      operationId: 'op_mem_vieja',
      tipo: 'salida',
      productoCodigo: 'PROD_MEM',
      productoNombre: 'Producto Memoria',
      cajasMovidas: 1,
      piezasMovidas: 999,
      fecha: Date.now() - 40 * 24 * 60 * 60 * 1000
    });

    // Sin recorte a 300: quedan los 510 recientes; el viejo solo se
    // conserva por ser el recién registrado, pero no entra al promedio.
    assert.equal(sandbox.ANALYTICS_STATE.movimientos.length, 511, 'No debe recortarse a 300 la ventana de 30 días');
    const stats = sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct['Producto Memoria'];
    assert.ok(stats, 'Debe existir estadística del producto');
    assert.equal(stats.monthly, 5100, 'Mensual = 510 salidas x 10 pzs dentro de 30 días');
    assert.equal(stats.daily, 170, 'Promedio diario = 5100 / 30');
    assert.equal(sandbox.ANALYTICS_STATE._dirty, true, 'Tras registrar, _dirty queda true para la recarga con debounce');
  });

  await runTest(s4, '4.5 Soporte de producto con identificador en codigo (sin codigoBarras) en executeRefillOperation', async () => {
    const { sandbox } = createDailyAverageHarness({
      initialStore: {
        productos: { '99922': {} },
        movimientos: { '99922': {} }
      }
    });

    sandbox.PROFILE_STATE = { determinante: '99922' };
    sandbox.ANALYTICS_STATE.determinante = '99922';

    const product = {
      // codigoBarras omitido deliberadamente
      codigo: '750998877',
      nombre: 'Principe Marinela',
      marca: 'Marinela',
      piezasPorCaja: 15,
      stockTotal: 0
    };

    const opResult = await sandbox.executeRefillOperation({
      operationId: 'op_refill_codigo_only',
      product,
      mode: 'normal',
      totalCajas: 2,
      ppc: 15
    });

    assert.equal(opResult.success, true);
    assert.ok(sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct['750998877'], 'Debe existir estadísticas para el código 750998877');
    assert.equal(sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct['750998877'].daily, 1);
  });

  await runTest(s4, '4.6 executeRefillOperation con stock en lote y código sin codigoBarras deduce stock y actualiza analítica', async () => {
    const { sandbox, store } = createDailyAverageHarness({
      initialStore: {
        productos: {
          '99922': {
            'prod_code_99': {
              codigo: 'prod_code_99',
              nombre: 'Barritas Fresa',
              marca: 'Marinela',
              piezasPorCaja: 12,
              stockTotal: 10,
              totalCajas: 10,
              totalPiezas: 120,
              lotes: {
                L1: { id: 'L1', bodega: 'Bodega 1', stock: 10 }
              }
            }
          }
        },
        movimientos: { '99922': {} }
      }
    });

    sandbox.PROFILE_STATE = { determinante: '99922' };
    sandbox.ANALYTICS_STATE.determinante = '99922';

    const product = {
      codigo: 'prod_code_99', // Identificador solo en codigo
      nombre: 'Barritas Fresa',
      marca: 'Marinela',
      piezasPorCaja: 12,
      stockTotal: 10
    };

    sandbox.INVENTORY_STATE.productos = [product];

    const opResult = await sandbox.executeRefillOperation({
      operationId: 'op_refill_normal_code_fallback',
      product,
      mode: 'normal',
      selectedLoteId: 'L1',
      warehouse: 'Bodega 1',
      totalCajas: 2,
      ppc: 12
    });

    assert.equal(opResult.success, true, 'La operación debe completarse exitosamente sin error de código inválido');
    assert.equal(sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct['prod_code_99'].daily, 0.8);
    assert.equal(sandbox.ANALYTICS_STATE.movimientos[0].productoCodigo, 'prod_code_99');
  });

  await runTest(s4, '4.7 executeRefillOperation en modo entrada (arrival) con código sin codigoBarras no envía undefined', async () => {
    const { sandbox, store } = createDailyAverageHarness({
      initialStore: {
        productos: { '99922': {} },
        movimientos: { '99922': {} }
      }
    });

    sandbox.PROFILE_STATE = { determinante: '99922' };
    sandbox.ANALYTICS_STATE.determinante = '99922';

    const product = {
      codigo: 'prod_arrival_77',
      nombre: 'Choco Roles',
      marca: 'Marinela',
      piezasPorCaja: 8,
      stockTotal: 0
    };

    const opResult = await sandbox.executeRefillOperation({
      operationId: 'op_arrival_test_1',
      product,
      mode: 'entry',
      warehouse: 'General',
      totalCajas: 5,
      ppc: 8
    });

    assert.equal(opResult.success, true);
    assert.ok(store.movimientos['99922']['op_arrival_test_1']);
    assert.equal(store.movimientos['99922']['op_arrival_test_1'].productoCodigo, 'prod_arrival_77');
  });

  // ---------------------------------------------------------------------------
  // SUITE 5: Normalización de Fechas Numéricas en Movimientos (R3)
  // ---------------------------------------------------------------------------
  const s5 = startSuite('Suite 5: Normalización de Fechas Numéricas en Movimientos (R3)');

  await runTest(s5, '5.1 Traspasos en lote-mover escriben el campo numérico fecha en RTDB', async () => {
    const { sandbox, store } = createDailyAverageHarness({
      initialStore: {
        productos: {
          '99922': {
            '75010001': {
              nombre: 'Emperador',
              marca: 'Gamesa',
              piezasPorCaja: 24,
              stockTotal: 5,
              totalCajas: 5,
              totalPiezas: 120,
              lotes: {
                L1: { bodega: 'Galleta 1', stock: 5, fechaCaducidad: '2026-12-31' }
              }
            }
          }
        },
        movimientos: { '99922': {} }
      }
    });

    sandbox.INVENTORY_CORE.determinante = '99922';
    sandbox.INVENTORY_STATE.determinante = '99922';

    const prod = { codigoBarras: '75010001', nombre: 'Emperador' };
    const lote = { loteId: 'L1', bodega: 'Galleta 1', fechaCaducidad: '2026-12-31' };
    await sandbox.ejecutarMovimientoLote(prod, lote, 'Galleta 2', 2);

    const movs = store.movimientos?.['99922'] || {};
    const keys = Object.keys(movs);
    assert.ok(keys.length > 0, 'Debe haberse guardado un registro en movimientos/99922');

    const lastMov = movs[keys[keys.length - 1]];
    assert.equal(lastMov.tipo, 'movimiento_bodega');
    assert.ok(typeof lastMov.fecha === 'number' && lastMov.fecha > 0, `fecha debe ser numérico epoch ms, valor=${lastMov.fecha}`);
    assert.ok(typeof lastMov.timestamp === 'number' && lastMov.timestamp > 0, 'timestamp debe estar presente');
  });

  await runTest(s5, '5.2 Operaciones en refill-safe garantizan campo fecha numérico en confirmación y cancelación', async () => {
    const { sandbox, store } = createDailyAverageHarness({
      initialStore: {
        movimientos: { '99922': {} }
      }
    });

    await sandbox.cancelPendingRefillOperation('99922', 'op_cancel_1');
    const cancelMov = store.movimientos['99922']['op_cancel_1'];
    assert.ok(cancelMov, 'Debe existir registro cancelado');
    assert.ok(typeof cancelMov.fecha === 'number' && cancelMov.fecha > 0, 'Registro cancelado debe tener fecha numérica');

    await sandbox.markRefillReconciliationRequired('99922', 'op_recon_1', new Error('Timeout simulado'));
    const reconMov = store.movimientos['99922']['op_recon_1'];
    assert.ok(reconMov, 'Debe existir registro de reconciliación');
    assert.ok(typeof reconMov.fecha === 'number' && reconMov.fecha > 0, 'Registro de reconciliación debe tener fecha numérica');
  });

  await runTest(s5, '5.3 Consulta orderByChild("fecha").limitToLast(300) ordena correctamente con fechas normalizadas', async () => {
    const now = Date.now();
    const { sandbox } = createDailyAverageHarness({
      initialStore: {
        movimientos: {
          '99922': {
            m1: { tipo: 'salida', fecha: now - 3000, piezasMovidas: 10 },
            m2: { tipo: 'movimiento_bodega', fecha: now - 2000, cajasMovidas: 1 },
            m3: { tipo: 'salida', fecha: now - 1000, piezasMovidas: 5 }
          }
        }
      }
    });

    const snap = await sandbox.firebase.database().ref('movimientos/99922')
      .orderByChild('fecha')
      .limitToLast(2)
      .once();

    const result = [];
    snap.forEach(c => { result.push(c.val()); });

    assert.equal(result.length, 2, 'Debe traer los últimos 2');
    assert.equal(result[0].fecha, now - 2000, 'El primero debe ser el segundo más reciente');
    assert.equal(result[1].fecha, now - 1000, 'El segundo debe ser el más reciente');
  });

  await runTest(s5, '5.4 Reconciliación con catálogo de inventario para movimientos registrados sin código de barras', async () => {
    const { sandbox } = createDailyAverageHarness();
    const hoyStr = sandbox.getLocalDateString(new Date());

    sandbox.INVENTORY_STATE.productos = [
      {
        nombre: 'Galletas Chokis',
        codigoBarras: '75010055',
        marca: 'Gamesa'
      }
    ];

    // Movimiento registrado solo con nombre
    sandbox.ANALYTICS_STATE.movimientos = [
      {
        tipo: 'salida',
        productoNombre: 'Galletas Chokis',
        productoCodigo: '',
        piezasMovidas: 20,
        fecha: hoyStr
      }
    ];

    sandbox.procesarMetricas(hoyStr);

    // Debe resolver el código de barras 75010055 del inventario y no fragmentarse
    const statsByCode = sandbox.ANALYTICS_STATE.resumen.analyticsPerProduct['75010055'];
    assert.ok(statsByCode, 'Debe haber indexado bajo el código 75010055 del inventario');
    assert.equal(statsByCode.daily, 0.7);
  });

  await runTest(s5, '5.5 Traspasos con lote-mover en productos sin codigoBarras (solo codigo) usan fallback y acotan memoria', async () => {
    const { sandbox, store } = createDailyAverageHarness({
      initialStore: {
        productos: {
          '99922': {
            'prod_code_mover': {
              codigo: 'prod_code_mover',
              nombre: 'Polvorones',
              marca: 'Marinela',
              piezasPorCaja: 20,
              stockTotal: 8,
              totalCajas: 8,
              totalPiezas: 160,
              lotes: {
                L1: { id: 'L1', loteId: 'L1', bodega: 'Bodega 1', stock: 8, fechaCaducidad: '2026-11-30' }
              }
            }
          }
        },
        movimientos: { '99922': {} }
      }
    });

    sandbox.INVENTORY_CORE.determinante = '99922';
    sandbox.INVENTORY_STATE.determinante = '99922';

    const prod = { codigo: 'prod_code_mover', nombre: 'Polvorones' };
    const lote = { id: 'L1', loteId: 'L1', bodega: 'Bodega 1', fechaCaducidad: '2026-11-30' };

    await sandbox.ejecutarMovimientoLote(prod, lote, 'Bodega 2', 3);

    const movs = store.movimientos?.['99922'] || {};
    const keys = Object.keys(movs);
    assert.ok(keys.length > 0, 'Debe registrar movimiento en Firebase');
    const mov = movs[keys[keys.length - 1]];
    assert.equal(mov.codigoBarras, 'prod_code_mover');
    assert.equal(mov.tipo, 'movimiento_bodega');
    assert.ok(typeof mov.fecha === 'number' && mov.fecha > 0);

    // Verificar que también se registró en memoria en ANALYTICS_STATE
    assert.ok(sandbox.ANALYTICS_STATE.movimientos.length > 0, 'Debe guardarse en memoria');
    const lastMemMov = sandbox.ANALYTICS_STATE.movimientos[sandbox.ANALYTICS_STATE.movimientos.length - 1];
    assert.equal(lastMemMov.codigoBarras, 'prod_code_mover');
  });

  // ---------------------------------------------------------------------------
  // RESUMEN FINAL
  // ---------------------------------------------------------------------------
  console.log(`\n================================================================================`);
  console.log(`📊 RESUMEN FINAL DE EJECUCIÓN`);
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
