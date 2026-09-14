/**
 * ÁGUILA INVENTARIO PRO — SUITE DE ESTRÉS EXTREMA DEL AGENTE ROMPEDOR DE CÓDIGO
 * Simula el comportamiento extremo y caótico del promotor en piso de ventas:
 * - Altas de productos nuevos y del catálogo
 * - Llegadas con fechas nuevas a bodegas existentes
 * - Acumulación y suma atómica de stock
 * - Cajas fraccionadas con piezas sueltas (decimales)
 * - Eliminación de bodegas duplicadas ("Galleta 1" repetida)
 * - Segregación de bodegas ocasionales (azúcar, aceites)
 * - Recepción rápida sin fecha obligatoria inmediata
 * - Estrés concurrente por doble clic rápido
 */

import assert from 'node:assert/strict';

console.log('🔥 [AGENTE ROMPEDOR DE CÓDIGO] Iniciando Batería de Pruebas de Estrés Extremo...\n');

// Mock Database en memoria que replica las transacciones de Firebase Realtime DB
function createMockFirebaseDB() {
  const store = {};

  function getRef(path) {
    const cleanPath = (path || '').replace(/^\/+|\/+$/g, '');
    return {
      once: async (event) => {
        let val = store[cleanPath] !== undefined ? JSON.parse(JSON.stringify(store[cleanPath])) : null;
        if (val === null && cleanPath.includes('/')) {
          const parts = cleanPath.split('/').filter(Boolean);
          if (parts.length === 2 && store[parts[0]] && store[parts[0]][parts[1]] !== undefined) {
            val = JSON.parse(JSON.stringify(store[parts[0]][parts[1]]));
          }
        }
        return {
          exists: () => val !== null && val !== undefined,
          val: () => val
        };
      },
      set: async (val) => {
        store[cleanPath] = JSON.parse(JSON.stringify(val));
        if (cleanPath.includes('/')) {
          const [parent, child] = cleanPath.split('/');
          store[parent] = store[parent] || {};
          store[parent][child] = JSON.parse(JSON.stringify(val));
        }
      },
      update: async (updates) => {
        store[cleanPath] = Object.assign(store[cleanPath] || {}, JSON.parse(JSON.stringify(updates)));
        for (const [key, val] of Object.entries(updates)) {
          const fullKey = cleanPath ? `${cleanPath}/${key}` : key;
          const parts = fullKey.split('/').filter(Boolean);
          if (parts.length === 2) {
            store[parts[0]] = store[parts[0]] || {};
            store[parts[0]][parts[1]] = JSON.parse(JSON.stringify(val));
          }
          store[fullKey] = JSON.parse(JSON.stringify(val));
        }
      },
      on: (evt, cb) => { if (cb) cb({ val: () => store[path] || {} }); },
      off: () => {},
      transaction: (updateFn, onComplete) => {
        try {
          const current = store[path] !== undefined ? JSON.parse(JSON.stringify(store[path])) : null;
          const updated = updateFn(current);
          if (updated === undefined) {
            if (onComplete) onComplete(null, false, { val: () => current });
            return;
          }
          store[path] = JSON.parse(JSON.stringify(updated));
          if (onComplete) onComplete(null, true, { val: () => store[path] });
        } catch (err) {
          if (onComplete) onComplete(err, false, null);
        }
      }
    };
  }

  return {
    ref: (path) => getRef(path),
    _raw: store
  };
}

// Emulador de entorno de navegador para los módulos
global.document = {
  readyState: 'complete',
  addEventListener: () => {},
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null
};
global.btoa = (str) => Buffer.from(str).toString('base64');
global.unescape = (str) => decodeURI(str);

global.window = {
  INVENTORY_STATE: { productos: [] },
  APP_STATE: { activeTab: 'refill' }
};

// Cargar funciones de inventory-core
import { readFileSync } from 'node:fs';
const coreCode = readFileSync('./inventory-core.js', 'utf8');

// Ejecutar código del core en el contexto
const mockDb = createMockFirebaseDB();
global.firebase = {
  auth: () => ({ currentUser: { email: 'promotor.qa@pepsico.com', uid: 'uid-promotor-qa' } }),
  database: Object.assign(() => mockDb, {
    ServerValue: { TIMESTAMP: 1773000000000 }
  })
};

// Evaluación de los módulos
eval(coreCode);
const inventoryCode = readFileSync('./inventory.js', 'utf8');
eval(inventoryCode);

const DET = 'TIENDA_9999';
window.INVENTORY_CORE.determinante = DET;
window.getCachedDeterminante = async () => DET;

let totalPasses = 0;
let totalFails = 0;

function runTest(name, fn) {
  try {
    fn();
    console.log(`✅ [PASS] ${name}`);
    totalPasses++;
  } catch (err) {
    console.error(`❌ [FAIL] ${name}:`, err.message);
    totalFails++;
  }
}

async function runAsyncTest(name, fn) {
  try {
    await fn();
    console.log(`✅ [PASS] ${name}`);
    totalPasses++;
  } catch (err) {
    console.error(`❌ [FAIL] ${name}:`, err.message);
    totalFails++;
  }
}

