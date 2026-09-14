// ============================================================
// Águila Inventario Pro - inventory-core.js (V3 - Multi-Lote)
// Soporta el mismo producto en múltiples bodegas y fechas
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
    const det = snapshot.val()?.determinante || null;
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

// Catálogo estándar de bodegas por marca / categoría oficial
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

  // Buscar coincidencia insensible a mayúsculas/minúsculas con bodegas estándar
  const matched = BODEGAS_ESTANDAR_TODAS.find(b => b.toLowerCase() === trimmed.toLowerCase());
  if (matched) return matched;

  // Si es recepción
  if (/recepci[oó]n/i.test(trimmed)) return '📥 Recepción';

  // Capitalización de primera letra en palabras si es bodega personalizada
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
  const isReception = formData?.ubicacion === (window.INVENTORY_CORE?.RECEPTION_WAREHOUSE || "📥 Recepción")
    || /recepci[oó]n/i.test(String(formData?.ubicacion || ''));
  const canBeEmptyDate = allowEmptyDate || isReception || !formData?.fechaCaducidad;

  return {
    cajas: parseRequiredQuantity(formData?.cajas, 'Cajas', 0),
    piezasPorCaja: parseRequiredInteger(formData?.piezasPorCaja, 'Piezas por caja', 1),
    fechaCaducidad: validateRequiredIsoLocalDate(formData?.fechaCaducidad, canBeEmptyDate)
  };
}

