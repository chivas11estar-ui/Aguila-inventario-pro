// ============================================================
// Águila Inventario Pro - Suite QA: Rellenos de hoy + Desplegable Solo-Hoy
// Bloques A-G: totales/faltantes, solo-hoy, anti-recursión, anti-TDZ,
// firma/observer, huella vieja/confirmada, timeout opcional y reintento
// Ejecutar con: node tests/qa-refills-today.mjs
// ============================================================

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadScriptInContext(relPath, context) {
  const fullPath = path.join(rootDir, relPath);
  const code = fs.readFileSync(fullPath, 'utf8');
  vm.runInContext(code, context, { filename: relPath });
}

// ============================================================
// 1. VERIFICACIÓN ESTRUCTURAL DE ARCHIVOS EXISTENTES
// ============================================================
const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
const appLoaderJs = fs.readFileSync(path.join(rootDir, 'app-loader.js'), 'utf8');
const appJs = fs.readFileSync(path.join(rootDir, 'app.js'), 'utf8');
const refillSafeJs = fs.readFileSync(path.join(rootDir, 'refill-safe.js'), 'utf8');
const refillsTodayJs = fs.readFileSync(path.join(rootDir, 'refills-today.js'), 'utf8');
const analyticsDropdownJs = fs.readFileSync(path.join(rootDir, 'analytics-refill-dropdown.js'), 'utf8');
const dbRules = JSON.parse(fs.readFileSync(path.join(rootDir, 'database.rules.json'), 'utf8'));

for (const tabId of ['tab-inventory', 'tab-refill', 'tab-audit', 'tab-analytics', 'tab-system', 'tab-refills-today']) {
  assert.ok(indexHtml.includes(`id="${tabId}"`), `index.html debe conservar #${tabId}`);
}
assert.ok(indexHtml.includes('id="btn-open-refills-today"'), 'index.html debe incluir acceso rápido a Rellenos de hoy');
assert.ok(appLoaderJs.includes('Promise.allSettled'), 'app-loader.js debe aislar módulos opcionales con Promise.allSettled');
assert.ok(/refills-today\.js\?v=\d+(?:\.\d+)*/.test(appLoaderJs), 'app-loader.js debe cargar refills-today.js');
assert.ok(/analytics-refill-dropdown\.js\?v=\d+(?:\.\d+)*/.test(appLoaderJs), 'app-loader.js debe cargar analytics-refill-dropdown.js');
assert.ok(appJs.includes("tabName === 'refills-today'"), 'app.js debe enrutar refills-today');
assert.ok(appJs.includes('checkRefillsTodayRollover'), 'app.js debe revisar cambio de día al volver de segundo plano');
assert.ok(appJs.includes('_isSubscribing'), 'app.js debe verificar _isSubscribing antes de iniciar loadRefillsToday');
assert.ok(appJs.includes('triggerPendingRefillsRetry'), 'app.js debe disparar el reintento automático en evento online');
assert.ok(refillSafeJs.includes('onRefillMovementConfirmed'), 'refill-safe.js debe notificar confirmaciones');
assert.ok(refillsTodayJs.includes('_isSubscribing'), 'refills-today.js debe mantener candado anti-reentrancia _isSubscribing');
assert.ok(refillsTodayJs.includes('lastDataSignature'), 'refills-today.js debe evitar recálculos con la misma firma');
assert.ok(!analyticsDropdownJs.includes('window.loadRefillsToday('), 'analytics-refill-dropdown.js no debe llamar a window.loadRefillsToday()');
assert.ok(analyticsDropdownJs.includes('pauseObserver'), 'analytics-refill-dropdown.js debe pausar el observer en sus propias mutaciones');
assert.ok(dbRules.rules.movimientos.$determinante['.indexOn'].includes('fecha'), 'database.rules.json debe permanecer intacto');

// ============================================================
// 2. SANDBOX DOM + LOCALSTORAGE + MUTATIONOBSERVER + TIMERS
// ============================================================
const elements = new Map();
const observerInstances = [];
const pendingMutations = [];

function notifyObserversOfMutation(mutation) {
  for (const obs of observerInstances) {
    if (!obs.connected || !obs.target) continue;
    const isTargetOrDescendant = mutation.target === obs.target
      || (typeof obs.target.contains === 'function' && obs.target.contains(mutation.target));
    if (isTargetOrDescendant) {
      pendingMutations.push({ observer: obs, mutation });
    }
  }
}

function deliverPendingMutations() {
  const batch = pendingMutations.splice(0, pendingMutations.length);
  const grouped = new Map();
  for (const entry of batch) {
    if (!grouped.has(entry.observer)) grouped.set(entry.observer, []);
    grouped.get(entry.observer).push(entry.mutation);
  }
  for (const [obs, list] of grouped.entries()) {
    obs.trigger(list);
  }
  return batch.length;
}

class MockMutationObserver {
  constructor(callback) {
    this.callback = callback;
    this.connected = false;
    this.target = null;
    this.options = null;
    this.observeCalls = 0;
    this.disconnectCalls = 0;
    observerInstances.push(this);
  }
  observe(target, options) {
    this.connected = true;
    this.target = target;
    this.options = options || null;
    this.observeCalls += 1;
  }
  disconnect() {
    this.connected = false;
    this.disconnectCalls += 1;
  }
  trigger(mutations) {
    if (!this.connected) return false;
    this.callback(mutations, this);
    return true;
  }
}

function createMockElement(id, tag = 'div') {
  let _innerHTML = '';
  const el = {
    id,
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    value: '',
    open: false,
    disabled: false,
    style: {},
    dataset: {},
    children: [],
    parentNode: null,
    classList: {
      _set: new Set(['hidden']),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (this._set.has(c)) this._set.delete(c); else this._set.add(c);
        } else if (force) {
          this._set.add(c);
        } else {
          this._set.delete(c);
        }
      },
      contains(c) { return this._set.has(c); }
    },
    appendChild(child) {
      child.parentNode = el;
      el.children.push(child);
      if (child.id) elements.set(child.id, child);
      notifyObserversOfMutation({
        type: 'childList',
        target: el,
        addedNodes: [child],
        removedNodes: []
      });
      return child;
    },
    contains(node) {
      if (!node) return false;
      if (node === el) return true;
      return el.children.some((c) => c === node || (typeof c.contains === 'function' && c.contains(node)));
    },
    addEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    focus() {},
    setSelectionRange() {}
  };

  Object.defineProperty(el, 'innerHTML', {
    get() { return _innerHTML; },
    set(val) {
      _innerHTML = String(val ?? '');
      notifyObserversOfMutation({
        type: 'childList',
        target: el,
        addedNodes: [],
        removedNodes: []
      });
    },
    enumerable: true,
    configurable: true
  });

  return el;
}