// -----------------------------------------------------------------
// TEST 1: Validación y Cajas Decimales/Piezas Fraccionadas
// -----------------------------------------------------------------
runTest('Prueba 1: Cajas fraccionadas con piezas (ej. 3.5 cajas)', () => {
  const result = window.validateProductInput({
    cajas: '3.5',
    piezasPorCaja: 24,
    fechaCaducidad: '2026-12-31'
  });
  assert.equal(result.cajas, 3.5, 'Debe aceptar 3.5 cajas sin redondear a entero');
  assert.equal(result.piezasPorCaja, 24);
  assert.equal(result.fechaCaducidad, '2026-12-31');
});

// -----------------------------------------------------------------
// TEST 2: Normalización de nombres de Bodegas Estándar
// -----------------------------------------------------------------
runTest('Prueba 2: Normalización de nombres de Bodega (Mayúsculas, espacios)', () => {
  assert.equal(window.normalizarNombreBodega('  galleta 1 '), 'Galleta 1');
  assert.equal(window.normalizarNombreBodega('BOTANA 2'), 'Botana 2');
  assert.equal(window.normalizarNombreBodega('avena'), 'Avena');
  assert.equal(window.normalizarNombreBodega('recepcion'), '📥 Recepción');
  assert.equal(window.normalizarNombreBodega('azucar'), 'Azucar');
});

// -----------------------------------------------------------------
// TEST 3: Catálogo de Bodegas por Marca Oficial
// -----------------------------------------------------------------
runTest('Prueba 3: Obtención de Bodegas Oficiales por Marca', () => {
  const gamesa = window.getBodegasEstandarParaMarca('Gamesa');
  assert.deepEqual(gamesa, ['Galleta 1', 'Galleta 2', 'Galleta 3', 'Galleta 4']);

  const sabritas = window.getBodegasEstandarParaMarca('Sabritas');
  assert.deepEqual(sabritas, ['Botana 1', 'Botana 2', 'Botana 3', 'Botana 4']);

  const quaker = window.getBodegasEstandarParaMarca('Quaker');
  assert.deepEqual(quaker, ['Avena', 'Cereal']);
});

// -----------------------------------------------------------------
// TEST 4: Recepción rápida sin fecha obligatoria inmediata
// -----------------------------------------------------------------
runTest('Prueba 4: Recepción rápida permite fecha vacía o tránsito sin error fatal', () => {
  const validated = window.validateProductInput({
    cajas: 10,
    piezasPorCaja: 20,
    ubicacion: '📥 Recepción',
    fechaCaducidad: ''
  }, true);

  assert.equal(validated.cajas, 10);
  assert.equal(validated.fechaCaducidad, '');
});

// -----------------------------------------------------------------
// TEST 5: Acumulación de Stock Atómica en la MISMA Bodega y Misma Fecha
// -----------------------------------------------------------------
await runAsyncTest('Prueba 5: Acumulación de Stock (10 cajas + 15 cajas = 25 cajas)', async () => {
  const code = '7501000123456';
  
  // Llegada 1: 10 cajas a Galleta 1
  await window.guardarProducto({
    codigoBarras: code,
    nombre: 'Emperador Chocolate 100g',
    marca: 'Gamesa',
    piezasPorCaja: 24,
    ubicacion: 'galleta 1',
    fechaCaducidad: '2026-11-30',
    cajas: 10
  });

  // Llegada 2: 15 cajas adicionales a Galleta 1 con la MISMA caducidad
  await window.guardarProducto({
    codigoBarras: code,
    nombre: 'Emperador Chocolate 100g',
    marca: 'Gamesa',
    piezasPorCaja: 24,
    ubicacion: 'Galleta 1',
    fechaCaducidad: '2026-11-30',
    cajas: 15
  });

  const p = await window.buscarProductoPorCodigo(code);
  assert.equal(p.stockTotal, 25, 'El stock total debe ser exactamente 25');
  assert.equal(p.lotes.length, 1, 'Debe existir 1 solo lote para la misma bodega y fecha');
  assert.equal(p.lotes[0].stock, 25, 'El lote debe acumular 25 cajas');
  assert.equal(p.lotes[0].bodega, 'Galleta 1', 'Debe normalizar el nombre a Galleta 1');
});

// -----------------------------------------------------------------
// TEST 6: Llegada a la Misma Bodega con FECHA DISTINTA (No sobrescribe, suma al total)
// -----------------------------------------------------------------
await runAsyncTest('Prueba 6: Llegada a Galleta 1 con Fecha Distinta (Lotes múltiples sin pérdida)', async () => {
  const code = '7501000123456';

  // Llegada 3: 5 cajas a Galleta 1 pero con fecha posterior 2026-12-31
  await window.guardarProducto({
    codigoBarras: code,
    nombre: 'Emperador Chocolate 100g',
    marca: 'Gamesa',
    piezasPorCaja: 24,
    ubicacion: 'Galleta 1',
    fechaCaducidad: '2026-12-31',
    cajas: 5
  });

  const p = await window.buscarProductoPorCodigo(code);
  assert.equal(p.stockTotal, 30, 'El stock total debe sumar los dos lotes: 25 + 5 = 30');
  assert.equal(p.lotes.length, 2, 'Deben existir 2 lotes con distintas fechas');
});

