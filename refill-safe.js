// ============================================================
// Águila Inventario Pro - Módulo: refill-safe.js
// Incluye cola diaria de reintento seguro con idempotencia por operationId
// Copyright © 2026 José A. G. Betancourt
// ============================================================

'use strict';

let refillCurrentProduct = null;
let refillCurrentLoteId = null;
let refillMode = 'exit';
let refillSubmitPromise = null;
let refillActiveOperationId = null;

const PENDING_QUEUE_PREFIX = 'aguila_pending_refills_';
const CONFIRMED_MOVEMENT_TYPES = new Set([
  'salida',
  'entrada_directa_anaquel',
  'entrada',
  'recepcion'
]);
const retryingOperationIds = new Set();
let retryPendingInFlight = null;

function safeEscape(str) {
  if (typeof window !== 'undefined' && typeof window.escapeHtml === 'function' && window.escapeHtml !== safeEscape) {
    return window.escapeHtml(str);
  }
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getEffectiveNowRefill() {
  const offset = Number(window.REFILLS_TODAY_STATE?.serverTimeOffsetMs) || 0;
  return new Date(Date.now() + offset);
}

function getTodayDateStrSafe(date = getEffectiveNowRefill()) {
  if (typeof window !== 'undefined' && typeof window.getLocalDateString === 'function') {
    return window.getLocalDateString(date);
  }
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMovementDateStrSafe(mov) {
  if (!mov || typeof mov !== 'object') return '';
  const raw = mov.fecha ?? mov.timestamp ?? mov.confirmadaEn ?? mov.createdAt;
  if (!raw) return '';
  if (typeof window !== 'undefined' && typeof window.isoToLocalDate === 'function') {
    return window.isoToLocalDate(raw);
  }
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
    return raw.trim();
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return '';
  return getTodayDateStrSafe(parsed);
}

function getActiveDetSync() {
  return window.INVENTORY_CORE?.determinante
    || window.INVENTORY_STATE?.determinante
    || window.PROFILE_STATE?.determinante
    || '';
}

function getPendingQueueKey(det, todayStr = getTodayDateStrSafe()) {
  return `${PENDING_QUEUE_PREFIX}${det}_${todayStr}`;
}

function pruneOldPendingQueues(activeTodayStr = getTodayDateStrSafe()) {
  try {
    if (typeof localStorage === 'undefined' || typeof localStorage.length !== 'number') return;
    const staleKeys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PENDING_QUEUE_PREFIX) && !k.endsWith(`_${activeTodayStr}`)) {
        staleKeys.push(k);
      }
    }
    staleKeys.forEach((k) => localStorage.removeItem(k));
  } catch (_) {}
}

function readPendingRefillQueue(det, todayStr = getTodayDateStrSafe()) {
  if (!det || typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(getPendingQueueKey(det, todayStr));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    return {};
  }
}

function writePendingRefillQueue(det, queueObj, todayStr = getTodayDateStrSafe()) {
  if (!det || typeof localStorage === 'undefined') return;
  try {
    pruneOldPendingQueues(todayStr);
    const keys = Object.keys(queueObj || {});
    if (keys.length === 0) {
      localStorage.removeItem(getPendingQueueKey(det, todayStr));
    } else {
      localStorage.setItem(getPendingQueueKey(det, todayStr), JSON.stringify(queueObj));
    }
  } catch (_) {}
}

function savePendingRefillEntry(det, todayStr, entry) {
  if (!det || !entry?.operationId) return;
  const queue = readPendingRefillQueue(det, todayStr);
  queue[entry.operationId] = {
    ...(queue[entry.operationId] || {}),
    ...entry,
    determinante: det,
    todayStr,
    updatedAt: Date.now()
  };
  writePendingRefillQueue(det, queue, todayStr);
}

function removePendingRefillEntry(det, todayStr, operationId) {
  if (!det || !operationId) return;
  const queue = readPendingRefillQueue(det, todayStr);
  if (Object.prototype.hasOwnProperty.call(queue, operationId)) {
    delete queue[operationId];
    writePendingRefillQueue(det, queue, todayStr);
  }
}

function getPendingRefillsForToday(det, todayStr = getTodayDateStrSafe()) {
  const activeDet = det || getActiveDetSync();
  if (!activeDet) return [];
  const queue = readPendingRefillQueue(activeDet, todayStr);
  return Object.values(queue)
    .filter((entry) => entry && entry.operationId && entry.todayStr === todayStr)
    .map((entry) => {
      const payload = entry.confirmedPayload || {};
      const op = entry.operation || {};
      const prod = op.product || {};
      return {
        operationId: entry.operationId,
        tipo: 'operacion_pendiente',
        estadoOperacion: 'pending',
        productoNombre: payload.productoNombre || prod.nombre || entry.productoNombre || 'Producto sin nombre',
        productoCodigo: payload.productoCodigo || prod.codigoBarras || entry.productoCodigo || '',
        marca: payload.marca || prod.marca || 'Otra',
        piezasPorCaja: payload.piezasPorCaja || op.ppc || prod.piezasPorCaja || 1,
        cajasSolicitadas: payload.cajasMovidas ?? op.totalCajas ?? entry.cajasSolicitadas ?? 0,
        fecha: entry.createdAt || Date.now(),
        usuario: payload.usuario || entry.usuario || 'sistema'
      };
    });
}
window.getPendingRefillsForToday = getPendingRefillsForToday;

function isTransientNetworkError(error) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const msg = String(error?.message || error || '').toLowerCase();
  return msg.includes('timeout')
    || msg.includes('network')
    || msg.includes('offline')
    || msg.includes('disconnected')
    || msg.includes('sin conexión')
    || msg.includes('sin conexion')
    || msg.includes('unavailable')
    || msg.includes('failed to fetch');
}

function isRemoteAlreadyConfirmed(remote) {
  if (!remote || typeof remote !== 'object') return false;
  const tipo = String(remote.tipo || '').trim();
  const estado = String(remote.estadoOperacion || '').trim();
  return estado === 'confirmed' || CONFIRMED_MOVEMENT_TYPES.has(tipo);
}

function isRemoteFinalizedNotConfirmed(remote) {
  if (!remote || typeof remote !== 'object') return false;
  const tipo = String(remote.tipo || '').trim();
  const estado = String(remote.estadoOperacion || '').trim();
  return tipo === 'cancelado'
    || estado === 'cancelled'
    || tipo === 'fallido'
    || remote.requiereReconciliacion === true
    || estado === 'stock_confirmado_movimiento_pendiente';
}

function createRefillOperationId() {
  const randomPart = Math.random().toString(36).slice(2, 10);
  return 'refill-' + Date.now().toString(36) + '-' + randomPart;
}

function getRefillMovementRef(det, operationId) {
  return firebase.database().ref('movimientos/' + det + '/' + operationId);
}

async function reserveRefillOperation(det, operationId, data) {
  const operationRef = getRefillMovementRef(det, operationId);
  return new Promise((resolve, reject) => {
    operationRef.transaction((current) => {
      if (current !== null) return undefined;
      return {
        operationId,
        tipo: 'operacion_pendiente',
        estadoOperacion: 'pending',
        productoNombre: data.productoNombre || '',
        productoCodigo: data.productoCodigo || '',
        marca: data.marca || 'Otra',
        piezasPorCaja: parseInt(data.piezasPorCaja, 10) || 1,
        cajasSolicitadas: Number(data.cajasSolicitadas) || 0,
        piezasSolicitadas: Number(data.piezasSolicitadas) || 0,
        fecha: data.fecha || firebase.database.ServerValue.TIMESTAMP,
        usuario: data.usuario || 'sistema'
      };
    }, (error, committed) => {
      if (error) return reject(error);
      resolve(committed);
    });
  });
}

async function cancelPendingRefillOperation(det, operationId) {
  await getRefillMovementRef(det, operationId).update({
    tipo: 'cancelado',
    estadoOperacion: 'cancelled',
    fecha: firebase.database.ServerValue.TIMESTAMP,
    canceladoEn: firebase.database.ServerValue.TIMESTAMP
  });
}

async function confirmRefillOperation(det, operationId, movement) {
  await getRefillMovementRef(det, operationId).update({
    ...movement,
    operationId,
    estadoOperacion: 'confirmed',
    confirmadaEn: firebase.database.ServerValue.TIMESTAMP
  });
}

async function markRefillReconciliationRequired(det, operationId, error) {
  try {
    await getRefillMovementRef(det, operationId).update({
      tipo: 'fallido',
      estadoOperacion: 'stock_confirmado_movimiento_pendiente',
      errorMovimiento: String(error?.message || error || 'unknown'),
      requiereReconciliacion: true,
      fecha: firebase.database.ServerValue.TIMESTAMP
    });
  } catch (markError) {
    console.error('❌ No se pudo marcar reconciliación para ' + operationId +
      ' (probablemente ya confirmado):', markError.message);
  }
}