for (const id of [
  'tab-refills-today',
  'refills-today-container',
  'refills-today-missing-list',
  'refills-today-missing-heading',
  'refill-today-badge-done',
  'refill-today-badge-missing',
  'total-movements',
  'refill-barcode',
  'refill-boxes',
  'stats-container'
]) {
  elements.set(id, createMockElement(id));
}

const storage = new Map();
const localStorageMock = {
  get length() { return storage.size; },
  key: (i) => Array.from(storage.keys())[i] ?? null,
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => storage.delete(k)
};

let timerMode = 'immediate'; // 'immediate' | 'queued'
let nextTimerId = 1;
const queuedTimers = new Map();
let scheduledTimersCount = 0;

function mockSetTimeout(fn, delay = 0) {
  if (timerMode === 'immediate') {
    fn();
    return 0;
  }
  const id = nextTimerId++;
  scheduledTimersCount += 1;
  queuedTimers.set(id, { fn, delay });
  return id;
}

function mockClearTimeout(id) {
  queuedTimers.delete(id);
}

function flushQueuedTimers() {
  const entries = Array.from(queuedTimers.entries());
  queuedTimers.clear();
  for (const [, entry] of entries) {
    entry.fn();
  }
  return entries.length;
}

const sandbox = {
  console,
  Date,
  Math,
  Number,
  String,
  Array,
  Object,
  Set,
  Map,
  JSON,
  Intl,
  Promise,
  MutationObserver: MockMutationObserver,
  navigator: { onLine: true },
  setTimeout: mockSetTimeout,
  clearTimeout: mockClearTimeout,
  localStorage: localStorageMock,
  document: {
    readyState: 'complete',
    getElementById: (id) => elements.get(id) || null,
    createElement: (tag) => createMockElement('', tag),
    addEventListener() {}
  },
  window: null
};
sandbox.window = sandbox;
vm.createContext(sandbox);

loadScriptInContext('date-utils.js', sandbox);
loadScriptInContext('refills-today.js', sandbox);
loadScriptInContext('analytics-refill-dropdown.js', sandbox);

const fixedNow = new Date(2026, 10, 30, 11, 30, 0); // 2026-11-30 11:30 local
const todayStr = sandbox.getLocalDateString(fixedNow);
const yesterdayMs = new Date(2026, 10, 29, 18, 0, 0).getTime();
const morningMs = new Date(2026, 10, 30, 8, 15, 0).getTime();
const noonMs = new Date(2026, 10, 30, 10, 45, 0).getTime();

const mockProducts = [
  {
    codigoBarras: '7501011111111',
    nombre: 'Sabritas Original 45g',
    marca: 'Sabritas',
    piezasPorCaja: 24,
    ubicacion: 'Botana 1',
    stockTotal: 3
  },
  {
    codigoBarras: '7501012222222',
    nombre: 'Doritos Nacho 62g',
    marca: 'Sabritas',
    piezasPorCaja: 20,
    ubicacion: 'Botana 2',
    stockTotal: 1
  },
  {
    codigoBarras: '7501013333333',
    nombre: 'Emperador Limón 109g',
    marca: 'Gamesa',
    piezasPorCaja: 24,
    ubicacion: 'Galleta 1',
    stockTotal: 1
  },
  {
    codigoBarras: '7501014444444',
    nombre: 'Chokis Clásica 76g',
    marca: 'Gamesa',
    piezasPorCaja: 24,
    ubicacion: 'Galleta 2',
    stockTotal: 0
  }
];

const mockMovimientos = [
  // Relleno válido hoy #1 (piezasMovidas null -> debe calcular 1.5 * 24 = 36)
  {
    operationId: 'refill-1',
    tipo: 'salida',
    estadoOperacion: 'confirmed',
    productoNombre: 'Sabritas Original 45g',
    productoCodigo: '7501011111111',
    marca: 'Sabritas',
    piezasPorCaja: 24,
    cajasMovidas: 1.5,
    piezasMovidas: null,
    bodegasafectadas: [{ bodega: 'Botana 1', tomado: 1.5 }],
    fecha: morningMs,
    usuario: 'jose.garcia@pepsico.com'
  },
  // Duplicado sin operationId del mismo movimiento #1 -> NO debe duplicarse
  {
    tipo: 'salida',
    estadoOperacion: 'confirmed',
    productoNombre: 'Sabritas Original 45g',
    productoCodigo: '7501011111111',
    marca: 'Sabritas',
    piezasPorCaja: 24,
    cajasMovidas: 1.5,
    piezasMovidas: 36,
    fecha: morningMs,
    usuario: 'jose.garcia@pepsico.com'
  },
  // Relleno válido hoy #2 (con HTML malicioso en nombre para probar escape XSS)
  {
    operationId: 'refill-2',
    tipo: 'entrada_directa_anaquel',
    estadoOperacion: 'confirmed',
    productoNombre: 'Ruffles <img src=x onerror=alert(1)> 50g',
    productoCodigo: '7501015555555',
    marca: 'Sabritas',
    piezasPorCaja: 20,
    cajasMovidas: 1,
    piezasMovidas: 20,
    fecha: noonMs,
    usuario: 'jose.garcia@pepsico.com'
  },
  // Movimiento corrupto en 0 -> debe descartarse (no ocultar de faltantes)
  {
    operationId: 'refill-zero',
    tipo: 'salida',
    estadoOperacion: 'confirmed',
    productoNombre: 'Doritos Nacho 62g',
    productoCodigo: '7501012222222',
    piezasPorCaja: 20,
    cajasMovidas: 0,
    piezasMovidas: 0,
    fecha: noonMs,
    usuario: 'jose.garcia@pepsico.com'
  },
  // Movimiento negativo corrupto -> debe descartarse
  {
    operationId: 'refill-neg',
    tipo: 'salida',
    estadoOperacion: 'confirmed',
    productoNombre: 'Doritos Nacho 62g',
    productoCodigo: '7501012222222',
    piezasPorCaja: 20,
    cajasMovidas: -3,
    piezasMovidas: -60,
    fecha: noonMs,
    usuario: 'jose.garcia@pepsico.com'
  },
  // Movimiento de AYER -> nunca debe aparecer en Rellenos de hoy ni en Estadísticas
  {
    operationId: 'refill-ayer',
    tipo: 'salida',
    estadoOperacion: 'confirmed',
    productoNombre: 'Doritos Nacho 62g',
    productoCodigo: '7501012222222',
    marca: 'Sabritas',
    piezasPorCaja: 20,
    cajasMovidas: 2,
    piezasMovidas: 40,
    fecha: yesterdayMs,
    usuario: 'jose.garcia@pepsico.com'
  },
  // Operación pendiente hoy -> debe avisarse sin sumar a totales
  {
    operationId: 'pend-hoy',
    tipo: 'operacion_pendiente',
    estadoOperacion: 'pending',
    productoNombre: 'Emperador Limón 109g',
    productoCodigo: '7501013333333',
    cajasSolicitadas: 1,
    fecha: noonMs,
    usuario: 'jose.garcia@pepsico.com'
  }
];