// -----------------------------------------------------------------
// TEST 7: Consolidación Visual por Bodega Física (Evitar 'Galleta 1' repetida 5 veces)
// -----------------------------------------------------------------
runTest('Prueba 7: groupProductsByBarcode consolida lotes por bodega física', () => {
  const mockExpanded = [
    { codigoBarras: '75010001', nombre: 'Chokis', marca: 'Gamesa', piezasPorCaja: 20, ubicacion: 'galleta 1', fechaCaducidad: '2026-10-01', stockTotal: 5 },
    { codigoBarras: '75010001', nombre: 'Chokis', marca: 'Gamesa', piezasPorCaja: 20, ubicacion: 'Galleta 1', fechaCaducidad: '2026-10-15', stockTotal: 3 },
    { codigoBarras: '75010001', nombre: 'Chokis', marca: 'Gamesa', piezasPorCaja: 20, ubicacion: 'Galleta 1', fechaCaducidad: '2026-11-01', stockTotal: 2 },
    { codigoBarras: '75010001', nombre: 'Chokis', marca: 'Gamesa', piezasPorCaja: 20, ubicacion: 'galleta 1 ', fechaCaducidad: '2026-11-20', stockTotal: 10 },
    { codigoBarras: '75010001', nombre: 'Chokis', marca: 'Gamesa', piezasPorCaja: 20, ubicacion: 'Galleta 1', fechaCaducidad: '2026-12-05', stockTotal: 4 },
    // Bodega ocasional de desborde
    { codigoBarras: '75010001', nombre: 'Chokis', marca: 'Gamesa', piezasPorCaja: 20, ubicacion: 'Azúcar', fechaCaducidad: '2026-12-05', stockTotal: 6 }
  ];

  const grouped = window.groupProductsByBarcode(mockExpanded);
  assert.equal(grouped.length, 1);
  const chokis = grouped[0];

  assert.equal(chokis.totalCajas, 30, 'Total cajas debe ser 5+3+2+10+4+6 = 30');
  // Debe tener únicamente 2 bodegas físicas: "Galleta 1" y "Azúcar" (NO 6)
  assert.equal(chokis.bodegas.length, 2, 'Debe haber exactamente 2 bodegas físicas (Galleta 1 y Azúcar)');

  const bGalleta = chokis.bodegas.find(b => b.ubicacion === 'Galleta 1');
  assert.ok(bGalleta, 'Debe existir la bodega Galleta 1 unificada');
  assert.equal(bGalleta.cajas, 24, 'Galleta 1 debe acumular 24 cajas (5+3+2+10+4)');
  assert.equal(bGalleta.lotes.length, 5, 'Galleta 1 debe contener internamente sus 5 lotes');

  const bAzucar = chokis.bodegas.find(b => b.ubicacion === 'Azúcar');
  assert.ok(bAzucar, 'Debe existir la bodega de desborde Azúcar');
  assert.equal(bAzucar.cajas, 6, 'Azúcar debe tener 6 cajas');
});

// -----------------------------------------------------------------
// TEST 8: Concurrencia y Doble Clic Rápido
// -----------------------------------------------------------------
await runAsyncTest('Prueba 8: Estrés por concurrencia (doble guardado simultáneo)', async () => {
  const code = '7501000999999';
  
  await Promise.all([
    window.guardarProducto({
      codigoBarras: code,
      nombre: 'Sabritas Sal 45g',
      marca: 'Sabritas',
      piezasPorCaja: 30,
      ubicacion: 'Botana 1',
      fechaCaducidad: '2026-10-31',
      cajas: 10
    }),
    window.guardarProducto({
      codigoBarras: code,
      nombre: 'Sabritas Sal 45g',
      marca: 'Sabritas',
      piezasPorCaja: 30,
      ubicacion: 'Botana 1',
      fechaCaducidad: '2026-10-31',
      cajas: 10
    })
  ]);

  const p = await window.buscarProductoPorCodigo(code);
  assert.equal(p.stockTotal, 20, 'Ambas llegadas concurrentes deben sumarse atómicamente: 10 + 10 = 20');
});