function syncConfirmedMovementToMemoryAndUI(confirmedMov, stockSyncParams = null) {
  try {
    if (typeof window.registrarMovimientoEnMemoria === 'function') {
      window.registrarMovimientoEnMemoria(confirmedMov);
    } else if (window.ANALYTICS_STATE) {
      if (!Array.isArray(window.ANALYTICS_STATE.movimientos)) {
        window.ANALYTICS_STATE.movimientos = [];
      }
      const existingIdx = confirmedMov.operationId
        ? window.ANALYTICS_STATE.movimientos.findIndex((m) => m && m.operationId === confirmedMov.operationId)
        : -1;
      if (existingIdx >= 0) {
        window.ANALYTICS_STATE.movimientos[existingIdx] = confirmedMov;
      } else {
        window.ANALYTICS_STATE.movimientos.push(confirmedMov);
      }
      window.ANALYTICS_STATE._dirty = false;
      window.ANALYTICS_STATE._lastLoadedAt = Date.now();
      if (typeof window.recalcularMetricasLocales === 'function') {
        window.recalcularMetricasLocales();
      } else if (typeof window.procesarMetricas === 'function') {
        const hoyStr = getTodayDateStrSafe();
        window.procesarMetricas(hoyStr);
      }
    }

    if (stockSyncParams) {
      sincronizarStockEnMemoriaRefill(stockSyncParams);
    }

    if (typeof window.onRefillMovementConfirmed === 'function') {
      window.onRefillMovementConfirmed(confirmedMov);
    }

    if (window.APP_STATE?.activeTab === 'analytics' && typeof window.renderAnalyticsUI === 'function') {
      window.renderAnalyticsUI();
    }

    if (stockSyncParams) {
      if (typeof window.applyFiltersAndRender === 'function') {
        window.applyFiltersAndRender();
      } else if (typeof window.loadInventory === 'function') {
        window.loadInventory();
      }
    }
  } catch (uiErr) {
    console.warn('⚠️ [refill] Operación exitosa pero falló la recarga de UI:', uiErr.message);
  }
}

// 1. CONFIGURACIÓN DE INTERFAZ
window.setRefillModeSafe = function(mode) {
  refillMode = mode;
  const btnEntry = document.getElementById('btn-refill-mode-entry');
  const btnExit  = document.getElementById('btn-refill-mode-exit');
  const btnPieces = document.getElementById('btn-refill-mode-pieces');
  const btnReception = document.getElementById('btn-refill-mode-reception');
  const boxesLabel = document.getElementById('refill-boxes-label');
  const submitBtn = document.querySelector('#refill-form button[type="submit"]');
  const nameGroup = document.getElementById('refill-name-group');

  [btnEntry, btnExit, btnPieces, btnReception].forEach(btn => {
    if (btn) btn.style.opacity = "0.5";
  });

  const activeBtn = mode === 'entry' ? btnEntry : (mode === 'pieces' ? btnPieces : (mode === 'reception' ? btnReception : btnExit));
  if (activeBtn) activeBtn.style.opacity = "1";

  if (boxesLabel) boxesLabel.textContent = (mode === 'entry' || mode === 'reception') ? 'Cajas a AÑADIR' : 'Cajas a MOVER';

  if (submitBtn) {
      if (mode === 'reception') {
          submitBtn.textContent = '🏎️ Recepción Ferrari';
          submitBtn.className = 'success';
      } else if (mode === 'entry') {
          submitBtn.textContent = '➕ Registrar Entrada';
          submitBtn.className = 'success';
      } else {
          submitBtn.textContent = mode === 'pieces' ? '🧩 Mover Piezas' : '✅ Registrar Movimiento';
          submitBtn.className = 'primary';
      }
  }

  // Mostrar buscador por nombre solo en modo recepción
  if (nameGroup) nameGroup.style.display = mode === 'reception' ? 'block' : 'none';

  if (refillCurrentProduct) {
    renderLoteSelector(refillCurrentProduct.lotes || []);
  } else {
    actualizarVisibilidadManualEntry();
  }

  // Foco automático para velocidad
  if (mode === 'reception') {
    setTimeout(() => document.getElementById('refill-name-search')?.focus(), 200);
  } else {
    setTimeout(() => document.getElementById('refill-barcode')?.focus(), 200);
  }
};

// AUTOCOMPLETE DE PRODUCTOS POR NOMBRE
function initRefillAutocomplete() {
  const input = document.getElementById('refill-name-search');
  const suggestions = document.getElementById('refill-name-suggestions');
  if (!input || !suggestions) return;

  let timeout;

  const selectProduct = async (code, name) => {
    const barcodeInput = document.getElementById('refill-barcode');
    if (barcodeInput) barcodeInput.value = code;
    input.value = name || '';
    suggestions.style.display = 'none';
    await window.searchProductForRefillSafe(code);

    // UX Ferrari: Pasar de inmediato a la cantidad de cajas
    setTimeout(() => {
      const boxesInput = document.getElementById('refill-boxes');
      if (boxesInput) {
        if (boxesInput.value === '0') boxesInput.value = '';
        boxesInput.focus();
        boxesInput.select();
      }
    }, 80);
  };

  input.addEventListener('input', () => {
    clearTimeout(timeout);
    const query = input.value.trim();
    if (query.length < 2) {
      suggestions.style.display = 'none';
      return;
    }

    timeout = setTimeout(async () => {
      const results = await window.buscarCatalogoPorNombre(query);
      if (results.length > 0) {
        suggestions.innerHTML = results.map(p => `
          <div class="suggestion-item" data-code="${safeEscape(p.codigo)}" data-name="${safeEscape(p.nombre)}">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <strong style="font-size:13px; font-weight:700; color:var(--text);">${safeEscape(p.nombre)}</strong>
              <span style="font-size:11px; font-weight:800; background:rgba(16,185,129,0.15); color:#059669; padding:2px 7px; border-radius:6px; white-space:nowrap;">
                📦 ${p.piezasPorCaja || 24} pzs/caj
              </span>
            </div>
            <small style="color:var(--muted); font-size:11px; display:block; margin-top:3px;">
              🏷️ ${safeEscape(p.marca)} • Código: <code style="font-family:monospace; background:rgba(0,0,0,0.06); padding:1px 4px; border-radius:4px;">${safeEscape(p.codigo)}</code>
            </small>
          </div>
        `).join('');
        suggestions.style.display = 'block';

        suggestions.querySelectorAll('.suggestion-item').forEach(item => {
          let handled = false;
          const handler = (e) => {
            if (handled) return;
            handled = true;
            e.preventDefault();
            e.stopPropagation();
            selectProduct(item.dataset.code, item.dataset.name);
          };
          item.addEventListener('pointerdown', handler);
          item.addEventListener('mousedown', handler);
          item.addEventListener('click', handler);
        });
      } else {
        suggestions.style.display = 'none';
      }
    }, 120);
  });

  input.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const firstItem = suggestions.querySelector('.suggestion-item');
      if (firstItem && suggestions.style.display === 'block') {
        await selectProduct(firstItem.dataset.code, firstItem.dataset.name);
      } else {
        const q = input.value.trim();
        if (q.length >= 2) {
          const results = await window.buscarCatalogoPorNombre(q);
          if (results && results.length > 0) {
            await selectProduct(results[0].codigo, results[0].nombre);
          }
        }
      }
    }
  });

  document.addEventListener('click', (e) => {
    if (!input.contains(e.target) && !suggestions.contains(e.target)) {
      suggestions.style.display = 'none';
    }
  });
}

setTimeout(initRefillAutocomplete, 1000);

