// ============================================================
// Águila Inventario Pro - Suite QA: Rellenos de hoy + Desplegable Solo-Hoy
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

// 1. Verificar integridad estructural de archivos existentes
const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
const appLoaderJs = fs.readFileSync(path.join(rootDir, 'app-loader.js'), 'utf8');
const appJs = fs.readFileSync(path.join(rootDir, 'app.js'), 'utf8');
const refillSafeJs = fs.readFileSync(path.join(rootDir, 'refill-safe.js'), 'utf8');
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
assert.ok(refillSafeJs.includes('onRefillMovementConfirmed'), 'refill-safe.js debe notificar confirmaciones');
assert.ok(dbRules.rules.movimientos.$determinante['.indexOn'].includes('fecha'), 'database.rules.json debe permanecer intacto');

// 2. Sandbox DOM + localStorage
const elements = new Map();
function createMockElement(id, tag = 'div') {
  const el = {
    id,
    tagName: tag.toUpperCase(),
    className: '',
    innerHTML: '',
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
      return child;
    },
    contains() { return false; },
    addEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    focus() {},
    setSelectionRange() {}
  };
  return el;
}

for (const id of [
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
  navigator: { onLine: true },
  setTimeout: (fn) => { fn(); return 0; },
  clearTimeout: () => {},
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

// A) Validar "Rellenos de hoy"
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

// Verificar escape XSS y badge accionable
sandbox.renderRefillsTodayUI(report);
const renderedHtml = elements.get('refills-today-container').innerHTML;
assert.ok(!renderedHtml.includes('<img src=x'), 'Debe escapar HTML malicioso en nombres de producto');
assert.ok(renderedHtml.includes('&lt;img src=x'), 'Debe renderizar texto escapado');
assert.ok(renderedHtml.includes('pendiente(s) de red hoy'), 'Debe mostrar alerta de operaciones pendientes');
assert.equal(elements.get('refill-today-badge-missing').textContent, '⚠️ 2 faltan', 'Badge debe reflejar accionables');

// B) Validar Estadísticas SOLO HOY (incluso si Analytics tiene periodo semanal o rango)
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

console.log('✅ PASS: tests/qa-refills-today.mjs (Auditoría 100% verificada)');