// ============================================================
// A) PRUEBA: RELLENOS DE HOY (TOTALES, FALTANTES, XSS, PENDIENTES)
// ============================================================
const report = sandbox.buildRefillsTodayReport({
  determinante: '5232',
  now: fixedNow,
  todayStr,
  rawProducts: mockProducts,
  movimientos: mockMovimientos,
  analyticsPerProduct: {
    '7501012222222': { daily: 15 }, // 20 pzs / 15 = 2 días => urgente
    '7501013333333': { daily: 1 }   // 24 pzs / 1 = 24 días => NO debe ser urgente aunque sea 1 caja
  }
});

assert.equal(report.hechos.totalRegistros, 2, 'Solo 2 rellenos válidos hoy (sin duplicados ni ceros/negativos)');
assert.equal(report.hechos.totalCajas, 2.5, 'Total cajas hoy debe ser 2.5');
assert.equal(report.hechos.totalPiezas, 56, 'piezasMovidas null debe calcularse como 1.5*24=36 (+20 = 56)');
assert.equal(report.hechos.pendientes.length, 1, 'Debe reportar 1 operación pendiente hoy');

assert.equal(report.faltan.totalAccionables, 2, 'Solo 2 accionables con stock en bodega (agotados no inflan)');
assert.equal(report.faltan.agotadosCount, 1, '1 producto agotado separado');
assert.equal(report.faltan.items[0].codigoBarras, '7501012222222', 'Doritos (cobertura <= 2 días) va primero');
assert.equal(report.faltan.items[0].priority, 'urgent');
assert.equal(report.faltan.items[1].codigoBarras, '7501013333333', 'Emperador (1 caj pero 24 días cobertura) NO es urgente');
assert.equal(report.faltan.items[1].priority, 'available');

sandbox.renderRefillsTodayUI(report);
const renderedHtml = elements.get('refills-today-container').innerHTML;
assert.ok(!renderedHtml.includes('<img src=x'), 'Debe escapar HTML malicioso en nombres de producto');
assert.ok(renderedHtml.includes('&lt;img src=x'), 'Debe renderizar texto escapado');
assert.ok(renderedHtml.includes('pendiente(s) de red hoy'), 'Debe mostrar alerta de operaciones pendientes');
assert.equal(elements.get('refill-today-badge-missing').textContent, '⚠️ 2 faltan', 'Badge debe reflejar accionables');

// ============================================================
// B) PRUEBA: DESPLEGABLE ESTADÍSTICAS SOLO-HOY
// ============================================================
const dailyDropdown = sandbox.buildAnalyticsProductRefillList({
  now: fixedNow,
  analyticsState: { movimientos: mockMovimientos }
});
assert.equal(dailyDropdown.period.label, 'Hoy');
assert.equal(dailyDropdown.totalProductos, 2, 'Hoy debe listar exactamente 2 productos sin duplicar');
assert.equal(dailyDropdown.totalCajas, 2.5);
assert.equal(dailyDropdown.totalPiezas, 56);

const weeklyAttempt = sandbox.buildAnalyticsProductRefillList({
  now: fixedNow,
  analyticsState: {
    periodo: 'semana',
    fechaInicio: '2026-11-01',
    fechaFin: '2026-11-30',
    movimientos: mockMovimientos
  }
});
assert.equal(weeklyAttempt.period.label, 'Hoy', 'Debe ignorar periodo semanal y quedarse en Hoy');
assert.equal(weeklyAttempt.totalProductos, 2, 'No debe incluir el relleno de ayer');
assert.equal(weeklyAttempt.totalCajas, 2.5, 'Total cajas sigue siendo 2.5 (solo hoy)');
assert.ok(
  !weeklyAttempt.items.some((i) => i.codigo === '7501012222222'),
  'Doritos rellenado ayer NO debe aparecer en el desplegable'
);

sandbox.renderAnalyticsRefillDropdown({
  now: fixedNow,
  analyticsState: { periodo: 'mes', movimientos: mockMovimientos }
});
const dropdownEl = elements.get('analytics-refill-products-dropdown');
assert.ok(dropdownEl, 'Debe inyectar <details> en #stats-container');
assert.equal(dropdownEl.tagName, 'DETAILS');
assert.ok(dropdownEl.innerHTML.includes('Productos rellenados hoy'));
assert.ok(!dropdownEl.innerHTML.includes('Doritos Nacho 62g'), 'Nunca debe renderizar datos de ayer');

// ============================================================
// C) PRUEBA ANTI-RECURSIÓN + GUARDA ANTI-TDZ
// ============================================================
const realNow = new Date();
const realTodayNoonMs = new Date(
  realNow.getFullYear(),
  realNow.getMonth(),
  realNow.getDate(),
  12, 0, 0
).getTime();

const firebaseMovsToday = {
  'refill-live-1': {
    operationId: 'refill-live-1',
    tipo: 'salida',
    estadoOperacion: 'confirmed',
    productoNombre: 'Sabritas Original 45g',
    productoCodigo: '7501011111111',
    marca: 'Sabritas',
    piezasPorCaja: 24,
    cajasMovidas: 2,
    piezasMovidas: 48,
    fecha: realTodayNoonMs,
    usuario: 'jose.garcia@pepsico.com'
  }
};

let firebaseMovSubscriptions = 0;
sandbox.firebase = {
  auth: () => ({ currentUser: { email: 'jose.garcia@pepsico.com' } }),
  database: () => ({
    ref(refPath) {
      if (refPath === '.info/serverTimeOffset') {
        return {
          on(_evt, cb) { cb({ val: () => 0 }); },
          off() {}
        };
      }
      const query = {
        orderByChild() { return query; },
        startAt() { return query; },
        endAt() { return query; },
        limitToLast() { return query; },
        on(_evt, cb) {
          firebaseMovSubscriptions += 1;
          cb({ val: () => firebaseMovsToday });
        },
        off() {}
      };
      return query;
    }
  })
};

let baseInventoryApplyCalls = 0;
sandbox.applyFiltersAndRender = function baseApplyFiltersAndRender() {
  baseInventoryApplyCalls += 1;
};

sandbox.APP_STATE = { activeTab: 'analytics' };
sandbox.INVENTORY_CORE = { determinante: '5232' };
sandbox.INVENTORY_STATE = {
  determinante: '5232',
  productos: mockProducts.map((p) => ({ ...p }))
};
sandbox.ANALYTICS_STATE = { movimientos: [] };