// -----------------------------------------------------------------
// TEST 9: Simulación de Entrada en refill-safe con producto nuevo
// -----------------------------------------------------------------
await runAsyncTest('Prueba 9: Entrada de producto nuevo sin bloqueo de "Producto no registrado"', async () => {
  // Mock elements de la interfaz para refill-safe
  const domElements = {
    'refill-nombre': { value: '', readOnly: true, placeholder: '' },
    'refill-marca': { value: '', disabled: true, addEventListener: () => {} },
    'refill-piezas': { value: '', readOnly: true, placeholder: '' },
    'refill-warehouse': { value: '', readOnly: false, placeholder: '' },
    'refill-expiry-date': { value: '2026-11-25' },
    'refill-expiry-date-group': { style: { display: 'none' } },
    'refill-boxes': { value: '12' },
    'refill-pieces': { value: '0' },
    'refill-product-info': { style: { display: 'none' }, innerHTML: '', querySelectorAll: () => [] }
  };

  global.document.getElementById = (id) => {
    const el = domElements[id];
    if (!el) return null;
    if (!el.addEventListener) el.addEventListener = () => {};
    return el;
  };
  global.showToast = (msg, type) => {
    if (type === 'error' && msg.includes('no registrado')) {
      throw new Error('Bloqueo erróneo de "Producto no registrado"');
    }
  };

  const refillCode = readFileSync('./refill-safe.js', 'utf8');
  eval(refillCode);

  // Poner modo Entrada
  window.setRefillModeSafe('entry');

  // Buscar un código completamente nuevo en la tienda
  const newCode = '7501000888888';
  await window.searchProductForRefillSafe(newCode);

  // Verificar que NO se bloqueó y los campos fueron preparados
  assert.equal(domElements['refill-nombre'].readOnly, false, 'El nombre debe ser editable para el promotor');
  assert.equal(domElements['refill-expiry-date-group'].style.display, 'block', 'La fecha de caducidad DEBE estar visible en modo entrada');

  // Seleccionar la bodega 'Galleta 2'
  window.seleccionarBodegaDestino('galleta 2');
  assert.equal(domElements['refill-warehouse'].value, 'Galleta 2', 'La bodega debe normalizarse a Galleta 2');
  assert.equal(domElements['refill-expiry-date-group'].style.display, 'block', 'La fecha debe seguir visible tras seleccionar bodega');
});

// -----------------------------------------------------------------
// TEST 10: Cambio dinámico de Marca actualiza bodegas correspondientes
// -----------------------------------------------------------------
await runAsyncTest('Prueba 10: Cambio dinámico de Marca a Sabritas y Quaker actualiza bodegas en UI', async () => {
  const domElements = {
    'refill-nombre': { value: 'Papas Sabritas', readOnly: false, placeholder: '' },
    'refill-marca': { value: 'Sabritas', disabled: false },
    'refill-piezas': { value: '24', readOnly: false, placeholder: '' },
    'refill-warehouse': { value: 'Galleta 1', readOnly: false, placeholder: '' },
    'refill-expiry-date': { value: '2026-11-25' },
    'refill-expiry-date-group': { style: { display: 'block' } },
    'refill-boxes': { value: '5' },
    'refill-pieces': { value: '0' },
    'refill-product-info': { style: { display: 'none' }, innerHTML: '', querySelectorAll: () => [] }
  };

  global.document.getElementById = (id) => domElements[id] || null;

  // Cambiar a marca Sabritas
  domElements['refill-marca'].value = 'Sabritas';
  window.setRefillModeSafe('entry');
  await window.searchProductForRefillSafe('7501000999999');

  // Comprobar que en Sabritas se generan botones de Botana 1..4 y la bodega se preselecciona a Botana 1
  assert.ok(domElements['refill-product-info'].innerHTML.includes('Botana 1'), 'Debe incluir Botana 1 para Sabritas');
  assert.ok(domElements['refill-product-info'].innerHTML.includes('Botana 4'), 'Debe incluir Botana 4 para Sabritas');
  assert.ok(!domElements['refill-product-info'].innerHTML.includes('Galleta 1'), 'NO debe mostrar Galleta 1 si la marca es Sabritas');
  assert.equal(domElements['refill-warehouse'].value, 'Botana 1', 'La bodega preseleccionada para Sabritas debe ser Botana 1');

  // Cambiar a marca Quaker
  domElements['refill-marca'].value = 'Quaker';
  await window.searchProductForRefillSafe('7501000777777');
  assert.ok(domElements['refill-product-info'].innerHTML.includes('Avena'), 'Debe incluir Avena para Quaker');
  assert.ok(domElements['refill-product-info'].innerHTML.includes('Cereal'), 'Debe incluir Cereal para Quaker');
  assert.equal(domElements['refill-warehouse'].value, 'Avena', 'La bodega preseleccionada para Quaker debe ser Avena');
});