// 2. BÚSQUEDA Y SELECCIÓN
window.searchProductForRefillSafe = async function(barcode) {
  if (!barcode || !barcode.trim()) return;
  const cleanCode = barcode.trim();

  const isCode = /^[0-9]+$/.test(cleanCode) || cleanCode.startsWith('AUTO-') || cleanCode.startsWith('QA-');
  if (!isCode && cleanCode.length >= 2) {
    const results = typeof window.buscarCatalogoPorNombre === 'function'
      ? await window.buscarCatalogoPorNombre(cleanCode)
      : [];
    if (results && results.length > 0) {
      const best = results[0];
      const barcodeInput = document.getElementById('refill-barcode');
      if (barcodeInput) barcodeInput.value = best.codigo;
      return window.searchProductForRefillSafe(best.codigo);
    }
  }

  if (cleanCode.length < 8 && !cleanCode.startsWith('QA-') && !cleanCode.startsWith('AUTO-')) return;

  try {
    const searchFn = window.buscarProductoPorCodigo || (typeof buscarProductoPorCodigo === "function" ? buscarProductoPorCodigo : null);
    const producto = searchFn ? await searchFn(cleanCode) : null;
    const isEntryOrReception = (refillMode === 'entry' || refillMode === 'reception');

    if ((!producto || (!producto._exists && !producto._catalogExists)) && !isEntryOrReception) {
      showToast('❌ Producto no registrado para salidas', 'error');
      limpiarFormularioRefillSafe();
      return;
    }

    const nombreInput = document.getElementById('refill-nombre');
    const marcaSelect = document.getElementById('refill-marca');
    const piezasInput = document.getElementById('refill-piezas');

    if (!producto || !producto._exists) {
      const fromCatalog = Boolean(producto?._catalogExists);
      const currentSelectedMarca = document.getElementById('refill-marca')?.value?.trim();
      const initialMarca = (producto?.marca && producto.marca.trim()) || currentSelectedMarca || 'Sabritas';
      refillCurrentProduct = {
        codigoBarras: cleanCode,
        nombre: producto?.nombre || '',
        marca: initialMarca,
        piezasPorCaja: producto?.piezasPorCaja || 24,
        stockTotal: 0,
        lotes: [],
        _isNew: true,
        _catalogExists: fromCatalog
      };

      if (nombreInput) {
        nombreInput.value = producto?.nombre || '';
        nombreInput.readOnly = fromCatalog;
        if (!fromCatalog) nombreInput.placeholder = "Escribe el nombre del producto";
      }
      if (marcaSelect) {
        marcaSelect.value = initialMarca;
        marcaSelect.disabled = fromCatalog;
      }
      if (piezasInput) {
        piezasInput.value = producto?.piezasPorCaja || '';
        piezasInput.readOnly = Boolean(fromCatalog && producto?.piezasPorCaja);
        if (!piezasInput.value) piezasInput.placeholder = "Piezas por caja";
      }

      showToast(fromCatalog
        ? `📦 Encontrado en catálogo: ${producto.nombre}`
        : '✨ Producto nuevo: ingresa los datos para darlo de alta', 'info');

      renderLoteSelector([]);
      return;
    }

    refillCurrentProduct = producto;
    if (nombreInput) {
      nombreInput.value = producto.nombre;
      nombreInput.readOnly = true;
    }
    if (marcaSelect) {
      marcaSelect.value = producto.marca || 'Otra';
      marcaSelect.disabled = true;
    }
    if (piezasInput) {
      piezasInput.value = producto.piezasPorCaja || 0;
      piezasInput.readOnly = true;
    }

    renderLoteSelector(producto.lotes || []);
  } catch (e) {
    console.error('[refill-safe] Error en búsqueda:', e);
    showToast('❌ Error de red', 'error');
  }
};

function renderLoteSelector(lotes) {
  const infoDiv = document.getElementById('refill-product-info');
  if (!infoDiv) return;
  infoDiv.style.display = 'block';

  const selectedMarcaInDOM = document.getElementById('refill-marca')?.value?.trim();
  const marca = selectedMarcaInDOM || refillCurrentProduct?.marca || 'Sabritas';
  if (refillCurrentProduct && selectedMarcaInDOM) {
    refillCurrentProduct.marca = selectedMarcaInDOM;
  }
  const getEstandar = window.getBodegasEstandarParaMarca || (() => ['Botana 1', 'Botana 2', 'Botana 3', 'Botana 4']);
  const bodegasEstandar = getEstandar(marca);

  const stockPorBodega = {};
  (lotes || []).forEach(l => {
    const bName = window.normalizarNombreBodega ? window.normalizarNombreBodega(l.bodega) : (l.bodega || 'General').trim();
    const st = parseFloat(l.stock) || 0;
    stockPorBodega[bName] = (stockPorBodega[bName] || 0) + st;
  });

  const prodName = refillCurrentProduct?.nombre || document.getElementById('refill-nombre')?.value || '';
  const prodCode = refillCurrentProduct?.codigoBarras || document.getElementById('refill-barcode')?.value || '';
  const prodPpc = refillCurrentProduct?.piezasPorCaja || document.getElementById('refill-piezas')?.value || 24;

  let html = `
    <div style="padding:12px; background:var(--surface-container); border:1px solid var(--border); border-radius:12px; margin-bottom:14px;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
        <div>
          <strong style="font-size:14px; color:var(--text); display:block; font-weight:700;">${safeEscape(prodName)}</strong>
          <small style="font-size:12px; color:var(--muted); font-weight:600; margin-top:2px; display:block;">
            🏷️ ${safeEscape(marca)} • EAN: <code style="color:var(--primary); font-weight:700;">${safeEscape(prodCode)}</code>
          </small>
        </div>
        <span style="font-size:11px; font-weight:800; background:var(--primary); color:#ffffff; padding:4px 9px; border-radius:8px; white-space:nowrap;">
          📦 ${safeEscape(prodPpc)} pzs/caj
        </span>
      </div>
      <div style="margin-top:8px; padding-top:8px; border-top:1px dashed var(--border); display:flex; justify-content:space-between; align-items:center;">
        <span style="font-size:12px; color:var(--muted); font-weight:700;">Stock Actual en Tienda:</span>
        <strong style="font-size:14px; color:var(--primary); font-weight:800;">${safeEscape((window.formatCajas || (v => Number((Number(v) || 0).toFixed(2))))(refillCurrentProduct?.stockTotal ?? 0))} cajas</strong>
      </div>
    </div>
  `;

  if (refillMode === 'reception') {
    html += `
      <div style="padding:14px; border-radius:12px; background:rgba(16,185,129,0.15); border:2px solid #10b981; margin-bottom:14px;">
        <div style="display:flex; align-items:center; gap:8px;">
          <span style="font-size:22px;">🏎️</span>
          <div>
            <strong style="color:#10b981; font-size:14px; display:block; font-weight:800;">Recepción Ferrari Activa</strong>
            <small style="font-size:12px; color:var(--text); font-weight:600; display:block; margin-top:2px;">
              Destino automático: <strong>📥 Recepción</strong>.
            </small>
          </div>
        </div>
      </div>
    `;
    infoDiv.innerHTML = html;
    window.seleccionarBodegaDestino(window.INVENTORY_CORE?.RECEPTION_WAREHOUSE || "📥 Recepción");
    return;
  }

  if (refillMode === 'entry') {
    html += `<p style="font-size:13px; font-weight:800; color:var(--text); margin-bottom:8px;">
              📍 Selecciona bodega de destino (${safeEscape(marca)}):
            </p>`;
    html += `<div style="display:grid; grid-template-columns:repeat(2, 1fr); gap:8px; margin-bottom:12px;">`;

    bodegasEstandar.forEach(bName => {
      const stock = stockPorBodega[bName] || 0;
      const bSafe = safeEscape(bName);
      html += `
        <button type="button" data-bodega="${bSafe}" class="aguila-bodega-btn"
          style="padding:10px; border-radius:10px; border:2px solid var(--border); background:var(--card-bg); cursor:pointer; text-align:left; display:flex; flex-direction:column; justify-content:space-between;">
          <span style="font-weight:800; font-size:13px; color:var(--primary);">📍 ${bSafe}</span>
          <small style="font-size:11px; color:var(--muted); font-weight:700; margin-top:4px;">${stock > 0 ? stock + ' caj actuales' : 'Sin stock'}</small>
        </button>
      `;
    });
    html += `</div>`;

    const bodegasOcasionales = Object.keys(stockPorBodega).filter(b => !bodegasEstandar.includes(b) && stockPorBodega[b] > 0);
    if (bodegasOcasionales.length > 0) {
      html += `<p style="font-size:12px; font-weight:800; color:var(--warning); margin-bottom:6px;">⚠️ Bodegas de Desborde con stock activo:</p>
               <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:12px;">`;
      bodegasOcasionales.forEach(bOcasional => {
        const bSafe = safeEscape(bOcasional);
        const st = stockPorBodega[bOcasional];
        html += `
          <button type="button" data-bodega="${bSafe}" class="aguila-bodega-btn"
            style="padding:8px 12px; border-radius:8px; border:2px solid var(--warning); background:rgba(245,158,11,0.12); color:var(--text); cursor:pointer; font-size:12px; font-weight:700;">
            ⚠️ ${bSafe} (${st} caj)
          </button>
        `;
      });
      html += `</div>`;
    }
  } else {
    const validLotes = (lotes || []).filter(l => (parseFloat(l.stock) || 0) > 0);
    if (validLotes.length > 0) {
      html += `<p style="font-size:13px; font-weight:800; color:var(--text); margin-bottom:8px;">Selecciona de qué bodega/lote tomar:</p>
               <div style="display:grid; gap:8px;">`;
      validLotes.forEach(l => {
        const loteIdSafe = safeEscape(l.loteId);
        const bodegaSafe = safeEscape(l.bodega);
        const fechaSafe = l.fechaCaducidad ? ` (Vence: ${safeEscape(l.fechaCaducidad)})` : ' (Sin fecha)';
        html += `<div data-lote-id="${loteIdSafe}" data-bodega="${bodegaSafe}" class="aguila-lote-btn"
                  style="padding:12px; border-radius:10px; border:2px solid var(--border); background:var(--card-bg); cursor:pointer; display:flex; justify-content:space-between; align-items:center;">
                  <div style="display:flex; flex-direction:column;">
                    <strong style="color:var(--text); font-size:13px; font-weight:800;">📍 ${bodegaSafe}</strong>
                    <small style="font-size:11px; color:var(--muted); font-weight:700; margin-top:2px;">${fechaSafe}</small>
                  </div>
                  <span style="font-weight:800; font-size:14px; color:var(--primary);">${safeEscape(l.stock)} <small style="color:var(--muted); font-size:11px;">caj</small></span>
                 </div>`;
      });
      html += `</div>`;
    } else {
      html += `<p style="font-size:13px; color:var(--muted); font-weight:800; padding:8px 0;">Sin stock en bodega. Las salidas se registrarán como entrada directa a anaquel.</p>`;
    }
  }

  infoDiv.innerHTML = html;

  infoDiv.querySelectorAll('.aguila-bodega-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      window.seleccionarBodegaDestino(btn.dataset.bodega);
    });
  });

  infoDiv.querySelectorAll('.aguila-lote-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      window.seleccionarLote(btn.dataset.loteId, btn.dataset.bodega);
    });
  });

  refillCurrentLoteId = null;
  if (refillMode === 'entry') {
    const currentWh = document.getElementById('refill-warehouse')?.value?.trim();
    const defaultWh = (currentWh && bodegasEstandar.includes(currentWh)) ? currentWh : (bodegasEstandar[0] || 'Botana 1');
    window.seleccionarBodegaDestino(defaultWh);
  } else {
    document.getElementById('refill-warehouse').value = '';
    actualizarVisibilidadManualEntry();
  }
}