const rtState = sandbox.REFILLS_TODAY_STATE;
rtState.determinante = '';
rtState.movimientos = [];
rtState.lastReport = null;
rtState.lastDataSignature = '';
rtState.lastRenderedDate = '';
rtState._subscribedDet = null;
rtState._subscribedDate = '';
rtState._isSubscribing = false;
rtState._loadingPromise = null;
rtState._unsubscribe = null;
rtState._inventoryHooked = false;
elements.get('tab-refills-today').classList.add('hidden');

const RECURSION_SAFETY_CAP = 5;
let loadRefillsCalls = 0;
let dropdownRefreshCalls = 0;

const realLoadRefillsToday = sandbox.loadRefillsToday;
sandbox.loadRefillsToday = function guardedLoadRefillsToday(...args) {
  loadRefillsCalls += 1;
  if (loadRefillsCalls > RECURSION_SAFETY_CAP) {
    throw new Error(`RECURSION_INFINITA: loadRefillsToday superó ${RECURSION_SAFETY_CAP} llamadas`);
  }
  return realLoadRefillsToday.apply(this, args);
};

const realRefreshDropdown = sandbox.refreshAnalyticsRefillDropdown;
sandbox.refreshAnalyticsRefillDropdown = function guardedRefreshDropdown(...args) {
  dropdownRefreshCalls += 1;
  if (dropdownRefreshCalls > RECURSION_SAFETY_CAP * 2) {
    throw new Error('RECURSION_INFINITA: refreshAnalyticsRefillDropdown superó el tope de seguridad');
  }
  return realRefreshDropdown.apply(this, args);
};

// C.1) refreshAnalyticsRefillDropdown() sola sin suscripción NO inicia loadRefillsToday()
sandbox.refreshAnalyticsRefillDropdown();
assert.equal(loadRefillsCalls, 0, 'refreshAnalyticsRefillDropdown() nunca debe invocar loadRefillsToday()');
assert.equal(firebaseMovSubscriptions, 0, 'No debe abrir listener de Firebase desde el desplegable');

// C.2) Loader de analytics: loadRefillsToday() se invoca EXACTAMENTE 1 vez
dropdownRefreshCalls = 0;
if (typeof sandbox.loadRefillsToday === 'function'
  && !sandbox.REFILLS_TODAY_STATE?._subscribedDet
  && !sandbox.REFILLS_TODAY_STATE?._isSubscribing) {
  await sandbox.loadRefillsToday();
}
sandbox.refreshAnalyticsRefillDropdown();

assert.equal(loadRefillsCalls, 1, 'Al entrar a Estadísticas, loadRefillsToday() debe invocarse EXACTAMENTE UNA VEZ');
assert.equal(firebaseMovSubscriptions, 1, 'Solo debe registrarse 1 suscripción en Firebase RTDB');
assert.equal(rtState._subscribedDet, '5232', 'La suscripción debe quedar registrada para tienda 5232');
assert.equal(rtState._isSubscribing, false, 'El candado _isSubscribing debe liberarse al terminar');
assert.equal(rtState._loadingPromise, null, 'Al resolver loadRefillsToday(), _loadingPromise debe quedar en null');
assert.ok(dropdownRefreshCalls >= 1 && dropdownRefreshCalls <= 4, 'La cadena debe terminar de forma acotada sin bucle');

// C.3) Candado de reentrancia
rtState._isSubscribing = true;
const prevSubs = firebaseMovSubscriptions;
await realLoadRefillsToday(true);
assert.equal(firebaseMovSubscriptions, prevSubs, 'Mientras _isSubscribing es true no debe abrir otra suscripción');
rtState._isSubscribing = false;

// C.4) Hook applyFiltersAndRender en Estadísticas: debounce y sin bucle
timerMode = 'queued';
queuedTimers.clear();
scheduledTimersCount = 0;

sandbox.applyFiltersAndRender();
sandbox.applyFiltersAndRender();
sandbox.applyFiltersAndRender();
assert.equal(baseInventoryApplyCalls, 3, 'El applyFiltersAndRender original debe ejecutarse normalmente');
assert.equal(queuedTimers.size, 1, 'Múltiples renders de inventario deben consolidarse en 1 solo refresh (debounce)');

flushQueuedTimers();
assert.equal(loadRefillsCalls, 1, 'El hook de applyFiltersAndRender en Estadísticas no debe volver a llamar loadRefillsToday()');

// C.5) Guarda anti-TDZ: _loadingPromise === null y _isSubscribing === false en ruta síncrona y con await
const syncLoadPromise = realLoadRefillsToday(true);
assert.equal(rtState._isSubscribing, false, 'Ruta síncrona (sin await): _isSubscribing debe quedar en false inmediatamente');
assert.equal(rtState._loadingPromise, null, 'Ruta síncrona (sin await): _loadingPromise debe quedar en null');
await syncLoadPromise;
assert.equal(rtState._isSubscribing, false, 'Ruta síncrona (post-await): _isSubscribing debe permanecer en false');
assert.equal(rtState._loadingPromise, null, 'Ruta síncrona (post-await): _loadingPromise debe permanecer en null');

let resolveCachedDet = null;
sandbox.INVENTORY_CORE.determinante = '';
sandbox.INVENTORY_STATE.determinante = '';
rtState._subscribedDet = null;
rtState._subscribedDate = '';
sandbox.getCachedDeterminante = () => new Promise((resolve) => {
  resolveCachedDet = (det) => {
    sandbox.INVENTORY_CORE.determinante = det;
    sandbox.INVENTORY_STATE.determinante = det;
    resolve(det);
  };
});

const subsBeforeAsync = firebaseMovSubscriptions;
const asyncLoadPromise = realLoadRefillsToday(true);
assert.equal(rtState._isSubscribing, true, 'Ruta asíncrona (en curso): _isSubscribing debe estar en true');
assert.ok(
  rtState._loadingPromise && typeof rtState._loadingPromise.then === 'function',
  'Ruta asíncrona (en curso): _loadingPromise debe retener la promesa activa'
);

const concurrentLoadPromise = realLoadRefillsToday(true);
assert.equal(firebaseMovSubscriptions, subsBeforeAsync, 'Una llamada concurrente durante await no debe abrir nueva suscripción');

resolveCachedDet('5232');
await Promise.all([asyncLoadPromise, concurrentLoadPromise]);
delete sandbox.getCachedDeterminante;

assert.equal(rtState._isSubscribing, false, 'Ruta asíncrona (con await): _isSubscribing debe quedar en false al resolver');
assert.equal(rtState._loadingPromise, null, 'Ruta asíncrona (con await): _loadingPromise debe quedar en null al resolver');
assert.equal(rtState._subscribedDet, '5232', 'Ruta asíncrona: la suscripción debe quedar registrada para 5232');
assert.equal(firebaseMovSubscriptions, subsBeforeAsync + 1, 'Ruta asíncrona: debe abrir exactamente 1 suscripción');