// -----------------------------------------------------------------
// TEST 11: Flujo Completo Recepción Ferrari -> Auditoría a Bodegas
// -----------------------------------------------------------------
await runAsyncTest('Prueba 11: Flujo Ferrari (marias sin acento -> 3 caj + 2 caj -> auditoría Galleta 1 y 2)', async () => {
  // 1. Verificar búsqueda por nombre sin tilde
  window.INVENTORY_CORE._catalogCache = {
    timestamp: Date.now(),
    data: {
      '7501000180180': { nombre: 'Galletas Marías 180g', marca: 'Gamesa', piezasPorCaja: 24 },
      '7501000354354': { nombre: 'Galletas Marías 354g', marca: 'Gamesa', piezasPorCaja: 20 },
      '7501000457457': { nombre: 'Galletas Marías 457g', marca: 'Gamesa', piezasPorCaja: 16 },
      '7501000720720': { nombre: 'Galletas Marías 720g', marca: 'Gamesa', piezasPorCaja: 12 }
    }
  };

  const results = await window.buscarCatalogoPorNombre('marias');
  assert.ok(results.length >= 4, 'Búsqueda "marias" sin acento debe devolver al menos las 4 presentaciones de Marías');

  const codeMarias180 = '7501000180180';
  const RECEPTION = window.INVENTORY_CORE.RECEPTION_WAREHOUSE;

  // 2. Llegada de 3 cajas por la mañana a Recepción (sin fecha requerida)
  await window.guardarProducto({
    codigoBarras: codeMarias180,
    nombre: 'Galletas Marías 180g',
    marca: 'Gamesa',
    piezasPorCaja: 24,
    ubicacion: RECEPTION,
    fechaCaducidad: '',
    cajas: 3
  });

  // 3. Llegan 2 cajas más de Marías 180g a Recepción más tarde
  await window.guardarProducto({
    codigoBarras: codeMarias180,
    nombre: 'Galletas Marías 180g',
    marca: 'Gamesa',
    piezasPorCaja: 24,
    ubicacion: RECEPTION,
    fechaCaducidad: '',
    cajas: 2
  });

  let p = await window.buscarProductoPorCodigo(codeMarias180);
  assert.equal(p.stockTotal, 5, 'En Recepción deben acumularse 3 + 2 = 5 cajas');

  // 4. En la tarde, el promotor audita Galleta 1 y cuenta 3 cajas (vence 2026-11-30)
  const loteG1Arrival = await window.guardarProducto({
    codigoBarras: codeMarias180,
    nombre: 'Galletas Marías 180g',
    marca: 'Gamesa',
    piezasPorCaja: 24,
    ubicacion: 'Galleta 1',
    fechaCaducidad: '2026-11-30',
    cajas: 0
  });

  const res1 = await window.asignarStockDesdeRecepcion(codeMarias180, 'Galleta 1', loteG1Arrival.loteId, 3);
  assert.equal(res1.committed, true, 'Debe transferir 3 cajas de Recepción a Galleta 1');
  assert.equal(res1.moved, 3, 'Cantidad movida debe ser exactamente 3');

  // 5. El promotor audita Galleta 2 y cuenta 2 cajas (vence 2026-12-31)
  const loteG2Arrival = await window.guardarProducto({
    codigoBarras: codeMarias180,
    nombre: 'Galletas Marías 180g',
    marca: 'Gamesa',
    piezasPorCaja: 24,
    ubicacion: 'Galleta 2',
    fechaCaducidad: '2026-12-31',
    cajas: 0
  });

  const res2 = await window.asignarStockDesdeRecepcion(codeMarias180, 'Galleta 2', loteG2Arrival.loteId, 2);
  assert.equal(res2.committed, true, 'Debe transferir 2 cajas restantes de Recepción a Galleta 2');
  assert.equal(res2.moved, 2, 'Cantidad movida debe ser exactamente 2');

  // 6. Verificar estado final
  p = await window.buscarProductoPorCodigo(codeMarias180);
  const loteRec = (p.lotes || []).find(l => l.bodega === RECEPTION);
  const loteG1 = (p.lotes || []).find(l => l.bodega === 'Galleta 1');
  const loteG2 = (p.lotes || []).find(l => l.bodega === 'Galleta 2');

  assert.ok(!loteRec, 'El lote de Recepción debe haber sido consumido en su totalidad (0 cajas en recepción)');
  assert.ok(loteG1, 'Debe existir lote en Galleta 1');
  assert.equal(loteG1.stock, 3, 'Galleta 1 debe tener exactamente 3 cajas');
  assert.ok(loteG2, 'Debe existir lote en Galleta 2');
  assert.equal(loteG2.stock, 2, 'Galleta 2 debe tener exactamente 2 cajas');
  assert.equal(p.stockTotal, 5, 'El stock total sigue siendo 5 cajas sin pérdidas ni duplicaciones');
});

