// ============================================================
// Águila Inventario Pro - Módulo: inventory-core.js
// Copyright © 2026 José A. G. Betancourt
// ============================================================

'use strict';

window.INVENTORY_CORE = {
  determinante: null,
  _initialized: false,
  RECEPTION_WAREHOUSE: "📥 Recepción",
  _catalogCache: { data: {}, timestamp: 0 },
  invalidateCatalogCache: () => {
    window.INVENTORY_CORE._catalogCache = { data: {}, timestamp: 0 };
    console.log('🧹 [CORE] Catalog Cache invalidado');
  },
  ...(window.INVENTORY_CORE || {})
};
if (!window.INVENTORY_CORE._catalogCache || typeof window.INVENTORY_CORE._catalogCache.data !== 'object' || window.INVENTORY_CORE._catalogCache.data === null) {
  window.INVENTORY_CORE._catalogCache = { data: {}, timestamp: 0 };
}

// Inicializar estado global del inventario
if (!window.INVENTORY_STATE) {
    window.INVENTORY_STATE = {
          productos: [],
          lotes: {},
          isRenderingInventory: false,
          lastUpdate: null,
          determinante: null
    };
}

// ============================================================
// 1. DETERMINANTE (con caché)
// ============================================================
async function getCachedDeterminante() {
  if (window.INVENTORY_CORE.determinante) {
    return window.INVENTORY_CORE.determinante;
  }
  const user = firebase.auth().currentUser;
  if (!user) return null;
  try {
    const snapshot = await firebase.database()
      .ref('usuarios/' + user.uid).once('value');
    const rawDet = snapshot.val()?.determinante ?? snapshot.val()?.determinanteTienda;
    const det = rawDet ? String(rawDet).trim().toUpperCase().replace(/[\s-]+/g, '') : null;
    if (det) window.INVENTORY_CORE.determinante = det;
    return det;
  } catch (error) {
    console.error('❌ [CORE] Error determinante:', error);
    return null;
  }
}

// ============================================================
// 2. SANITIZAR CÓDIGO DE BARRAS
// ============================================================
function sanitizeBarcode(barcode) {
  if (!barcode || typeof barcode !== 'string') return null;
  const clean = barcode.trim();
  if (clean.length < 8) return null;
  return clean.replace(/[.#$\[\]/]/g, '_');
}

function parseRequiredInteger(value, fieldName, minimum) {
  const raw = typeof value === 'string' ? value.trim() : value;
  if (raw === '' || raw === null || raw === undefined) throw new Error(fieldName + ' es obligatorio');
  if (typeof raw === 'string' && !/^\d+$/.test(raw)) throw new Error(fieldName + ' debe ser un entero');
  const numeric = Number(raw);
  if (!Number.isFinite(numeric) || !Number.isInteger(numeric) || numeric < minimum || Object.is(numeric, -0)) {
    throw new Error(fieldName + (minimum > 0 ? ' debe ser un entero mayor que 0' : ' debe ser un entero mayor o igual a 0'));
  }
  return numeric;
}

function parseRequiredQuantity(value, fieldName, minimum = 0) {
  const raw = typeof value === 'string' ? value.trim() : value;
  if (raw === '' || raw === null || raw === undefined) throw new Error(fieldName + ' es obligatorio');
  const numeric = Number(raw);
  if (!Number.isFinite(numeric) || numeric < minimum || Object.is(numeric, -0)) {
    throw new Error(fieldName + (minimum > 0 ? ' debe ser mayor que 0' : ' debe ser mayor o igual a 0'));
  }
  return parseFloat(numeric.toFixed(2));
}

function validateRequiredIsoLocalDate(value, allowEmpty = false) {
  if (!value || typeof value !== 'string' || !value.trim()) {
    if (allowEmpty) return '';
    throw new Error('Fecha de caducidad debe ser una fecha válida YYYY-MM-DD');
  }
  const trimmed = value.trim();
  if (trimmed === 'sin-fecha') return 'sin-fecha';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    if (allowEmpty) return 'sin-fecha';
    throw new Error('Fecha de caducidad debe ser una fecha válida YYYY-MM-DD');
  }
  const [year, month, day] = trimmed.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    if (allowEmpty) return 'sin-fecha';
    throw new Error('Fecha de caducidad debe ser una fecha válida YYYY-MM-DD');
  }
  return trimmed;
}

// Catálogo estándar de bodegas
const BODEGAS_ESTANDAR_POR_MARCA = {
  'Gamesa': ['Galleta 1', 'Galleta 2', 'Galleta 3', 'Galleta 4'],
  'Sabritas': ['Botana 1', 'Botana 2', 'Botana 3', 'Botana 4'],
  'Quaker': ['Avena', 'Cereal'],
  'Sonric\'s': ['Dulces 1', 'Dulces 2'],
  'Cacahuates': ['Botana 1', 'Botana 2', 'Botana 3', 'Botana 4'],
  'default': ['General']
};

const BODEGAS_ESTANDAR_TODAS = [
  'Galleta 1', 'Galleta 2', 'Galleta 3', 'Galleta 4',
  'Botana 1', 'Botana 2', 'Botana 3', 'Botana 4',
  'Avena', 'Cereal',
  'Dulces 1', 'Dulces 2',
  'General', '📥 Recepción'
];