// ============================================================
// D) PRUEBA: NO RECÁLCULO CON MISMA FIRMA + MUTATIONOBSERVER SIN BUCLE
// ============================================================
const cachedReportRef = rtState.lastReport;
const cachedSignature = rtState.lastDataSignature;
assert.ok(cachedReportRef, 'Debe existir un reporte en caché tras cargar');
assert.ok(cachedSignature.length > 0, 'Debe existir una firma de datos calculada');

const todayContainer = elements.get('refills-today-container');
const htmlSnapshotBefore = todayContainer.innerHTML;
const dropdownCallsBeforeNoop = dropdownRefreshCalls;

const sameReport1 = sandbox.refreshRefillsTodaySummary();
const sameReport2 = sandbox.refreshRefillsTodaySummary({ fromInventoryHook: true });

assert.strictEqual(sameReport1, cachedReportRef, 'Sin cambios de datos, refreshRefillsTodaySummary() no debe recalcular');
assert.strictEqual(sameReport2, cachedReportRef, 'Desde el hook de inventario sin cambios, tampoco debe recalcular');
assert.equal(rtState.lastDataSignature, cachedSignature, 'La firma debe mantenerse idéntica');
assert.equal(todayContainer.innerHTML, htmlSnapshotBefore, 'No debe renderizar la vista Hoy mientras está oculta');
assert.equal(dropdownRefreshCalls, dropdownCallsBeforeNoop, 'Sin cambios, no debe volver a invocar refreshAnalyticsRefillDropdown()');

sandbox.INVENTORY_STATE.productos[1].stockTotal = 7;
const updatedReport = sandbox.refreshRefillsTodaySummary();
assert.notStrictEqual(updatedReport, cachedReportRef, 'Al cambiar el stock sí debe recalcular un nuevo reporte');
assert.notEqual(rtState.lastDataSignature, cachedSignature, 'La firma debe cambiar cuando cambian los datos');
assert.equal(todayContainer.innerHTML, htmlSnapshotBefore, 'Incluso recalculando, no debe renderizar #tab-refills-today si activeTab es analytics');

const statsContainer = elements.get('stats-container');
const statsObserver = observerInstances.find((o) => o.target === statsContainer);
assert.ok(statsObserver, 'Debe existir un MutationObserver observando #stats-container');
assert.equal(statsObserver.connected, true, 'El MutationObserver debe estar conectado');

pendingMutations.length = 0;
queuedTimers.clear();
scheduledTimersCount = 0;

sandbox.ANALYTICS_DROPDOWN_STATE.lastRenderSignature = '';
sandbox.renderAnalyticsRefillDropdown();

assert.equal(pendingMutations.length, 0, 'pauseObserver() debe impedir que sus propias escrituras disparen el observer');
assert.equal(scheduledTimersCount, 0, 'Las escrituras propias del desplegable no deben programar otro render');
assert.equal(statsObserver.connected, true, 'resumeObserver() debe dejar el observer reconectado');

const liveDropdownEl = elements.get('analytics-refill-products-dropdown');
assert.ok(liveDropdownEl, 'El desplegable debe existir en el DOM');
const innerChild = createMockElement('analytics-dropdown-inner-child', 'div');
innerChild.parentNode = liveDropdownEl;
liveDropdownEl.children.push(innerChild);

statsObserver.trigger([
  { type: 'childList', target: statsContainer, addedNodes: [liveDropdownEl], removedNodes: [] },
  { type: 'childList', target: liveDropdownEl, addedNodes: [innerChild], removedNodes: [] },
  { type: 'childList', target: innerChild, addedNodes: [], removedNodes: [] }
]);
assert.equal(scheduledTimersCount, 0, 'MutationObserver debe ignorar el appendChild inicial del desplegable y mutaciones dentro de él');

const externalStatsCard = createMockElement('analytics-external-kpi', 'div');
statsContainer.appendChild(externalStatsCard);
const delivered = deliverPendingMutations();
assert.ok(delivered >= 1, 'Una mutación externa en #stats-container sí debe ser observada');
assert.equal(scheduledTimersCount, 1, 'Una mutación externa debe programar 1 actualización debounced');

sandbox.ANALYTICS_DROPDOWN_STATE.lastRenderSignature = '';
flushQueuedTimers();
assert.equal(pendingMutations.length, 0, 'El render disparado por mutación externa no debe generar nuevas mutaciones propias');
assert.equal(scheduledTimersCount, 1, 'No debe encadenarse un segundo render tras actualizar el desplegable');

// ============================================================
// E) HALLAZGO 1: HUELLA VIEJA EN mergeMovementSources
// Una operación pendiente que luego llega confirmada con tipo/cajas/timestamp
// distintos (otra huella) debe aparecer UNA sola vez como confirmada y
// NUNCA sobrevivir como pendiente fantasma.
// ============================================================
const pendingThenConfirmed = [
  // Versión 1: reserva pendiente en caché local (huella vieja: tipo='operacion_pendiente')
  {
    operationId: 'refill-op-hue-1',
    tipo: 'operacion_pendiente',
    estadoOperacion: 'pending',
    productoNombre: 'Sabritas Original 45g',
    productoCodigo: '7501011111111',
    marca: 'Sabritas',
    piezasPorCaja: 24,
    cajasSolicitadas: 2,
    fecha: morningMs,
    usuario: 'jose.garcia@pepsico.com'
  },
  // Versión 2: confirmación de Firebase (huella nueva: tipo='salida', +4s, cajasMovidas=2)
  {
    operationId: 'refill-op-hue-1',
    tipo: 'salida',
    estadoOperacion: 'confirmed',
    productoNombre: 'Sabritas Original 45g',
    productoCodigo: '7501011111111',
    marca: 'Sabritas',
    piezasPorCaja: 24,
    cajasMovidas: 2,
    piezasMovidas: 48,
    fecha: morningMs + 4000,
    usuario: 'jose.garcia@pepsico.com'
  },
  // Caso real Marías 432g (12 cajas): reserva pendiente + confirmación como 'entrada'
  {
    operationId: 'refill-marias-12',
    tipo: 'operacion_pendiente',
    estadoOperacion: 'pending',
    productoNombre: 'Marías 432g',
    productoCodigo: '7501000626403',
    marca: 'Gamesa',
    piezasPorCaja: 12,
    cajasSolicitadas: 12,
    fecha: noonMs,
    usuario: 'jose.garcia@pepsico.com'
  },
  {
    operationId: 'refill-marias-12',
    tipo: 'entrada',
    estadoOperacion: 'confirmed',
    productoNombre: 'Marías 432g',
    productoCodigo: '7501000626403',
    marca: 'Gamesa',
    piezasPorCaja: 12,
    cajasMovidas: 12,
    piezasMovidas: 144,
    fecha: noonMs + 3000,
    usuario: 'jose.garcia@pepsico.com'
  }
];