// -----------------------------------------------------------------
// TEST 12: Recepción Ferrari por Nombre Escrito sin Escáner Físico
// -----------------------------------------------------------------
await runAsyncTest('Prueba 12: Recepción por Nombre Escrito sin Escáner (Cajas Cerradas en Andén)', async () => {
  const domElements = {
    'refill-name-search': { value: 'marias' },
    'refill-barcode': { value: '' },
    'refill-nombre': { value: '', readOnly: false, placeholder: '' },
    'refill-marca': { value: 'Gamesa', disabled: false },
    'refill-piezas': { value: '24', readOnly: false, placeholder: '' },
    'refill-warehouse': { value: '📥 Recepción', readOnly: true },
    'refill-expiry-date': { value: '' },
    'refill-boxes': { value: '3' },
    'refill-pieces': { value: '0' },
    'refill-product-info': { style: { display: 'none' }, innerHTML: '', querySelectorAll: () => [] },
    'refill-form': { reset: () => {} }
  };

  global.document.getElementById = (id) => domElements[id] || null;
  global.document.querySelector = (sel) => {
    if (sel.includes('button[type="submit"]')) return { disabled: false, textContent: '🏎️ Recepción Ferrari', className: 'success' };
    return null;
  };

  window.limpiarFormularioRefillSafe();
  window.setRefillModeSafe('reception');

  // El promotor escribió "marias" y "3" cajas sin escanear
  domElements['refill-name-search'].value = 'marias';
  domElements['refill-boxes'].value = '3';

  const resFerrari = await window.handleRefillSubmitSafe();
  assert.equal(resFerrari.success, true, 'Debe procesar la recepción por nombre sin exigir escaneo');
  assert.equal(resFerrari.cajasConfirmadas, 3, 'Debe confirmar 3 cajas en recepción');

  // Verificar en la base de datos que el producto se registró en Recepción
  const barcode = domElements['refill-barcode'].value;
  assert.ok(barcode.length > 0, 'Debe haberse auto-asignado el código de barras del catálogo');
  const prod = await window.buscarProductoPorCodigo(barcode);
  assert.ok(prod, 'El producto debe existir en la base de datos');
  assert.equal(prod.stockTotal, 8, 'El stock total acumulado debe ser 8 cajas (5 previas + 3 nuevas)');
  const loteRec = (prod.lotes || []).find(l => l.bodega === '📥 Recepción');
  assert.ok(loteRec, 'Debe existir lote en 📥 Recepción');
  assert.equal(loteRec.stock, 3, 'El lote de 📥 Recepción debe tener exactamente las 3 cajas recibidas');
});

// -----------------------------------------------------------------
// TEST 13: Búsqueda Exclusiva de Datos Guardados (Sin datos ficticios ni inventados)
// -----------------------------------------------------------------
await runAsyncTest('Prueba 13: Búsqueda Inteligente Exclusiva de Datos Guardados (Sin datos de investigación)', async () => {
  // 1. Si no hay nada guardado en el catálogo para un término ficticio, devuelve vacío
  const resInexistente = await window.buscarCatalogoPorNombre('producto_no_registrado_xyz');
  assert.equal(resInexistente.length, 0, 'No debe inventar productos que no estén guardados en la base de datos');

  // 2. Simular productos reales guardados en Firebase /catalogoProductos por los promotores
  const productosGuardadosEnFirebase = {
    '7501000658923': { nombre: 'Galletas Marías 170g', marca: 'Gamesa', piezasPorCaja: 24, categoria: 'Gamesa' },
    '7501011115712': { nombre: 'Sabritas Sal 42g', marca: 'Sabritas', piezasPorCaja: 30, categoria: 'Sabritas' },
    '7500478043927': { nombre: 'Totopos Doritos Nacho 58g', marca: 'Sabritas', piezasPorCaja: 30, categoria: 'Sabritas' },
    '7501761869156': { nombre: 'Avena Quaker 400g', marca: 'Quaker', piezasPorCaja: 20, categoria: 'Quaker' },
    '7501000664221': { nombre: 'Galletas Saladitas 186g', marca: 'Gamesa', piezasPorCaja: 24, categoria: 'Gamesa' }
  };

  for (const [code, item] of Object.entries(productosGuardadosEnFirebase)) {
    await firebase.database().ref(`catalogoProductos/${code}`).set(item);
  }

  // Sincronizar hacia el caché local
  await window.sincronizarCatalogoBaseEnFirebase();

  // 3. Búsqueda de Saladitas 186g guardadas
  const resSaladitas = await window.buscarCatalogoPorNombre('saladitas 186');
  assert.ok(resSaladitas.length > 0, 'Debe encontrar Saladitas de 186g guardadas');
  const s186 = resSaladitas.find(p => p.codigo === '7501000664221');
  assert.ok(s186, 'Debe incluir el código guardado 7501000664221 para Saladitas 186g');
  assert.equal(s186.piezasPorCaja, 24, 'Piezas por caja guardadas debe ser 24');

  // 4. Búsqueda de Sabritas 42g guardadas
  const resSabritas = await window.buscarCatalogoPorNombre('sabritas 42');
  assert.ok(resSabritas.length > 0, 'Debe encontrar Sabritas de 42g');
  assert.equal(resSabritas[0].piezasPorCaja, 30, 'Piezas por caja guardadas debe ser 30');

  // 5. Búsqueda de Quaker 400g guardadas
  const resQuaker = await window.buscarCatalogoPorNombre('quaker 400');
  assert.ok(resQuaker.length > 0, 'Debe encontrar Quaker de 400g guardada');
  assert.equal(resQuaker[0].piezasPorCaja, 20, 'Piezas por caja guardadas de Quaker debe ser 20');
});