function normalizarNombreBodega(nombre) {
  if (!nombre || typeof nombre !== 'string') return 'General';
  const trimmed = nombre.trim().replace(/\s+/g, ' ');
  if (!trimmed) return 'General';

  const matched = BODEGAS_ESTANDAR_TODAS.find(b => b.toLowerCase() === trimmed.toLowerCase());
  if (matched) return matched;
  if (/recepci[oó]n/i.test(trimmed)) return '📥 Recepción';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function getBodegasEstandarParaMarca(marca) {
  if (!marca || typeof marca !== 'string') return BODEGAS_ESTANDAR_POR_MARCA['default'] || ['General'];
  const clean = marca.trim().toLowerCase();
  for (const [key, val] of Object.entries(BODEGAS_ESTANDAR_POR_MARCA)) {
    if (key.toLowerCase() === clean) return val;
  }
  if (clean.includes('sabritas') || clean.includes('botana') || clean.includes('cacahuate') || clean.includes('fritura') || clean.includes('dorito') || clean.includes('cheeto')) {
    return BODEGAS_ESTANDAR_POR_MARCA['Sabritas'];
  }
  if (clean.includes('gamesa') || clean.includes('galleta') || clean.includes('maravilla') || clean.includes('emperador')) {
    return BODEGAS_ESTANDAR_POR_MARCA['Gamesa'];
  }
  if (clean.includes('quaker') || clean.includes('avena') || clean.includes('cereal')) {
    return BODEGAS_ESTANDAR_POR_MARCA['Quaker'];
  }
  if (clean.includes('sonric') || clean.includes('dulce')) {
    return BODEGAS_ESTANDAR_POR_MARCA['Sonric\'s'];
  }
  return BODEGAS_ESTANDAR_POR_MARCA['default'] || ['General'];
}

function validateProductInput(formData, allowEmptyDate = false) {
  const loc = (formData?.ubicacion || formData?.bodega || '').trim();
  const isReception = loc === (window.INVENTORY_CORE?.RECEPTION_WAREHOUSE || "📥 Recepción")
    || /recepci[oó]n/i.test(loc);
  const canBeEmptyDate = allowEmptyDate || isReception || !formData?.fechaCaducidad;

  return {
    cajas: parseRequiredQuantity(formData?.cajas, 'Cajas', 0),
    piezasPorCaja: parseRequiredInteger(formData?.piezasPorCaja, 'Piezas por caja', 1),
    fechaCaducidad: validateRequiredIsoLocalDate(formData?.fechaCaducidad, canBeEmptyDate)
  };
}

// ============================================================
// 3. GENERAR ID DE LOTE Y CÓMPUTO DE TOTALES
// ============================================================
function generarLoteId(bodega, fechaCaducidad) {
  const normFn = (typeof normalizarNombreBodega === 'function' ? normalizarNombreBodega : (b => String(b || 'General').trim()));
  const b = normFn(bodega || 'General');
  const f = (fechaCaducidad && String(fechaCaducidad).trim()) ? String(fechaCaducidad).trim() : 'sin-fecha';
  const raw = `${b}_${f}`;
  return btoa(unescape(encodeURIComponent(raw)))
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function computeProductTotals(lotes, piezasPorCaja) {
  let totalCajas = 0;
  if (lotes && typeof lotes === 'object') {
    Object.values(lotes).forEach(lote => {
      if (lote && typeof lote === 'object') {
        const s = parseFloat(lote.stock) || 0;
        if (s > 0) totalCajas += s;
      }
    });
  }
  totalCajas = parseFloat(totalCajas.toFixed(2));
  const ppc = parseInt(piezasPorCaja, 10) || 1;
  const totalPiezas = Math.round(totalCajas * ppc);
  return {
    stockTotal: totalCajas,
    totalCajas: totalCajas,
    totalPiezas: totalPiezas,
    stock: totalCajas
  };
}

function parseLocalDateFallback(value) {
  if (typeof window !== 'undefined' && typeof window.parseLocalDate === 'function') {
    return window.parseLocalDate(value);
  }
  if (!value || value === 'sin-fecha') return null;
  if (value instanceof Date) {
    return !Number.isNaN(value.getTime()) ? value : null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? new Date(value) : null;
  }
  if (typeof value !== 'string') return null;
  const s = value.trim();
  if (!s || s === 'sin-fecha') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (match) {
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    const parsed = new Date(y, m - 1, d);
    if (parsed.getFullYear() === y && parsed.getMonth() === m - 1 && parsed.getDate() === d) {
      return parsed;
    }
    return null;
  }
  const parsed = new Date(s);
  return !Number.isNaN(parsed.getTime()) ? parsed : null;
}

function getEarliestActiveExpiry(lotes) {
  if (!lotes || typeof lotes !== 'object') return '';
  let earliestStr = '';
  let earliestDate = null;
  Object.values(lotes).forEach(lot => {
    if (!lot || typeof lot !== 'object') return;
    if ((parseFloat(lot.stock) || 0) <= 0) return;
    const rawCad = lot.fechaCaducidad;
    if (!rawCad || typeof rawCad !== 'string') return;
    const trimmedCad = rawCad.trim();
    if (!trimmedCad || trimmedCad === 'sin-fecha') return;
    const d = parseLocalDateFallback(trimmedCad);
    if (!d) return;
    if (!earliestDate || d.getTime() < earliestDate.getTime()) {
      earliestDate = d;
      earliestStr = trimmedCad;
    }
  });
  return earliestStr;
}

const MAX_TRACKED_OPERATIONS = 80;
const MAX_MEMORY_SYNCED_OPS = 250;

if (!(window.__aguilaMemorySyncedOps instanceof Set)) {
  window.__aguilaMemorySyncedOps = new Set();
}

function sanitizeOperationKey(opId) {
  if (opId === null || opId === undefined) return '';
  return String(opId).trim().replace(/[.#$\[\]/]/g, '_');
}

function getEffectiveTimestampMs() {
  const offset = Number(window.REFILLS_TODAY_STATE?.serverTimeOffsetMs) || 0;
  return Date.now() + offset;
}

function resolveServerSentinelsForMemory(value, nowMs = getEffectiveTimestampMs()) {
  if (value === null || value === undefined || typeof value !== 'object') return value;
  if (Object.prototype.hasOwnProperty.call(value, '.sv') && value['.sv'] === 'timestamp') {
    return nowMs;
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveServerSentinelsForMemory(item, nowMs));
  }
  const cloned = {};
  for (const [k, v] of Object.entries(value)) {
    cloned[k] = resolveServerSentinelsForMemory(v, nowMs);
  }
  return cloned;
}

function recordMemorySyncedOperation(opId) {
  const opKey = sanitizeOperationKey(opId);
  if (!opKey) return;
  if (!(window.__aguilaMemorySyncedOps instanceof Set)) {
    window.__aguilaMemorySyncedOps = new Set();
  }
  if (window.__aguilaMemorySyncedOps.has(opKey)) {
    window.__aguilaMemorySyncedOps.delete(opKey);
  }
  window.__aguilaMemorySyncedOps.add(opKey);
  while (window.__aguilaMemorySyncedOps.size > MAX_MEMORY_SYNCED_OPS) {
    const oldest = window.__aguilaMemorySyncedOps.values().next().value;
    if (!oldest) break;
    window.__aguilaMemorySyncedOps.delete(oldest);
  }
}

function buildNextAppliedOperationsMap(existingMap, opKey, meta = {}) {
  const base = (existingMap && typeof existingMap === 'object' && !Array.isArray(existingMap))
    ? { ...existingMap }
    : {};
  if (!opKey) return base;
  base[opKey] = {
    ts: getEffectiveTimestampMs(),
    ...meta
  };
  const entries = Object.entries(base);
  if (entries.length <= MAX_TRACKED_OPERATIONS) return base;
  entries.sort((a, b) => (Number(b[1]?.ts) || 0) - (Number(a[1]?.ts) || 0));
  const pruned = {};
  for (let i = 0; i < MAX_TRACKED_OPERATIONS; i++) {
    pruned[entries[i][0]] = entries[i][1];
  }
  return pruned;
}

async function prefetchProductSnapshot(productRef, timeoutMs = 10000) {
  if (!productRef || typeof productRef.once !== 'function') return null;
  try {
    const lecturaPrevia = productRef.once('value');
    return await (typeof window.withTimeout === 'function'
      ? window.withTimeout(lecturaPrevia, timeoutMs, 'LecturaStock')
      : lecturaPrevia);
  } catch (e) {
    throw new Error('Sin conexión estable: no se pudo leer el producto. Intenta de nuevo.');
  }
}

window.generarLoteId = generarLoteId;
window.computeProductTotals = computeProductTotals;
window.getEarliestActiveExpiry = getEarliestActiveExpiry;
window.sanitizeOperationKey = sanitizeOperationKey;
if (window.INVENTORY_CORE) {
  window.INVENTORY_CORE.generarLoteId = generarLoteId;
  window.INVENTORY_CORE.computeProductTotals = computeProductTotals;
  window.INVENTORY_CORE.getEarliestActiveExpiry = getEarliestActiveExpiry;
  window.INVENTORY_CORE.sanitizeOperationKey = sanitizeOperationKey;
}

// ============================================================
// 3.1 SINCRONIZACIÓN EN MEMORIA Y RECONCILIACIÓN (R1)
// ============================================================
function sincronizarProductoEnMemoria(codigoBarras, productoData, options = {}) {
  if (!codigoBarras) return;
  const safeCode = (typeof sanitizeBarcode === 'function' ? sanitizeBarcode(codigoBarras) : null)
    || String(codigoBarras || '').trim().replace(/[.#$\[\]/]/g, '_');
  if (!safeCode) return;

  window.INVENTORY_STATE = window.INVENTORY_STATE || {};
  if (!Array.isArray(window.INVENTORY_STATE.productos)) {
    window.INVENTORY_STATE.productos = [];
  }

  const effectiveNow = getEffectiveTimestampMs();
  if (options?.operationId) {
    recordMemorySyncedOperation(options.operationId);
  }

  // 1. Registrar timestamp y datos en el registro de mutaciones locales para reconciliación anti-stale
  window.INVENTORY_STATE._lastLocalMutations = window.INVENTORY_STATE._lastLocalMutations || {};
  window.INVENTORY_STATE._lastLocalMutations[safeCode] = {
    timestamp: effectiveNow,
    data: (productoData && typeof productoData === 'object') ? resolveServerSentinelsForMemory(productoData, effectiveNow) : null
  };

  // 2. Estampado de última sincronización para prevenir re-entrancia y doble conteo
  window.INVENTORY_STATE.__lastSyncedBarcode = safeCode;
  window.INVENTORY_STATE.__lastSyncedAt = Date.now();

  // 3. Remover entradas previas del producto
  const targetLower = safeCode.toLowerCase();
  window.INVENTORY_STATE.productos = window.INVENTORY_STATE.productos.filter(p => {
    const pCode = String(p.codigoBarras || p.codigo || p.id || '').trim().replace(/[.#$\[\]/]/g, '_').toLowerCase();
    return pCode !== targetLower;
  });

  // 4. Aplanar lotes confirmados
  const newLots = [];
  if (productoData && typeof productoData === 'object') {
    const nombre = productoData.nombre || 'Sin nombre';
    const marca = productoData.marca || 'Otra';
    const piezasPorCaja = parseInt(productoData.piezasPorCaja, 10) || 0;
    const lotesMap = productoData.lotes && typeof productoData.lotes === 'object' ? productoData.lotes : null;

    if (lotesMap && Object.keys(lotesMap).length > 0) {
      const activeLots = Object.entries(lotesMap).filter(([_, l]) => l && (parseFloat(l.stock) || 0) > 0);
      if (activeLots.length > 0) {
        activeLots.forEach(([loteId, lote]) => {
          const rawUbi = lote.bodega || lote.ubicacion || 'General';
          const bName = (typeof window.normalizarNombreBodega === 'function')
            ? window.normalizarNombreBodega(rawUbi)
            : (typeof normalizarNombreBodega === 'function' ? normalizarNombreBodega(rawUbi) : rawUbi.trim());
          const stock = parseFloat(lote.stock) || 0;
          const cad = (lote.fechaCaducidad && lote.fechaCaducidad !== 'sin-fecha')
            ? String(lote.fechaCaducidad).trim()
            : '';

          newLots.push({
            id: loteId,
            loteId: loteId,
            codigoBarras: safeCode,
            nombre,
            marca,
            piezasPorCaja,
            ubicacion: bName,
            bodega: bName,
            fechaCaducidad: cad,
            stockTotal: stock,
            cajas: stock,
            totalCajas: stock,
            stock: stock,
            _version: 'v3'
          });
        });
      }
    } else {
      const rawStock = parseFloat(productoData.stockTotal ?? productoData.cajas ?? productoData.totalCajas ?? productoData.stock ?? 0) || 0;
      if (rawStock > 0) {
        const rawUbi = productoData.ubicacion || productoData.bodega || 'General';
        const bName = (typeof window.normalizarNombreBodega === 'function')
          ? window.normalizarNombreBodega(rawUbi)
          : (typeof normalizarNombreBodega === 'function' ? normalizarNombreBodega(rawUbi) : rawUbi.trim());
        const cad = (productoData.fechaCaducidad && productoData.fechaCaducidad !== 'sin-fecha')
          ? String(productoData.fechaCaducidad).trim()
          : '';

        newLots.push({
          id: safeCode,
          loteId: safeCode,
          codigoBarras: safeCode,
          nombre,
          marca,
          piezasPorCaja,
          ubicacion: bName,
          bodega: bName,
          fechaCaducidad: cad,
          stockTotal: rawStock,
          cajas: rawStock,
          totalCajas: rawStock,
          stock: rawStock,
          _version: 'v2'
        });
      }
    }

    // 5. Manejar productos con 0 stock (agotados): insertar placeholder para conservar visibilidad en catálogo y resumen
    if (newLots.length === 0) {
      const rawUbi = productoData.ubicacion || productoData.bodega || 'General';
      const bName = (typeof window.normalizarNombreBodega === 'function')
        ? window.normalizarNombreBodega(rawUbi)
        : (typeof normalizarNombreBodega === 'function' ? normalizarNombreBodega(rawUbi) : rawUbi.trim());

      newLots.push({
        id: safeCode,
        loteId: safeCode,
        codigoBarras: safeCode,
        nombre,
        marca,
        piezasPorCaja,
        ubicacion: bName,
        bodega: bName,
        fechaCaducidad: '',
        stockTotal: 0,
        cajas: 0,
        totalCajas: 0,
        stock: 0,
        _version: lotesMap ? 'v3' : 'v2'
      });
    }
  }

  // 6. Incorporar lotes actualizados al arreglo en memoria
  window.INVENTORY_STATE.productos.push(...newLots);

  // 7. Refrescar interfaz de inmediato (0ms latencia)
  if (typeof window.applyFiltersAndRender === 'function') {
    window.applyFiltersAndRender();
  }
}

window.sincronizarProductoEnMemoria = sincronizarProductoEnMemoria;
if (window.INVENTORY_CORE) {
  window.INVENTORY_CORE.sincronizarProductoEnMemoria = sincronizarProductoEnMemoria;
}

// ============================================================
// 4. REFERENCIA AL PRODUCTO
// ============================================================
function getProductRef(determinante, codigoBarras) {
  const safeCode = sanitizeBarcode(codigoBarras);
  if (!safeCode || !determinante) return null;
  return firebase.database().ref(`productos/${determinante}/${safeCode}`);
}

function getCatalogProductRef(codigoBarras) {
  const safeCode = sanitizeBarcode(codigoBarras);
  if (!safeCode) return null;
  return firebase.database().ref(`catalogoProductos/${safeCode}`);
}

const BASE_CATALOGO_PRODUCTOS = {};

// ============================================================
// 5. BUSCADOR INTELIGENTE MULTI-TIENDA (Caché Offline)
// ============================================================
let catalogoMemoria = null;

let catalogoCargando = null;
let catalogoUltimoIntento = 0;
let catalogoUltimaCarga = 0;

window.cargarCatalogoCompleto = function(forzar) {
  // 1) Copia local: disponible al instante y sin red
  if (!catalogoMemoria) {
    try {
      const local = localStorage.getItem('aguila_catalogo');
      if (local) catalogoMemoria = JSON.parse(local);
    } catch (e) { console.error('Error leyendo caché de catálogo', e); }
  }

  if (typeof firebase === 'undefined' || typeof firebase.database !== 'function') {
    return Promise.resolve(catalogoMemoria);
  }
  if (catalogoCargando) return catalogoCargando;

  const ahora = Date.now();
  if (!forzar && (ahora - catalogoUltimaCarga < 10 * 60 * 1000 || ahora - catalogoUltimoIntento < 30 * 1000)) {
    return Promise.resolve(catalogoMemoria);
  }
  catalogoUltimoIntento = ahora;

  // 2) Actualización desde Firebase en segundo plano, con límite de tiempo
  const lectura = firebase.database().ref('catalogoProductos').once('value');
  const conLimite = (typeof window.withTimeout === 'function')
    ? window.withTimeout(lectura, 20000, 'Catalogo')
    : lectura;

  catalogoCargando = conLimite
    .then(snap => {
      catalogoMemoria = snap.val() || {};
      catalogoUltimaCarga = Date.now();
      try { localStorage.setItem('aguila_catalogo', JSON.stringify(catalogoMemoria)); }
      catch (e) { console.warn('Catálogo demasiado grande para guardarlo en el teléfono'); }
      return catalogoMemoria;
    })
    .catch(() => {
      console.warn('Catálogo: usando copia local (sin conexión estable)');
      return catalogoMemoria;
    })
    .finally(() => { catalogoCargando = null; });

  return catalogoCargando;
};

async function buscarCatalogoPorNombre(query) {
  if (!query || query.trim().length < 2) return [];

  const strip = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const cleanTerm = strip(query);
  const terms = cleanTerm.split(/\s+/).filter(Boolean);

  // Carga la copia local (síncrono) y refresca en segundo plano sin esperar a la red
  if (!catalogoMemoria) window.cargarCatalogoCompleto();

  const catalog = {};

  if (window.INVENTORY_STATE?.productos && Array.isArray(window.INVENTORY_STATE.productos)) {
    window.INVENTORY_STATE.productos.forEach(p => {
      const code = p.codigoBarras || p.codigo;
      if (code && p.nombre && !catalog[code]) {
        catalog[code] = {
          nombre: p.nombre,
          marca: p.marca || 'Otra',
          piezasPorCaja: Number(p.piezasPorCaja) || 24
        };
      }
    });
  }

  if (catalogoMemoria) {
    Object.keys(catalogoMemoria).forEach(code => {
      if (!catalog[code]) catalog[code] = catalogoMemoria[code];
    });
  }

  const items = Object.entries(catalog).map(([codigo, data]) => ({ codigo, ...data }));

  return items
    .filter(p => {
      const combined = strip((p.nombre || '') + ' ' + (p.marca || '') + ' ' + (p.codigo || ''));
      return terms.every(t => combined.includes(t));
    })
    .sort((a, b) => {
      const aName = strip(a.nombre);
      const bName = strip(b.nombre);
      const aInName = terms.every(t => aName.includes(t)) ? 2 : (terms.some(t => aName.includes(t)) ? 1 : 0);
      const bInName = terms.every(t => bName.includes(t)) ? 2 : (terms.some(t => bName.includes(t)) ? 1 : 0);
      if (aInName !== bInName) return bInName - aInName;
      return (a.nombre || '').localeCompare(b.nombre || '');
    })
    .slice(0, 25);
}

function iniciarSincronizacionEnTiempoRealCatalogo() {
    console.log('🛡️ [CORE] Sincronización masiva de catálogo desactivada (Modo Rendimiento Bajo Demanda Activo).');
    if (typeof window.cargarCatalogoCompleto === 'function') window.cargarCatalogoCompleto();
    return;
}

function sincronizarProductosLocalesAlCatalogoGlobal(productsObject) {
  return;
}

async function sincronizarCatalogoBaseEnFirebase(forzar = false) {
    console.log('🛡️ [CORE] Descarga masiva del catálogo base desactivada por rendimiento.');
    return { success: true, count: 0 };
}

// Búsqueda Bajo Demanda
async function buscarProductoPorCodigo(codigoBarras) {
  const det = await getCachedDeterminante();
  if (!det) return null;

  const safeCode = sanitizeBarcode(codigoBarras);
  if (!safeCode) return null;

  const ref = getProductRef(det, safeCode);
  if (!ref) return null;

  try {
    const snapshot = await ref.once('value');

    if (!snapshot.exists()) {
      const catalogRef = getCatalogProductRef(safeCode);
      const catalogSnapshot = catalogRef ? await catalogRef.once('value') : null;

      if (catalogSnapshot?.exists()) {
        const catData = catalogSnapshot.val();
        return {
          nombre: catData.nombre || '',
          marca: catData.marca || 'Otra',
          piezasPorCaja: Number(catData.piezasPorCaja) || 24,
          categoria: catData.categoria || catData.marca || 'Otra',
          codigoBarras: safeCode,
          stockTotal: 0,
          lotes: [],
          _exists: false,
          _catalogExists: true,
          _ref: ref
        };
      }

      return {
        codigoBarras: safeCode,
        _exists: false,
        _catalogExists: false,
        _ref: ref
      };
    }

    const data = snapshot.val();

    let stockTotal = 0;
    const lotesArray = [];

    if (data.lotes) {
      Object.entries(data.lotes).forEach(([loteId, lote]) => {
        const s = parseFloat(lote.stock) || 0;
        stockTotal += s;
        lotesArray.push({
          loteId,
          bodega: lote.bodega || 'General',
          fechaCaducidad: lote.fechaCaducidad || '',
          stock: s,
          actualizado: lote.actualizado
        });
      });
    } else if (data.stockTotal !== undefined) {
      stockTotal = parseFloat(data.stockTotal) || 0;
      lotesArray.push({
        loteId: 'legacy',
        bodega: data.bodega || data.ubicacion || 'General',
        fechaCaducidad: data.fechaCaducidad || '',
        stock: stockTotal,
        actualizado: data.fechaActualizacion
      });
    }

    return {
      ...data,
      codigoBarras: safeCode,
      stockTotal,
      lotes: lotesArray,
      _exists: true,
      _ref: ref
    };
  } catch (error) {
    console.error('❌ [CORE] Error buscando producto:', error);
    return null;
  }
}

// ============================================================
// 6. GUARDAR PRODUCTO
// ============================================================
async function guardarProducto(formData, options = {}) {
  const rawUbicacion = (formData?.ubicacion || formData?.bodega || '').trim();
  const isReception = rawUbicacion === (window.INVENTORY_CORE?.RECEPTION_WAREHOUSE || "📥 Recepción")
    || /recepci[oó]n/i.test(rawUbicacion);
  const allowEmptyDate = !formData?.fechaCaducidad || isReception;
  const validated = validateProductInput(formData, allowEmptyDate);
  const det = await getCachedDeterminante();
  if (!det) throw new Error('No se pudo obtener el determinante');

  const safeCode = sanitizeBarcode(formData.codigoBarras);
  if (!safeCode) throw new Error('Código de barras inválido');

  const opKey = sanitizeOperationKey(options?.operationId);
  const usuario = firebase.auth().currentUser?.email || 'sistema';
  const bodega = normalizarNombreBodega(rawUbicacion);
  const fechaCaducidad = validated.fechaCaducidad || 'sin-fecha';
  const loteId = generarLoteId(bodega, fechaCaducidad);
  const ahora = firebase.database.ServerValue.TIMESTAMP;
  const cajasLlegadas = validated.cajas;
  const piezasPorCaja = validated.piezasPorCaja;

  const catalogRef = getCatalogProductRef(safeCode);
  if (catalogRef) {
    try {
      const catalogSnapshot = await catalogRef.once('value');
      const catVal = catalogSnapshot?.val();
      const currentUid = firebase.auth().currentUser?.uid || 'sistema';

      if (!catalogSnapshot.exists()) {
        await catalogRef.set({
          nombre: formData.nombre.trim(),
          marca: formData.marca.trim(),
          piezasPorCaja,
          categoria: formData.marca.trim(),
          creadoEn: ahora,
          creadoPor: currentUid
        });
      } else if (catVal) {
        const needsUpdate = (!catVal.nombre || catVal.nombre !== formData.nombre.trim() ||
                             !catVal.piezasPorCaja || Number(catVal.piezasPorCaja) !== Number(piezasPorCaja) ||
                             catVal.marca !== formData.marca.trim());
        if (needsUpdate) {
          await catalogRef.update({
            nombre: formData.nombre.trim(),
            marca: formData.marca.trim(),
            piezasPorCaja,
            categoria: formData.marca.trim(),
            actualizadoEn: ahora,
            actualizadoPor: currentUid
          });
        }
      }
    } catch (catErr) {}
  }

  const productRef = firebase.database().ref('productos/' + det + '/' + safeCode);
  await prefetchProductSnapshot(productRef);

  let savedLoteId = loteId;
  let lastComputedProduct = null;
  let abortedReason = null;
  let existingOpMeta = null;

  const txOutcome = await new Promise((resolve, reject) => {
    productRef.transaction((currentProduct) => {
      abortedReason = null;
      existingOpMeta = null;
      const current = currentProduct && typeof currentProduct === 'object' ? { ...currentProduct } : {};

      if (opKey && current.operacionesAplicadas && current.operacionesAplicadas[opKey]) {
        abortedReason = 'ALREADY_APPLIED';
        existingOpMeta = current.operacionesAplicadas[opKey];
        return undefined;
      }

      const currentLotes = current.lotes && typeof current.lotes === 'object' ? { ...current.lotes } : {};

      // Preservar stock legacy convirtiéndolo en un lote inicial si no existía el mapa lotes
      const hasLotes = current.lotes && typeof current.lotes === 'object' && Object.keys(current.lotes).length > 0;
      const legacyStock = parseFloat(current.stockTotal ?? current.cajas ?? current.stock ?? 0);
      if (!hasLotes && legacyStock > 0) {
        const legacyBodega = normalizarNombreBodega(current.ubicacion || current.bodega || bodega || 'General');
        const legacyCad = (current.fechaCaducidad && String(current.fechaCaducidad).trim()) ? String(current.fechaCaducidad).trim() : 'sin-fecha';
        const legacyKey = generarLoteId(legacyBodega, legacyCad);
        currentLotes[legacyKey] = {
          bodega: legacyBodega,
          fechaCaducidad: legacyCad,
          stock: legacyStock,
          actualizado: current.fechaActualizacion || ahora,
          creadoEn: current.creadoEn || ahora
        };
      }

      let targetLoteKey = loteId;
      const matchedKey = Object.keys(currentLotes).find(k => {
        const l = currentLotes[k];
        if (!l || typeof l !== 'object') return false;
        const lBodega = normalizarNombreBodega(l.bodega || l.ubicacion);
        const lCad = (l.fechaCaducidad && String(l.fechaCaducidad).trim()) ? String(l.fechaCaducidad).trim() : 'sin-fecha';
        return lBodega.toLowerCase() === bodega.toLowerCase() && lCad === fechaCaducidad;
      });
      if (matchedKey) {
        targetLoteKey = matchedKey;
      }
      savedLoteId = targetLoteKey;

      const currentLote = currentLotes[targetLoteKey] && typeof currentLotes[targetLoteKey] === 'object'
        ? currentLotes[targetLoteKey]
        : {};
      const stockActual = parseFloat(currentLote.stock) || 0;
      const stockFinal = parseFloat((stockActual + cajasLlegadas).toFixed(2));

      const syncedLotes = {};
      Object.entries(currentLotes).forEach(([k, v]) => {
        if (v && typeof v === 'object' && k !== targetLoteKey) {
          const s = parseFloat(v.stock) || 0;
          if (s > 0) {
            syncedLotes[k] = { ...v };
          }
        }
      });
      if (stockFinal > 0) {
        syncedLotes[targetLoteKey] = {
          ...currentLote,
          bodega,
          fechaCaducidad,
          stock: stockFinal,
          actualizado: ahora
        };
      }

      const totals = computeProductTotals(syncedLotes, piezasPorCaja);

      const activeCaducidad = getEarliestActiveExpiry(syncedLotes);
      const nextAppliedOps = opKey
        ? buildNextAppliedOperationsMap(current.operacionesAplicadas, opKey, {
            tipo: options?.tipo || (isReception ? 'recepcion' : 'entrada'),
            deltaCajas: cajasLlegadas,
            deltaPiezas: Math.round(cajasLlegadas * piezasPorCaja),
            loteId: targetLoteKey
          })
        : current.operacionesAplicadas;

      lastComputedProduct = {
        ...current,
        nombre: formData.nombre.trim(),
        marca: formData.marca,
        codigoBarras: safeCode,
        piezasPorCaja,
        actualizadoPor: usuario,
        fechaActualizacion: ahora,
        fechaCaducidad: activeCaducidad,
        stockTotal: totals.stockTotal,
        totalCajas: totals.totalCajas,
        totalPiezas: totals.totalPiezas,
        stock: totals.stock,
        lotes: syncedLotes
      };
      if (nextAppliedOps) {
        lastComputedProduct.operacionesAplicadas = nextAppliedOps;
      }
      return lastComputedProduct;
    }, (error, committed, snapshot) => {
      const snapVal = snapshot && typeof snapshot.val === 'function' ? snapshot.val() : null;
      const serverOpMeta = opKey ? snapVal?.operacionesAplicadas?.[opKey] : null;
      if (!error && !committed && (abortedReason === 'ALREADY_APPLIED' || Boolean(serverOpMeta))) {
        const resolvedProduct = snapVal || lastComputedProduct;
        const resolvedLoteId = serverOpMeta?.loteId || existingOpMeta?.loteId || savedLoteId;
        if (resolvedProduct && typeof sincronizarProductoEnMemoria === 'function') {
          sincronizarProductoEnMemoria(safeCode, resolvedProduct, { operationId: opKey });
        }
        return resolve({
          alreadyApplied: true,
          loteId: resolvedLoteId,
          producto: resolvedProduct
        });
      }
      if (error) return reject(error);
      if (!committed) return reject(new Error('LLEGADA_NO_CONFIRMADA'));
      const committedVal = snapVal || lastComputedProduct;
      if (committedVal && typeof sincronizarProductoEnMemoria === 'function') {
        sincronizarProductoEnMemoria(safeCode, committedVal, opKey ? { operationId: opKey } : {});
      }
      resolve({
        alreadyApplied: false,
        loteId: savedLoteId,
        producto: committedVal
      });
    });
  });

  console.log('✅ [CORE V3] Llegada acumulada.');
  return {
    action: 'saved',
    success: true,
    alreadyApplied: txOutcome.alreadyApplied,
    id: safeCode,
    codigoBarras: safeCode,
    loteId: txOutcome.loteId,
    cajasAgregadas: cajasLlegadas,
    producto: txOutcome.producto
  };
}

// ============================================================
// 7. MODIFICAR STOCK
// ============================================================
async function modificarStock(codigoBarras, cantidad, operacion, loteId = null, options = {}) {
  const det = await getCachedDeterminante();
  if (!det) throw new Error('Sin determinante');

  const safeCode = sanitizeBarcode(codigoBarras);
  if (!safeCode) throw new Error('Código inválido');

  const opKey = sanitizeOperationKey(options?.operationId);

  if (!loteId) {
    const producto = await buscarProductoPorCodigo(codigoBarras);
    if (!producto || !producto.lotes || producto.lotes.length === 0) {
      throw new Error('Producto sin lotes disponibles');
    }
    // AG-01: preferir un lote con stock > 0; si todos están en cero, el primero
    const loteConStock = producto.lotes.find(l => (parseFloat(l && l.stock) || 0) > 0);
    loteId = (loteConStock || producto.lotes[0]).loteId;
  }

  const productRef = firebase.database().ref(`productos/${det}/${safeCode}`);

  // Precarga el producto: si la transacción arranca con datos vacíos y devuelve
  // undefined, Firebase la aborta aunque sí haya stock.
  await prefetchProductSnapshot(productRef, 10000);

  let abortedReason = null;
  let existingOpMeta = null;

  return new Promise((resolve, reject) => {
    productRef.transaction((currentProduct) => {
        abortedReason = null;
        existingOpMeta = null;
        if (!currentProduct || typeof currentProduct !== 'object') {
          return undefined;
        }
        const current = { ...currentProduct };

        if (opKey && current.operacionesAplicadas && current.operacionesAplicadas[opKey]) {
          abortedReason = 'ALREADY_APPLIED';
          existingOpMeta = current.operacionesAplicadas[opKey];
          return undefined;
        }

        const lotes = current.lotes ? JSON.parse(JSON.stringify(current.lotes)) : {};

        let stock = 0;
        let isLegacy = false;

        if (loteId === 'legacy' || !current.lotes) {
            stock = parseFloat(current.stockTotal) || 0;
            isLegacy = true;
        } else {
            stock = lotes[loteId] ? parseFloat(lotes[loteId].stock) || 0 : 0;
        }

        const qty = parseFloat(cantidad) || 0;
        let resultado = stock;

        if (operacion === 'restar') {
            // AG-03: bloquear salidas cuando el stock del lote es cero/negativo
            if (stock <= 0) return undefined;
            resultado = stock - qty;
            if (resultado < -0.01) return undefined;
        } else if (operacion === 'sumar') {
            resultado = stock + qty;
        } else if (operacion === 'establecer') {
            resultado = Math.max(0, qty);
        }

        resultado = parseFloat(resultado.toFixed(2));
        const deltaCajas = parseFloat((resultado - stock).toFixed(2));
        const ppc = current.piezasPorCaja || 1;
        const deltaPiezas = Math.round(deltaCajas * (parseInt(ppc, 10) || 1));

        if (isLegacy) {
            current.stockTotal = resultado;
            current.totalCajas = resultado;
            current.totalPiezas = Math.round(resultado * (parseInt(ppc, 10) || 1));
            current.stock = resultado;
        } else {
            // AG-01: si el lote no existe aún (ej. carrera o lote nuevo), crearlo
            // para no descartar la cantidad sumada en silencio
            if (!lotes[loteId]) {
                lotes[loteId] = {
                    bodega: 'General',
                    fechaCaducidad: 'sin-fecha',
                    stock: 0
                };
            }
            lotes[loteId].stock = resultado;
            lotes[loteId].actualizado = firebase.database.ServerValue.TIMESTAMP;

            const totals = computeProductTotals(lotes, ppc);
            current.stockTotal = totals.stockTotal;
            current.totalCajas = totals.totalCajas;
            current.totalPiezas = totals.totalPiezas;
            current.stock = totals.stock;
            current.lotes = lotes;
            current.fechaCaducidad = getEarliestActiveExpiry(lotes);
        }

        if (opKey) {
            current.operacionesAplicadas = buildNextAppliedOperationsMap(current.operacionesAplicadas, opKey, {
              tipo: options?.tipo || operacion,
              deltaCajas,
              deltaPiezas,
              loteId
            });
        }

        current.fechaActualizacion = firebase.database.ServerValue.TIMESTAMP;
        return current;

    }, (error, committed, snapshot) => {
      const nuevoValor = snapshot && typeof snapshot.val === 'function' ? snapshot.val() : null;
      const serverOpMeta = opKey ? nuevoValor?.operacionesAplicadas?.[opKey] : null;
      if (!error && !committed && (abortedReason === 'ALREADY_APPLIED' || Boolean(serverOpMeta))) {
        const resolvedLoteId = serverOpMeta?.loteId || existingOpMeta?.loteId || loteId;
        if (nuevoValor && typeof sincronizarProductoEnMemoria === 'function') {
          sincronizarProductoEnMemoria(safeCode, nuevoValor, { operationId: opKey });
        }
        const returnStock = resolvedLoteId === 'legacy'
          ? (nuevoValor ? nuevoValor.stockTotal : 0)
          : (nuevoValor?.lotes?.[resolvedLoteId]?.stock ?? 0);
        if (opKey || options?.returnObject) {
          return resolve({
            success: true,
            alreadyApplied: true,
            id: safeCode,
            codigoBarras: safeCode,
            loteId: resolvedLoteId,
            stockRestante: returnStock,
            returnStock,
            producto: nuevoValor
          });
        }
        return resolve(returnStock);
      }
      if (error) {
        reject(error);
      } else if (!committed) {
        reject(new Error('STOCK_INSUFICIENTE'));
      } else {
        if (nuevoValor && typeof sincronizarProductoEnMemoria === 'function') {
          sincronizarProductoEnMemoria(safeCode, nuevoValor, opKey ? { operationId: opKey } : {});
        }
        const returnStock = loteId === 'legacy' ? (nuevoValor ? nuevoValor.stockTotal : 0) : (nuevoValor && nuevoValor.lotes && nuevoValor.lotes[loteId] ? nuevoValor.lotes[loteId].stock : 0);
        if (opKey || options?.returnObject) {
          return resolve({
            success: true,
            alreadyApplied: false,
            id: safeCode,
            codigoBarras: safeCode,
            loteId,
            stockRestante: returnStock,
            returnStock,
            producto: nuevoValor
          });
        }
        resolve(returnStock);
      }
    });
  });
}

// ============================================================
// 7.1 MODIFICAR STOCK MULTI-LOTE
// ============================================================
async function modificarStockMultiLote(codigoBarras, cantidadTotal, motivo = 'Relleno Automático', options = {}) {
  const effectiveOptions = (motivo && typeof motivo === 'object') ? motivo : (options || {});
  const motivoText = (typeof motivo === 'string' && motivo.trim()) ? motivo : (effectiveOptions.motivo || 'Relleno Automático');

  const det = await getCachedDeterminante();
  if (!det) throw new Error('Sin determinante');

  const safeCode = sanitizeBarcode(codigoBarras);
  if (!safeCode) throw new Error('Código inválido');

  const cantidadSolicitada = parseFloat(cantidadTotal) || 0;
  if (cantidadSolicitada <= 0) throw new Error('Cantidad inválida');

  const opKey = sanitizeOperationKey(effectiveOptions?.operationId);
  const productRef = firebase.database().ref('productos/' + det + '/' + safeCode);
  await prefetchProductSnapshot(productRef, 10000);

  const ahora = firebase.database.ServerValue.TIMESTAMP;
  const usuario = firebase.auth().currentUser?.email || 'sistema';
  let detalleConfirmado = [];
  let stockDisponible = 0;
  let abortedReason = null;
  let existingOpMeta = null;

  return new Promise((resolve, reject) => {
    productRef.transaction((currentProduct) => {
      abortedReason = null;
      existingOpMeta = null;
      detalleConfirmado = [];

      if (!currentProduct || typeof currentProduct !== 'object') {
        stockDisponible = 0;
        return undefined;
      }
      const current = { ...currentProduct };

      if (opKey && current.operacionesAplicadas && current.operacionesAplicadas[opKey]) {
        abortedReason = 'ALREADY_APPLIED';
        existingOpMeta = current.operacionesAplicadas[opKey];
        return undefined;
      }

      if (!current.lotes || typeof current.lotes !== 'object') {
        stockDisponible = 0;
        return undefined;
      }

      const lotesOrdenados = Object.entries(current.lotes)
        .map(([loteId, lote]) => ({ loteId, ...(lote || {}) }))
        .sort((a, b) => {
          // AG-05: 'sin-fecha' cuenta como sin fecha (va al final) para FEFO estable
          const fa = (a.fechaCaducidad && a.fechaCaducidad !== 'sin-fecha') ? a.fechaCaducidad : '';
          const fb = (b.fechaCaducidad && b.fechaCaducidad !== 'sin-fecha') ? b.fechaCaducidad : '';
          if (!fa && !fb) return 0;
          if (!fa) return 1;
          if (!fb) return -1;
          return new Date(fa) - new Date(fb);
        });

      stockDisponible = lotesOrdenados.reduce((sum, lote) => sum + (parseFloat(lote.stock) || 0), 0);
      if (stockDisponible + 0.01 < cantidadSolicitada) return undefined;

      let pendiente = cantidadSolicitada;
      const lotesActualizados = JSON.parse(JSON.stringify(current.lotes));
      const detalle = [];

      for (const lote of lotesOrdenados) {
        if (pendiente <= 0) break;
        const stockEnLote = parseFloat(lote.stock) || 0;
        if (stockEnLote <= 0) continue;

        const aTomar = Math.min(stockEnLote, pendiente);
        const nuevoStock = parseFloat((stockEnLote - aTomar).toFixed(2));
        lotesActualizados[lote.loteId] = {
          ...current.lotes[lote.loteId],
          stock: nuevoStock,
          actualizado: ahora
        };
        detalle.push({
          loteId: lote.loteId,
          bodega: lote.bodega,
          tomado: aTomar,
          stockAnterior: stockEnLote,
          stockNuevo: nuevoStock
        });
        pendiente = parseFloat((pendiente - aTomar).toFixed(2));
      }

      if (pendiente > 0.01) return undefined;
      detalleConfirmado = detalle;

      const totals = computeProductTotals(lotesActualizados, current.piezasPorCaja);
      const totalMovidoTx = parseFloat(detalle.reduce((sum, item) => sum + (Number(item.tomado) || 0), 0).toFixed(2));
      const ppc = parseInt(current.piezasPorCaja, 10) || 1;
      const nextAppliedOps = opKey
        ? buildNextAppliedOperationsMap(current.operacionesAplicadas, opKey, {
            tipo: effectiveOptions?.tipo || 'salida',
            deltaCajas: -totalMovidoTx,
            deltaPiezas: -Math.round(totalMovidoTx * ppc),
            detalle
          })
        : current.operacionesAplicadas;

      const nextProduct = {
        ...current,
        lotes: lotesActualizados,
        fechaCaducidad: getEarliestActiveExpiry(lotesActualizados),
        stockTotal: totals.stockTotal,
        totalCajas: totals.totalCajas,
        totalPiezas: totals.totalPiezas,
        stock: totals.stock,
        fechaActualizacion: ahora,
        actualizadoPor: usuario
      };
      if (nextAppliedOps) {
        nextProduct.operacionesAplicadas = nextAppliedOps;
      }
      return nextProduct;
    }, (error, committed, snapshot) => {
      const nuevoValor = snapshot && typeof snapshot.val === 'function' ? snapshot.val() : null;
      const serverOpMeta = opKey ? nuevoValor?.operacionesAplicadas?.[opKey] : null;
      if (!error && !committed && (abortedReason === 'ALREADY_APPLIED' || Boolean(serverOpMeta))) {
        const opMeta = serverOpMeta || existingOpMeta;
        if (nuevoValor && typeof sincronizarProductoEnMemoria === 'function') {
          sincronizarProductoEnMemoria(safeCode, nuevoValor, { operationId: opKey });
        }
        const cachedDetalle = Array.isArray(opMeta?.detalle) ? opMeta.detalle : [];
        const cachedMovido = (opMeta && opMeta.deltaCajas !== undefined && opMeta.deltaCajas !== null)
          ? parseFloat(Math.abs(Number(opMeta.deltaCajas)).toFixed(2))
          : cantidadSolicitada;
        return resolve({
          success: true,
          alreadyApplied: true,
          id: safeCode,
          detalle: cachedDetalle,
          totalMovido: cachedMovido,
          cantidadSolicitada,
          stockFinal: nuevoValor?.stockTotal ?? 0,
          producto: nuevoValor,
          motivo: motivoText
        });
      }
      if (error) return reject(error);
      if (!committed) {
        return reject(new Error('Stock total insuficiente. Disponible: ' + stockDisponible + ', Requerido: ' + cantidadSolicitada));
      }
      if (nuevoValor && typeof sincronizarProductoEnMemoria === 'function') {
        sincronizarProductoEnMemoria(safeCode, nuevoValor, opKey ? { operationId: opKey } : {});
      }
      const totalMovido = parseFloat(detalleConfirmado.reduce((sum, lote) => sum + lote.tomado, 0).toFixed(2));
      resolve({
        success: true,
        alreadyApplied: false,
        id: safeCode,
        detalle: detalleConfirmado,
        totalMovido,
        cantidadSolicitada,
        stockFinal: nuevoValor?.stockTotal ?? 0,
        producto: nuevoValor,
        motivo: motivoText
      });
    });
  });
}

// ============================================================
// 7.2 ASIGNAR STOCK DESDE RECEPCIÓN
// ============================================================
async function asignarStockDesdeRecepcion(codigoBarras, bodegaDestino, loteDestinoId, cantidadACubrir) {
  const det = await getCachedDeterminante();
  if (!det) throw new Error('Sin determinante');

  const safeCode = sanitizeBarcode(codigoBarras);
  if (!safeCode) throw new Error('Código inválido');

  const productRef = firebase.database().ref('productos/' + det + '/' + safeCode);
  await prefetchProductSnapshot(productRef, 10000);

  const ahora = firebase.database.ServerValue.TIMESTAMP;
  const usuario = firebase.auth().currentUser?.email || 'sistema';
  const RECEPTION = window.INVENTORY_CORE.RECEPTION_WAREHOUSE;
  const normFn = window.normalizarNombreBodega || (typeof normalizarNombreBodega === 'function' ? normalizarNombreBodega : (b => String(b || '').trim()));

  return new Promise((resolve, reject) => {
    let moved = 0;
    productRef.transaction((currentProduct) => {
      moved = 0;
      if (!currentProduct || !currentProduct.lotes || typeof currentProduct.lotes !== 'object') {
        return undefined;
      }
      const current = { ...currentProduct };
      const lotes = JSON.parse(JSON.stringify(current.lotes));
      const loteDest = lotes[loteDestinoId];
      if (!loteDest) return undefined;

      let targetLoteOrigId = generarLoteId(RECEPTION, loteDest.fechaCaducidad || '');
      if (!lotes[targetLoteOrigId] || (parseFloat(lotes[targetLoteOrigId].stock) || 0) <= 0) {
        const fallbackId = Object.keys(lotes).find(k => {
          const l = lotes[k];
          return l && normFn(l.bodega || l.ubicacion).toLowerCase() === RECEPTION.toLowerCase() && (parseFloat(l.stock) || 0) > 0;
        });
        if (fallbackId) targetLoteOrigId = fallbackId;
      }

      const loteOrigId = targetLoteOrigId;
      const loteOrig = lotes[loteOrigId];

      if (!loteOrig) return undefined;

      const stockDisponible = parseFloat(loteOrig.stock) || 0;
      const solicitado = parseFloat(cantidadACubrir) || 0;

      if (solicitado <= 0.001 || stockDisponible + 0.001 < solicitado) {
        return undefined;
      }

      moved = solicitado;

      const nuevoStockOrig = parseFloat((stockDisponible - solicitado).toFixed(2));
      if (nuevoStockOrig <= 0.001) {
        delete lotes[loteOrigId];
      } else {
        lotes[loteOrigId].stock = nuevoStockOrig;
        lotes[loteOrigId].actualizado = ahora;
      }

      const stockDestinoActual = parseFloat(loteDest.stock) || 0;
      lotes[loteDestinoId].stock = parseFloat((stockDestinoActual + solicitado).toFixed(2));
      lotes[loteDestinoId].actualizado = ahora;

      const totals = computeProductTotals(lotes, current.piezasPorCaja);

      return {
        ...current,
        lotes,
        fechaCaducidad: getEarliestActiveExpiry(lotes),
        stockTotal: totals.stockTotal,
        totalCajas: totals.totalCajas,
        totalPiezas: totals.totalPiezas,
        stock: totals.stock,
        fechaActualizacion: ahora,
        actualizadoPor: usuario
      };
    }, (error, committed, snapshot) => {
      if (error) {
        reject(error);
      } else if (!committed) {
        resolve({ committed: false, moved: 0, code: 'STOCK_RECEPCION_INSUFICIENTE_O_CONFLICTO' });
      } else {
        const snapshotVal = snapshot && typeof snapshot.val === 'function' ? snapshot.val() : null;
        if (snapshotVal && typeof sincronizarProductoEnMemoria === 'function') {
          sincronizarProductoEnMemoria(safeCode, snapshotVal);
        }
        resolve({ committed: true, moved, code: null, snapshot: snapshotVal });
      }
    });
  });
}

// AUDIT-PURE-START
// Fase 1: aplica un conteo de auditoría sobre el producto (puro, probable en Node).
// - Recepción conserva el comportamiento actual (se consume primero si no hay decisión de traslado).
// - Traslado solo si el promotor elige origen; nunca borra en bodegas no auditadas sin su elección.
// - Caducidad: solo se descuenta de lotes con la misma fecha; si el conteo no trae fecha,
//   adopta la del origen y no fusiona fechas distintas.
function aplicarConteoAuditoria(currentProduct, opts, deps) {
  const normFn = deps.normalizarNombreBodega;
  const RECEPTION = deps.recepcion || '📥 Recepción';
  const ahora = deps.ahora;
  const usuario = deps.usuario || 'sistema';
  const conteoFinal = Math.max(0, parseFloat(opts.cajasContadas) || 0);
  const bDestNorm = normFn(opts.bodegaDestino);
  const decision = opts.decisionExcedente || null; // 'traslado' | 'adicional' | 'pendiente' | null
  const origenTraslado = opts.origenTraslado ? normFn(opts.origenTraslado) : null;
  const operationId = opts.operationId ? String(opts.operationId).replace(/[.#$\[\]\/]/g, '_') : null;

  if (!currentProduct || typeof currentProduct !== 'object') return null;
  if (operationId && currentProduct.operacionesAplicadas && currentProduct.operacionesAplicadas[operationId]) {
    return { product: currentProduct, alreadyApplied: true, metadata: currentProduct.operacionesAplicadas[operationId].auditoria || {} };
  }
  const current = { ...currentProduct };
  const lotes = current.lotes && typeof current.lotes === 'object' ? JSON.parse(JSON.stringify(current.lotes)) : {};
  let targetFecha = String(opts.fechaCaducidad || '').trim();
  if (targetFecha === 'sin-fecha') targetFecha = '';

  let destKey = opts.loteDestinoId || null;
  if (!destKey || !lotes[destKey]) {
    const matched = Object.keys(lotes).find(k => {
      const l = lotes[k];
      return l && normFn(l.bodega || l.ubicacion).toLowerCase() === bDestNorm.toLowerCase()
        && String(l.fechaCaducidad || '').trim() === targetFecha;
    });
    destKey = matched || destKey || deps.generarLoteId(bDestNorm, targetFecha);
  }
  if (!lotes[destKey]) lotes[destKey] = { bodega: bDestNorm, fechaCaducidad: targetFecha, stock: 0, actualizado: ahora };
  if (!targetFecha) targetFecha = String(lotes[destKey].fechaCaducidad || '').trim();

  const stockDestActual = parseFloat(lotes[destKey].stock) || 0;
  const delta = parseFloat((conteoFinal - stockDestActual).toFixed(2));
  let pendiente = delta > 0 ? delta : 0;
  let totalTomado = 0;
  let cajasTrasladadas = 0;
  let conflictoCaducidad = false;
  const movimientosDetalle = [];

  function tomarDe(origenes) {
    for (const orig of origenes) {
      if (pendiente <= 0.0001) break;
      const aTomar = Math.min(orig.stock, pendiente);
      const nuevo = parseFloat((orig.stock - aTomar).toFixed(2));
      if (nuevo <= 0.001) delete lotes[orig.loteId];
      else lotes[orig.loteId] = { ...lotes[orig.loteId], bodega: orig.bodega, stock: nuevo, actualizado: ahora };
      movimientosDetalle.push({ desdeBodega: orig.bodega, loteId: orig.loteId, cantidad: aTomar, fechaCaducidad: orig.fechaCaducidad });
      pendiente = parseFloat((pendiente - aTomar).toFixed(2));
      totalTomado = parseFloat((totalTomado + aTomar).toFixed(2));
    }
  }
  function origenesDe(bodega) {
    return Object.entries(lotes)
      .filter(([k, l]) => l && k !== destKey
        && normFn(l.bodega || l.ubicacion).toLowerCase() === bodega.toLowerCase()
        && (parseFloat(l.stock) || 0) > 0.0001)
      .map(([k, l]) => ({ loteId: k, bodega: normFn(l.bodega || l.ubicacion), fechaCaducidad: String(l.fechaCaducidad || '').trim(), stock: parseFloat(l.stock) || 0 }));
  }

  if (delta > 0.0001 && decision === 'traslado' && origenTraslado
      && origenTraslado.toLowerCase() !== bDestNorm.toLowerCase()) {
    let origenes = origenesDe(origenTraslado);
    if (targetFecha) {
      const compatibles = origenes.filter(o => o.fechaCaducidad === targetFecha);
      if (compatibles.length === 0 && origenes.length > 0) conflictoCaducidad = true;
      origenes = compatibles;
    } else if (origenes.length > 0) {
      // Sin fecha en el conteo: adoptar la fecha del origen (la más próxima) y no mezclar otras.
      origenes.sort((a, b) => (a.fechaCaducidad || '9999').localeCompare(b.fechaCaducidad || '9999'));
      targetFecha = origenes[0].fechaCaducidad;
      origenes = origenes.filter(o => o.fechaCaducidad === targetFecha);
    }
    const antes = totalTomado;
    tomarDe(origenes);
    cajasTrasladadas = parseFloat((totalTomado - antes).toFixed(2));
  } else if (delta > 0.0001) {
    // Comportamiento actual: solo Recepción, misma caducidad primero.
    const origenes = origenesDe(RECEPTION).sort((a, b) => {
      const am = a.fechaCaducidad === targetFecha, bm = b.fechaCaducidad === targetFecha;
      return am === bm ? 0 : am ? -1 : 1;
    });
    tomarDe(origenes);
  }

  lotes[destKey] = { ...lotes[destKey], bodega: bDestNorm, stock: parseFloat(conteoFinal.toFixed(2)), actualizado: ahora, fechaCaducidad: targetFecha };
  const metadata = {
    destLoteId: destKey, cajasContadas: conteoFinal, stockDestinoPrevio: stockDestActual,
    cajasReubicadas: totalTomado, cajasTrasladadas,
    excedenteNuevo: Math.max(0, parseFloat(pendiente.toFixed(2))),
    bodegasAfectadas: movimientosDetalle,
    decisionExcedente: decision, origenTraslado: decision === 'traslado' ? origenTraslado : null,
    pendienteVerificar: decision === 'pendiente',
    conflictoCaducidad
  };
  const totals = deps.computeProductTotals(lotes, current.piezasPorCaja);
  const product = {
    ...current, lotes,
    fechaCaducidad: deps.getEarliestActiveExpiry(lotes),
    fechaActualizacion: ahora, actualizadoPor: usuario,
    stockTotal: totals.stockTotal, totalCajas: totals.totalCajas,
    totalPiezas: totals.totalPiezas, stock: totals.stock
  };
  if (operationId) {
    const ops = { ...(current.operacionesAplicadas || {}) };
    ops[operationId] = { ts: typeof ahora === 'number' ? ahora : Date.now(), tipo: 'auditoria', auditoria: metadata };
    const keys = Object.keys(ops);
    if (keys.length > 50) keys.slice(0, keys.length - 50).forEach(k => delete ops[k]);
    product.operacionesAplicadas = ops;
  }
  return { product, alreadyApplied: false, metadata };
}
// AUDIT-PURE-END

// ============================================================
// 7.3 REUBICACIÓN ATÓMICA PARA AUDITORÍA (RECEPCIÓN + TRASLADO ELEGIDO POR EL PROMOTOR)
// ============================================================
async function reubicarStockAuditoria({ codigoBarras, bodegaDestino, cajasContadas, fechaCaducidad = '', loteDestinoId = null, decisionExcedente = null, origenTraslado = null, operationId = null }) {
  const det = await getCachedDeterminante();
  if (!det) throw new Error('Sin determinante de tienda');
  const safeCode = sanitizeBarcode(codigoBarras);
  if (!safeCode) throw new Error('Código inválido');
  const normFn = window.normalizarNombreBodega || (typeof normalizarNombreBodega === 'function' ? normalizarNombreBodega : (b => String(b || '').trim()));
  const productRef = firebase.database().ref(`productos/${det}/${safeCode}`);
  await prefetchProductSnapshot(productRef, 10000);
  let resultado = null;
  return new Promise((resolve, reject) => {
    productRef.transaction((currentProduct) => {
      resultado = aplicarConteoAuditoria(currentProduct,
        { bodegaDestino, cajasContadas, fechaCaducidad, loteDestinoId, decisionExcedente, origenTraslado, operationId },
        { normalizarNombreBodega: normFn, generarLoteId, computeProductTotals, getEarliestActiveExpiry,
          recepcion: window.INVENTORY_CORE?.RECEPTION_WAREHOUSE || "📥 Recepción",
          ahora: firebase.database.ServerValue.TIMESTAMP,
          usuario: firebase.auth().currentUser?.email || 'sistema' });
      return resultado ? resultado.product : undefined;
    }, (error, committed, snapshot) => {
      if (error) reject(error);
      else if (!committed) reject(new Error('TRANSACCION_AUDITORIA_RECHAZADA'));
      else {
        const updatedVal = snapshot && typeof snapshot.val === 'function' ? snapshot.val() : null;
        if (updatedVal && typeof sincronizarProductoEnMemoria === 'function') sincronizarProductoEnMemoria(safeCode, updatedVal);
        resolve({ committed: true, alreadyApplied: Boolean(resultado?.alreadyApplied), metadata: resultado?.metadata || {}, snapshot: updatedVal });
      }
    });
  });
}

// ============================================================
// 8. CARGAR INVENTARIO
// ============================================================
let _renderTokenCounter = 0;

async function cargarInventario() {
  window.INVENTORY_STATE = window.INVENTORY_STATE || {};
  const renderToken = ++_renderTokenCounter;
  window.INVENTORY_STATE._activeRenderToken = renderToken;

  let lockReleased = false;
  let isUnsubscribed = false;
  let timeoutId = null;

  const releaseRenderLock = () => {
    if (lockReleased) return;
    if (window.INVENTORY_STATE && window.INVENTORY_STATE._activeRenderToken === renderToken) {
      lockReleased = true;
      window.INVENTORY_STATE.isRenderingInventory = false;
    }
  };

  try {
    const det = await getCachedDeterminante();
    if (!det) {
      releaseRenderLock();
      return;
    }

    if (window.INVENTORY_STATE && window.INVENTORY_STATE._activeRenderToken !== renderToken) {
      return;
    }

    if (window.INVENTORY_CORE && typeof window.INVENTORY_CORE._unsubscribeInventario === 'function') {
      try {
        window.INVENTORY_CORE._unsubscribeInventario();
      } catch (e) {
        console.warn('⚠️ Error ejecutando _unsubscribeInventario previo:', e);
      }
      window.INVENTORY_CORE._unsubscribeInventario = null;
    }

    if (window.LISTENERS_MANAGER) {
      window.LISTENERS_MANAGER.unsubscribe('inventario_listener');
    }

    const inventoryRef = firebase.database().ref('productos/' + det);

    timeoutId = setTimeout(() => {
      timeoutId = null;
      if (isUnsubscribed) return;
      if (window.INVENTORY_STATE && window.INVENTORY_STATE._activeRenderToken === renderToken) {
        try {
          if (Array.isArray(window.INVENTORY_STATE.productos) && window.INVENTORY_STATE.productos.length === 0) {
            if (typeof applyFiltersAndRender === 'function') applyFiltersAndRender();
          }
        } finally {
          releaseRenderLock();
        }
      }
    }, 10000);

    const onSnapshot = (snapshot) => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (isUnsubscribed) return;
      try {
        const productsObject = snapshot.val();
        const recentMutations = window.INVENTORY_STATE._lastLocalMutations || {};
        const now = getEffectiveTimestampMs();

        // Limpiar mutaciones locales viejas (> 8000ms)
        Object.keys(recentMutations).forEach(code => {
          if (now - recentMutations[code].timestamp >= 8000) {
            delete recentMutations[code];
          }
        });

        if (!productsObject) {
          const activeLocalCodes = Object.keys(recentMutations).filter(code => (now - recentMutations[code].timestamp) < 8000);
          if (activeLocalCodes.length === 0) {
            window.INVENTORY_STATE.productos = [];
            if (typeof applyFiltersAndRender === 'function') applyFiltersAndRender();
            return;
          }
        }

        const mergedProducts = productsObject ? { ...productsObject } : {};

        // Reconciliar contra mutaciones locales recientes (< 8000ms)
        Object.keys(recentMutations).forEach(code => {
          const localMut = recentMutations[code];
          if (!localMut || !localMut.data) return;

          const remoteProd = mergedProducts[code];
          if (!remoteProd) {
            mergedProducts[code] = localMut.data;
          } else {
            const remoteTime = Number(remoteProd.fechaActualizacion) || 0;
            if (remoteTime < localMut.timestamp) {
              mergedProducts[code] = localMut.data;
            } else {
              delete recentMutations[code];
            }
          }
        });

        const productosExpandidos = [];
        Object.keys(mergedProducts).forEach(codigoBarras => {
          const prod = mergedProducts[codigoBarras];
          if (!prod || typeof prod !== 'object') return;

          if (prod.lotes && typeof prod.lotes === 'object') {
            const activeLots = Object.entries(prod.lotes).filter(([_, l]) => l && (parseFloat(l.stock) || 0) > 0);
            if (activeLots.length > 0) {
              activeLots.forEach(([loteId, lote]) => {
                const rawUbi = lote.bodega || lote.ubicacion || 'General';
                const bName = (typeof window.normalizarNombreBodega === 'function')
                  ? window.normalizarNombreBodega(rawUbi)
                  : (typeof normalizarNombreBodega === 'function' ? normalizarNombreBodega(rawUbi) : rawUbi.trim());
                const s = parseFloat(lote.stock) || 0;
                const cad = (lote.fechaCaducidad && lote.fechaCaducidad !== 'sin-fecha')
                  ? String(lote.fechaCaducidad).trim()
                  : '';

                productosExpandidos.push({
                  id: loteId,
                  loteId,
                  codigoBarras,
                  nombre: prod.nombre || 'Sin nombre',
                  marca: prod.marca || 'Otra',
                  piezasPorCaja: prod.piezasPorCaja || 0,
                  ubicacion: bName,
                  bodega: bName,
                  fechaCaducidad: cad,
                  stockTotal: s,
                  cajas: s,
                  totalCajas: s,
                  stock: s,
                  _version: 'v3'
                });
              });
            } else {
              const rawUbi = prod.ubicacion || prod.bodega || 'General';
              const bName = (typeof window.normalizarNombreBodega === 'function')
                ? window.normalizarNombreBodega(rawUbi)
                : (typeof normalizarNombreBodega === 'function' ? normalizarNombreBodega(rawUbi) : rawUbi.trim());
              productosExpandidos.push({
                id: codigoBarras,
                loteId: codigoBarras,
                codigoBarras,
                nombre: prod.nombre || 'Sin nombre',
                marca: prod.marca || 'Otra',
                piezasPorCaja: prod.piezasPorCaja || 0,
                ubicacion: bName,
                bodega: bName,
                fechaCaducidad: '',
                stockTotal: 0,
                cajas: 0,
                totalCajas: 0,
                stock: 0,
                _version: 'v3'
              });
            }
          } else {
            const rawUbi = prod.ubicacion || prod.bodega || 'General';
            const bName = (typeof window.normalizarNombreBodega === 'function')
              ? window.normalizarNombreBodega(rawUbi)
              : (typeof normalizarNombreBodega === 'function' ? normalizarNombreBodega(rawUbi) : rawUbi.trim());
            const s = parseFloat(prod.stockTotal ?? prod.cajas ?? prod.totalCajas ?? prod.stock ?? 0) || 0;
            const cad = (s > 0 && prod.fechaCaducidad && prod.fechaCaducidad !== 'sin-fecha')
              ? String(prod.fechaCaducidad).trim()
              : '';
            productosExpandidos.push({
              id: codigoBarras,
              loteId: codigoBarras,
              codigoBarras,
              nombre: prod.nombre || 'Sin nombre',
              marca: prod.marca || 'Otra',
              piezasPorCaja: prod.piezasPorCaja || 0,
              ubicacion: bName,
              bodega: bName,
              fechaCaducidad: cad,
              stockTotal: s,
              cajas: s,
              totalCajas: s,
              stock: s,
              _version: 'v2'
            });
          }
        });

        window.INVENTORY_STATE.productos = productosExpandidos;
        if (typeof applyFiltersAndRender === 'function') applyFiltersAndRender();
      } finally {
        releaseRenderLock();
      }
    };

    const onError = (error) => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (isUnsubscribed) return;
      try {
        if (typeof applyFiltersAndRender === 'function') applyFiltersAndRender();
      } finally {
        releaseRenderLock();
      }
    };

    const attachedListener = inventoryRef.on('value', onSnapshot, onError);
    const listenerRef = typeof attachedListener === 'function' ? attachedListener : onSnapshot;

    const unsubscribeFn = () => {
      if (isUnsubscribed) return;
      isUnsubscribed = true;
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      try {
        inventoryRef.off('value', listenerRef);
      } catch (e) {
        console.warn('⚠️ Error en off(value) de inventario:', e);
      } finally {
        if (window.INVENTORY_CORE && window.INVENTORY_CORE._unsubscribeInventario === unsubscribeFn) {
          window.INVENTORY_CORE._unsubscribeInventario = null;
        }
        releaseRenderLock();
      }
    };

    if (window.INVENTORY_CORE) {
      window.INVENTORY_CORE._unsubscribeInventario = unsubscribeFn;
    }

    if (window.LISTENERS_MANAGER) {
      window.LISTENERS_MANAGER.register('inventario_listener', () => {
        unsubscribeFn();
      });
    }
  } catch (err) {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
    releaseRenderLock();
    throw err;
  }
}

// ============================================================
// 9. HANDLE FORM
// ============================================================
async function handleAddProductV2(event) {
  if (event) event.preventDefault();
  try {
    const rawWarehouse = document.getElementById('add-warehouse')?.value.trim() || '';
    const formData = {
      codigoBarras: document.getElementById('add-barcode')?.value.trim() || '',
      nombre: document.getElementById('add-product-name')?.value.trim() || '',
      marca: document.getElementById('add-brand')?.value || '',
      piezasPorCaja: document.getElementById('add-pieces-per-box')?.value ?? '',
      ubicacion: rawWarehouse,
      bodega: rawWarehouse,
      fechaCaducidad: document.getElementById('add-expiry-date')?.value ?? '',
      cajas: document.getElementById('add-boxes')?.value ?? ''
    };

    const rawUbicacion = (formData.ubicacion || formData.bodega || '').trim();
    if (!formData.codigoBarras || !formData.nombre || !rawUbicacion) {
      showToast('⚠️ Completa código, nombre y bodega', 'warning');
      return;
    }

    Object.assign(formData, validateProductInput(formData));

    const editingLoteId = (window.EDITING_LOTE_ID && String(window.EDITING_LOTE_ID).trim()) ||
      (document.getElementById('add-lote-id')?.value && String(document.getElementById('add-lote-id').value).trim()) ||
      (window.EDITING_PRODUCT_ID && String(window.EDITING_PRODUCT_ID).trim()) ||
      null;

    if (editingLoteId) {
      const det = await getCachedDeterminante();
      if (!det) throw new Error('No se pudo obtener el determinante');

      const safeCode = sanitizeBarcode(formData.codigoBarras);
      if (!safeCode) throw new Error('Código de barras inválido');

      const usuario = firebase.auth().currentUser?.email || 'sistema';
      const ahora = firebase.database.ServerValue.TIMESTAMP;
      const productRef = firebase.database().ref('productos/' + det + '/' + safeCode);
      await prefetchProductSnapshot(productRef, 10000);

      let loteFound = false;
      let lastComputedEdit = null;
      await new Promise((resolve, reject) => {
        productRef.transaction((currentProduct) => {
          loteFound = false;
          lastComputedEdit = null;
          const current = currentProduct && typeof currentProduct === 'object' ? { ...currentProduct } : null;
          if (!current) {
            loteFound = false;
            return undefined;
          }

          let currentLotes = current.lotes && typeof current.lotes === 'object'
            ? JSON.parse(JSON.stringify(current.lotes))
            : {};
          const isLegacy = !current.lotes || Object.keys(currentLotes).length === 0;

          const newBodega = normalizarNombreBodega(formData.ubicacion || formData.bodega || 'General');
          const newCad = (formData.fechaCaducidad && formData.fechaCaducidad !== 'sin-fecha')
            ? String(formData.fechaCaducidad).trim()
            : 'sin-fecha';
          const targetKey = generarLoteId(newBodega, newCad);

          if (isLegacy) {
            loteFound = true;
            currentLotes = {};
            if (formData.cajas > 0) {
              currentLotes[targetKey] = {
                bodega: newBodega,
                fechaCaducidad: newCad,
                stock: formData.cajas,
                actualizado: ahora,
                creadoEn: current.creadoEn || ahora
              };
            }
          } else {
            let sourceLoteKey = editingLoteId;
            if (!currentLotes[sourceLoteKey]) {
              const matchedKey = Object.keys(currentLotes).find(k =>
                k === editingLoteId ||
                k.toLowerCase() === editingLoteId.toLowerCase()
              );
              if (matchedKey) {
                sourceLoteKey = matchedKey;
              } else if (Object.keys(currentLotes).length === 1) {
                sourceLoteKey = Object.keys(currentLotes)[0];
              }
            }

            if (!currentLotes[sourceLoteKey]) {
              loteFound = false;
              return undefined;
            }
            loteFound = true;

            const baseLote = currentLotes[sourceLoteKey] || {};
            const updatedLote = {
              ...baseLote,
              bodega: newBodega,
              fechaCaducidad: newCad,
              stock: formData.cajas,
              actualizado: ahora
            };

            if (targetKey !== sourceLoteKey) {
              delete currentLotes[sourceLoteKey];
              if (currentLotes[targetKey]) {
                const existingStock = parseFloat(currentLotes[targetKey].stock) || 0;
                currentLotes[targetKey] = {
                  ...currentLotes[targetKey],
                  stock: parseFloat((existingStock + formData.cajas).toFixed(2)),
                  actualizado: ahora
                };
              } else {
                currentLotes[targetKey] = updatedLote;
              }
            } else {
              currentLotes[targetKey] = updatedLote;
            }
          }

          // Prune dead zombie lots where stock <= 0
          const cleanedLotes = {};
          Object.entries(currentLotes).forEach(([k, v]) => {
            if (v && typeof v === 'object') {
              const s = parseFloat(v.stock) || 0;
              if (s > 0) {
                cleanedLotes[k] = v;
              }
            }
          });

          const totals = computeProductTotals(cleanedLotes, formData.piezasPorCaja);

          // Update product-level fechaCaducidad from active lots
          const activeCaducidad = getEarliestActiveExpiry(cleanedLotes);

          lastComputedEdit = {
            ...current,
            nombre: formData.nombre.trim(),
            marca: formData.marca,
            codigoBarras: safeCode,
            piezasPorCaja: formData.piezasPorCaja,
            actualizadoPor: usuario,
            fechaActualizacion: ahora,
            fechaCaducidad: activeCaducidad,
            stockTotal: totals.stockTotal,
            totalCajas: totals.totalCajas,
            totalPiezas: totals.totalPiezas,
            stock: totals.stock,
            lotes: cleanedLotes
          };
          return lastComputedEdit;
        }, (error, committed, snapshot) => {
          if (error) return reject(error);
          if (!committed) {
            if (!loteFound) {
              return reject(new Error('El lote a editar no existe o fue eliminado'));
            }
            return reject(new Error('EDICION_NO_CONFIRMADA'));
          }
          const updatedVal = (snapshot && typeof snapshot.val === 'function' ? snapshot.val() : null) || lastComputedEdit;
          if (updatedVal && typeof sincronizarProductoEnMemoria === 'function') {
            sincronizarProductoEnMemoria(safeCode, updatedVal);
          }
          resolve(true);
        });
      });

      showToast(`✅ ${formData.nombre} actualizado`, 'success');
    } else {
      await guardarProducto(formData);
      showToast(`✅ ${formData.nombre} guardado en ${rawUbicacion}`, 'success');
    }

    window.EDITING_LOTE_ID = null;
    window.EDITING_PRODUCT_ID = null;
    const hiddenLoteInput = document.getElementById('add-lote-id');
    if (hiddenLoteInput) hiddenLoteInput.value = '';
    document.getElementById('add-product-form')?.reset();
    const submitBtn = document.querySelector('#add-product-form button[type="submit"]');
    if (submitBtn) {
      submitBtn.textContent = '✅ Guardar Producto';
      submitBtn.style.background = '';
    }
    const formTitle = document.querySelector('#tab-add h2');
    if (formTitle) {
      formTitle.textContent = '➕ Agregar Producto';
    }
    if (typeof window.switchTab === 'function') window.switchTab('inventory');
  } catch (error) {
    window.EDITING_LOTE_ID = null;
    window.EDITING_PRODUCT_ID = null;
    const hiddenLoteInput = document.getElementById('add-lote-id');
    if (hiddenLoteInput) hiddenLoteInput.value = '';
    showToast('❌ ' + error.message, 'error');
  }
}
// ============================================================
// INICIALIZACIÓN
// ============================================================
function initInventoryCoreBindings() {
  if (window.__aguilaInventoryCoreBindingsReady) return;
  window.__aguilaInventoryCoreBindingsReady = true;

  const form = document.getElementById('add-product-form');
  if (form) form.addEventListener('submit', handleAddProductV2);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initInventoryCoreBindings);
} else {
  initInventoryCoreBindings();
}

// ============================================================
// EXPONER API PÚBLICA
// ============================================================
window.getCachedDeterminante = getCachedDeterminante;
window.sanitizeBarcode = sanitizeBarcode;
window.parseRequiredInteger = parseRequiredInteger;
window.parseRequiredQuantity = parseRequiredQuantity;
window.validateProductInput = validateProductInput;
window.generarLoteId = generarLoteId;
window.normalizarNombreBodega = normalizarNombreBodega;
window.getBodegasEstandarParaMarca = getBodegasEstandarParaMarca;
window.BODEGAS_ESTANDAR_POR_MARCA = BODEGAS_ESTANDAR_POR_MARCA;
window.BODEGAS_ESTANDAR_TODAS = BODEGAS_ESTANDAR_TODAS;
window.buscarProductoPorCodigo = buscarProductoPorCodigo;
window.buscarCatalogoPorNombre = buscarCatalogoPorNombre;
window.sincronizarCatalogoBaseEnFirebase = sincronizarCatalogoBaseEnFirebase;
window.iniciarSincronizacionEnTiempoRealCatalogo = iniciarSincronizacionEnTiempoRealCatalogo;
window.sincronizarProductosLocalesAlCatalogoGlobal = sincronizarProductosLocalesAlCatalogoGlobal;
window.guardarProducto = guardarProducto;
window.modificarStock = modificarStock;
window.modificarStockMultiLote = modificarStockMultiLote;
window.asignarStockDesdeRecepcion = asignarStockDesdeRecepcion;
window.reubicarStockAuditoria = reubicarStockAuditoria;
window.aplicarConteoAuditoria = aplicarConteoAuditoria;
window.cargarInventario = cargarInventario;
window.getProductRef = getProductRef;
window.getCatalogProductRef = getCatalogProductRef;
window.handleAddProductV2 = handleAddProductV2;
window.cargarCatalogoCompleto = window.cargarCatalogoCompleto;

window.consultarProductoEnCero = async (codigo) => {
  const p = await buscarProductoPorCodigo(codigo);
  return {
    enCero: (p?.stockTotal || 0) === 0,
    producto: p
  };
};
// ========================================================
// FUNCIÓN: Limpiar lotes agotados automáticamente (Optimización)
// ========================================================
async function limpiarLotesAgotados() {
  try {
    const productos = window.INVENTORY_STATE.productos || [];
    if (productos.length === 0) return;
    const lotesAgotados = productos.filter(p => p.stockTotal <= 0);
  } catch (error) {}
}

// ========================================================
// FUNCIÓN: Agrupar y consolidar lotes
// ========================================================
function consolidarLotes() {
    try {
          const productos = window.INVENTORY_STATE.productos || [];
          const productosConsolidados = {};

          productos.forEach(prod => {
                  if (prod.marcarEliminado) return;
                  const key = `${prod.codigoBarras}|${prod.ubicacion || prod.bodega}`;
                  if (!productosConsolidados[key]) {
                            productosConsolidados[key] = { ...prod, lotes: [] };
                  }
                  if (prod.loteId) {
                            productosConsolidados[key].lotes.push({
                                        loteId: prod.loteId,
                                        stock: prod.stockTotal,
                                        fechaCaducidad: prod.fechaCaducidad || 'N/A'
                            });
                  }
          });
          return productosConsolidados;
    } catch (error) {
          return {};
    }
}

window.limpiarLotesAgotados = limpiarLotesAgotados;
window.consolidarLotes = consolidarLotes;