const hueSummary = sandbox.summarizeTodayRefills(pendingThenConfirmed, todayStr);
assert.equal(
  hueSummary.pendientes.length,
  0,
  'Hallazgo 1: ninguna operación ya confirmada (ni salida ni entrada) debe quedar en pendientes'
);
assert.equal(
  hueSummary.totalRegistros,
  1,
  'Hallazgo 1: la salida confirmada debe contarse exactamente 1 vez (y la entrada no suma como salida)'
);
assert.equal(hueSummary.items[0].operationId, 'refill-op-hue-1');
assert.equal(hueSummary.items[0].cajasMovidas, 2);

// Verificar también cuando la confirmada llega primero y luego una copia pendiente atrasada
const confirmedThenStalePending = [pendingThenConfirmed[1], pendingThenConfirmed[0]];
const hueReverseSummary = sandbox.summarizeTodayRefills(confirmedThenStalePending, todayStr);
assert.equal(
  hueReverseSummary.pendientes.length,
  0,
  'Hallazgo 1 (orden inverso): una copia pendiente atrasada no debe revivir como pendiente si ya está confirmada'
);
assert.equal(hueReverseSummary.totalRegistros, 1, 'Hallazgo 1 (orden inverso): debe aparecer 1 sola vez confirmada');

// ============================================================
// F) HALLAZGO 2: TIMEOUT DE MÓDULO OPCIONAL ATORADO EN app-loader.js
// Si un módulo de ENHANCEMENT_MODULES se queda colgado (ni onload ni onerror),
// loadAguilaAppModules() debe resolver sin bloquear el arranque de la app.
// ============================================================
async function runBlockFOptionalModuleTimeout() {
  const appendedScripts = [];
  const headMock = {
    appendChild(script) {
      appendedScripts.push(script);
      // Simular que todos los scripts cargan bien EXCEPTO refills-today.js (se queda colgado)
      if (!String(script.src || '').includes('refills-today.js')) {
        Promise.resolve().then(() => {
          if (typeof script.onload === 'function') script.onload();
          if (typeof script._emit === 'function') script._emit('load');
        });
      }
      return script;
    }
  };

  function createScriptMock() {
    const listeners = { load: [], error: [] };
    return {
      src: '',
      async: false,
      dataset: {},
      onload: null,
      onerror: null,
      removed: false,
      addEventListener(type, fn) {
        if (listeners[type]) listeners[type].push(fn);
      },
      _emit(type) {
        (listeners[type] || []).splice(0).forEach((fn) => fn());
      },
      remove() {
        this.removed = true;
      }
    };
  }

  // Acelerar cualquier timeout largo (> 25ms) a 15ms para probar el timeout real sin esperar segundos
  const loaderSandbox = {
    console: { log() {}, warn() {}, error() {} },
    Promise,
    Error,
    setTimeout: (fn, ms = 0) => globalThis.setTimeout(fn, Math.min(Number(ms) || 0, 15)),
    clearTimeout: (id) => globalThis.clearTimeout(id),
    document: {
      head: headMock,
      querySelector(selector) {
        const match = String(selector || '').match(/data-aguila-src="([^"]+)"/);
        if (!match) return null;
        return appendedScripts.find((s) => !s.removed && s.dataset.aguilaSrc === match[1]) || null;
      },
      createElement() {
        return createScriptMock();
      }
    },
    window: null
  };
  loaderSandbox.window = loaderSandbox;
  vm.createContext(loaderSandbox);

  loadScriptInContext('app-loader.js', loaderSandbox);

  const watchdog = new Promise((_, reject) => {
    globalThis.setTimeout(
      () => reject(new Error('HALLAZGO_2_FALLA: loadAguilaAppModules() se bloqueó por un módulo opcional colgado')),
      500
    );
  });

  await Promise.race([loaderSandbox.loadAguilaAppModules(), watchdog]);

  assert.ok(
    appendedScripts.some((s) => String(s.src).includes('inventory-ui.js')),
    'Hallazgo 2: los módulos críticos y dependientes deben haberse cargado'
  );
  assert.ok(
    appendedScripts.some((s) => String(s.src).includes('refills-today.js')),
    'Hallazgo 2: el módulo opcional colgado sí se intentó cargar'
  );
}

await runBlockFOptionalModuleTimeout();