// -----------------------------------------------------------------
// TEST 14: Cacahuates con Marca Comercial 'Cacahuates', Bodegas y Sincronización
// -----------------------------------------------------------------
await runAsyncTest('Prueba 14: Cacahuates (Mafer, Kacang, Karate) con Marca Cacahuates, Bodegas y Firebase Sync', async () => {
  // 1. Asignación automática de bodegas oficiales de Botana
  const bodegasCacahuates = window.getBodegasEstandarParaMarca('Cacahuates');
  assert.deepStrictEqual(bodegasCacahuates, ['Botana 1', 'Botana 2', 'Botana 3', 'Botana 4'], 'La marca Cacahuates debe mapear a las bodegas Botana 1..4');

  // 2. Guardar productos de Cacahuates registrados por promotores en Firebase
  const cacahuatesRegistrados = {
    '7501011125599': { nombre: 'Cacahuates Mafer Tostado Salado 180g', marca: 'Cacahuates', piezasPorCaja: 12, categoria: 'Cacahuates' },
    '7501011124783': { nombre: 'Cacahuates Mafer Enchilado 65g', marca: 'Cacahuates', piezasPorCaja: 24, categoria: 'Cacahuates' },
    '7500478019571': { nombre: 'Cacahuates Kacang Flamin Hot 67g', marca: 'Cacahuates', piezasPorCaja: 24, categoria: 'Cacahuates' },
    '7500478019564': { nombre: 'Cacahuates Kacang Sal y Limón 63g', marca: 'Cacahuates', piezasPorCaja: 24, categoria: 'Cacahuates' },
    '7501011119505': { nombre: 'Cacahuates Karate Hot 42g', marca: 'Cacahuates', piezasPorCaja: 30, categoria: 'Cacahuates' }
  };

  for (const [code, item] of Object.entries(cacahuatesRegistrados)) {
    await firebase.database().ref(`catalogoProductos/${code}`).set(item);
  }

  // 3. Sincronizar catálogo de Firebase hacia el core
  const syncResult = await window.sincronizarCatalogoBaseEnFirebase();
  assert.ok(syncResult.success, 'La sincronización con Firebase debe reportar éxito');

  // 4. Búsqueda de Mafer guardado
  const resMafer = await window.buscarCatalogoPorNombre('mafer');
  assert.ok(resMafer.length >= 2, `Debe encontrar los Mafer guardados, encontró: ${resMafer.length}`);
  resMafer.forEach(m => {
    assert.equal(m.marca, 'Cacahuates', 'Los Mafer guardados deben mantener la marca Cacahuates');
  });

  // 5. Búsqueda de Kacang guardado
  const resKacang = await window.buscarCatalogoPorNombre('kacang');
  assert.ok(resKacang.length >= 2, 'Debe encontrar los Kacang guardados');
  resKacang.forEach(k => {
    assert.equal(k.marca, 'Cacahuates', 'Los Kacang guardados deben tener marca Cacahuates');
  });

  // 6. Verificar persistencia en Firebase RTDB
  const snapMafer = await firebase.database().ref('catalogoProductos/7501011125599').once('value');
  const firebaseMafer = snapMafer.val();
  assert.ok(firebaseMafer, 'El producto Mafer debe existir en Firebase RTDB');
  assert.equal(firebaseMafer.marca, 'Cacahuates');
  assert.equal(firebaseMafer.piezasPorCaja, 12);
});