window.seleccionarBodegaDestino = function(bodega) {
  const normalized = window.normalizarNombreBodega ? window.normalizarNombreBodega(bodega) : bodega;
  const whInput = document.getElementById('refill-warehouse');
  if (whInput) whInput.value = normalized;

  document.querySelectorAll('.aguila-bodega-btn').forEach(el => {
    const isSelected = (el.dataset.bodega === normalized);
    el.style.borderColor = isSelected ? 'var(--primary)' : 'var(--border)';
    el.style.background = isSelected ? 'rgba(59,130,246,0.1)' : 'var(--card-bg)';
  });

  actualizarVisibilidadManualEntry();
};

window.seleccionarLote = function(id, bodega) {
  refillCurrentLoteId = id;
  document.querySelectorAll('.aguila-lote-btn').forEach(el => {
    el.style.borderColor = el.dataset.loteId === id ? 'var(--primary)' : 'var(--border)';
    el.style.background = el.dataset.loteId === id ? 'rgba(59,130,246,0.05)' : 'transparent';
  });
  const whInput = document.getElementById('refill-warehouse');
  if (whInput && bodega) whInput.value = bodega;
  actualizarVisibilidadManualEntry();
};
window.selectLoteForRefillSafe = window.seleccionarLote;

function actualizarVisibilidadManualEntry() {
  const expiryGroup = document.getElementById('refill-expiry-date-group');
  const warehouseInput = document.getElementById('refill-warehouse');
  const RECEPTION = window.INVENTORY_CORE?.RECEPTION_WAREHOUSE || "📥 Recepción";

  if (refillMode === 'reception') {
    if (expiryGroup) expiryGroup.style.display = 'none';
    if (warehouseInput) {
      warehouseInput.readOnly = true;
      warehouseInput.value = RECEPTION;
    }
  } else if (refillMode === 'entry') {
    if (expiryGroup) expiryGroup.style.display = 'block';
    if (warehouseInput) {
      warehouseInput.readOnly = false;
      warehouseInput.placeholder = "Selecciona o escribe la bodega";
    }
  } else {
    if (expiryGroup) expiryGroup.style.display = 'none';
    if (warehouseInput) {
      warehouseInput.readOnly = true;
      if (!refillCurrentLoteId) warehouseInput.placeholder = "Se llenará automáticamente";
    }
  }
}

