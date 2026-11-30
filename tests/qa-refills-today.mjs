// ============================================================
// Águila Inventario Pro - Suite QA: Rellenos de hoy + Desplegable Solo-Hoy
// Incluye pruebas anti-recursión, guarda anti-TDZ (_loadingPromise),
// caché por firma y MutationObserver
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
assert.ok(appLoaderJs.includes('refills-today.js?v=1.0'), 'app-loader.js debe cargar refills-today.js');
assert.ok(appLoaderJs.includes('analytics-refill-dropdown.js?v=1.0'), 'app-loader.js debe cargar analytics-refill-dropdown.js');
assert.ok(appJs.includes("tabName === 'refills-today'"), 'app.js debe enrutar refills-today');
assert.ok(appJs.includes('checkRefillsTodayRollover'), 'app.js debe revisar cambio de día al volver de segundo plano');
assert.ok(appJs.includes('_isSubscribing'), 'app.js debe verificar _isSubscribing antes de iniciar loadRefillsToday');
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
    style: {},
    children: [],
    parentNode: null,
    classList: {
      _set: new Set(['hidden']),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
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
// C) PRUEBA ANTI-RECURSIÓN: ENTRAR A ESTADÍSTICAS SIN SUSCRIPCIÓN
// Reproduce exactamente el congelamiento del PR #19:
// activeTab='analytics', _subscribedDet vacío, _isSubscribing=false,
// Firebase disparando on('value') síncronamente y applyFiltersAndRender activo.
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
          // Peor caso: Firebase entrega el snapshot de caché local de forma síncrona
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

// Preparar estado exacto del bug: pestaña Estadísticas activa, determinante en memoria, sin suscripción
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

// Contadores con tope de seguridad: fallan al instante si vuelve a existir recursión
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
    throw new Error(`RECURSION_INFINITA: refreshAnalyticsRefillDropdown superó el tope de seguridad`);
  }
  return realRefreshDropdown.apply(this, args);
};

// C.1) Llamar refreshAnalyticsRefillDropdown() sola sin suscripción NO debe iniciar loadRefillsToday()
sandbox.refreshAnalyticsRefillDropdown();
assert.equal(loadRefillsCalls, 0, 'refreshAnalyticsRefillDropdown() nunca debe invocar loadRefillsToday()');
assert.equal(firebaseMovSubscriptions, 0, 'No debe abrir listener de Firebase desde el desplegable');

// C.2) Simular el loader exacto de runTabLoader('analytics') en app.js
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

// C.3) Candado de reentrancia: si _isSubscribing está activo, re-entrar a loadRefillsToday() no hace nada
rtState._isSubscribing = true;
const prevSubs = firebaseMovSubscriptions;
await realLoadRefillsToday(true);
assert.equal(firebaseMovSubscriptions, prevSubs, 'Mientras _isSubscribing es true no debe abrir otra suscripción');
rtState._isSubscribing = false;

// C.4) Disparar applyFiltersAndRender() envuelto mientras se está en Estadísticas no genera bucle y aplica debounce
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

// C.5) Guarda anti-TDZ: _loadingPromise === null y _isSubscribing === false en ruta síncrona y ruta con await
// Ruta síncrona (sin await: determinante ya disponible en memoria)
const syncLoadPromise = realLoadRefillsToday(true);
assert.equal(rtState._isSubscribing, false, 'Ruta síncrona (sin await): _isSubscribing debe quedar en false inmediatamente');
assert.equal(rtState._loadingPromise, null, 'Ruta síncrona (sin await): _loadingPromise debe quedar en null y no retener la promesa resuelta');
await syncLoadPromise;
assert.equal(rtState._isSubscribing, false, 'Ruta síncrona (post-await): _isSubscribing debe permanecer en false');
assert.equal(rtState._loadingPromise, null, 'Ruta síncrona (post-await): _loadingPromise debe permanecer en null');

// Ruta asíncrona (con await en getCachedDeterminante)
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
assert.equal(rtState._isSubscribing, true, 'Ruta asíncrona (en curso): _isSubscribing debe estar en true mientras espera getCachedDeterminante');
assert.ok(
  rtState._loadingPromise && typeof rtState._loadingPromise.then === 'function',
  'Ruta asíncrona (en curso): _loadingPromise debe retener la promesa activa'
);

// Re-entrada concurrente durante el await no debe abrir otra suscripción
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

// D.1) refreshRefillsTodaySummary() con la misma firma devuelve el mismo reporte en caché y no renderiza Hoy si está oculta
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

// Si realmente cambia el stock, sí debe recalcular nueva firma y nuevo reporte (sin renderizar Hoy por estar oculta)
sandbox.INVENTORY_STATE.productos[1].stockTotal = 7;
const updatedReport = sandbox.refreshRefillsTodaySummary();
assert.notStrictEqual(updatedReport, cachedReportRef, 'Al cambiar el stock sí debe recalcular un nuevo reporte');
assert.notEqual(rtState.lastDataSignature, cachedSignature, 'La firma debe cambiar cuando cambian los datos');
assert.equal(todayContainer.innerHTML, htmlSnapshotBefore, 'Incluso recalculando, no debe renderizar #tab-refills-today si activeTab es analytics');

// D.2) MutationObserver en #stats-container no debe programar renders por mutaciones del propio desplegable
const statsContainer = elements.get('stats-container');
const statsObserver = observerInstances.find((o) => o.target === statsContainer);
assert.ok(statsObserver, 'Debe existir un MutationObserver observando #stats-container');
assert.equal(statsObserver.connected, true, 'El MutationObserver debe estar conectado');

pendingMutations.length = 0;
queuedTimers.clear();
scheduledTimersCount = 0;

// Forzar un render completo del desplegable (appendChild / innerHTML propios)
sandbox.ANALYTICS_DROPDOWN_STATE.lastRenderSignature = '';
sandbox.renderAnalyticsRefillDropdown();

assert.equal(pendingMutations.length, 0, 'pauseObserver() debe impedir que sus propias escrituras disparen el observer');
assert.equal(scheduledTimersCount, 0, 'Las escrituras propias del desplegable no deben programar otro render');
assert.equal(statsObserver.connected, true, 'resumeObserver() debe dejar el observer reconectado');

// Simular entrega asíncrona de mutaciones propias del desplegable (appendChild inicial e innerHTML interno)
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

// Confirmar que una mutación EXTERNA real en #stats-container sí programa exactamente 1 actualización sin cascada
const externalStatsCard = createMockElement('analytics-external-kpi', 'div');
statsContainer.appendChild(externalStatsCard);
const delivered = deliverPendingMutations();
assert.ok(delivered >= 1, 'Una mutación externa en #stats-container sí debe ser observada');
assert.equal(scheduledTimersCount, 1, 'Una mutación externa debe programar 1 actualización debounced');

sandbox.ANALYTICS_DROPDOWN_STATE.lastRenderSignature = '';
flushQueuedTimers();
assert.equal(pendingMutations.length, 0, 'El render disparado por mutación externa no debe generar nuevas mutaciones propias');
assert.equal(scheduledTimersCount, 1, 'No debe encadenarse un segundo render tras actualizar el desplegable');

console.log('✅ PASS: tests/qa-refills-today.mjs (Rellenos de hoy + Solo-Hoy + Anti-recursión + Anti-TDZ + Firma + Observer)');