// -----------------------------------------------------------------
// TEST 15: Búsqueda Multi-Tienda (Compartir productos entre distintas determinantes)
// -----------------------------------------------------------------
await runAsyncTest('Prueba 15: Búsqueda Multi-Tienda (Tienda A registra producto nuevo y Tienda B lo encuentra por código y nombre)', async () => {
  // Configurar sesión de Promotor en Tienda 1 (Determinante 1001)
  window.INVENTORY_CORE.determinante = '1001';
  global.firebase.auth = () => ({
    currentUser: { uid: 'promotor-tienda-1', email: 'tienda1@aguilapro.mx' }
  });

  const nuevoProductoTienda1 = {
    codigoBarras: '7509999999991',
    nombre: 'Galletas Chokis Nieve 80g',
    marca: 'Gamesa',
    piezasPorCaja: 24,
    ubicacion: 'Galleta 1',
    fechaCaducidad: '2026-12-31',
    cajas: 10
  };

  // Tienda 1 guarda el producto nuevo
  await window.guardarProducto(nuevoProductoTienda1);

  // Verificar que se guardó en la determinante 1001
  const snapTienda1 = await firebase.database().ref('productos/1001/7509999999991').once('value');
  assert.ok(snapTienda1.exists(), 'Debe existir en la tienda 1001');

  // Verificar que automáticamente se compartió al catálogo global (/catalogoProductos)
  const snapGlobal = await firebase.database().ref('catalogoProductos/7509999999991').once('value');
  assert.ok(snapGlobal.exists(), 'El producto debe registrarse en el catálogo global compartido para todas las tiendas');
  assert.equal(snapGlobal.val().nombre, 'Galletas Chokis Nieve 80g');
  assert.equal(snapGlobal.val().piezasPorCaja, 24);

  // Ahora cambiamos de tienda: Promotor en Tienda 2 (Determinante 2002)
  window.INVENTORY_CORE.determinante = '2002';
  global.firebase.auth = () => ({
    currentUser: { uid: 'promotor-tienda-2', email: 'tienda2@aguilapro.mx' }
  });

  // En la Tienda 2 no hay existencias locales aún de este producto
  const snapTienda2 = await firebase.database().ref('productos/2002/7509999999991').once('value');
  assert.strictEqual(snapTienda2.exists(), false, 'Tienda 2 todavía no tiene stock de este producto');

  // 1. Tienda 2 busca por código de barras
  const encontradoPorCodigo = await window.buscarProductoPorCodigo('7509999999991');
  assert.ok(encontradoPorCodigo, 'Tienda 2 debe encontrar el producto registrado por Tienda 1');
  assert.equal(encontradoPorCodigo._catalogExists, true, 'Debe marcar que existe en el catálogo global');
  assert.equal(encontradoPorCodigo._exists, false, 'Debe indicar que en su tienda local es nuevo');
  assert.equal(encontradoPorCodigo.nombre, 'Galletas Chokis Nieve 80g');
  assert.equal(encontradoPorCodigo.marca, 'Gamesa');
  assert.equal(encontradoPorCodigo.piezasPorCaja, 24);

  // 2. Tienda 2 busca por nombre en el buscador
  const encontradosPorNombre = await window.buscarCatalogoPorNombre('chokis nieve');
  assert.ok(encontradosPorNombre.length > 0, 'Tienda 2 debe encontrarlo al escribir el nombre en el buscador');
  assert.equal(encontradosPorNombre[0].codigo, '7509999999991');
  assert.equal(encontradosPorNombre[0].piezasPorCaja, 24);

  // 3. Tienda 2 registra llegada de 4 cajas en Recepción Ferrari sin tener que capturar nombre ni piezas
  const recepcionTienda2 = {
    codigoBarras: encontradoPorCodigo.codigoBarras,
    nombre: encontradoPorCodigo.nombre,
    marca: encontradoPorCodigo.marca,
    piezasPorCaja: encontradoPorCodigo.piezasPorCaja,
    ubicacion: '📥 Recepción',
    fechaCaducidad: 'sin-fecha',
    cajas: 4
  };
  await window.guardarProducto(recepcionTienda2);

  const snapTienda2Confirmado = await firebase.database().ref('productos/2002/7509999999991').once('value');
  assert.ok(snapTienda2Confirmado.exists(), 'Tienda 2 ahora tiene el producto en su stock gracias a los datos compartidos');
});

// -----------------------------------------------------------------
// PRUEBA 16: PERSISTENCIA DE BORRADO (NO RESURRECCIÓN TRAS RECARGAR)
// -----------------------------------------------------------------
await runTest('Prueba 16: Al borrar producto de Firebase, recargar la app NO debe re-crearlo ni reaparecer', async () => {
  // 1. Borrar el producto de catalogoProductos
  await firebase.database().ref('catalogoProductos/7509999999991').remove();
  const snapDespuesBorrado = await firebase.database().ref('catalogoProductos/7509999999991').once('value');
  assert.ok(!snapDespuesBorrado.exists(), 'El producto debe estar borrado de catalogoProductos');

  // 2. Simular recarga de la app llamando a sincronizarCatalogoBaseEnFirebase y cargarInventario
  await window.sincronizarCatalogoBaseEnFirebase();
  if (typeof window.cargarInventario === 'function') {
    await window.cargarInventario();
  }

  // Esperar tiempo suficiente por si hubiera algún temporizador de re-sincronización
  await new Promise(r => setTimeout(r, 200));

  // 3. Confirmar que el producto NO fue re-creado ni resucitado automáticamente
  const snapTrasRecarga = await firebase.database().ref('catalogoProductos/7509999999991').once('value');
  assert.ok(!snapTrasRecarga.exists(), 'El producto NO debe reaparecer tras recargar la app');

  // 4. Confirmar que buscarCatalogoPorNombre ya no lo encuentra en el catálogo global
  const busqueda = await window.buscarCatalogoPorNombre('Chokis Nieve');
  const enCatalogoGlobal = busqueda.find(p => p.codigo === '7509999999991' && !p._exists);
  assert.ok(!enCatalogoGlobal, 'El producto eliminado no debe aparecer en búsquedas globales');
});

// -----------------------------------------------------------------
// REPORTE FINAL DEL AGENTE ROMPEDOR DE CÓDIGO
// -----------------------------------------------------------------
console.log('\n======================================================');
console.log(`🏁 RESULTADOS: ${totalPasses} PASARON | ${totalFails} FALLARON`);
console.log('======================================================\n');

if (totalFails > 0) {
  process.exit(1);
} else {
  console.log('🎉 [PASS TOTAL] La aplicación superó todas las pruebas de estrés extremo sin fallas ni errores.');
  process.exit(0);
}