// ============================================================
// G) REINTENTO AUTOMÁTICO Y MANUAL, IDEMPOTENCIA ANTI DOBLE DESCUENTO,
// CASO AMBIGUO 'Por verificar', EXCLUSIÓN DE AYER Y BOTÓN MANUAL
// ============================================================
async function runBlockGRetryPendingRefills() {
  const realTodayStr = sandbox.getLocalDateString(realNow);
  const realYesterdayMs = new Date(
    realNow.getFullYear(),
    realNow.getMonth(),
    realNow.getDate() - 1,
    17, 0, 0
  ).getTime();

  // G.1) Verificar botón manual "Reintentar pendientes" en vista Hoy cuando hay pendientes
  const reportWithPending = sandbox.buildRefillsTodayReport({
    determinante: '5232',
    now: fixedNow,
    todayStr,
    rawProducts: mockProducts,
    movimientos: mockMovimientos
  });
  sandbox.renderRefillsTodayUI(reportWithPending);
  const htmlConPendientes = elements.get('refills-today-container').innerHTML;
  assert.ok(
    /reintentar pendientes/i.test(htmlConPendientes),
    'Bloque G.1: la vista Hoy debe mostrar el botón manual "Reintentar pendientes" cuando hay pendientes hoy'
  );

  // Sin pendientes hoy, no debe mostrar el bloque de reintento
  const reportSinPendientes = sandbox.buildRefillsTodayReport({
    determinante: '5232',
    now: fixedNow,
    todayStr,
    rawProducts: mockProducts,
    movimientos: mockMovimientos.filter((m) => m.operationId !== 'pend-hoy')
  });
  sandbox.renderRefillsTodayUI(reportSinPendientes);
  const htmlSinPendientes = elements.get('refills-today-container').innerHTML;
  assert.ok(
    !/reintentar pendientes/i.test(htmlSinPendientes),
    'Bloque G.1: sin pendientes hoy no debe renderizarse el botón "Reintentar pendientes"'
  );

  // G.2) Verificar disparo automático del reintento al recuperar conexión (evento online en app.js)
  const appWindowListeners = new Map();
  let autoRetryCallsFromOnline = 0;
  let lastAutoRetryArg = null;
  const appElements = new Map([
    ['btn-offline-status', createMockElement('btn-offline-status', 'button')]
  ]);

  const appSandbox = {
    console: { log() {}, warn() {}, error() {} },
    Promise,
    navigator: { onLine: false },
    location: { hash: '' },
    scrollTo() {},
    setTimeout: (fn) => { fn(); return 0; },
    clearTimeout() {},
    showToast() {},
    checkRefillsTodayRollover() {},
    retryPendingRefillsToday(arg) {
      autoRetryCallsFromOnline += 1;
      lastAutoRetryArg = arg;
      return Promise.resolve({ retried: 1 });
    },
    addEventListener(evt, fn) {
      if (!appWindowListeners.has(evt)) appWindowListeners.set(evt, []);
      appWindowListeners.get(evt).push(fn);
    },
    document: {
      readyState: 'complete',
      visibilityState: 'visible',
      getElementById: (id) => appElements.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {}
    },
    window: null
  };
  appSandbox.window = appSandbox;
  vm.createContext(appSandbox);

  loadScriptInContext('app.js', appSandbox);
  const onlineHandlers = appWindowListeners.get('online') || [];
  assert.ok(onlineHandlers.length >= 1, 'Bloque G.2: app.js debe registrar el manejador del evento online');
  onlineHandlers.forEach((fn) => fn());
  assert.equal(
    autoRetryCallsFromOnline,
    1,
    'Bloque G.2: al dispararse el evento online, app.js debe ejecutar el reintento automático exactamente 1 vez'
  );
  assert.equal(lastAutoRetryArg?.trigger, 'online', 'Bloque G.2: el reintento automático debe indicar trigger "online"');

  // G.3, G.4 y G.5) Probar motor real de reintento (idempotencia, ambiguo 'Por verificar' y exclusión de ayer)
  const dbMovements = {
    // 1) Pendiente de HOY reintentable de forma segura (con payload completo)
    'refill-retry-ok-1': {
      operationId: 'refill-retry-ok-1',
      tipo: 'operacion_pendiente',
      estadoOperacion: 'pending',
      modoReintento: 'exit',
      mode: 'exit',
      productoNombre: 'Sabritas Original 45g',
      productoCodigo: '7501011111111',
      marca: 'Sabritas',
      piezasPorCaja: 24,
      cajasSolicitadas: 1,
      piezasSolicitadas: 24,
      loteId: 'lote-botana-1',
      selectedLoteId: 'lote-botana-1',
      bodega: 'Botana 1',
      warehouse: 'Botana 1',
      stockDescontado: false,
      stockMutationConfirmed: false,
      fecha: realTodayNoonMs,
      usuario: 'jose.garcia@pepsico.com'
    },
    // 2) Pendiente de HOY AMBIGUA (sin certeza de si ya descontó stock) -> debe marcarse 'Por verificar'
    'refill-retry-ambiguous-2': {
      operationId: 'refill-retry-ambiguous-2',
      tipo: 'operacion_pendiente',
      estadoOperacion: 'pending',
      productoNombre: 'Doritos Nacho 62g',
      productoCodigo: '7501012222222',
      marca: 'Sabritas',
      piezasPorCaja: 20,
      cajasSolicitadas: 2,
      piezasSolicitadas: 40,
      fecha: realTodayNoonMs + 1000,
      usuario: 'jose.garcia@pepsico.com'
    },
    // 3) Pendiente de AYER -> SOLO DEL DÍA: nunca debe reintentarse ni tocarse
    'refill-retry-yesterday-3': {
      operationId: 'refill-retry-yesterday-3',
      tipo: 'operacion_pendiente',
      estadoOperacion: 'pending',
      modoReintento: 'exit',
      mode: 'exit',
      productoNombre: 'Emperador Limón 109g',
      productoCodigo: '7501013333333',
      marca: 'Gamesa',
      piezasPorCaja: 24,
      cajasSolicitadas: 1,
      piezasSolicitadas: 24,
      loteId: 'lote-galleta-1',
      selectedLoteId: 'lote-galleta-1',
      bodega: 'Galleta 1',
      warehouse: 'Galleta 1',
      stockDescontado: false,
      fecha: realYesterdayMs,
      usuario: 'jose.garcia@pepsico.com'
    }
  };

  let stockDeductionsByCode = new Map();
  let stockRemaining = { '7501011111111': 5, '7501012222222': 3, '7501013333333': 4 };

  const retryStorage = new Map();
  const retryElements = new Map();
  for (const id of [
    'tab-refills-today',
    'refills-today-container',
    'refills-today-missing-list',
    'refills-today-missing-heading',
    'refill-today-badge-done',
    'refill-today-badge-missing',
    'total-movements',
    'refill-form',
    'refill-barcode',
    'refill-nombre',
    'refill-marca',
    'refill-piezas',
    'refill-warehouse',
    'refill-boxes',
    'refill-pieces',
    'refill-product-info',
    'refill-name-search',
    'refill-name-suggestions'
  ]) {
    retryElements.set(id, createMockElement(id));
  }

  function makeMovNodeRef(opId) {
    return {
      async once() {
        const val = dbMovements[opId] ? { ...dbMovements[opId] } : null;
        return { exists: () => val !== null, val: () => val };
      },
      async update(patch) {
        const prev = dbMovements[opId] || {};
        const resolvedPatch = {};
        Object.entries(patch || {}).forEach(([k, v]) => {
          resolvedPatch[k] = v === '__SERVER_TS__' ? realTodayNoonMs + 5000 : v;
        });
        dbMovements[opId] = { ...prev, ...resolvedPatch };
      },
      transaction(updater, cb) {
        const current = dbMovements[opId] ? { ...dbMovements[opId] } : null;
        const next = updater(current);
        if (next === undefined) {
          if (cb) cb(null, false, { val: () => current });
          return Promise.resolve({ committed: false, snapshot: { val: () => current } });
        }
        const cleaned = {};
        Object.entries(next || {}).forEach(([k, v]) => {
          cleaned[k] = v === '__SERVER_TS__' ? realTodayNoonMs + 5000 : v;
        });
        dbMovements[opId] = cleaned;
        const snap = { val: () => ({ ...cleaned }) };
        if (cb) cb(null, true, snap);
        return Promise.resolve({ committed: true, snapshot: snap });
      }
    };
  }

  const retrySandbox = {
    console: { log() {}, warn() {}, error() {} },
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    JSON,
    Intl,
    Promise,
    navigator: { onLine: true },
    setTimeout: (fn) => { fn(); return 0; },
    clearTimeout() {},
    showToast() {},
    withTimeout: (p) => p,
    parseRequiredInteger: (v, _name, min = 1) => {
      const n = parseInt(v, 10);
      if (!Number.isFinite(n) || n < min) throw new Error('Entero inválido');
      return n;
    },
    getCachedDeterminante: async () => '5232',
    normalizarNombreBodega: (b) => String(b || 'General').trim(),
    INVENTORY_CORE: { determinante: '5232', RECEPTION_WAREHOUSE: '📥 Recepción' },
    INVENTORY_STATE: {
      determinante: '5232',
      productos: mockProducts.map((p) => ({ ...p }))
    },
    ANALYTICS_STATE: { movimientos: [] },
    APP_STATE: { activeTab: 'refills-today' },
    buscarProductoPorCodigo: async (code) => {
      const found = mockProducts.find((p) => p.codigoBarras === code);
      if (!found) return null;
      return {
        ...found,
        stockTotal: stockRemaining[code] ?? found.stockTotal,
        lotes: [{ loteId: 'lote-botana-1', bodega: found.ubicacion, stock: stockRemaining[code] ?? found.stockTotal }],
        _exists: true
      };
    },
    modificarStock: async (code, qty, op) => {
      if (op === 'restar') {
        stockDeductionsByCode.set(code, (stockDeductionsByCode.get(code) || 0) + 1);
        stockRemaining[code] = Math.max(0, Number(((stockRemaining[code] || 0) - qty).toFixed(2)));
      }
      return stockRemaining[code];
    },
    modificarStockMultiLote: async (code, qty) => {
      stockDeductionsByCode.set(code, (stockDeductionsByCode.get(code) || 0) + 1);
      stockRemaining[code] = Math.max(0, Number(((stockRemaining[code] || 0) - qty).toFixed(2)));
      return { totalMovido: qty, detalle: [{ loteId: 'lote-auto', bodega: 'Botana 1', tomado: qty }] };
    },
    guardarProducto: async (data) => ({ loteId: 'lote-entry-1', ...data }),
    localStorage: {
      get length() { return retryStorage.size; },
      key: (i) => Array.from(retryStorage.keys())[i] ?? null,
      getItem: (k) => (retryStorage.has(k) ? retryStorage.get(k) : null),
      setItem: (k, v) => retryStorage.set(k, String(v)),
      removeItem: (k) => retryStorage.delete(k)
    },
    document: {
      readyState: 'complete',
      getElementById: (id) => retryElements.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: (tag) => createMockElement('', tag),
      addEventListener() {}
    },
    firebase: {
      auth: () => ({ currentUser: { email: 'jose.garcia@pepsico.com' } }),
      database: Object.assign(
        () => ({
          ref(refPath) {
            if (refPath === '.info/serverTimeOffset') {
              return { on(_e, cb) { cb({ val: () => 0 }); }, off() {} };
            }
            const movItemMatch = String(refPath).match(/^movimientos\/([^/]+)\/([^/]+)$/);
            if (movItemMatch) {
              return makeMovNodeRef(movItemMatch[2]);
            }
            const query = {
              orderByChild() { return query; },
              startAt() { return query; },
              endAt() { return query; },
              limitToLast() { return query; },
              async once() {
                const copy = JSON.parse(JSON.stringify(dbMovements));
                return { exists: () => Object.keys(copy).length > 0, val: () => copy };
              },
              on(_e, cb) {
                const copy = JSON.parse(JSON.stringify(dbMovements));
                cb({ val: () => copy });
              },
              off() {}
            };
            return query;
          }
        }),
        { ServerValue: { TIMESTAMP: '__SERVER_TS__' } }
      )
    },
    window: null
  };
  retrySandbox.window = retrySandbox;
  vm.createContext(retrySandbox);

  loadScriptInContext('date-utils.js', retrySandbox);
  loadScriptInContext('refill-safe.js', retrySandbox);
  loadScriptInContext('refills-today.js', retrySandbox);

  const retryFn = retrySandbox.retryPendingRefillsToday
    || retrySandbox.retryPendingRefills
    || retrySandbox.reintentarRellenosPendientes
    || retrySandbox.reintentarPendientesHoy
    || retrySandbox.retryPendingRefillOperations;

  assert.equal(
    typeof retryFn,
    'function',
    'Bloque G.3: debe existir una función global de reintento (ej. window.retryPendingRefillsToday o window.reintentarRellenosPendientes)'
  );

  // Ejecutar reintento 1.ª vez (recuperación de conexión) y 2.ª vez (prueba de idempotencia)
  await retryFn({ trigger: 'online', auto: true, todayStr: realTodayStr });
  const deductionsAfterFirst = stockDeductionsByCode.get('7501011111111') || 0;
  const mov1AfterFirst = dbMovements['refill-retry-ok-1'];

  await retryFn({ trigger: 'manual', auto: false, todayStr: realTodayStr });
  const deductionsAfterSecond = stockDeductionsByCode.get('7501011111111') || 0;

  // G.3) Idempotencia anti doble descuento: nunca puede descontar más de 1 vez
  assert.ok(
    deductionsAfterFirst <= 1,
    `Bloque G.3: la operación pendiente no puede descontar stock más de 1 vez (descontó ${deductionsAfterFirst})`
  );
  assert.equal(
    deductionsAfterSecond,
    deductionsAfterFirst,
    'Bloque G.3: un segundo reintento del mismo operationId NUNCA debe volver a descontar stock'
  );
  assert.ok(
    mov1AfterFirst.estadoOperacion === 'confirmed' || mov1AfterFirst.requiereReconciliacion === true,
    'Bloque G.3: la operación de hoy debe quedar confirmada o marcada para reconciliación segura'
  );

  // G.4) Operación ambigua (sin certeza de si descontó stock): NO descuenta a ciegas y queda 'Por verificar'
  const movAmbiguo = dbMovements['refill-retry-ambiguous-2'];
  assert.equal(
    stockDeductionsByCode.get('7501012222222') || 0,
    0,
    'Bloque G.4: ante estado ambiguo de descuento, NO debe descontar stock a ciegas'
  );
  assert.equal(
    movAmbiguo.requiereReconciliacion,
    true,
    'Bloque G.4: operación ambigua debe marcarse con requiereReconciliacion = true ("Por verificar")'
  );
  const checkAmbiguoSummary = retrySandbox.summarizeTodayRefills([movAmbiguo], realTodayStr);
  assert.equal(checkAmbiguoSummary.pendientes[0]?.estado, 'Por verificar', 'Bloque G.4: debe mostrarse como "Por verificar"');

  // G.5) Exclusión estricta de ayer (SOLO DEL DÍA)
  const movAyer = dbMovements['refill-retry-yesterday-3'];
  assert.equal(
    stockDeductionsByCode.get('7501013333333') || 0,
    0,
    'Bloque G.5: una operación pendiente de AYER nunca debe descontar stock'
  );
  assert.equal(
    movAyer.estadoOperacion,
    'pending',
    'Bloque G.5: una operación pendiente de AYER no debe modificarse ni reintentarse'
  );
}

await runBlockGRetryPendingRefills();

console.log('✅ PASS: tests/qa-refills-today.mjs (Bloques A-G: Hoy, Solo-Hoy, Anti-recursión, Anti-TDZ, Firma, Observer, Huella, Timeout opcional y Reintento)');