// ============================================================
// 3. GENERAR ID DE LOTE (bodega + fecha → llave única)
// ============================================================
function generarLoteId(bodega, fechaCaducidad) {
  const b = (bodega || 'General').trim();
  const f = (fechaCaducidad || 'sin-fecha').trim();
  const raw = `${b}_${f}`;
  return btoa(unescape(encodeURIComponent(raw)))
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .substring(0, 30);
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

const BASE_CATALOGO_PRODUCTOS = {
  '7500478019595': { nombre: 'Cacahuates Kacang Botanero 67g', marca: 'Cacahuates', piezasPorCaja: 24 },
  '7500478033621': { nombre: 'Cacahuates Kacang Flamin Hot 185g', marca: 'Cacahuates', piezasPorCaja: 12 },
  '7500478019571': { nombre: 'Cacahuates Kacang Flamin Hot 67g', marca: 'Cacahuates', piezasPorCaja: 24 },
  '7500478019588': { nombre: 'Cacahuates Kacang Fuego 67g', marca: 'Cacahuates', piezasPorCaja: 24 },
  '7500478033638': { nombre: 'Cacahuates Kacang Sal y Limón 185g', marca: 'Cacahuates', piezasPorCaja: 12 },
  '7500478019564': { nombre: 'Cacahuates Kacang Sal y Limón 63g', marca: 'Cacahuates', piezasPorCaja: 24 },
  '7501011119505': { nombre: 'Cacahuates Karate Hot 42g', marca: 'Cacahuates', piezasPorCaja: 30 },
  '7500478019724': { nombre: 'Cacahuates Karate Japonés 115g', marca: 'Cacahuates', piezasPorCaja: 24 },
  '7501011119482': { nombre: 'Cacahuates Karate Japonés 150g', marca: 'Cacahuates', piezasPorCaja: 20 },
  '7501011119499': { nombre: 'Cacahuates Karate Japonés 42g', marca: 'Cacahuates', piezasPorCaja: 30 },
  '7501011119475': { nombre: 'Cacahuates Karate Japonés Mega 280g', marca: 'Cacahuates', piezasPorCaja: 12 },
  '7501011124776': { nombre: 'Cacahuates Mafer Enchilado 180g', marca: 'Cacahuates', piezasPorCaja: 12 },
  '7501011124783': { nombre: 'Cacahuates Mafer Enchilado 65g', marca: 'Cacahuates', piezasPorCaja: 24 },
  '7501011125315': { nombre: 'Cacahuates Mafer Japonés 180g', marca: 'Cacahuates', piezasPorCaja: 12 },
  '7501011125308': { nombre: 'Cacahuates Mafer Japonés 65g', marca: 'Cacahuates', piezasPorCaja: 24 },
  '7500478003839': { nombre: 'Cacahuates Mafer Mix Proteína 90g', marca: 'Cacahuates', piezasPorCaja: 18 },
  '7501011125612': { nombre: 'Cacahuates Mafer Sin Sal 180g', marca: 'Cacahuates', piezasPorCaja: 12 },
  '7501011125292': { nombre: 'Cacahuates Mafer Surtido Especial Salado 170g', marca: 'Cacahuates', piezasPorCaja: 12 },
  '7500478001866': { nombre: 'Cacahuates Mafer Tipo Japonés Bote 790g', marca: 'Cacahuates', piezasPorCaja: 6 },
  '7501011125599': { nombre: 'Cacahuates Mafer Tostado Salado 180g', marca: 'Cacahuates', piezasPorCaja: 12 },
  '7501011125605': { nombre: 'Cacahuates Mafer Tostado Salado 65g', marca: 'Cacahuates', piezasPorCaja: 24 },
  '7501011119161': { nombre: 'Cacahuates Mafer Tostado Sazonado Bote 790g', marca: 'Cacahuates', piezasPorCaja: 6 },
  '7500478047802': { nombre: 'Barra de coco', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000673155': { nombre: 'biscotti 468 g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000662739': { nombre: 'Chocolatines 294 g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7500478008933': { nombre: 'Choky\'s 285 g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7500478005567': { nombre: 'Crackets 417 g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7500478005512': { nombre: 'Crakets', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000612147': { nombre: 'Cremax 213g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000654840': { nombre: 'Cremax Sabor Vainilla 322 g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000650811': { nombre: 'Cremaz', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000601196': { nombre: 'Doradas 193g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7500478003006': { nombre: 'Doradas de Marías 224 g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7500478022496': { nombre: 'Emperadores', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000650552': { nombre: 'Flor de naranjo 600 g', marca: 'Gamesa', piezasPorCaja: 12 },
  '7501000673209': { nombre: 'Florentinas 332 g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000673193': { nombre: 'Florentinas sabor fresa 332 g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000651375': { nombre: 'Galleta Mamut con Malvavisco 44g', marca: 'Gamesa', piezasPorCaja: 30 },
  '7501000612406': { nombre: 'Galleta Mamut Grande 8pz 240g', marca: 'Gamesa', piezasPorCaja: 12 },
  '7500478039135': { nombre: 'Galleta María 185 g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7500478043712': { nombre: 'GalletaEmperador choco', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000656332': { nombre: 'Galletas Arcoiris 282g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7500478037421': { nombre: 'Galletas Chokis Chocobase 84g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7500478014569': { nombre: 'Galletas Chokis Clásica 76g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000655151': { nombre: 'Galletas Cremax Surtidas 322g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7500478002894': { nombre: 'Galletas Emperador Chocolate 101g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7500478013678': { nombre: 'Galletas Emperador Combinado 101g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7500478002917': { nombre: 'Galletas Emperador Piruetas 180g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000650538': { nombre: 'Galletas Emperador Piruetas 573g', marca: 'Gamesa', piezasPorCaja: 12 },
  '7500478014477': { nombre: 'Galletas Emperador Piruetas Limón 96g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7500478022373': { nombre: 'Galletas Emperador Senzo 93g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000640362': { nombre: 'Galletas Giro sabor vanilla 95 g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000601981': { nombre: 'Galletas Habaneras Bran 270g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000658923': { nombre: 'Galletas Marías 170g (1 Rollo)', marca: 'Gamesa', piezasPorCaja: 24 },
  '7500478010592': { nombre: 'Galletas Marías 177g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000111203': { nombre: 'Galletas Marías 180g (1 Rollo)', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000111210': { nombre: 'Galletas Marías 354g (2 Rollos)', marca: 'Gamesa', piezasPorCaja: 16 },
  '7501000633357': { nombre: 'Galletas Marías 432g (3 Rollos)', marca: 'Gamesa', piezasPorCaja: 16 },
  '7501000111869': { nombre: 'Galletas Marías 457g (3 Rollos)', marca: 'Gamesa', piezasPorCaja: 12 },
  '7501000655380': { nombre: 'Galletas Marías 510g (3 Rollos)', marca: 'Gamesa', piezasPorCaja: 16 },
  '7501000111227': { nombre: 'Galletas Marías 720g (4 Rollos)', marca: 'Gamesa', piezasPorCaja: 8 },
  '7501000625062': { nombre: 'Galletas Marías 850g (5 Rollos)', marca: 'Gamesa', piezasPorCaja: 8 },
  '7500478035939': { nombre: 'Galletas Marías Azucaradas 170g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000628377': { nombre: 'Galletas Marías Doradas 513g', marca: 'Gamesa', piezasPorCaja: 12 },
  '7500478023219': { nombre: 'Galletas Mini Marías 55g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7500478005581': { nombre: 'Galletas Pan Crema 151g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000664221': { nombre: 'Galletas Saladitas 186g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000645299': { nombre: 'Galletas Saladitas 186g (Presentación Alterna)', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000645275': { nombre: 'Galletas Saladitas 504g', marca: 'Gamesa', piezasPorCaja: 12 },
  '7501000641482': { nombre: 'Gamesa Maravillas 116gr', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501761869156': { nombre: 'Harina para hot cakes Gamesa tradicional 850 g', marca: 'Gamesa', piezasPorCaja: 12 },
  '7501000665747': { nombre: 'Hot Cakes Tradicionales 500 g', marca: 'Gamesa', piezasPorCaja: 12 },
  '7500478030460': { nombre: 'Hotcakes tradicionales 700 gr', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501761869149': { nombre: 'Hotcakes tradicionales 800 g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501000673186': { nombre: 'Maravillas clásicas 464 g', marca: 'Gamesa', piezasPorCaja: 24 },
  '7500478037247': { nombre: 'Marías doradas', marca: 'Gamesa', piezasPorCaja: 24 },
  '7501761830194': { nombre: 'Arandanos y almendras 360 g', marca: 'Quaker', piezasPorCaja: 16 },
  '7500478007646': { nombre: 'AVENA 3 MINUTOS 311 g', marca: 'Quaker', piezasPorCaja: 20 },
  '7500478019069': { nombre: 'Avena 3 minutos 380 g', marca: 'Quaker', piezasPorCaja: 20 },
  '7500478000562': { nombre: 'AVENA 3 MINUTOS QUAKER 375 g', marca: 'Quaker', piezasPorCaja: 20 },
  '7500478033331': { nombre: 'Avena Fresas Con Crema 40g', marca: 'Quaker', piezasPorCaja: 16 },
  '7501761867817': { nombre: 'AVENA INSTANT MIEL Y ALMENDRAS 35 g', marca: 'Quaker', piezasPorCaja: 16 },
  '7501761867824': { nombre: 'AVENA INSTANT MORAS Y YOGURT 35 g', marca: 'Quaker', piezasPorCaja: 16 },
  '7501761805208': { nombre: 'Avena Instant sabor fresas con crema 280 g', marca: 'Quaker', piezasPorCaja: 16 },
  '7500478019182': { nombre: 'Avena Instantánea Sin Azucar', marca: 'Quaker', piezasPorCaja: 16 },
  '7501761863062': { nombre: 'Avena integral fresas con crema 35g', marca: 'Quaker', piezasPorCaja: 20 },
  '7500478033317': { nombre: 'avena integral instantánea chocoalmendra 40g', marca: 'Quaker', piezasPorCaja: 20 },
  '7501761873740': { nombre: 'Avena o\'s 200g', marca: 'Quaker', piezasPorCaja: 16 },
  '7501761810394': { nombre: 'Avena Quaker 3 Minutos 400g', marca: 'Quaker', piezasPorCaja: 20 },
  '7501761869118': { nombre: 'Avena Quaker 3 Minutos con sémola 330 g', marca: 'Quaker', piezasPorCaja: 20 },
  '7500478027668': { nombre: 'Avena Quaker 3 Minutos Fortificada 330g', marca: 'Quaker', piezasPorCaja: 20 },
  '7500478033300': { nombre: 'Avena Quaker Instantánea Manzana Canela 240g', marca: 'Quaker', piezasPorCaja: 12 },
  '7501761873542': { nombre: 'Avena Quaker O\'s sabor vainilla 380 g', marca: 'Quaker', piezasPorCaja: 16 },
  '7500478000401': { nombre: 'Avena Quaker Oats Integral 475g', marca: 'Quaker', piezasPorCaja: 16 },
  '7500478025039': { nombre: 'Barra de avena integral 0% chocolate amargo 115g', marca: 'Quaker', piezasPorCaja: 20 },
  '7501761865141': { nombre: 'Barra Quaker Natural Balance sabor coco 40 g', marca: 'Quaker', piezasPorCaja: 24 },
  '7501761863291': { nombre: 'Barras de Avena Quaker Stila Fresa 150g', marca: 'Quaker', piezasPorCaja: 24 },
  '7501761857245': { nombre: 'Barras de avena Quaker Stila sabor fresa 25 g', marca: 'Quaker', piezasPorCaja: 24 },
  '7501761847970': { nombre: 'Barras de avena Quaker Stila sabor moras 150 g', marca: 'Quaker', piezasPorCaja: 24 },
  '7501761810202': { nombre: 'barras de avena rellen sabor a fresa 240 g (8 paquetines)', marca: 'Quaker', piezasPorCaja: 24 },
  '7501761847987': { nombre: 'Barre de céréales Pomme Canelle 150 g (6 barras)', marca: 'Quaker', piezasPorCaja: 16 },
  '7501761867800': { nombre: 'Buenos Días Avena Instant Moras y Sabor Yogurt 280 g', marca: 'Quaker', piezasPorCaja: 16 },
  '7500478004690': { nombre: 'Buenos Días Galletas Quaker con Chocolate 240 g', marca: 'Quaker', piezasPorCaja: 16 },
  '7500478035397': { nombre: 'Cereal Multibran Con Pasas', marca: 'Quaker', piezasPorCaja: 12 },
  '7501761865394': { nombre: 'Cereal Quaker Multibran con Pasas 420g', marca: 'Quaker', piezasPorCaja: 12 },
  '7506475101158': { nombre: 'Cheerios Avena y Más Granos 420 g', marca: 'Quaker', piezasPorCaja: 16 },
  '7501761802351': { nombre: 'Galletas de Avena 60 g', marca: 'Quaker', piezasPorCaja: 16 },
  '7500478006168': { nombre: 'Galletas De Avena Integral Sabor Vainilla', marca: 'Quaker', piezasPorCaja: 20 },
  '7500478004720': { nombre: 'Galletas de avena manzana y canela 240 g', marca: 'Quaker', piezasPorCaja: 16 },
  '7500478004713': { nombre: 'Galletas de Avena Quaker 240g', marca: 'Quaker', piezasPorCaja: 16 },
  '7501761832372': { nombre: 'GALLETAS QUAKER VAINILLA 240 g', marca: 'Quaker', piezasPorCaja: 16 },
  '7501761804232': { nombre: 'Granola Quaker Miel y Almendras 360g', marca: 'Quaker', piezasPorCaja: 12 },
  '7500478003365': { nombre: 'Horneaditas Quaker con arándano, linaza, amaranto y nuez 200 g', marca: 'Quaker', piezasPorCaja: 16 },
  '7500478003372': { nombre: 'Horneaditas Quaker con plátano, linaza, amaranto y nuez 200 g', marca: 'Quaker', piezasPorCaja: 16 },
  '7501761856217': { nombre: 'Hot cakes de avena 500 g', marca: 'Quaker', piezasPorCaja: 16 },
  '7501761802511': { nombre: 'instante quaker manzana canela 35g', marca: 'Quaker', piezasPorCaja: 16 },
  '7500478000722': { nombre: 'Multibran 620 g', marca: 'Quaker', piezasPorCaja: 12 },
  '7501761865561': { nombre: 'Natural Balance Sabor Arándano 200 g', marca: 'Quaker', piezasPorCaja: 16 },
  '0038527591053': { nombre: 'Oatmeal Squares 411 g', marca: 'Quaker', piezasPorCaja: 16 },
  '0038527591060': { nombre: 'Oatmeal Squares Brown Sugar 411 g', marca: 'Quaker', piezasPorCaja: 16 },
  '7501761802375': { nombre: 'quaker', marca: 'Quaker', piezasPorCaja: 16 },
  '7500478010554': { nombre: 'Stila Fit Frutos Rojos 138g', marca: 'Quaker', piezasPorCaja: 24 },
  '7500478008681': { nombre: 'Super foods 260 g', marca: 'Quaker', piezasPorCaja: 16 },
  '7500478008667': { nombre: 'Super Foods Cereal Multi Ingredients 470 g', marca: 'Quaker', piezasPorCaja: 16 },
  '7501761842234': { nombre: 'TARTAS QUAKER FRESA 305 g', marca: 'Quaker', piezasPorCaja: 16 },
  '7500478001620': { nombre: 'Botana Rancheritos 40g', marca: 'Sabritas', piezasPorCaja: 30 },
  '7501011167759': { nombre: 'Botana Rancheritos Familiar 240g', marca: 'Sabritas', piezasPorCaja: 14 },
  '7501011143753': { nombre: 'Botana Sabritas Cheetos Xtra Flamin´Hot sabor chile y limón 240 g', marca: 'Sabritas', piezasPorCaja: 14 },
  '7501011135581': { nombre: 'Botana Tostitos sabor flamin hot 174 g', marca: 'Sabritas', piezasPorCaja: 30 },
  '7501011143968': { nombre: 'Cheetos 90 g', marca: 'Sabritas', piezasPorCaja: 20 },
  '7500478046126': { nombre: 'Cheetos Bolitas', marca: 'Sabritas', piezasPorCaja: 35 },
  '7501011150690': { nombre: 'Cheetos Flamin Hot 96g', marca: 'Sabritas', piezasPorCaja: 20 },
  '7500478025275': { nombre: 'Cheetos mix', marca: 'Sabritas', piezasPorCaja: 35 },
  '7500478037896': { nombre: 'Cheetos Mix 1', marca: 'Sabritas', piezasPorCaja: 35 },
  '7501011143999': { nombre: 'cheetos nacho 52 g', marca: 'Sabritas', piezasPorCaja: 35 },
  '7500478014606': { nombre: 'Cheetos Poffs Queso 41g', marca: 'Sabritas', piezasPorCaja: 35 },
  '7500478046645': { nombre: 'Cheetos Switch Con Sabor A Ruffles Mega Crunch Salsa Roja', marca: 'Sabritas', piezasPorCaja: 35 },
  '7501011128323': { nombre: 'Cheetos Torciditos 55g', marca: 'Sabritas', piezasPorCaja: 35 },
  '7500478006175': { nombre: 'cheetos Xtra flamin hot 115 g', marca: 'Sabritas', piezasPorCaja: 20 },
  '7501011151079': { nombre: 'Chicharrón 30 g', marca: 'Sabritas', piezasPorCaja: 30 },
  '7501011131002': { nombre: 'Chicharrón Sabritas 115g', marca: 'Sabritas', piezasPorCaja: 20 },
  '7500478037643': { nombre: 'crujitos', marca: 'Sabritas', piezasPorCaja: 30 },
  '7501011194472': { nombre: 'Dip Tostitos sabor queso suave 255 g', marca: 'Sabritas', piezasPorCaja: 14 },
  '7500478038992': { nombre: 'Doritos Hardcore', marca: 'Sabritas', piezasPorCaja: 30 },
  '7500478006090': { nombre: 'Fritos Limón y Sal 265 g', marca: 'Sabritas', piezasPorCaja: 14 },
  '7501011116252': { nombre: 'Fritos Sal y Limón 53g', marca: 'Sabritas', piezasPorCaja: 30 },
  '7501011154865': { nombre: 'Paketaxo Botanero 270g', marca: 'Sabritas', piezasPorCaja: 10 },
  '7500478044191': { nombre: 'Paketaxo Flamin Hot 280g', marca: 'Sabritas', piezasPorCaja: 10 },
  '7500478007981': { nombre: 'Papas Ruffles Queso 185g', marca: 'Sabritas', piezasPorCaja: 14 },
  '7501011114524': { nombre: 'Papas Ruffles Queso 50g', marca: 'Sabritas', piezasPorCaja: 30 },
  '7501011101463': { nombre: 'Papas Sabritas Adobadas 42g', marca: 'Sabritas', piezasPorCaja: 30 },
  '7500478043965': { nombre: 'Papas Sabritas Crema y Especias 45g', marca: 'Sabritas', piezasPorCaja: 30 },
  '7501011133938': { nombre: 'Papas Sabritas Limón 170g', marca: 'Sabritas', piezasPorCaja: 14 },
  '7501011101678': { nombre: 'Papas Sabritas Limón 46g', marca: 'Sabritas', piezasPorCaja: 30 },
  '7500478017065': { nombre: 'Papas Sabritas Original 64g', marca: 'Sabritas', piezasPorCaja: 24 },
  '7501011143241': { nombre: 'Papas Sabritas Receta Crujiente Sal 160g', marca: 'Sabritas', piezasPorCaja: 14 },
  '7501011101456': { nombre: 'Papas Sabritas Sal Original 42g', marca: 'Sabritas', piezasPorCaja: 30 },
  '7500478040735': { nombre: 'rancheritos', marca: 'Sabritas', piezasPorCaja: 30 },
  '7500478047734': { nombre: 'Rancheritos Salsa Negra 224g', marca: 'Sabritas', piezasPorCaja: 30 },
  '7500478038671': { nombre: 'Receta cru jalapeño 57gr 57 grs', marca: 'Sabritas', piezasPorCaja: 30 },
  '7501011159266': { nombre: 'Receta Crujiente Flamin Hot 170 g', marca: 'Sabritas', piezasPorCaja: 14 },
  '7500478015610': { nombre: 'Ruffles 20g', marca: 'Sabritas', piezasPorCaja: 30 },
  '7500478007967': { nombre: 'Ruffles 53', marca: 'Sabritas', piezasPorCaja: 30 },
  '7500478036370': { nombre: 'Ruffles Habanero Bites', marca: 'Sabritas', piezasPorCaja: 30 },
  '7500478047444': { nombre: 'Ruffles Mega Crunch Salsa Negra', marca: 'Sabritas', piezasPorCaja: 30 },
  '7500478047512': { nombre: 'Ruffles queso', marca: 'Sabritas', piezasPorCaja: 30 },
  '7500478015276': { nombre: 'Ruffles Queso', marca: 'Sabritas', piezasPorCaja: 30 },
  '7500478044221': { nombre: 'Ruffles Queso', marca: 'Sabritas', piezasPorCaja: 30 },
  '7500478017089': { nombre: 'Ruffles Queso', marca: 'Sabritas', piezasPorCaja: 30 },
  '7501011101005': { nombre: 'Sabri Papas C / 90', marca: 'Sabritas', piezasPorCaja: 30 },
  '7501011164512': { nombre: 'Sabritas Adobadas 30 g', marca: 'Sabritas', piezasPorCaja: 30 },
  '7501011137431': { nombre: 'Sabritas Habanero 42 g', marca: 'Sabritas', piezasPorCaja: 30 },
  '7501011121973': { nombre: 'Sabritas Stax Original 153 g', marca: 'Sabritas', piezasPorCaja: 30 },
  '7501011143739': { nombre: 'Sabritas Xtra Flamin’ Hot 42 g', marca: 'Sabritas', piezasPorCaja: 30 },
  '7501011167728': { nombre: 'Torcidos 255 g', marca: 'Sabritas', piezasPorCaja: 14 },
  '7501011135512': { nombre: 'Tostitos Salsa Verde 240g', marca: 'Sabritas', piezasPorCaja: 14 },
  '7500478036851': { nombre: 'Tostitos Tostielote', marca: 'Sabritas', piezasPorCaja: 30 },
  '7500478037391': { nombre: 'Tostitos Xtra Flamin’ Hot', marca: 'Sabritas', piezasPorCaja: 30 },
  '7500478042500': { nombre: 'Totopos Doritos Diablo 62g', marca: 'Sabritas', piezasPorCaja: 30 },
  '7500478043927': { nombre: 'Totopos Doritos Nacho 58g', marca: 'Sabritas', piezasPorCaja: 30 },
  '7501011123380': { nombre: 'Totopos Doritos Pizzerola 61g', marca: 'Sabritas', piezasPorCaja: 30 },
  '7500478030422': { nombre: 'Xtra Flamin\' Hot', marca: 'Sabritas', piezasPorCaja: 30 },
  '7501011177239': { nombre: 'Gudu cubos fresa-limón 18 g', marca: 'Sonric\'s', piezasPorCaja: 24 },
  '7500478029624': { nombre: 'Milch Mini Avellana', marca: 'Sonric\'s', piezasPorCaja: 24 },
  '75030827': { nombre: 'Paleta Gudu Pop Surtida', marca: 'Sonric\'s', piezasPorCaja: 24 },
};

// Precargar catálogo oficial en la memoria del core de inmediato
if (window.INVENTORY_CORE) {
  window.INVENTORY_CORE._catalogCache = {
    data: { ...BASE_CATALOGO_PRODUCTOS, ...(window.INVENTORY_CORE._catalogCache?.data || {}) },
    timestamp: Date.now()
  };
}

// ============================================================
// ============================================================
// 5. BUSCADOR INTELIGENTE MULTI-TIENDA (Firebase RTDB + Catálogo Maestro)
// ============================================================
async function buscarCatalogoPorNombre(query) {
  if (!query || query.trim().length < 2) return [];
  const strip = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const cleanTerm = strip(query);
  const terms = cleanTerm.split(/\s+/).filter(Boolean);

  let catalog = { ...BASE_CATALOGO_PRODUCTOS };

  try {
    const now = Date.now();
    const cache = window.INVENTORY_CORE._catalogCache;
    // Cache de 30s para refresco dinámico cuando otras tiendas agreguen productos
    if (cache?.data && (now - (cache.timestamp || 0) <= 30000)) {
      catalog = { ...catalog, ...cache.data };
    } else if (typeof firebase !== 'undefined' && typeof firebase.database === 'function') {
      const snapshot = await firebase.database().ref('catalogoProductos').once('value');
      const val = snapshot.val();
      if (val && typeof val === 'object') {
        catalog = { ...catalog, ...val };
        window.INVENTORY_CORE._catalogCache = { data: catalog, timestamp: now };
      }
    }
  } catch (error) {
    // Si Firebase no tiene reglas publicadas o está offline, cacheamos el catálogo base
    // para evitar peticiones de red fallidas repetitivas en cada pulsación de tecla
    if (window.INVENTORY_CORE) {
      window.INVENTORY_CORE._catalogCache = { data: catalog, timestamp: now };
    }
    if (!window._catalogNoticeLogged) {
      console.info('⚡ [CORE] Catálogo maestro local activo a máxima velocidad (184 productos disponibles)');
      window._catalogNoticeLogged = true;
    }
  }

  // Merging: incluir también productos ya existentes en la tienda local o memoria
  const items = Object.entries(catalog).map(([codigo, data]) => ({ codigo, ...data }));
  if (window.inventoryStore && typeof window.inventoryStore === 'object') {
    Object.entries(window.inventoryStore).forEach(([code, p]) => {
      if (!catalog[code]) {
        items.push({ codigo: code, nombre: p.nombre, marca: p.marca, piezasPorCaja: p.piezasPorCaja });
      }
    });
  }
  if (window.INVENTORY_STATE?.productos && Array.isArray(window.INVENTORY_STATE.productos)) {
    window.INVENTORY_STATE.productos.forEach(p => {
      if (p.codigoBarras && !catalog[p.codigoBarras] && !items.some(it => it.codigo === p.codigoBarras)) {
        items.push({ codigo: p.codigoBarras, nombre: p.nombre, marca: p.marca, piezasPorCaja: p.piezasPorCaja });
      }
    });
  }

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
      return a.nombre.localeCompare(b.nombre);
    })
    .slice(0, 25);
}

/**
 * Conecta el listener en tiempo real al catálogo global de Firebase (/catalogoProductos).
 * Si un promotor en CUALQUIER otra tienda da de alta o modifica un producto,
 * se recibe en tiempo real en los dispositivos de todos los demás promotores.
 */
function iniciarSincronizacionEnTiempoRealCatalogo() {
  if (window._catalogoRealtimeActive) return;
  if (typeof firebase === 'undefined' || typeof firebase.database !== 'function') return;

  try {
    const catalogRef = firebase.database().ref('catalogoProductos');
    window._catalogoRealtimeActive = true;

    catalogRef.on('child_added', (snapshot) => {
      try {
        const code = snapshot.key;
        const val = snapshot.val();
        if (code && val) {
          if (!window.INVENTORY_CORE) window.INVENTORY_CORE = {};
          if (!window.INVENTORY_CORE._catalogCache || typeof window.INVENTORY_CORE._catalogCache.data !== 'object' || window.INVENTORY_CORE._catalogCache.data === null) {
            window.INVENTORY_CORE._catalogCache = { data: { ...(typeof BASE_CATALOGO_PRODUCTOS !== 'undefined' ? BASE_CATALOGO_PRODUCTOS : {}) }, timestamp: Date.now() };
          }
          window.INVENTORY_CORE._catalogCache.data[code] = {
            nombre: val.nombre || '',
            marca: val.marca || '',
            piezasPorCaja: Number(val.piezasPorCaja) || 24,
            categoria: val.categoria || val.marca || ''
          };
        }
      } catch (e) {
        console.warn('⚠️ [CATÁLOGO] Error procesando producto entrante:', e.message);
      }
    });

    catalogRef.on('child_changed', (snapshot) => {
      try {
        const code = snapshot.key;
        const val = snapshot.val();
        if (code && val) {
          if (!window.INVENTORY_CORE) window.INVENTORY_CORE = {};
          if (!window.INVENTORY_CORE._catalogCache || typeof window.INVENTORY_CORE._catalogCache.data !== 'object' || window.INVENTORY_CORE._catalogCache.data === null) {
            window.INVENTORY_CORE._catalogCache = { data: { ...(typeof BASE_CATALOGO_PRODUCTOS !== 'undefined' ? BASE_CATALOGO_PRODUCTOS : {}) }, timestamp: Date.now() };
          }
          window.INVENTORY_CORE._catalogCache.data[code] = {
            nombre: val.nombre || '',
            marca: val.marca || '',
            piezasPorCaja: Number(val.piezasPorCaja) || 24,
            categoria: val.categoria || val.marca || ''
          };
        }
      } catch (e) {
        console.warn('⚠️ [CATÁLOGO] Error procesando actualización de producto:', e.message);
      }
    });

    console.log('📡 [CATÁLOGO] Sincronización multi-tienda en tiempo real activa en Firebase');
  } catch (err) {
    console.warn('⚠️ [CATÁLOGO] No se pudo conectar sincronización en tiempo real:', err.message);
  }
}

/**
 * Sube automáticamente al catálogo compartido de Firebase los productos que una tienda tenga
 * registrados en su determinante local y que aún no estén en /catalogoProductos.
 */
function sincronizarProductosLocalesAlCatalogoGlobal(productsObject) {
  if (!productsObject || typeof productsObject !== 'object') return;
  if (typeof firebase === 'undefined' || typeof firebase.database !== 'function') return;
  const user = firebase.auth().currentUser;
  if (!user) return;

  setTimeout(async () => {
    try {
      const updates = {};
      const ahora = (firebase.database.ServerValue && firebase.database.ServerValue.TIMESTAMP)
        ? firebase.database.ServerValue.TIMESTAMP
        : Date.now();
      const existingCatalog = window.INVENTORY_CORE._catalogCache?.data || BASE_CATALOGO_PRODUCTOS;

      for (const [code, prod] of Object.entries(productsObject)) {
        if (!prod || !prod.nombre) continue;
        const safeCode = sanitizeBarcode(code);
        if (!safeCode) continue;

        // Si no está registrado en el catálogo compartido o le faltan piezas
        if (!existingCatalog[safeCode] || !existingCatalog[safeCode].piezasPorCaja) {
          updates[`catalogoProductos/${safeCode}`] = {
            nombre: prod.nombre.trim(),
            marca: (prod.marca && prod.marca.trim()) || 'Otra',
            piezasPorCaja: Number(prod.piezasPorCaja) || 24,
            categoria: (prod.marca && prod.marca.trim()) || 'Otra',
            creadoEn: ahora,
            creadoPor: user.uid
          };
        }
      }

      if (Object.keys(updates).length > 0) {
        await firebase.database().ref().update(updates);
        console.log(`🌐 [CATÁLOGO] ${Object.keys(updates).length} productos de esta tienda compartidos a todas las demás tiendas en Firebase.`);
      }
    } catch (e) {
      console.warn('⚠️ [CATÁLOGO] Sincronización local-a-global en pausa:', e.message);
    }
  }, 2500);
}

/**
 * Sincroniza el catálogo maestro oficial hacia Firebase Realtime Database (/catalogoProductos)
 * Sube y actualiza en tiempo real los códigos EAN oficiales, nombres, marcas, gramajes y cajas de fábrica.
 */
async function sincronizarCatalogoBaseEnFirebase(forzar = false) {
  if (typeof firebase === 'undefined' || typeof firebase.database !== 'function') {
    return { success: false, reason: 'NO_FIREBASE' };
  }

  const authUser = (typeof firebase.auth === 'function') ? firebase.auth().currentUser : null;
  if (!authUser) {
    console.log('ℹ️ [CATÁLOGO] Sesión aún no iniciada. Sincronización en espera.');
    return { success: false, reason: 'NO_AUTH' };
  }

  try {
    const catalogRef = firebase.database().ref('catalogoProductos');
    const snapshot = await catalogRef.once('value');
    const remoteData = snapshot.val() || {};

    let subidos = 0;
    let actualizados = 0;
    const updates = {};
    const now = (firebase.database.ServerValue && firebase.database.ServerValue.TIMESTAMP)
      ? firebase.database.ServerValue.TIMESTAMP
      : Date.now();

    for (const [code, item] of Object.entries(BASE_CATALOGO_PRODUCTOS)) {
      const safeCode = sanitizeBarcode(code);
      if (!safeCode) continue;

      const remoteItem = remoteData[safeCode];
      const needsUpload = !remoteItem || forzar ||
        remoteItem.nombre !== item.nombre ||
        remoteItem.marca !== item.marca ||
        Number(remoteItem.piezasPorCaja) !== Number(item.piezasPorCaja);

      if (needsUpload) {
        updates[`catalogoProductos/${safeCode}`] = {
          nombre: item.nombre,
          marca: item.marca,
          piezasPorCaja: Number(item.piezasPorCaja) || 24,
          categoria: item.marca,
          creadoEn: (remoteItem && remoteItem.creadoEn) ? remoteItem.creadoEn : now,
          creadoPor: (remoteItem && remoteItem.creadoPor) ? remoteItem.creadoPor : authUser.uid
        };
        if (remoteItem) {
          updates[`catalogoProductos/${safeCode}`].actualizadoEn = now;
          updates[`catalogoProductos/${safeCode}`].actualizadoPor = authUser.uid;
          actualizados++;
        } else {
          subidos++;
        }
      }
    }

    if (Object.keys(updates).length > 0) {
      await firebase.database().ref().update(updates);
      console.log(`✅ [CATÁLOGO] Firebase sincronizado: ${subidos} nuevos registrados, ${actualizados} actualizados.`);
      if (window.INVENTORY_CORE) {
        window.INVENTORY_CORE._catalogCache = {
          data: { ...BASE_CATALOGO_PRODUCTOS, ...remoteData },
          timestamp: Date.now()
        };
      }
      return { success: true, subidos, actualizados };
    } else {
      console.log('✅ [CATÁLOGO] Catálogo en Firebase ya está 100% al día.');
      return { success: true, subidos: 0, actualizados: 0 };
    }
  } catch (error) {
    if (String(error.message || '').includes('permission_denied')) {
      console.info('ℹ️ [CATÁLOGO] Modo local activado. Para sincronizar productos con la nube entre múltiples promotores, recuerda publicar las reglas en Firebase Console (pestaña Reglas de Realtime Database).');
    } else {
      console.warn('⚠️ [CATÁLOGO] Sincronización Firebase en pausa o modo offline:', error.message);
    }
    return { success: false, error: error.message };
  }
}

async function buscarProductoPorCodigo(codigoBarras) {
  const det = await getCachedDeterminante();
  if (!det) return null;

  const safeCode = sanitizeBarcode(codigoBarras);
  if (!safeCode) return null;

  const ref = getProductRef(det, safeCode);
  if (!ref) return null;

  try {
    const snapshot = await ref.once('value');

    // Si el producto no existe aún en esta tienda local, buscarlo en el catálogo global de Firebase
    if (!snapshot.exists()) {
      // 1. Consultar /catalogoProductos en Firebase (escrito por cualquier otra tienda o promotor)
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

      // 2. Consultar memoria caché en tiempo real (por si otra tienda lo agregó hace segundos)
      const cached = window.INVENTORY_CORE?._catalogCache?.data?.[safeCode];
      if (cached) {
        return {
          nombre: cached.nombre || '',
          marca: cached.marca || 'Otra',
          piezasPorCaja: Number(cached.piezasPorCaja) || 24,
          categoria: cached.categoria || cached.marca || 'Otra',
          codigoBarras: safeCode,
          stockTotal: 0,
          lotes: [],
          _exists: false,
          _catalogExists: true,
          _ref: ref
        };
      }

      // 3. Fallback a catálogo base integrado offline
      const baseProduct = BASE_CATALOGO_PRODUCTOS[safeCode];
      if (baseProduct) {
        return {
          nombre: baseProduct.nombre,
          marca: baseProduct.marca,
          piezasPorCaja: Number(baseProduct.piezasPorCaja) || 24,
          categoria: baseProduct.marca,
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

    // Calcular stockTotal sumando todos los lotes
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
      // Compatibilidad con productos V2 (estructura plana)
      stockTotal = parseFloat(data.stockTotal) || 0;
      lotesArray.push({
        loteId: 'legacy',
        bodega: data.ubicacion || 'General',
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

// 6. GUARDAR PRODUCTO — quirúrgico por lote
// ============================================================
async function guardarProducto(formData) {
  const isReception = formData?.ubicacion === (window.INVENTORY_CORE?.RECEPTION_WAREHOUSE || "📥 Recepción")
    || /recepci[oó]n/i.test(String(formData?.ubicacion || ''));
  const allowEmptyDate = !formData?.fechaCaducidad || isReception;
  const validated = validateProductInput(formData, allowEmptyDate);
  const det = await getCachedDeterminante();
  if (!det) throw new Error('No se pudo obtener el determinante');

  const safeCode = sanitizeBarcode(formData.codigoBarras);
  if (!safeCode) throw new Error('Código de barras inválido');

  const usuario = firebase.auth().currentUser?.email || 'sistema';
  const bodega = normalizarNombreBodega(formData.ubicacion);
  const fechaCaducidad = validated.fechaCaducidad || 'sin-fecha';
  const loteId = generarLoteId(bodega, fechaCaducidad);
  const ahora = firebase.database.ServerValue.TIMESTAMP;
  const cajasLlegadas = validated.cajas;
  const piezasPorCaja = validated.piezasPorCaja;

  // Sincronizar catálogo global compartido en Firebase (/catalogoProductos) para TODAS las tiendas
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

      // Actualizar inmediatamente en memoria para consultas instantáneas
      if (!window.INVENTORY_CORE) window.INVENTORY_CORE = {};
      if (!window.INVENTORY_CORE._catalogCache || !window.INVENTORY_CORE._catalogCache.data) {
        window.INVENTORY_CORE._catalogCache = { data: { ...BASE_CATALOGO_PRODUCTOS }, timestamp: Date.now() };
      }
      window.INVENTORY_CORE._catalogCache.data[safeCode] = {
        nombre: formData.nombre.trim(),
        marca: formData.marca.trim(),
        piezasPorCaja,
        categoria: formData.marca.trim()
      };
    } catch (catErr) {
      console.warn('⚠️ [CORE] No se pudo sincronizar en catálogo global:', catErr.message);
    }
  }

  // La llegada se acumula dentro de una transacción sobre el producto.
  // Esto preserva los demás lotes y evita lost updates entre llegadas concurrentes.
  const productRef = firebase.database().ref('productos/' + det + '/' + safeCode);
  await new Promise((resolve, reject) => {
    productRef.transaction((currentProduct) => {
      const current = currentProduct && typeof currentProduct === 'object' ? currentProduct : {};
      const currentLotes = current.lotes && typeof current.lotes === 'object' ? current.lotes : {};
      const currentLote = currentLotes[loteId] && typeof currentLotes[loteId] === 'object'
        ? currentLotes[loteId]
        : {};
      const stockActual = parseFloat(currentLote.stock) || 0;
      const stockFinal = parseFloat((stockActual + cajasLlegadas).toFixed(2));

      return {
        ...current,
        nombre: formData.nombre.trim(),
        marca: formData.marca,
        codigoBarras: safeCode,
        piezasPorCaja,
        actualizadoPor: usuario,
        fechaActualizacion: ahora,
        lotes: {
          ...currentLotes,
          [loteId]: {
            ...currentLote,
            bodega,
            fechaCaducidad,
            stock: stockFinal,
            actualizado: ahora
          }
        }
      };
    }, (error, committed) => {
      if (error) return reject(error);
      if (!committed) return reject(new Error('LLEGADA_NO_CONFIRMADA'));
      resolve();
    });
  });

  console.log('✅ [CORE V3] Llegada acumulada: ' + formData.nombre + ' | ' + bodega + ' | ' + fechaCaducidad + ' | +' + cajasLlegadas);
  return { action: 'saved', codigoBarras: safeCode, loteId, cajasAgregadas: cajasLlegadas };
}

// ============================================================
// 7. MODIFICAR STOCK — opera sobre lote específico
// ============================================================
async function modificarStock(codigoBarras, cantidad, operacion, loteId = null) {
  const det = await getCachedDeterminante();
  if (!det) throw new Error('Sin determinante');

  const safeCode = sanitizeBarcode(codigoBarras);
  if (!safeCode) throw new Error('Código inválido');

  // Si no se especifica loteId, usar el de caducidad más próxima
  if (!loteId) {
    const producto = await buscarProductoPorCodigo(codigoBarras);
    if (!producto || !producto.lotes || producto.lotes.length === 0) {
      throw new Error('Producto sin lotes disponibles');
    }
    // Usar el primer lote (ya ordenado por caducidad)
    loteId = producto.lotes[0].loteId;
  }

  // Determinar la ruta correcta del stock (Legacy vs V3)
  let stockPath = `productos/${det}/${safeCode}/lotes/${loteId}/stock`;
  let timestampPath = `productos/${det}/${safeCode}/lotes/${loteId}/actualizado`;

  if (loteId === 'legacy') {
    stockPath = `productos/${det}/${safeCode}/stockTotal`;
    timestampPath = `productos/${det}/${safeCode}/fechaActualizacion`;
    console.log('📜 [CORE] Detectado producto Legacy. Usando stockTotal.');
  }

  const stockRef = firebase.database().ref(stockPath);

  console.log(`🧪 [CORE] Intentando modificar stock en: ${stockPath}`);

  return new Promise((resolve, reject) => {
    stockRef.transaction((currentStock) => {
      console.log(`🔍 [TRANSACTION] Stock actual en DB (${stockPath}):`, currentStock);
      
      const stock = (currentStock === null) ? 0 : (parseFloat(currentStock) || 0);
      const qty = parseFloat(cantidad) || 0;

      if (operacion === 'restar') {
        const resultado = stock - qty;
        if (resultado < -0.01) { // Pequeño margen por flotantes
          console.error(`❌ [TRANSACTION] Abortado: Stock insuficiente (${stock} < ${qty})`);
          return undefined; // Aborta la transacción
        }
        return parseFloat(resultado.toFixed(2));
      }
      if (operacion === 'sumar') return parseFloat((stock + qty).toFixed(2));
      if (operacion === 'establecer') return Math.max(0, parseFloat(qty.toFixed(2)));
      return currentStock;
    }, (error, committed, snapshot) => {
      if (error) {
        console.error('❌ [TRANSACTION ERROR]', error);
        reject(error);
      } else if (!committed) {
        console.warn('⚠️ [TRANSACTION] No completada (Stock insuficiente o conflicto)');
        reject(new Error('STOCK_INSUFICIENTE'));
      } else {
        const nuevoValor = snapshot.val();
        console.log('✅ [TRANSACTION] Éxito. Nuevo stock:', nuevoValor);
        
        firebase.database()
          .ref(timestampPath)
          .set(firebase.database.ServerValue.TIMESTAMP);
        resolve(nuevoValor);
      }
    });
  });
}

// ============================================================
// 7.1 MODIFICAR STOCK MULTI-LOTE (Auto-Relleno)
// ============================================================
async function modificarStockMultiLote(codigoBarras, cantidadTotal, motivo = 'Relleno Automático') {
  const det = await getCachedDeterminante();
  if (!det) throw new Error('Sin determinante');

  const safeCode = sanitizeBarcode(codigoBarras);
  if (!safeCode) throw new Error('Código inválido');

  const cantidadSolicitada = parseFloat(cantidadTotal) || 0;
  if (cantidadSolicitada <= 0) throw new Error('Cantidad inválida');

  const productRef = firebase.database().ref('productos/' + det + '/' + safeCode);
  const ahora = firebase.database.ServerValue.TIMESTAMP;
  const usuario = firebase.auth().currentUser?.email || 'sistema';
  let detalleConfirmado = [];
  let stockDisponible = 0;

  const committedSnapshot = await new Promise((resolve, reject) => {
    productRef.transaction((currentProduct) => {
      if (!currentProduct || !currentProduct.lotes || typeof currentProduct.lotes !== 'object') {
        stockDisponible = 0;
        return undefined;
      }

      const lotesOrdenados = Object.entries(currentProduct.lotes)
        .map(([loteId, lote]) => ({ loteId, ...(lote || {}) }))
        .sort((a, b) => {
          if (!a.fechaCaducidad) return 1;
          if (!b.fechaCaducidad) return -1;
          return new Date(a.fechaCaducidad) - new Date(b.fechaCaducidad);
        });

      stockDisponible = lotesOrdenados.reduce((sum, lote) => sum + (parseFloat(lote.stock) || 0), 0);
      if (stockDisponible + 0.01 < cantidadSolicitada) return undefined;

      let pendiente = cantidadSolicitada;
      const lotesActualizados = { ...currentProduct.lotes };
      const detalle = [];

      for (const lote of lotesOrdenados) {
        if (pendiente <= 0) break;
        const stockEnLote = parseFloat(lote.stock) || 0;
        if (stockEnLote <= 0) continue;

        const aTomar = Math.min(stockEnLote, pendiente);
        const nuevoStock = parseFloat((stockEnLote - aTomar).toFixed(2));
        lotesActualizados[lote.loteId] = {
          ...currentProduct.lotes[lote.loteId],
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

      return {
        ...currentProduct,
        lotes: lotesActualizados,
        fechaActualizacion: ahora,
        actualizadoPor: usuario
      };
    }, (error, committed, snapshot) => {
      if (error) return reject(error);
      if (!committed) {
        return reject(new Error('Stock total insuficiente. Disponible: ' + stockDisponible + ', Requerido: ' + cantidadSolicitada));
      }
      resolve(snapshot);
    });
  });

  const totalMovido = detalleConfirmado.reduce((sum, lote) => sum + lote.tomado, 0);
  return {
    success: true,
    detalle: detalleConfirmado,
    totalMovido,
    cantidadSolicitada,
    stockFinal: Object.values(committedSnapshot.val()?.lotes || {}).reduce((sum, lote) => sum + (parseFloat(lote.stock) || 0), 0),
    motivo
  };
}

// ============================================================
// 7.2 ASIGNAR STOCK DESDE RECEPCIÓN (Movimiento Atómico)
// ============================================================
async function asignarStockDesdeRecepcion(codigoBarras, bodegaDestino, loteDestinoId, cantidadACubrir) {
  const det = await getCachedDeterminante();
  if (!det) throw new Error('Sin determinante');

  const safeCode = sanitizeBarcode(codigoBarras);
  if (!safeCode) throw new Error('Código inválido');

  const productRef = firebase.database().ref('productos/' + det + '/' + safeCode);
  const ahora = firebase.database.ServerValue.TIMESTAMP;
  const usuario = firebase.auth().currentUser?.email || 'sistema';
  const RECEPTION = window.INVENTORY_CORE.RECEPTION_WAREHOUSE;

  console.log(`🚀 [CORE] Iniciando balanceo STRICT desde recepción para ${safeCode} -> ${bodegaDestino}`);

  return new Promise((resolve, reject) => {
    let moved = 0;
    productRef.transaction((currentProduct) => {
      if (!currentProduct || !currentProduct.lotes || typeof currentProduct.lotes !== 'object') {
        console.error('[CORE] Producto sin estructura de lotes');
        return undefined;
      }

      const lotes = { ...currentProduct.lotes };
      const loteDest = lotes[loteDestinoId];
      if (!loteDest) {
        console.error('[CORE] Lote destino no encontrado en transacción');
        return undefined;
      }

      // Generar ID del lote origen en recepción (misma caducidad o fallback a 'sin-fecha' / lote con stock)
      let targetLoteOrigId = generarLoteId(RECEPTION, loteDest.fechaCaducidad || '');
      if (!lotes[targetLoteOrigId] || (parseFloat(lotes[targetLoteOrigId].stock) || 0) <= 0) {
        const fallbackId = Object.keys(lotes).find(k => {
          const l = lotes[k];
          return l && l.bodega === RECEPTION && (parseFloat(l.stock) || 0) > 0;
        });
        if (fallbackId) targetLoteOrigId = fallbackId;
      }

      const loteOrigId = targetLoteOrigId;
      const loteOrig = lotes[loteOrigId];

      if (!loteOrig) {
        console.warn(`[CORE] No hay stock disponible en recepción para ${loteDest.fechaCaducidad || 'sin-fecha'}`);
        moved = 0;
        return undefined;
      }

      const stockDisponible = parseFloat(loteOrig.stock) || 0;
      const solicitado = parseFloat(cantidadACubrir) || 0;

      if (solicitado <= 0.001) {
        console.warn(`[CORE] Cantidad solicitada inválida o cero`);
        moved = 0;
        return undefined;
      }

      // STRICT MODE: Si stockDisponible < solicitado, rechazar completamente. Cero movimiento parcial.
      if (stockDisponible + 0.001 < solicitado) {
        console.warn(`[CORE] STRICT REJECT: Stock en recepción insuficiente (${stockDisponible} < ${solicitado})`);
        moved = 0;
        return undefined;
      }

      moved = solicitado;

      // 1. Restar exactamente lo solicitado de recepción
      const nuevoStockOrig = parseFloat((stockDisponible - solicitado).toFixed(2));
      if (nuevoStockOrig <= 0.001) {
        delete lotes[loteOrigId];
      } else {
        lotes[loteOrigId].stock = nuevoStockOrig;
        lotes[loteOrigId].actualizado = ahora;
      }

      // 2. Sumar exactamente lo solicitado a bodega destino
      const stockDestinoActual = parseFloat(loteDest.stock) || 0;
      lotes[loteDestinoId].stock = parseFloat((stockDestinoActual + solicitado).toFixed(2));
      lotes[loteDestinoId].actualizado = ahora;

      // Actualizar metadata raíz
      currentProduct.lotes = lotes;
      currentProduct.fechaActualizacion = ahora;
      currentProduct.actualizadoPor = usuario;

      return currentProduct;
    }, (error, committed, snapshot) => {
      if (error) {
        console.error('❌ [TRANSACTION ERROR] Asignación fallida:', error);
        reject(error);
      } else if (!committed) {
        console.warn('⚠️ [TRANSACTION] Asignación STRICT rechazada o en conflicto');
        resolve({
          committed: false,
          moved: 0,
          code: 'STOCK_RECEPCION_INSUFICIENTE_O_CONFLICTO'
        });
      } else {
        console.log('✅ [TRANSACTION] Balanceo STRICT completado con éxito. Movido:', moved);
        resolve({
          committed: true,
          moved,
          code: null,
          snapshot: snapshot.val()
        });
      }
    });
  });
}

// ============================================================
// 8. CARGAR INVENTARIO — expande lotes como filas individuales
// ============================================================
async function cargarInventario() {
  const det = await getCachedDeterminante();
  if (!det) {
    window.INVENTORY_STATE.isRenderingInventory = false;
    return;
  }

  if (window.LISTENERS_MANAGER) {
    window.LISTENERS_MANAGER.unsubscribe('inventario_listener');
  }

  const inventoryRef = firebase.database().ref('productos/' + det);

  // 🚀 [V9.0] Timeout para evitar Skeletons infinitos
  let timeoutId = setTimeout(() => {
    if (window.INVENTORY_STATE.productos.length === 0) {
      console.warn('⚠️ [CORE] Timeout: Firebase no responde.');
      showToast('⚠️ Tiempo de espera agotado. Verifica tu conexión.', 'warning');
      if (typeof applyFiltersAndRender === 'function') applyFiltersAndRender();
    }
  }, 10000);

  inventoryRef.on('value', (snapshot) => {
    clearTimeout(timeoutId);
    
    const productsObject = snapshot.val();

    if (!productsObject) {
      window.INVENTORY_STATE.productos = [];
      if (typeof applyFiltersAndRender === 'function') applyFiltersAndRender();
      return;
    }

    const productosExpandidos = [];

    Object.keys(productsObject).forEach(codigoBarras => {
      const prod = productsObject[codigoBarras];

      if (prod.lotes) {
        Object.entries(prod.lotes).forEach(([loteId, lote]) => {
          productosExpandidos.push({
            id: loteId,
            codigoBarras,
            nombre: prod.nombre || 'Sin nombre',
            marca: prod.marca || 'Otra',
            piezasPorCaja: prod.piezasPorCaja || 0,
            ubicacion: lote.bodega || 'General',
            fechaCaducidad: lote.fechaCaducidad || '',
            stockTotal: parseFloat(lote.stock) || 0,
            loteId,
            _version: 'v3'
          });
        });
      } else {
        productosExpandidos.push({
          id: codigoBarras,
          codigoBarras,
          nombre: prod.nombre || 'Sin nombre',
          marca: prod.marca || 'Otra',
          piezasPorCaja: prod.piezasPorCaja || 0,
          ubicacion: prod.ubicacion || 'General',
          fechaCaducidad: prod.fechaCaducidad || '',
          stockTotal: parseFloat(prod.stockTotal) || 0,
          _version: 'v2'
        });
      }
    });

    window.INVENTORY_STATE.productos = productosExpandidos;
    console.log(`✅ [CORE V3] Inventario cargado: ${productosExpandidos.length} entradas`);
    // Compartir en segundo plano productos de esta tienda hacia el catálogo global de Firebase
    if (typeof sincronizarProductosLocalesAlCatalogoGlobal === 'function') {
      sincronizarProductosLocalesAlCatalogoGlobal(productsObject);
    }

    // Limpieza opcional de lotes (puedes activar esto para auditoría)
    if (typeof limpiarLotesAgotados === 'function') limpiarLotesAgotados();

    if (typeof applyFiltersAndRender === 'function') applyFiltersAndRender();
    window.INVENTORY_STATE.isRenderingInventory = false;
  }, (error) => {
    clearTimeout(timeoutId);
    console.error('❌ [CORE] Error Firebase:', error);
    if (error.code === 'PERMISSION_DENIED') {
      showToast('⛔ Error de permisos. Reintenta login.', 'error');
    }
    if (typeof applyFiltersAndRender === 'function') applyFiltersAndRender();
    window.INVENTORY_STATE.isRenderingInventory = false;
  });

  if (window.LISTENERS_MANAGER) {
    window.LISTENERS_MANAGER.register('inventario_listener', () => {
      inventoryRef.off('value');
    });
  }
}

// ============================================================
// 9. HANDLE FORM — agregar/editar desde el formulario
// ============================================================
async function handleAddProductV2(event) {
  if (event) event.preventDefault();
  try {
    const formData = {
      codigoBarras: document.getElementById('add-barcode')?.value.trim() || '',
      nombre: document.getElementById('add-product-name')?.value.trim() || '',
      marca: document.getElementById('add-brand')?.value || '',
      piezasPorCaja: document.getElementById('add-pieces-per-box')?.value ?? '',
      ubicacion: document.getElementById('add-warehouse')?.value.trim() || '',
      fechaCaducidad: document.getElementById('add-expiry-date')?.value ?? '',
      cajas: document.getElementById('add-boxes')?.value ?? ''
    };

    if (!formData.codigoBarras || !formData.nombre || !formData.ubicacion) {
      showToast('⚠️ Completa código, nombre y bodega', 'warning');
      return;
    }

    Object.assign(formData, validateProductInput(formData));

    const editingLoteId = window.EDITING_PRODUCT_ID || null;
    if (editingLoteId) {
      const det = await getCachedDeterminante();
      if (!det) throw new Error('No se pudo obtener el determinante');

      const safeCode = sanitizeBarcode(formData.codigoBarras);
      if (!safeCode) throw new Error('Código de barras inválido');

      const usuario = firebase.auth().currentUser?.email || 'sistema';
      const ahora = firebase.database.ServerValue.TIMESTAMP;
      const productRef = firebase.database().ref('productos/' + det + '/' + safeCode);

      await new Promise((resolve, reject) => {
        productRef.transaction((currentProduct) => {
          const current = currentProduct && typeof currentProduct === 'object' ? currentProduct : {};
          const currentLotes = current.lotes && typeof current.lotes === 'object' ? current.lotes : {};

          if (!currentLotes[editingLoteId]) {
            console.error('[CORE] El lote a editar no existe en DB');
            return undefined;
          }

          return {
            ...current,
            nombre: formData.nombre.trim(),
            marca: formData.marca,
            codigoBarras: safeCode,
            piezasPorCaja: formData.piezasPorCaja,
            actualizadoPor: usuario,
            fechaActualizacion: ahora,
            lotes: {
              ...currentLotes,
              [editingLoteId]: {
                ...currentLotes[editingLoteId],
                bodega: formData.ubicacion?.trim() || 'General',
                fechaCaducidad: formData.fechaCaducidad,
                stock: formData.cajas,
                actualizado: ahora
              }
            }
          };
        }, (error, committed) => {
          if (error) return reject(error);
          if (!committed) return reject(new Error('EDICION_NO_CONFIRMADA'));
          resolve();
        });
      });

      showToast(`✅ ${formData.nombre} actualizado`, 'success');
    } else {
      await guardarProducto(formData);
      showToast(`✅ ${formData.nombre} guardado en ${formData.ubicacion}`, 'success');
    }

    window.EDITING_PRODUCT_ID = null;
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

  // NOTA: No se registra un onAuthStateChanged propio aquí.
  // auth.js (loadUserData) es la fuente única de arranque y llama a
  // loadInventory() tras cargar los módulos. Un segundo listener aquí
  // provocaba una doble lectura de Firebase y listeners duplicados.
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
window.cargarInventario = cargarInventario;
window.getProductRef = getProductRef;
window.getCatalogProductRef = getCatalogProductRef;
window.handleAddProductV2 = handleAddProductV2;

window.consultarProductoEnCero = async (codigo) => {
  const p = await buscarProductoPorCodigo(codigo);
  return {
    enCero: (p?.stockTotal || 0) === 0,
    producto: p
  };
};

console.log('✅ inventory-core.js V3 (Multi-Lote) cargado correctamente');

// ========================================================
// FUNCIÓN: Limpiar lotes agotados automáticamente (Optimización)
// ========================================================
async function limpiarLotesAgotados() {
  try {
    const productos = window.INVENTORY_STATE.productos || [];
    if (productos.length === 0) return;

    // Solo marcar si es necesario. En V3 los lotes ya vienen con su stock.
    // Esta función puede servir para auditoría de datos huérfanos.
    const lotesAgotados = productos.filter(p => p.stockTotal <= 0);

    if (lotesAgotados.length > 0) {
      console.log(`🧹 [CORE] Detectados ${lotesAgotados.length} lotes con stock 0`);
    }
  } catch (error) {
    console.error('❌ Error al limpiar lotes agotados:', error);
  }
}

// ========================================================
// FUNCIÓN: Agrupar y consolidar lotes
// ========================================================
function consolidarLotes() {
    try {
          const productos = window.INVENTORY_STATE.productos || [];
          const productosConsolidados = {};

          productos.forEach(prod => {
                  // Saltar lotes marcados como eliminados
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

          console.log('✅ Lotes consolidados:', productosConsolidados);
          return productosConsolidados;
    } catch (error) {
          console.error('❌ Error al consolidar lotes:', error);
          return {};
    }
}

window.limpiarLotesAgotados = limpiarLotesAgotados;
window.consolidarLotes = consolidarLotes;