// ============================================================
// R2: SINCRONIZACIÓN INMEDIATA EN MEMORIA DE REABASTECIMIENTO
// ============================================================
function sincronizarStockEnMemoriaRefill(params) {
  if (!params) return;
  const {
    targetCode,
    mode,
    movementType,
    cajasConfirmadas,
    bodegasAfectadas,
    warehouse,
    expiryDate,
    product,
    ppc,
    selectedLoteId,
    arrivalLoteId
  } = params;

  if (!window.INVENTORY_STATE) window.INVENTORY_STATE = {};
  if (!Array.isArray(window.INVENTORY_STATE.productos)) {
    window.INVENTORY_STATE.productos = [];
  }

  const cleanCode = String(targetCode || '').trim().replace(/[.#$\[\]/]/g, '_');
  if (!cleanCode) return;

  // Re-entrancy protection: Si window.sincronizarProductoEnMemoria ya actualizó este producto hace menos de 1500ms,
  // evitamos mutar dos veces para prevenir doble conteo.
  const justSynced = window.INVENTORY_STATE.__lastSyncedBarcode === cleanCode &&
    (Date.now() - (window.INVENTORY_STATE.__lastSyncedAt || 0) < 1500);

  if (justSynced) return;

  const prodNombre = product?.nombre || document.getElementById('refill-nombre')?.value.trim() || 'Sin nombre';
  const prodMarca = product?.marca || document.getElementById('refill-marca')?.value || 'Otra';
  const piecesPerCase = Number(ppc || product?.piezasPorCaja || 24);

  if (mode === 'entry' || mode === 'reception') {
    const RECEPTION = window.INVENTORY_CORE?.RECEPTION_WAREHOUSE || "📥 Recepción";
    const targetWh = (mode === 'reception') ? RECEPTION : (warehouse || 'General');
    const normalizedWh = (typeof window.normalizarNombreBodega === 'function')
      ? window.normalizarNombreBodega(targetWh)
      : (typeof normalizarNombreBodega === 'function' ? normalizarNombreBodega(targetWh) : targetWh.trim());
    const caducidad = (expiryDate && expiryDate !== 'sin-fecha') ? String(expiryDate).trim() : '';

    let matchingLot = window.INVENTORY_STATE.productos.find(p => {
      const pCode = String(p.codigoBarras || p.codigo || p.id || '').trim().replace(/[.#$\[\]/]/g, '_');
      if (pCode.toLowerCase() !== cleanCode.toLowerCase()) return false;
      if (arrivalLoteId && (p.id === arrivalLoteId || p.loteId === arrivalLoteId)) return true;
      const pUbi = (typeof window.normalizarNombreBodega === 'function')
        ? window.normalizarNombreBodega(p.ubicacion || p.bodega || '')
        : (typeof normalizarNombreBodega === 'function' ? normalizarNombreBodega(p.ubicacion || p.bodega || '') : (p.ubicacion || p.bodega || '').trim());
      const pCad = (p.fechaCaducidad || '').trim();
      return pUbi.toLowerCase() === normalizedWh.toLowerCase() && pCad === caducidad;
    });

    if (matchingLot) {
      const prevStock = parseFloat(matchingLot.stockTotal !== undefined ? matchingLot.stockTotal : (matchingLot.totalCajas !== undefined ? matchingLot.totalCajas : matchingLot.cajas)) || 0;
      const nextStock = parseFloat((prevStock + cajasConfirmadas).toFixed(2));
      matchingLot.stockTotal = nextStock;
      matchingLot.totalCajas = nextStock;
      matchingLot.cajas = nextStock;
      matchingLot.stock = nextStock;
    } else {
      // Eliminar placeholders de stock 0 si existían para este producto
      window.INVENTORY_STATE.productos = window.INVENTORY_STATE.productos.filter(p => {
        const pCode = String(p.codigoBarras || p.codigo || p.id || '').trim().replace(/[.#$\[\]/]/g, '_');
        if (pCode.toLowerCase() !== cleanCode.toLowerCase()) return true;
        const s = parseFloat(p.stockTotal !== undefined ? p.stockTotal : (p.totalCajas !== undefined ? p.totalCajas : p.cajas)) || 0;
        return s > 0;
      });

      const newLoteId = arrivalLoteId || `lote_${normalizedWh.replace(/[\s\W]+/g, '_')}_${caducidad || 'sin_fecha'}_${Date.now()}`;
      window.INVENTORY_STATE.productos.push({
        id: newLoteId,
        loteId: newLoteId,
        codigoBarras: cleanCode,
        nombre: prodNombre,
        marca: prodMarca,
        piezasPorCaja: piecesPerCase,
        ubicacion: normalizedWh,
        bodega: normalizedWh,
        fechaCaducidad: caducidad,
        stockTotal: cajasConfirmadas,
        totalCajas: cajasConfirmadas,
        cajas: cajasConfirmadas,
        stock: cajasConfirmadas,
        _version: 'v3'
      });
    }

    // Estampar sincronización local
    window.INVENTORY_STATE.__lastSyncedBarcode = cleanCode;
    window.INVENTORY_STATE.__lastSyncedAt = Date.now();
  } else if (mode === 'exit' || mode === 'pieces') {
    if (movementType === 'entrada_directa_anaquel') {
      return;
    }

    const detalles = Array.isArray(bodegasAfectadas) && bodegasAfectadas.length > 0
      ? bodegasAfectadas
      : [{ loteId: selectedLoteId, bodega: warehouse, tomado: cajasConfirmadas }];

    detalles.forEach(d => {
      const taken = parseFloat(d.tomado) || 0;
      if (taken <= 0) return;

      let lotEntry = null;
      if (d.loteId) {
        lotEntry = window.INVENTORY_STATE.productos.find(p => {
          const pCode = String(p.codigoBarras || p.codigo || p.id || '').trim().replace(/[.#$\[\]/]/g, '_');
          return pCode.toLowerCase() === cleanCode.toLowerCase() && (p.id === d.loteId || p.loteId === d.loteId);
        });
      }
      if (!lotEntry && d.bodega) {
        lotEntry = window.INVENTORY_STATE.productos.find(p => {
          const pCode = String(p.codigoBarras || p.codigo || p.id || '').trim().replace(/[.#$\[\]/]/g, '_');
          const pUbi = (p.ubicacion || p.bodega || '').trim().toLowerCase();
          return pCode.toLowerCase() === cleanCode.toLowerCase() && pUbi === d.bodega.trim().toLowerCase();
        });
      }
      if (!lotEntry) {
        lotEntry = window.INVENTORY_STATE.productos.find(p => {
          const pCode = String(p.codigoBarras || p.codigo || p.id || '').trim().replace(/[.#$\[\]/]/g, '_');
          return pCode.toLowerCase() === cleanCode.toLowerCase();
        });
      }

      if (lotEntry) {
        const currentStock = parseFloat(lotEntry.stockTotal !== undefined ? lotEntry.stockTotal : (lotEntry.totalCajas !== undefined ? lotEntry.totalCajas : lotEntry.cajas)) || 0;
        const remaining = Math.max(0, parseFloat((currentStock - taken).toFixed(2)));
        lotEntry.stockTotal = remaining;
        lotEntry.totalCajas = remaining;
        lotEntry.cajas = remaining;
        lotEntry.stock = remaining;
      }
    });

    // Estampar sincronización local
    window.INVENTORY_STATE.__lastSyncedBarcode = cleanCode;
    window.INVENTORY_STATE.__lastSyncedAt = Date.now();
  }
}

window.sincronizarStockEnMemoriaRefill = sincronizarStockEnMemoriaRefill;
window.sincronizarRefillEnMemoria = sincronizarStockEnMemoriaRefill;

// Helper compartido para ejecutar la mutación de stock de una operación
async function applyStockMutationForOperation(operation) {
  const { product, mode, selectedLoteId, warehouse, expiryDate, totalCajas, ppc } = operation;
  const targetCode = product.codigoBarras || product.codigo || product.id || '';
  const prodNombre = product.nombre || document.getElementById('refill-nombre')?.value.trim() || 'Sin nombre';
  const prodMarca = product.marca || document.getElementById('refill-marca')?.value || 'Otra';

  let result;
  let movementType;
  let origenStock = 'bodega';
  let stockBodegaDescontado = true;
  let arrival = null;

  if (mode === 'entry' || mode === 'reception') {
    const RECEPTION = window.INVENTORY_CORE?.RECEPTION_WAREHOUSE || "📥 Recepción";
    const rawWarehouse = mode === 'reception' ? RECEPTION : (warehouse || 'General');
    const targetWarehouse = (typeof window.normalizarNombreBodega === 'function')
      ? window.normalizarNombreBodega(rawWarehouse)
      : rawWarehouse.trim();

    const saveFn = window.guardarProducto || (typeof guardarProducto === "function" ? guardarProducto : null);
    arrival = await saveFn({
      codigoBarras: targetCode,
      nombre: prodNombre,
      marca: prodMarca,
      piezasPorCaja: ppc,
      ubicacion: targetWarehouse,
      fechaCaducidad: expiryDate || '',
      cajas: totalCajas
    });
    result = { detalle: [{ loteId: arrival.loteId, bodega: targetWarehouse, tomado: totalCajas }] };
    movementType = mode === 'reception' ? 'recepcion' : 'entrada';
    origenStock = mode === 'reception' ? 'recepcion_tarima' : 'entrada_bodega';
    stockBodegaDescontado = false;
  } else if ((parseFloat(product.stockTotal) || 0) <= 0) {
    result = { detalle: [{ bodega: 'Entrada directa a anaquel', tomado: totalCajas }] };
    movementType = 'entrada_directa_anaquel';
    origenStock = 'entrada_directa_anaquel';
    stockBodegaDescontado = false;
  } else if (selectedLoteId) {
    const modFn = window.modificarStock || (typeof modificarStock === "function" ? modificarStock : null);
    await modFn(targetCode, totalCajas, 'restar', selectedLoteId);
    result = { detalle: [{ loteId: selectedLoteId, bodega: warehouse, tomado: totalCajas }] };
    movementType = 'salida';
  } else {
    const multiFn = window.modificarStockMultiLote || (typeof modificarStockMultiLote === "function" ? modificarStockMultiLote : null);
    result = await multiFn(targetCode, totalCajas);
    movementType = 'salida';
  }

  const cajasConfirmadas = parseFloat(result.totalMovido ?? totalCajas) || 0;
  const bodegasAfectadas = (Array.isArray(result.detalle) ? result.detalle : []).map((d) => ({
    loteId: d?.loteId != null ? String(d.loteId) : '',
    bodega: (d?.bodega ?? '').trim() || 'General',
    tomado: Number(d?.tomado) || 0
  }));

  return {
    targetCode,
    prodNombre,
    prodMarca,
    result,
    arrival,
    movementType,
    origenStock,
    stockBodegaDescontado,
    cajasConfirmadas,
    bodegasAfectadas
  };
}

// 3. PROCESAMIENTO Y ACTUALIZACIÓN DE ANALÍTICA
async function executeRefillOperation(operation) {
  const {
    operationId,
    product,
    mode,
    selectedLoteId,
    warehouse,
    expiryDate,
    totalCajas,
    ppc
  } = operation;

  const det = (typeof window.getCachedDeterminante === 'function')
    ? await window.getCachedDeterminante()
    : (typeof getCachedDeterminante === 'function' ? await getCachedDeterminante() : null);
  if (!det) throw new Error('Sin determinante');

  const usuario = firebase.auth().currentUser?.email || 'sistema';
  const fecha = firebase.database.ServerValue.TIMESTAMP;
  const effectiveNow = getEffectiveNowRefill();
  const todayStr = getTodayDateStrSafe(effectiveNow);
  const opCreatedAt = effectiveNow.getTime();
  const targetCode = product.codigoBarras || product.codigo || product.id || '';
  const prodNombre = document.getElementById('refill-nombre')?.value.trim() || product.nombre || 'Sin nombre';
  const prodMarca = document.getElementById('refill-marca')?.value || product.marca || 'Otra';

  const serializableOperation = {
    operationId,
    mode,
    selectedLoteId: selectedLoteId || null,
    warehouse: warehouse || 'General',
    expiryDate: expiryDate || '',
    totalCajas,
    ppc,
    product: {
      codigoBarras: targetCode,
      nombre: prodNombre,
      marca: prodMarca,
      piezasPorCaja: ppc,
      stockTotal: parseFloat(product.stockTotal) || 0
    }
  };

  savePendingRefillEntry(det, todayStr, {
    operationId,
    stage: 'reserving',
    createdAt: opCreatedAt,
    usuario,
    operation: serializableOperation
  });

  const reserved = await reserveRefillOperation(det, operationId, {
    productoNombre: prodNombre,
    productoCodigo: targetCode,
    marca: prodMarca,
    piezasPorCaja: ppc,
    cajasSolicitadas: totalCajas,
    piezasSolicitadas: Math.round(totalCajas * ppc),
    fecha,
    usuario
  });

  if (!reserved) {
    removePendingRefillEntry(det, todayStr, operationId);
    if (typeof showToast === 'function') showToast('⚠️ Esta operación ya fue procesada', 'warning');
    return { duplicate: true, operationId };
  }

  savePendingRefillEntry(det, todayStr, {
    operationId,
    stage: 'reserved_before_stock',
    createdAt: opCreatedAt,
    usuario,
    operation: serializableOperation
  });

  let stockMutationAttempted = false;
  let stockMutationConfirmed = false;

  try {
    savePendingRefillEntry(det, todayStr, {
      operationId,
      stage: 'stock_in_flight',
      createdAt: opCreatedAt,
      usuario,
      operation: serializableOperation
    });
    stockMutationAttempted = true;

    const mutation = await applyStockMutationForOperation(serializableOperation);
    stockMutationConfirmed = true;

    const confirmedPayload = {
      tipo: mutation.movementType,
      productoNombre: mutation.prodNombre,
      productoCodigo: mutation.targetCode,
      marca: mutation.prodMarca,
      piezasPorCaja: ppc,
      cajasMovidas: mutation.cajasConfirmadas,
      piezasMovidas: Math.round(mutation.cajasConfirmadas * ppc),
      bodegasafectadas: mutation.bodegasAfectadas,
      origenStock: mutation.origenStock,
      stockBodegaDescontado: mutation.stockBodegaDescontado,
      fecha,
      usuario
    };

    // Persistir resultado ANTES de confirmar en RTDB para que un timeout de 20s
    // pueda reintentar solo la confirmación sin volver a descontar stock.
    savePendingRefillEntry(det, todayStr, {
      operationId,
      stage: 'stock_confirmed_pending_mov',
      createdAt: opCreatedAt,
      usuario,
      operation: serializableOperation,
      confirmedPayload: {
        ...confirmedPayload,
        fecha: opCreatedAt
      }
    });

    await confirmRefillOperation(det, operationId, confirmedPayload);
    removePendingRefillEntry(det, todayStr, operationId);

    const confirmedMov = {
      ...confirmedPayload,
      codigoBarra: mutation.targetCode,
      fecha: Date.now(),
      timestamp: Date.now(),
      operationId,
      estadoOperacion: 'confirmed'
    };

    syncConfirmedMovementToMemoryAndUI(confirmedMov, {
      targetCode: mutation.targetCode,
      mode,
      movementType: mutation.movementType,
      cajasConfirmadas: mutation.cajasConfirmadas,
      bodegasAfectadas: mutation.bodegasAfectadas,
      warehouse,
      expiryDate,
      product: serializableOperation.product,
      ppc,
      selectedLoteId,
      arrivalLoteId: (mutation.result?.detalle?.[0]?.loteId || mutation.arrival?.loteId)
    });

    // Si ya hubo timeout, la pantalla siguió adelante: no borrar lo que el promotor captura ahora
    if (refillActiveOperationId !== operationId) {
      if (typeof showToast === 'function') showToast('✅ Operación pendiente completada. Revisa Movimientos.', 'success');
      return { success: true, operationId, cajasConfirmadas: mutation.cajasConfirmadas, movementType: mutation.movementType, late: true };
    }

    if (typeof showToast === 'function') showToast('✅ Éxito: Inventario actualizado', 'success');
    limpiarFormularioRefillSafe();

    if (refillMode === 'reception') {
      const searchEl = document.getElementById('refill-name-search');
      if (typeof searchEl?.focus === 'function') searchEl.focus();
    } else {
      const barEl = document.getElementById('refill-barcode');
      if (typeof barEl?.focus === 'function') barEl.focus();
    }

    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate([50, 30, 50]);

    return { success: true, operationId, cajasConfirmadas: mutation.cajasConfirmadas, movementType: mutation.movementType };
  } catch (error) {
    const errMsg = String(error?.message || error || '');
    const isInsufficientStock = errMsg.includes('STOCK_INSUFICIENTE') || errMsg.includes('Stock total insuficiente');

    if (stockMutationConfirmed) {
      if (!isTransientNetworkError(error)) {
        await markRefillReconciliationRequired(det, operationId, error);
        removePendingRefillEntry(det, todayStr, operationId);
      }
      // Si es error transitorio de red, se conserva stage='stock_confirmed_pending_mov'
      // en la cola local para reintento seguro al recuperar conexión.
    } else if (stockMutationAttempted && !isInsufficientStock) {
      if (!isTransientNetworkError(error)) {
        await markRefillReconciliationRequired(det, operationId, error);
        removePendingRefillEntry(det, todayStr, operationId);
      }
      // Si es error transitorio en stock_in_flight, el reintento lo marcará 'Por verificar'
      // sin volver a descontar stock a ciegas.
    } else {
      try {
        await cancelPendingRefillOperation(det, operationId);
        removePendingRefillEntry(det, todayStr, operationId);
      } catch (cancelError) {
        if (!isTransientNetworkError(cancelError)) {
          await markRefillReconciliationRequired(det, operationId, cancelError);
          removePendingRefillEntry(det, todayStr, operationId);
        }
      }
    }
    throw error;
  }
}

// ============================================================
// 3.1 REINTENTO AUTOMÁTICO Y MANUAL DE PENDIENTES DEL DÍA
// Seguridad anti doble descuento por operationId:
//   1) Consulta RTDB antes de actuar: si ya está confirmed, nunca toca stock.
//   2) Si stage === 'stock_confirmed_pending_mov': solo confirma en RTDB (0 descuentos).
//   3) Si stage === 'reserved_before_stock' / 'reserving': ejecuta stock 1 vez y confirma.
//   4) Si el estado de stock es incierto ('stock_in_flight' o sin registro local):
//      NO descuenta ni confirma a ciegas; marca 'Por verificar' (requiereReconciliacion).
// ============================================================
async function retrySinglePendingOperation(det, todayStr, opId, localEntry, candidateMov) {
  if (!opId || retryingOperationIds.has(opId)) {
    return { status: 'skipped' };
  }
  retryingOperationIds.add(opId);

  try {
    const opRef = getRefillMovementRef(det, opId);
    const snap = await opRef.once('value');
    const remote = snap && typeof snap.val === 'function' ? snap.val() : null;

    // 1. Verificar fecha: solo movimientos DEL DÍA
    const dateReference = remote || candidateMov || localEntry;
    const movDate = getMovementDateStrSafe(dateReference);
    if (movDate && movDate !== todayStr) {
      return { status: 'skipped_not_today' };
    }

    // 2. Idempotencia: si ya está confirmado en Firebase, NO volver a tocar stock
    if (isRemoteAlreadyConfirmed(remote)) {
      removePendingRefillEntry(det, todayStr, opId);
      syncConfirmedMovementToMemoryAndUI({
        ...remote,
        operationId: opId,
        estadoOperacion: 'confirmed'
      }, null);
      return { status: 'already_confirmed' };
    }

    // 3. Si ya fue cancelado o marcado para revisión manual en Firebase, limpiar cola local
    if (isRemoteFinalizedNotConfirmed(remote)) {
      removePendingRefillEntry(det, todayStr, opId);
      return { status: 'skipped_finalized' };
    }

    // 4. Caso A: Stock YA confirmado localmente; solo faltaba confirmar el nodo de movimiento
    if (localEntry && localEntry.stage === 'stock_confirmed_pending_mov' && localEntry.confirmedPayload) {
      const payload = {
        ...localEntry.confirmedPayload,
        fecha: firebase.database.ServerValue.TIMESTAMP
      };
      if (!remote) {
        const reserved = await reserveRefillOperation(det, opId, {
          productoNombre: payload.productoNombre,
          productoCodigo: payload.productoCodigo,
          marca: payload.marca,
          piezasPorCaja: payload.piezasPorCaja,
          cajasSolicitadas: payload.cajasMovidas,
          piezasSolicitadas: payload.piezasMovidas,
          fecha: firebase.database.ServerValue.TIMESTAMP,
          usuario: payload.usuario
        });
        if (!reserved) {
          const checkSnap = await opRef.once('value');
          const checkVal = checkSnap && typeof checkSnap.val === 'function' ? checkSnap.val() : null;
          if (isRemoteAlreadyConfirmed(checkVal)) {
            removePendingRefillEntry(det, todayStr, opId);
            syncConfirmedMovementToMemoryAndUI({ ...checkVal, operationId: opId, estadoOperacion: 'confirmed' }, null);
            return { status: 'already_confirmed' };
          }
        }
      }

      await confirmRefillOperation(det, opId, payload);
      removePendingRefillEntry(det, todayStr, opId);

      const confirmedMov = {
        ...payload,
        codigoBarra: payload.productoCodigo || '',
        fecha: localEntry.createdAt || getEffectiveNowRefill().getTime(),
        timestamp: localEntry.createdAt || getEffectiveNowRefill().getTime(),
        operationId: opId,
        estadoOperacion: 'confirmed'
      };
      syncConfirmedMovementToMemoryAndUI(confirmedMov, null);
      return { status: 'confirmed' };
    }

    // 5. Caso B: Falló ANTES de iniciar mutación de stock -> seguro descontar 1 vez y confirmar
    if (localEntry
      && (localEntry.stage === 'reserved_before_stock' || localEntry.stage === 'reserving')
      && localEntry.operation
      && localEntry.operation.product) {
      const op = localEntry.operation;
      const usuario = localEntry.usuario || firebase.auth?.()?.currentUser?.email || 'sistema';

      if (!remote) {
        const reserved = await reserveRefillOperation(det, opId, {
          productoNombre: op.product.nombre || '',
          productoCodigo: op.product.codigoBarras || '',
          marca: op.product.marca || 'Otra',
          piezasPorCaja: op.ppc || 1,
          cajasSolicitadas: op.totalCajas || 0,
          piezasSolicitadas: Math.round((op.totalCajas || 0) * (op.ppc || 1)),
          fecha: firebase.database.ServerValue.TIMESTAMP,
          usuario
        });
        if (!reserved) {
          const checkSnap = await opRef.once('value');
          const checkVal = checkSnap && typeof checkSnap.val === 'function' ? checkSnap.val() : null;
          if (isRemoteAlreadyConfirmed(checkVal)) {
            removePendingRefillEntry(det, todayStr, opId);
            syncConfirmedMovementToMemoryAndUI({ ...checkVal, operationId: opId, estadoOperacion: 'confirmed' }, null);
            return { status: 'already_confirmed' };
          }
          if (isRemoteFinalizedNotConfirmed(checkVal)) {
            removePendingRefillEntry(det, todayStr, opId);
            return { status: 'skipped_finalized' };
          }
        }
      }

      // Marcar stock_in_flight ANTES de mutar stock para impedir doble descuento si cae la red en medio
      savePendingRefillEntry(det, todayStr, {
        ...localEntry,
        stage: 'stock_in_flight'
      });

      const mutation = await applyStockMutationForOperation(op);

      const confirmedPayload = {
        tipo: mutation.movementType,
        productoNombre: mutation.prodNombre,
        productoCodigo: mutation.targetCode,
        marca: mutation.prodMarca,
        piezasPorCaja: op.ppc,
        cajasMovidas: mutation.cajasConfirmadas,
        piezasMovidas: Math.round(mutation.cajasConfirmadas * op.ppc),
        bodegasafectadas: mutation.bodegasAfectadas,
        origenStock: mutation.origenStock,
        stockBodegaDescontado: mutation.stockBodegaDescontado,
        fecha: firebase.database.ServerValue.TIMESTAMP,
        usuario
      };

      savePendingRefillEntry(det, todayStr, {
        ...localEntry,
        stage: 'stock_confirmed_pending_mov',
        confirmedPayload: {
          ...confirmedPayload,
          fecha: localEntry.createdAt || getEffectiveNowRefill().getTime()
        }
      });

      await confirmRefillOperation(det, opId, confirmedPayload);
      removePendingRefillEntry(det, todayStr, opId);

      const confirmedMov = {
        ...confirmedPayload,
        codigoBarra: mutation.targetCode,
        fecha: localEntry.createdAt || getEffectiveNowRefill().getTime(),
        timestamp: localEntry.createdAt || getEffectiveNowRefill().getTime(),
        operationId: opId,
        estadoOperacion: 'confirmed'
      };

      syncConfirmedMovementToMemoryAndUI(confirmedMov, {
        targetCode: mutation.targetCode,
        mode: op.mode,
        movementType: mutation.movementType,
        cajasConfirmadas: mutation.cajasConfirmadas,
        bodegasAfectadas: mutation.bodegasAfectadas,
        warehouse: op.warehouse,
        expiryDate: op.expiryDate,
        product: op.product,
        ppc: op.ppc,
        selectedLoteId: op.selectedLoteId,
        arrivalLoteId: (mutation.result?.detalle?.[0]?.loteId || mutation.arrival?.loteId)
      });

      return { status: 'confirmed' };
    }

    // 6. Caso C: Estado de stock incierto ('stock_in_flight' o sin registro local seguro)
    // NO descontar ni confirmar a ciegas; marcar 'Por verificar' para revisión manual.
    if (remote) {
      await markRefillReconciliationRequired(
        det,
        opId,
        new Error('Estado de stock incierto tras interrupción de red; requiere verificación manual')
      );
    }
    removePendingRefillEntry(det, todayStr, opId);
    return { status: 'needs_reconciliation' };
  } catch (error) {
    if (isTransientNetworkError(error)) {
      return { status: 'failed_transient', error };
    }
    const errMsg = String(error?.message || error || '');
    const isInsufficientStock = errMsg.includes('STOCK_INSUFICIENTE') || errMsg.includes('Stock total insuficiente');
    try {
      if (isInsufficientStock
        && localEntry
        && (localEntry.stage === 'reserved_before_stock' || localEntry.stage === 'reserving')) {
        await cancelPendingRefillOperation(det, opId);
      } else {
        await markRefillReconciliationRequired(det, opId, error);
      }
      removePendingRefillEntry(det, todayStr, opId);
    } catch (_) {}
    return { status: 'needs_reconciliation', error };
  } finally {
    retryingOperationIds.delete(opId);
  }
}

async function retryPendingRefillOperations(options = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (!options?.auto && typeof showToast === 'function') {
      showToast('📴 Sin conexión: conéctate a internet para reintentar pendientes', 'warning');
    }
    return {
      skipped: true,
      reason: 'offline',
      total: 0,
      confirmed: 0,
      alreadyConfirmed: 0,
      needsReconciliation: 0,
      failed: 0
    };
  }

  if (retryPendingInFlight) {
    return retryPendingInFlight;
  }

  let finishedSync = false;
  const runPromise = (async () => {
    try {
      const det = getActiveDetSync()
        || (typeof window.getCachedDeterminante === 'function' ? await window.getCachedDeterminante() : '');
      if (!det || typeof firebase === 'undefined' || typeof firebase.database !== 'function') {
        return {
          total: 0,
          confirmed: 0,
          alreadyConfirmed: 0,
          needsReconciliation: 0,
          failed: 0
        };
      }

      const effectiveNow = getEffectiveNowRefill();
      const todayStr = (options && options.todayStr) || getTodayDateStrSafe(effectiveNow);
      pruneOldPendingQueues(todayStr);

      const localQueue = readPendingRefillQueue(det, todayStr);
      const candidates = new Map();

      // 1) Entradas de la cola local de HOY
      Object.values(localQueue).forEach((entry) => {
        if (!entry || !entry.operationId) return;
        if (entry.todayStr && entry.todayStr !== todayStr) return;
        candidates.set(entry.operationId, { localEntry: entry, candidateMov: null });
      });

      // 2) Movimientos pendientes de HOY ya conocidos en memoria
      const memMovs = Array.isArray(window.REFILLS_TODAY_STATE?.movimientos)
        ? window.REFILLS_TODAY_STATE.movimientos
        : [];
      memMovs.forEach((mov) => {
        if (!mov || typeof mov !== 'object') return;
        const opId = String(mov.operationId || '').trim();
        if (!opId) return;
        if (isRemoteAlreadyConfirmed(mov) || isRemoteFinalizedNotConfirmed(mov)) return;
        const tipo = String(mov.tipo || '').trim();
        const estado = String(mov.estadoOperacion || '').trim();
        if (tipo !== 'operacion_pendiente' && estado !== 'pending') return;
        if (getMovementDateStrSafe(mov) !== todayStr) return;
        const existing = candidates.get(opId) || { localEntry: localQueue[opId] || null, candidateMov: null };
        existing.candidateMov = mov;
        candidates.set(opId, existing);
      });

      // 3) Movimientos pendientes de HOY en Firebase RTDB (ventana segura de 72h sobre índice 'fecha')
      try {
        const dayStart = new Date(
          effectiveNow.getFullYear(),
          effectiveNow.getMonth(),
          effectiveNow.getDate()
        ).getTime();
        const windowStartMs = dayStart - 24 * 60 * 60 * 1000;
        const windowEndMs = dayStart + 48 * 60 * 60 * 1000 - 1;
        const baseRef = firebase.database().ref(`movimientos/${det}`);
        const movsQuery = typeof baseRef.orderByChild === 'function'
          ? baseRef.orderByChild('fecha').startAt(windowStartMs).endAt(windowEndMs)
          : baseRef;
        const snap = typeof movsQuery.once === 'function' ? await movsQuery.once('value') : null;
        const remoteVal = snap && typeof snap.val === 'function' ? snap.val() : null;

        if (remoteVal && typeof remoteVal === 'object') {
          Object.entries(remoteVal).forEach(([key, mov]) => {
            if (!mov || typeof mov !== 'object') return;
            const opId = String(mov.operationId || key || '').trim();
            if (!opId) return;
            if (isRemoteAlreadyConfirmed(mov) || isRemoteFinalizedNotConfirmed(mov)) return;
            const tipo = String(mov.tipo || '').trim();
            const estado = String(mov.estadoOperacion || '').trim();
            if (tipo !== 'operacion_pendiente' && estado !== 'pending') return;
            if (getMovementDateStrSafe(mov) !== todayStr) return;

            const existing = candidates.get(opId) || { localEntry: localQueue[opId] || null, candidateMov: null };
            existing.candidateMov = { operationId: opId, ...mov };
            candidates.set(opId, existing);
          });
        }
      } catch (readErr) {
        if (!isTransientNetworkError(readErr)) {
          console.warn('⚠️ [refill-retry] No se pudo leer pendientes remotos:', readErr?.message || readErr);
        }
      }

      const summary = {
        total: candidates.size,
        confirmed: 0,
        alreadyConfirmed: 0,
        needsReconciliation: 0,
        failed: 0,
        skipped: 0
      };

      for (const [opId, entry] of candidates.entries()) {
        const outcome = await retrySinglePendingOperation(
          det,
          todayStr,
          opId,
          entry.localEntry,
          entry.candidateMov
        );
        if (outcome.status === 'confirmed') summary.confirmed += 1;
        else if (outcome.status === 'already_confirmed') summary.alreadyConfirmed += 1;
        else if (outcome.status === 'needs_reconciliation') summary.needsReconciliation += 1;
        else if (outcome.status === 'failed_transient') summary.failed += 1;
        else summary.skipped += 1;
      }

      if (summary.confirmed > 0 || summary.alreadyConfirmed > 0 || summary.needsReconciliation > 0) {
        if (typeof window.refreshRefillsTodaySummary === 'function') {
          window.refreshRefillsTodaySummary({ force: true });
        }
        if (typeof window.refreshAnalyticsRefillDropdown === 'function') {
          window.refreshAnalyticsRefillDropdown();
        }
      }

      if (!options?.auto && typeof showToast === 'function') {
        const totalOk = summary.confirmed + summary.alreadyConfirmed;
        if (summary.total === 0) {
          showToast('✅ No hay pendientes de hoy por reintentar', 'info');
        } else if (totalOk > 0 && summary.needsReconciliation === 0 && summary.failed === 0) {
          showToast(`✅ ${totalOk} relleno(s) pendiente(s) confirmado(s)`, 'success');
        } else if (summary.needsReconciliation > 0) {
          showToast(
            `⚠️ ${totalOk} confirmado(s) · ${summary.needsReconciliation} marcado(s) «Por verificar»`,
            'warning'
          );
        } else if (summary.failed > 0) {
          showToast(`⚠️ ${summary.failed} pendiente(s) siguen sin conexión estable`, 'warning');
        }
      }

      return summary;
    } finally {
      finishedSync = true;
      retryPendingInFlight = null;
    }
  })();

  if (!finishedSync) {
    retryPendingInFlight = runPromise;
  }
  return runPromise;
}

window.retryPendingRefillOperations = retryPendingRefillOperations;
window.retryPendingRefillsToday = retryPendingRefillOperations;
window.retryPendingRefills = retryPendingRefillOperations;
window.reintentarRellenosPendientes = retryPendingRefillOperations;
window.reintentarPendientesHoy = retryPendingRefillOperations;

// CORRECCIÓN PRINCIPAL: ENVOLTURA CON TIMEOUT Y GESTIÓN DEL BOTÓN SUBMIT
window.handleRefillSubmitSafe = function(event) {
  if (event) event.preventDefault();
  if (refillSubmitPromise) return refillSubmitPromise;

  const submitBtn = document.querySelector('#refill-form button[type="submit"]');
  if (submitBtn) submitBtn.disabled = true; // Bloquea el botón al instante

  const activePromise = window.withTimeout((async () => {
    if (!refillCurrentProduct) {
      const nameSearchVal = document.getElementById('refill-name-search')?.value?.trim() || '';
      const nameInputVal = document.getElementById('refill-nombre')?.value?.trim() || '';
      const barcodeVal = document.getElementById('refill-barcode')?.value?.trim() || '';
      const query = nameSearchVal || nameInputVal;

      if (query) {
        const results = typeof window.buscarCatalogoPorNombre === 'function'
          ? await window.buscarCatalogoPorNombre(query)
          : [];

        if (results && results.length > 0) {
          const cleanQuery = query.toLowerCase();
          const best = results.find(r => r.nombre.toLowerCase().includes(cleanQuery)) || results[0];
          const barcodeInput = document.getElementById('refill-barcode');
          if (barcodeInput) barcodeInput.value = best.codigo;
          await window.searchProductForRefillSafe(best.codigo);
        } else {
          const autoBarcode = barcodeVal || ('AUTO-' + Date.now());
          const barcodeInput = document.getElementById('refill-barcode');
          if (barcodeInput) barcodeInput.value = autoBarcode;
          const currentMarca = document.getElementById('refill-marca')?.value?.trim() || 'Gamesa';
          const ppcVal = parseInt(document.getElementById('refill-piezas')?.value) || 24;

          refillCurrentProduct = {
            codigoBarras: autoBarcode,
            nombre: query,
            marca: currentMarca,
            piezasPorCaja: ppcVal,
            stockTotal: 0,
            lotes: [],
            _isNew: true,
            _catalogExists: false
          };
        }
      } else if (barcodeVal) {
        await window.searchProductForRefillSafe(barcodeVal);
      }
    }

    if (!refillCurrentProduct) {
      const msg = (refillMode === 'reception')
        ? '⚠️ Escribe el nombre del producto para recibirlo'
        : '⚠️ Escribe o escanea el producto primero';
      showToast(msg, 'warning');
      return { success: false, reason: 'NO_PRODUCT' };
    }

    let boxes;
    let ppc;
    try {
      const rawBoxes = document.getElementById('refill-boxes')?.value;
      boxes = parseFloat(rawBoxes) || 0;
      if (boxes < 0) throw new Error('Cajas no puede ser negativo');

      const ppcVal = refillCurrentProduct.piezasPorCaja || document.getElementById('refill-piezas')?.value;
      ppc = window.parseRequiredInteger(ppcVal, 'Piezas por caja', 1);
    } catch (error) {
      showToast('⚠️ ' + error.message, 'warning');
      return { success: false, reason: 'INVALID_QUANTITY', error };
    }

    const pieces = parseInt(document.getElementById('refill-pieces').value, 10) || 0;
    // AG-04: no aceptar piezas negativas ni cantidades iguales/mayores a una caja
    if (pieces < 0) {
      showToast('⚠️ Piezas no puede ser negativo', 'warning');
      return { success: false, reason: 'INVALID_QUANTITY' };
    }
    if (pieces >= ppc) {
      showToast('⚠️ Piezas debe ser menor que ' + ppc + ' (piezas por caja). Usa Cajas.', 'warning');
      return { success: false, reason: 'INVALID_QUANTITY' };
    }
    const totalCajas = parseFloat((boxes + (pieces / ppc)).toFixed(2));

    if (totalCajas <= 0) {
      showToast('⚠ Cantidad inválida', 'warning');
      return { success: false, reason: 'INVALID_QUANTITY' };
    }

    const operationId = refillActiveOperationId || createRefillOperationId();
    refillActiveOperationId = operationId;
    const product = refillCurrentProduct;
    const operation = {
      operationId,
      product,
      mode: refillMode,
      selectedLoteId: refillCurrentLoteId,
      warehouse: document.getElementById('refill-warehouse').value || 'General',
      expiryDate: document.getElementById('refill-expiry-date')?.value || '',
      totalCajas,
      ppc
    };

    // ENVUELTO EN TIMEOUT DE 20 SEGUNDOS
    return await window.withTimeout(executeRefillOperation(operation), 20000, "RefillExecute");
  })(), 45000, 'RefillSubmit')
    .catch((error) => {
      if (error && error.message && error.message.includes("TIMEOUT")) {
        alert("Sin conexión estable. La red falló. Revisa 'Movimientos' antes de volver a escanear.");
      } else {
        showToast('❌ ' + (error.message || error), 'error');
      }
      return { success: false, error };
    })
    .finally(() => {
      // SIEMPRE SE LIBERA LA PROMESA Y EL BOTÓN, AÚN SI FALLA LA RED
      if (refillSubmitPromise === activePromise) {
        refillSubmitPromise = null;
        refillActiveOperationId = null;
      }
      if (submitBtn) submitBtn.disabled = false;
    });

  refillSubmitPromise = activePromise;
  return activePromise;
};

function limpiarFormularioRefillSafe() {
  document.getElementById('refill-form')?.reset();
  const info = document.getElementById('refill-product-info');
  if (info) info.style.display = 'none';
  const suggestions = document.getElementById('refill-name-suggestions');
  if (suggestions) suggestions.style.display = 'none';
  const nameSearch = document.getElementById('refill-name-search');
  if (nameSearch) nameSearch.value = '';
  refillCurrentProduct = null;
  refillCurrentLoteId = null;
}
window.limpiarFormularioRefillSafe = limpiarFormularioRefillSafe;

// 4. EVENTOS
function initRefillSafeBindings() {
  if (window.__aguilaRefillSafeBindingsReady) return;
  window.__aguilaRefillSafeBindingsReady = true;

  document.getElementById('refill-form')?.addEventListener('submit', window.handleRefillSubmitSafe);
  document.getElementById('refill-barcode')?.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); window.searchProductForRefillSafe(e.target.value); }
  });
  document.getElementById('btn-refill-mode-exit')?.addEventListener('click', () => window.setRefillModeSafe('exit'));
  document.getElementById('btn-refill-mode-pieces')?.addEventListener('click', () => window.setRefillModeSafe('pieces'));
  document.getElementById('btn-refill-mode-entry')?.addEventListener('click', () => window.setRefillModeSafe('entry'));
  document.getElementById('btn-refill-mode-reception')?.addEventListener('click', () => window.setRefillModeSafe('reception'));

  document.getElementById('refill-marca')?.addEventListener('change', (e) => {
    const newMarca = e.target.value?.trim();
    if (!newMarca) return;
    if (refillCurrentProduct) {
      refillCurrentProduct.marca = newMarca;
    }
    renderLoteSelector(refillCurrentProduct?.lotes || []);
  });

  // Limpiar selección de producto si el usuario escribe nuevamente en los campos
  const clearSelectionFn = () => {
    if (refillCurrentProduct) {
      refillCurrentProduct = null;
      refillCurrentLoteId = null;
      const info = document.getElementById('refill-product-info');
      if (info) info.style.display = 'none';
    }
  };
  document.getElementById('refill-name-search')?.addEventListener('input', clearSelectionFn);
  document.getElementById('refill-barcode')?.addEventListener('input', clearSelectionFn);

  initRefillAutocomplete();
  if (typeof window.refreshRefillsTodaySummary === 'function') {
    window.refreshRefillsTodaySummary();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initRefillSafeBindings);
} else {
  initRefillSafeBindings();
}