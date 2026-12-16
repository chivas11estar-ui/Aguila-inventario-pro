// ============================================================
// Águila Inventario Pro - audit.js (V3 - Por Bodega)
// Auditoría opera sobre lotes específicos por bodega
// Copyright © 2026 José A. G. Betancourt
// ============================================================

'use strict';

// --- STATE ---
let currentAuditWarehouse = null;
let currentAuditProduct   = null;
let currentAuditLoteId    = null;
let isQuickAuditMode      = false;
let quickAuditItems       = [];
let availableAuditWarehouses = [];
let auditSessionDifferences = {}; // Llave: codigoBarras -> { nombre, marca, contado, sistema, diferencia, origenes }

const AUDIT_WAREHOUSE_STORAGE_KEY = 'aguila_audit_warehouse';
let quickAuditGuardsAttached = false;
let quickAuditSessionId      = 0;
let auditTabClickHandler     = null;
const quickAuditInFlightBarcodes = new Set();
let isRegisteringAuditCount  = false;
let isSavingQuickAudit       = false;

Object.defineProperty(window, 'currentAuditWarehouse', {
  get: () => currentAuditWarehouse,
  set: (value) => { currentAuditWarehouse = value; },
  configurable: true
});

Object.defineProperty(window, 'currentAuditProduct', {
  get: () => currentAuditProduct,
  set: (value) => { currentAuditProduct = value; },
  configurable: true
});

Object.defineProperty(window, 'isQuickAuditActive', {
  get: () => isQuickAuditMode,
  set: (value) => { isQuickAuditMode = Boolean(value); },
  configurable: true
});

// ============================================================
// FUENTE DE VERDAD DEL ESCAPE HTML (evita XSS en datos del usuario)
// ============================================================
function escapeAuditHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Fase 0/1: stock del producto en otras bodegas y decisión de un toque.
function resumenOtrasBodegasAudit(producto, bodegaActual) {
  const actualKey = String(bodegaActual || '').toLowerCase();
  const porBodega = {};
  (Array.isArray(producto?.lotes) ? producto.lotes : []).forEach((l) => {
    if (!l || typeof l !== 'object') return;
    const bodega = getNormalizedLoteWarehouse(l);
    const stock = parseFloat(l.stock) || 0;
    if (!bodega || bodega.toLowerCase() === actualKey || stock <= 0) return;
    if (!porBodega[bodega]) porBodega[bodega] = { stock: 0, fechas: new Set(), pendiente: false };
    porBodega[bodega].stock = Math.round((porBodega[bodega].stock + stock) * 100) / 100;
    porBodega[bodega].fechas.add(String(l.fechaCaducidad || '').trim());
    if (l.pendienteVerificar) porBodega[bodega].pendiente = true;
  });
  return Object.entries(porBodega).map(([bodega, v]) => ({ bodega, stock: v.stock, fechas: [...v.fechas], pendiente: v.pendiente }));
}

function htmlOtrasBodegasAudit(producto, bodegaActual) {
  const otras = resumenOtrasBodegasAudit(producto, bodegaActual);
  if (otras.length === 0) return '';
  const total = otras.reduce((a, o) => a + o.stock, 0);
  const detalle = otras.map(o => `${escapeAuditHtml(o.bodega)}: ${escapeAuditHtml(o.stock)}`).join(', ');
  return `<div class="audit-warehouse-other-notice" style="margin-top:6px;font-size:12px;color:#0369a1;background:#e0f2fe;padding:6px 8px;border-radius:6px;">
    📍 También registrado en otras bodegas (${escapeAuditHtml(total)} cjs total): ${detalle}.
  </div>`;
}

// Pregunta UNA vez, solo con excedente y bodega origen candidata (sin Recepción:
// esa se sigue consumiendo como hasta hoy). Devuelve {decision, origen} o null si cancela.
function pedirDecisionExcedenteAudit({ nombre, excedente, candidatas, fechaConteo = '' }) {
  return new Promise((resolve) => {
    const info = document.getElementById('audit-stock-info');
    if (!info) { resolve({ decision: 'pendiente', origen: null }); return; }
    const previo = info.innerHTML;
    info.style.display = 'block';
    info.innerHTML = `
      <div style="padding:12px;background:#fff7ed;border-left:4px solid #f97316;border-radius:8px;">
        <strong style="color:#9a3412;">Contaste ${escapeAuditHtml(excedente)} cjs de más de ${escapeAuditHtml(nombre || 'este producto')}.</strong>
        <div style="font-size:13px;color:#9a3412;margin:6px 0;">¿De dónde salieron?</div>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${candidatas.map(c => { const mismatch = fechaConteo && Array.isArray(c.fechas) && c.fechas.length > 0 && !c.fechas.includes(fechaConteo); return `<button type="button" class="audit-decision-btn" data-decision="traslado" data-origen="${escapeAuditHtml(c.bodega)}" style="padding:10px;border-radius:8px;border:2px solid #fdba74;background:#ffedd5;cursor:pointer;text-align:left;">🔄 Vino de ${escapeAuditHtml(c.bodega)} (${escapeAuditHtml(c.stock)} cjs ahí)${mismatch ? '<br><small>⚠️ Otra caducidad ahí: no se descontará de esa bodega</small>' : ''}</button>`; }).join('')}
          <button type="button" class="audit-decision-btn" data-decision="adicional" style="padding:10px;border-radius:8px;border:2px solid #bae6fd;background:#f0f9ff;cursor:pointer;text-align:left;">➕ Es adicional (mercancía nueva)</button>
          <button type="button" class="audit-decision-btn" data-decision="pendiente" style="padding:10px;border-radius:8px;border:2px solid #e5e7eb;background:#f9fafb;cursor:pointer;text-align:left;">⏳ Pendiente (revisar después)</button>
          <button type="button" class="audit-decision-btn" data-decision="cancelar" style="padding:8px;border-radius:8px;border:1px solid #e5e7eb;background:transparent;cursor:pointer;">Cancelar</button>
        </div>
      </div>`;
    info.querySelectorAll?.('.audit-decision-btn')?.forEach((btn) => {
      btn.addEventListener('click', () => {
        info.innerHTML = previo;
        if (btn.dataset.decision === 'cancelar') resolve(null);
        else resolve({ decision: btn.dataset.decision, origen: btn.dataset.origen || null });
      });
    });
    info.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  });
}

function candidatasTrasladoAudit(producto, bodegaActual) {
  return resumenOtrasBodegasAudit(producto, bodegaActual)
    .filter(o => !/recepci[oó]n/i.test(o.bodega));
}

function nuevoOperationIdAudit() {
  return `aud_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

// ============================================================
// NORMALIZACIÓN COHERENTE DE BODEGAS (C2)
// ============================================================
function normalizeAuditWarehouse(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (lower === '__manual__' || lower === '__custom__') return '';

  const normalized = typeof window.normalizarNombreBodega === 'function'
    ? window.normalizarNombreBodega(trimmed)
    : trimmed;
  if (typeof normalized !== 'string') return '';
  const cleanNormalized = normalized.trim();
  if (!cleanNormalized) return '';
  const normLower = cleanNormalized.toLowerCase();
  if (normLower === '__manual__' || normLower === '__custom__') return '';
  return cleanNormalized;
}

function getNormalizedLoteWarehouse(lote) {
  if (!lote || typeof lote !== 'object') return '';
  return normalizeAuditWarehouse(lote.bodega) || normalizeAuditWarehouse(lote.ubicacion);
}

// ============================================================
// APAGADO SEGURO DE CÁMARA Y GUARDIAS DE AUDITORÍA RÁPIDA (C1)
// ============================================================
function stopQuickAuditScanner() {
  let closeScannerSucceeded = false;
  if (typeof window.closeScanner === 'function') {
    try {
      window.closeScanner();
      closeScannerSucceeded = true;
    } catch (e) {
      console.warn('⚠️ [AUDIT] Error al ejecutar closeScanner:', e);
    }
  }

  const svc = window.ScannerService;
  if (svc) {
    const stillActive = Boolean(svc.isScanning || svc.persistentStream || svc.activeVideoElement);
    if (typeof svc.hardStop === 'function' && (!closeScannerSucceeded || stillActive)) {
      try {
        svc.hardStop();
      } catch (e) {
        console.warn('⚠️ [AUDIT] Error al ejecutar ScannerService.hardStop:', e);
      }
    } else if (typeof svc.stop === 'function' && svc.isScanning) {
      try {
        svc.stop();
      } catch (e) {
        console.warn('⚠️ [AUDIT] Error al ejecutar ScannerService.stop:', e);
      }
    }
    svc.continuousMode = false;
  }

  const modal = document.getElementById('scanner-modal');
  if (modal && modal.classList) {
    modal.classList.remove('active');
    modal.classList.add('hidden');
  }
}

function handleQuickAuditHashChange() {
  if (!isQuickAuditMode) return;
  const hash = String(window.location?.hash || '').replace(/^#/, '').trim();
  if (hash !== 'audit') {
    endQuickAudit();
  }
}

function handleQuickAuditTabClick(e) {
  if (!isQuickAuditMode) return;
  const targetEl = e?.target;
  const tabBtn = typeof targetEl?.closest === 'function'
    ? targetEl.closest('[data-tab]')
    : (typeof targetEl?.getAttribute === 'function' && targetEl.getAttribute('data-tab') ? targetEl : null);
  if (!tabBtn) return;
  const targetTab = tabBtn.getAttribute?.('data-tab');
  if (targetTab && targetTab !== 'audit') {
    endQuickAudit();
  }
}

function handleQuickAuditVisibilityChange() {
  if (!isQuickAuditMode) return;
  if (document.hidden || document.visibilityState === 'hidden') {
    endQuickAudit();
  }
}

function handleQuickAuditPageHide() {
  if (!isQuickAuditMode) return;
  endQuickAudit();
}

function attachQuickAuditExitGuards() {
  if (quickAuditGuardsAttached) return;
  quickAuditGuardsAttached = true;
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('hashchange', handleQuickAuditHashChange);
    window.addEventListener('pagehide', handleQuickAuditPageHide);
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('click', handleQuickAuditTabClick);
    document.addEventListener('visibilitychange', handleQuickAuditVisibilityChange);
  }
}

function detachQuickAuditExitGuards() {
  if (!quickAuditGuardsAttached) return;
  quickAuditGuardsAttached = false;
  if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
    window.removeEventListener('hashchange', handleQuickAuditHashChange);
    window.removeEventListener('pagehide', handleQuickAuditPageHide);
  }
  if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
    document.removeEventListener('click', handleQuickAuditTabClick);
    document.removeEventListener('visibilitychange', handleQuickAuditVisibilityChange);
  }
}

// Fuente única de verdad — sin onAuthStateChanged propio
function getStoreId() {
  return window.PROFILE_STATE?.determinante
      || window.INVENTORY_CORE?.determinante;
}

function cleanupAudit() {
  if (isQuickAuditMode) {
    endQuickAudit();
  } else {
    detachQuickAuditExitGuards();
  }
  quickAuditInFlightBarcodes.clear();
  isRegisteringAuditCount = false;
  isSavingQuickAudit = false;

  if (window.__auditHydrateInterval) {
    clearInterval(window.__auditHydrateInterval);
    window.__auditHydrateInterval = null;
  }

  if (typeof document !== 'undefined') {
    ['audit-boxes', 'audit-loose-pieces'].forEach((id) => {
      document.getElementById(id)?.removeEventListener?.('input', renderAuditTotalPreview);
    });
    if (auditTabClickHandler && typeof document.removeEventListener === 'function') {
      document.removeEventListener('click', auditTabClickHandler);
      auditTabClickHandler = null;
    }
  }

  window.__aguilaAuditBindingsReady = false;
}

// ============================================================
// INICIALIZACIÓN
// ============================================================
function initAuditBindings() {
  if (window.__aguilaAuditBindingsReady) return;
  window.__aguilaAuditBindingsReady = true;

  console.log('✓ [AUDIT V3] Inicializando módulo de Auditoría...');

  const saveWarehouseBtn = document.getElementById('save-warehouse-btn');
  if (saveWarehouseBtn) saveWarehouseBtn.onclick = saveBodega;

  const auditBarcodeInput = document.getElementById('audit-barcode');
  if (auditBarcodeInput) {
    auditBarcodeInput.onkeypress = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); buscarProductoAudit(); }
    };
  }

  const auditForm = document.getElementById('audit-form');
  if (auditForm) {
    auditForm.onsubmit = (e) => {
      e.preventDefault();
      registrarConteo();
    };
  }

  // AG-AUDIT-PIEZAS: la conversión se muestra en vivo al teclear o al
  // usar los botones + / - (el stepper ya dispara eventos 'input').
  ['audit-boxes', 'audit-loose-pieces'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', renderAuditTotalPreview);
  });

  const finishAuditBtn = document.getElementById('finish-audit-btn');
  if (finishAuditBtn) finishAuditBtn.onclick = finishNormalAudit;

  const quickAuditBtn = document.getElementById('btn-quick-audit-mode');
  if (quickAuditBtn) quickAuditBtn.onclick = toggleQuickAuditMode;

  const saveQuickAuditBtn = document.getElementById('btn-save-quick-audit');
  if (saveQuickAuditBtn) saveQuickAuditBtn.onclick = saveQuickAudit;

  const cancelQuickAuditBtn = document.getElementById('btn-cancel-quick-audit');
  if (cancelQuickAuditBtn) cancelQuickAuditBtn.onclick = endQuickAudit;

  // Cargar catálogo de bodegas al abrir y refrescarlo solo cuando la
  // pestaña de auditoría está activa (evita trabajo en background).
  hydrateAuditWarehouseOptions();
  if (window.__auditHydrateInterval) {
    clearInterval(window.__auditHydrateInterval);
  }
  window.__auditHydrateInterval = setInterval(() => {
    const auditTab = document.getElementById('tab-audit');
    if (auditTab && auditTab.classList?.contains('active')) {
      hydrateAuditWarehouseOptions();
    }
  }, 10000);

  window.cleanupAudit = cleanupAudit;

  if (!auditTabClickHandler && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    auditTabClickHandler = (e) => {
      const targetEl = e?.target;
      const tabBtn = typeof targetEl?.closest === 'function'
        ? targetEl.closest('[data-tab="audit"]')
        : (targetEl?.getAttribute?.('data-tab') === 'audit' ? targetEl : null);
      if (tabBtn) {
        ensureManualWarehouseInput();
        setTimeout(hydrateAuditWarehouseOptions, 120);
      }
    };
    document.addEventListener('click', auditTabClickHandler);
  }

  ensureManualWarehouseInput();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAuditBindings);
  } else {
    initAuditBindings();
  }
}

function ensureManualWarehouseInput() {
  const select = document.getElementById('audit-warehouse');
  if (!select) return;

  let manual = document.getElementById('audit-warehouse-manual');
  if (manual) return;

  manual = document.createElement('input');
  manual.id = 'audit-warehouse-manual';
  manual.type = 'text';
  manual.placeholder = 'Si no aparece en lista, escribe la bodega aquí';
  manual.style.marginTop = '8px';

  const group = typeof select.closest === 'function' ? select.closest('.form-group') : null;
  if (group) group.appendChild(manual);
}

// ============================================================
// FIJAR BODEGA
// ============================================================
function saveBodega() {
  const input   = document.getElementById('audit-warehouse');
  const manual  = document.getElementById('audit-warehouse-manual');
  const display = document.getElementById('current-warehouse-display');
  const normSelect = normalizeAuditWarehouse(input?.value);
  const normManual = normalizeAuditWarehouse(manual?.value);
  const usedManual = !normSelect && Boolean(normManual);
  const val        = normSelect || normManual;

  if (!val) {
    showToast('⚠️ Selecciona una bodega de la lista o escríbela manualmente', 'warning');
    (manual || input)?.focus?.();
    return;
  }

  const matchesCatalog = availableAuditWarehouses.some(
    (w) => normalizeAuditWarehouse(w).toLowerCase() === val.toLowerCase()
  );
  if (availableAuditWarehouses.length > 0 && !matchesCatalog && !usedManual) {
    showToast('⚠️ Selecciona una bodega válida de la lista', 'warning');
    input?.focus?.();
    return;
  }

  currentAuditWarehouse = val;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AUDIT_WAREHOUSE_STORAGE_KEY, currentAuditWarehouse);
    }
  } catch (_) {}

  if (usedManual && manual) {
    manual.value = currentAuditWarehouse;
  } else if (input) {
    const canAssignSelect = !input.options
      || Array.from(input.options).some((opt) => opt.value === currentAuditWarehouse);
    if (canAssignSelect) {
      input.value = currentAuditWarehouse;
    }
  }

  if (display) {
    display.className = 'audit-warehouse-display';
    display.innerHTML = `📍 Auditando: <strong>${escapeAuditHtml(currentAuditWarehouse)}</strong>`;
    display.style.cssText = `
      background:#e0f2fe; color:#0369a1;
      padding:15px; border-radius:10px;
      border-left:5px solid #0ea5e9;
      margin-bottom:15px; font-size:14px;`;
  }

  if (input) input.disabled = true;
  if (manual) manual.disabled = true;
  const saveBtn = document.getElementById('save-warehouse-btn');
  if (saveBtn && saveBtn.style) saveBtn.style.display = 'none';
  const finishBtn = document.getElementById('finish-audit-btn');
  if (finishBtn && finishBtn.style) finishBtn.style.display = 'block';

  showToast(`📍 Bodega fijada: ${currentAuditWarehouse}`, 'success');
  setTimeout(() => document.getElementById('audit-barcode')?.focus?.(), 300);
}

function hydrateAuditWarehouseOptions() {
  const select = document.getElementById('audit-warehouse');
  if (!select) return;

  const seen = new Set();
  const productos = window.INVENTORY_STATE?.productos || [];

  for (const p of productos) {
    if (!p || typeof p !== 'object') continue;
    const lotes = Array.isArray(p.lotes) ? p.lotes : [];
    for (const l of lotes) {
      const b = getNormalizedLoteWarehouse(l);
      if (b) seen.add(b);
    }

    const bodegas = Array.isArray(p.bodegas) ? p.bodegas : [];
    for (const b of bodegas) {
      const name = normalizeAuditWarehouse(b?.ubicacion) || normalizeAuditWarehouse(b?.bodega);
      if (name) seen.add(name);
    }

    const legacyUbicacion = normalizeAuditWarehouse(p?.ubicacion);
    if (legacyUbicacion) seen.add(legacyUbicacion);
  }

  const allBodegas = Array.from(seen);
  const stdList = window.BODEGAS_ESTANDAR_TODAS || [
    'Galleta 1', 'Galleta 2', 'Galleta 3', 'Galleta 4',
    'Botana 1', 'Botana 2', 'Botana 3', 'Botana 4',
    'Avena', 'Cereal', 'Dulces 1', 'Dulces 2', 'General', '📥 Recepción'
  ];

  const presentStd = stdList.filter(s => allBodegas.some(b => b.toLowerCase() === s.toLowerCase()));
  const presentOcasionales = allBodegas
    .filter(b => !stdList.some(s => s.toLowerCase() === b.toLowerCase()))
    .sort((a, b) => a.localeCompare(b, 'es-MX'));

  availableAuditWarehouses = [...presentStd, ...presentOcasionales];

  const newOptionsKey = availableAuditWarehouses.join('|');
  if (newOptionsKey === window.__auditLastOptionsKey) return;
  window.__auditLastOptionsKey = newOptionsKey;

  const selectedBefore = normalizeAuditWarehouse(select.value);
  let optionsHtml = '<option value="">Selecciona una bodega...</option>';
  if (presentStd.length > 0) {
    optionsHtml += '<optgroup label="📍 Bodegas Estándar">';
    optionsHtml += presentStd.map(b => `<option value="${escapeAuditHtml(b)}">${escapeAuditHtml(b)}</option>`).join('');
    optionsHtml += '</optgroup>';
  }
  if (presentOcasionales.length > 0) {
    optionsHtml += '<optgroup label="⚠️ Bodegas Ocasionales / Desborde">';
    optionsHtml += presentOcasionales.map(b => `<option value="${escapeAuditHtml(b)}">${escapeAuditHtml(b)}</option>`).join('');
    optionsHtml += '</optgroup>';
  }
  select.innerHTML = optionsHtml;

  if (selectedBefore && availableAuditWarehouses.includes(selectedBefore)) {
    select.value = selectedBefore;
  }
}

// ============================================================
// BUSCAR PRODUCTO EN LA BODEGA ACTIVA
// ============================================================
async function buscarProductoAudit() {
  const barcode = String(document.getElementById('audit-barcode')?.value || '').trim();
  const activeWarehouse = normalizeAuditWarehouse(currentAuditWarehouse);

  if (!activeWarehouse) {
    showToast('⚠️ Selecciona primero la bodega', 'warning');
    return;
  }
  currentAuditWarehouse = activeWarehouse;
  if (barcode.length < 8) return;

  const det = getStoreId();
  if (!det) {
    showToast('❌ Sin información de tienda', 'error');
    return;
  }

  try {
    const producto = await buscarProductoPorCodigo(barcode);

    if (!producto || !producto._exists) {
      showToast('❌ Producto no encontrado en el sistema', 'error');
      limpiarCamposAudit();
      return;
    }

    currentAuditProduct = producto;
    renderAuditTotalPreview();

    // Buscar el lote que corresponde a esta bodega (normalizado coherentemente)
    const lotes = Array.isArray(producto.lotes) ? producto.lotes : [];
    const activeWarehouseKey = activeWarehouse.toLowerCase();
    const lotesEnBodega = lotes.filter((l) => {
      if (!l || typeof l !== 'object') return false;
      const loteWarehouse = getNormalizedLoteWarehouse(l);
      return Boolean(loteWarehouse) && loteWarehouse.toLowerCase() === activeWarehouseKey;
    });

    const nombreEl = document.getElementById('audit-nombre');
    if (nombreEl) nombreEl.value = producto.nombre || '';
    const marcaEl = document.getElementById('audit-marca');
    if (marcaEl) marcaEl.value = producto.marca || '';
    const piezasEl = document.getElementById('audit-piezas');
    if (piezasEl) piezasEl.value = producto.piezasPorCaja || '';

    // Calcular stock en otras bodegas
    const lotesOtrasBodegas = lotes.filter((l) => {
      if (!l || typeof l !== 'object') return false;
      const loteWarehouse = getNormalizedLoteWarehouse(l);
      return loteWarehouse.toLowerCase() !== activeWarehouseKey && (parseFloat(l.stock) || 0) > 0;
    });
    const stockOtrasBodegas = lotesOtrasBodegas.reduce((acc, l) => acc + (parseFloat(l.stock) || 0), 0);
    const resumenOtras = lotesOtrasBodegas.map((l) => {
      const displayBodega = getNormalizedLoteWarehouse(l) || l.bodega || l.ubicacion || '';
      return `${escapeAuditHtml(displayBodega)}: ${escapeAuditHtml(l.stock)}`;
    }).join(', ');

    const expiryEl = document.getElementById('audit-expiry-date');
    if (expiryEl) expiryEl.value = lotesEnBodega.length === 1 ? (lotesEnBodega[0].fechaCaducidad || '') : '';

    if (lotesEnBodega.length === 0) {
      currentAuditLoteId = null;
      const info = document.getElementById('audit-stock-info');
      if (info) {
        info.style.display = 'block';
        let extraHtml = '';
        if (stockOtrasBodegas > 0) {
          extraHtml = `<div class="audit-warehouse-other-notice" style="margin-top:6px;font-size:12px;color:#0369a1;background:#e0f2fe;padding:6px 8px;border-radius:6px;">
          📍 Registrado en otras bodegas (${stockOtrasBodegas} cjs total): ${resumenOtras}.<br>
          <em>Si las moviste aquí, al registrar te preguntará de qué bodega vinieron para no duplicar.</em>
        </div>`;
        }
        info.innerHTML = `
        <div style="padding:12px;background:#fef3c7;border-left:4px solid #f59e0b;border-radius:8px;">
          <strong style="color:#92400e;">📦 ${escapeAuditHtml(producto.nombre)}</strong><br>
          <span style="font-size:13px;color:#b45309;">
            Sin stock previo registrado en "${escapeAuditHtml(activeWarehouse)}".
          </span>
          ${extraHtml}
        </div>`;
      }

      document.getElementById('audit-boxes')?.focus?.();
      return;
    }

    if (lotesEnBodega.length === 1) {
      // Un solo lote en esta bodega — seleccionar automáticamente
      currentAuditLoteId = lotesEnBodega[0].loteId;
      renderAuditStockInfo(lotesEnBodega[0]);
      document.getElementById('audit-boxes')?.focus?.();
      return;
    }

    // Múltiples lotes en la misma bodega (diferentes fechas)
    renderAuditLoteSelector(lotesEnBodega);

  } catch (e) {
    console.error(e);
    showToast('❌ Error de búsqueda', 'error');
  }
}

// ============================================================
// MOSTRAR INFO DEL LOTE SELECCIONADO
// ============================================================
function renderAuditStockInfo(lote) {
  const info = document.getElementById('audit-stock-info');
  if (!info) return;
  info.style.display = 'block';
  const bodega = escapeAuditHtml(getNormalizedLoteWarehouse(lote) || lote?.bodega || lote?.ubicacion || '');
  const fecha = escapeAuditHtml(lote?.fechaCaducidad);
  info.innerHTML = `
    <div style="padding:12px;background:#d1fae5;border-left:4px solid #10b981;border-radius:8px;">
      <strong style="color:#065f46;">📦 Stock en sistema: ${escapeAuditHtml((window.formatCajas || (v => Number((Number(v) || 0).toFixed(2))))(lote?.stock))} cajas</strong><br>
      <span style="font-size:13px;color:#047857;">
        📍 ${bodega}
        ${fecha ? ` · 📅 Vence: ${fecha}` : ''}
      </span>
      ${htmlOtrasBodegasAudit(currentAuditProduct, bodega)}
    </div>`;
}

// ============================================================
// SELECTOR CUANDO HAY MÚLTIPLES LOTES EN LA BODEGA
// ============================================================
function renderAuditLoteSelector(lotes) {
  const info = document.getElementById('audit-stock-info');
  if (!info) return;
  info.style.display = 'block';
  info.innerHTML = `
    <div class="audit-multi-dates-box" style="padding:12px;background:#e0f2fe;border-left:4px solid #0284c7;border-radius:8px;">
      <strong style="color:#0c4a6e;">📦 Hay ${escapeAuditHtml(lotes.length)} fechas en "${escapeAuditHtml(currentAuditWarehouse)}":</strong>
      <div style="margin-top:10px;display:flex;flex-direction:column;gap:6px;">
        ${lotes.map(l => {
          const bodegaNorm = getNormalizedLoteWarehouse(l) || l?.bodega || l?.ubicacion || '';
          return `
          <div
            class="audit-lote-btn"
            data-lote-id="${escapeAuditHtml(l.loteId)}"
            data-stock="${escapeAuditHtml(l.stock)}"
            data-bodega="${escapeAuditHtml(bodegaNorm)}"
            data-fecha="${escapeAuditHtml(l.fechaCaducidad)}"
            style="
              padding:10px;border-radius:8px;cursor:pointer;
              border:2px solid #bae6fd;background:#f0f9ff;
            "
          >
            <div style="font-weight:600;color:#0369a1;">
              📅 Vence: ${escapeAuditHtml(l.fechaCaducidad) || 'Sin fecha'}
            </div>
            <div style="font-size:12px;color:#0284c7;">
              ${escapeAuditHtml((window.formatCajas || (v => Number((Number(v) || 0).toFixed(2))))(l.stock))} cajas en sistema
            </div>
          </div>
        `;
        }).join('')}
      </div>
      ${htmlOtrasBodegasAudit(currentAuditProduct, currentAuditWarehouse)}
    </div>`;

  // Delegación de eventos (evita inline onclick con datos sin escapar).
  info.querySelectorAll?.('.audit-lote-btn')?.forEach((btn) => {
    btn.addEventListener('click', () => {
      window.seleccionarLoteAudit(
        btn.dataset.loteId,
        parseFloat(btn.dataset.stock) || 0,
        btn.dataset.bodega,
        btn.dataset.fecha
      );
    });
  });
}

window.seleccionarLoteAudit = function(loteId, stock, bodega, fecha) {
  currentAuditLoteId = loteId;

  document.querySelectorAll('.audit-lote-btn').forEach(el => {
    el.style.border    = el.dataset.loteId === loteId ? '2px solid #2563eb' : '2px solid #bae6fd';
    el.style.background = el.dataset.loteId === loteId ? '#eff6ff' : '#f0f9ff';
  });

  const expiryEl = document.getElementById('audit-expiry-date');
  if (expiryEl) expiryEl.value = fecha || '';
  renderAuditStockInfo({ loteId, stock, bodega, fechaCaducidad: fecha });
  document.getElementById('audit-boxes')?.focus?.();
  showToast(`📅 Lote seleccionado: vence ${fecha || 'sin fecha'}`, 'info');
};

// ============================================================
// REGISTRAR CONTEO — Con Reubicación Atómica y Cero Fricción
// ============================================================
// AG-AUDIT-DECIMAL: acepta medias cajas (1.5) y la coma decimal del
// teclado en español (1,5). Devuelve null si no es un número válido >= 0.
function parseAuditBoxes(raw) {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim().replace(',', '.');
  if (text === '') return null;
  const value = parseFloat(text);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100) / 100;
}

// AG-AUDIT-PIEZAS: total contado en cajas = cajas completas + piezas
// sueltas / piezas por caja. Devuelve { total } o { error }:
// 'vacio' si no se contó nada, 'sin_piezas_por_caja' si hay piezas
// sueltas pero el producto no tiene piezas por caja para convertirlas.
function calcularCajasAuditadas(cajasRaw, piezasRaw, piezasPorCaja) {
  const cajas = parseAuditBoxes(cajasRaw);
  const piezas = parseAuditBoxes(piezasRaw);
  if (cajas === null && piezas === null) return { error: 'vacio' };
  const totalCajas = cajas !== null ? cajas : 0;
  const totalPiezas = piezas !== null ? piezas : 0;
  if (totalPiezas > 0) {
    const ppc = parseFloat(piezasPorCaja);
    if (!Number.isFinite(ppc) || ppc <= 0) return { error: 'sin_piezas_por_caja' };
    return { total: Math.round((totalCajas + totalPiezas / ppc) * 100) / 100 };
  }
  return { total: Math.round(totalCajas * 100) / 100 };
}

// AG-AUDIT-PIEZAS: muestra en vivo el total ya convertido (cajas +
// piezas) para que el promotor lo vea antes de registrar. Se actualiza
// sola al teclear o al usar los botones + / - del stepper.
function renderAuditTotalPreview() {
  const preview = document.getElementById('audit-total-preview');
  if (!preview) return;
  const boxesVal = document.getElementById('audit-boxes')?.value ?? '';
  const piecesVal = document.getElementById('audit-loose-pieces')?.value ?? '';
  const ppc = parseFloat(currentAuditProduct?.piezasPorCaja)
    || parseFloat(document.getElementById('audit-piezas')?.value) || 0;
  const resultado = calcularCajasAuditadas(boxesVal, piecesVal, ppc);
  if (!resultado || resultado.error) {
    preview.style.display = 'none';
    preview.textContent = '';
    return;
  }
  const cajas = parseAuditBoxes(boxesVal) || 0;
  const piezas = parseAuditBoxes(piecesVal) || 0;
  preview.style.display = 'block';
  preview.textContent = piezas > 0
    ? `Total a registrar: ${resultado.total} cajas (${cajas} cjs + ${piezas} pzs sueltas)`
    : `Total a registrar: ${resultado.total} cajas`;
}

async function registrarConteo() {
  if (isRegisteringAuditCount) return;
  const boxesRaw = document.getElementById('audit-boxes')?.value ?? '';
  const looseRaw = document.getElementById('audit-loose-pieces')?.value ?? '';
  const cajasEnteras = parseAuditBoxes(boxesRaw) || 0;
  const piezasSueltas = parseAuditBoxes(looseRaw) || 0;
  const piezasPorCaja = parseFloat(currentAuditProduct?.piezasPorCaja)
    || parseFloat(document.getElementById('audit-piezas')?.value) || 0;
  const resultado = calcularCajasAuditadas(boxesRaw, looseRaw, piezasPorCaja);

  if (!currentAuditProduct || !resultado || resultado.error) {
    showToast(resultado?.error === 'sin_piezas_por_caja'
      ? '⚠️ Hay piezas sueltas pero el producto no tiene piezas por caja registradas'
      : '⚠️ Ingresa una cantidad válida (cajas y/o piezas sueltas, se permiten decimales, ej. 1.5)', 'warning');
    return;
  }
  const cajasContadas = resultado.total;

  const det = getStoreId();
  if (!det || String(det).trim() === '') {
    if (typeof showToast === 'function') showToast('⚠️ No se identificó la determinante de tienda activa', 'error');
    return;
  }

  const bodegaDestino = normalizeAuditWarehouse(currentAuditWarehouse);
  if (!bodegaDestino) {
    showToast('⚠️ Selecciona primero una bodega válida', 'warning');
    return;
  }
  currentAuditWarehouse = bodegaDestino;

  const usuario = firebase.auth().currentUser?.email || 'sistema';
  const codigo = sanitizeBarcode(currentAuditProduct.codigoBarras);
  if (!codigo) {
    showToast('⚠️ Código de barras inválido para auditoría', 'warning');
    return;
  }

  isRegisteringAuditCount = true;
  try {
    const submitBtn = document.querySelector('#audit-form button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    const loteDest = currentAuditProduct.lotes?.find(l => l && l.loteId === currentAuditLoteId);
    const fechaCad = document.getElementById('audit-expiry-date')?.value || loteDest?.fechaCaducidad || '';

    // Fase 1: un toque solo si hay excedente y otra bodega candidata.
    const stockPrevioDest = parseFloat(loteDest?.stock) || 0;
    const excedente = Math.round((cajasContadas - stockPrevioDest) * 100) / 100;
    const candidatas = excedente > 0 ? candidatasTrasladoAudit(currentAuditProduct, bodegaDestino) : [];
    let decisionExcedente = null;
    let origenTraslado = null;
    if (candidatas.length > 0) {
      const eleccion = await pedirDecisionExcedenteAudit({ nombre: currentAuditProduct.nombre, excedente, candidatas, fechaConteo: fechaCad });
      if (!eleccion) { showToast('Conteo cancelado, no se registró nada', 'info'); return; }
      decisionExcedente = eleccion.decision;
      origenTraslado = eleccion.origen;
    }

    const resultado = await window.reubicarStockAuditoria({
      codigoBarras: codigo,
      bodegaDestino,
      cajasContadas,
      fechaCaducidad: fechaCad,
      loteDestinoId: currentAuditLoteId,
      decisionExcedente,
      origenTraslado,
      operationId: nuevoOperationIdAudit()
    });

    const meta = resultado.metadata;

    // Registrar en historial de auditorías
    await firebase.database().ref(`auditorias/${det}`).push({
      producto: currentAuditProduct.nombre,
      codigo,
      bodega: bodegaDestino,
      loteId: meta.destLoteId,
      esperado: meta.stockDestinoPrevio,
      contado: cajasContadas,
      reubicado: meta.cajasReubicadas,
      excedenteNeto: meta.excedenteNuevo,
      origenesReubicados: meta.bodegasAfectadas,
      fecha: getLocalISOString(),
      usuario,
      decisionExcedente: meta.decisionExcedente || null,
      origenTraslado: meta.origenTraslado || null,
      pendienteVerificar: Boolean(meta.pendienteVerificar),
      modo: 'reubicacion_atomica_v3'
    });

    // Registrar en la sesión de auditoría para el panel de diferencias
    recordAuditSessionItem({
      codigo,
      nombre: currentAuditProduct.nombre,
      marca: currentAuditProduct.marca,
      bodega: bodegaDestino,
      stockPrevio: meta.stockDestinoPrevio,
      contado: cajasContadas,
      reubicado: meta.cajasReubicadas,
      excedenteNeto: meta.excedenteNuevo
    });

    // Mensaje inmediato al promotor (showToast usa textContent, sin entidades HTML)
    let toastMsg = `✅ ${currentAuditProduct.nombre}: ${cajasContadas} cjs en ${bodegaDestino}`;
    if (piezasSueltas > 0) {
      toastMsg += ` (${cajasEnteras} cjs + ${piezasSueltas} pzs sueltas)`;
    }
    if (meta.cajasReubicadas > 0) {
      toastMsg += ` (${meta.cajasReubicadas} reubicadas de otras bodegas)`;
    }
    if (meta.excedenteNuevo > 0) {
      toastMsg += ` · Diferencia: +${meta.excedenteNuevo} cjs`;
    }
    if (meta.pendienteVerificar) toastMsg += ' · ⏳ Pendiente por verificar';
    if (meta.conflictoCaducidad) toastMsg += ' · ⚠️ La otra bodega tiene otra caducidad, no se descontó de ahí';
    showToast(toastMsg, 'success');

    if (resultado?.snapshot && typeof window.sincronizarProductoEnMemoria === 'function') {
      window.sincronizarProductoEnMemoria(codigo, resultado.snapshot);
    } else if (typeof window.sincronizarProductoEnMemoria !== 'function' && typeof window.cargarInventario === 'function') {
      window.cargarInventario();
    }
    limpiarCamposAudit();
    renderAuditDifferencesPanel();

  } catch (e) {
    console.error('❌ Error en auditoría atómica:', e);
    showToast('❌ Error: ' + (e.message || 'Fallo de registro'), 'error');
  } finally {
    isRegisteringAuditCount = false;
    const submitBtn = document.querySelector('#audit-form button[type="submit"]');
    if (submitBtn) submitBtn.disabled = false;
  }
}

// ============================================================
// AUDITORÍA RÁPIDA
// ============================================================
function toggleQuickAuditMode() {
  if (!isQuickAuditMode) {
    if (!normalizeAuditWarehouse(currentAuditWarehouse)) {
      showToast('⚠️ Primero selecciona una bodega', 'warning');
      document.getElementById('audit-warehouse')?.focus?.();
      return;
    }
    startQuickAudit();
  } else {
    endQuickAudit();
  }
}

function startQuickAudit() {
  const activeWarehouse = normalizeAuditWarehouse(currentAuditWarehouse);
  if (!activeWarehouse) {
    showToast('⚠️ Primero selecciona una bodega', 'warning');
    document.getElementById('audit-warehouse')?.focus?.();
    isQuickAuditMode = false;
    return;
  }
  currentAuditWarehouse = activeWarehouse;

  // Reentrada limpia: cerrar cualquier sesión o guardia previa sin duplicar listeners
  if (isQuickAuditMode) {
    endQuickAudit();
  } else {
    detachQuickAuditExitGuards();
  }

  const sessionId = ++quickAuditSessionId;
  quickAuditInFlightBarcodes.clear();
  isQuickAuditMode = true;
  quickAuditItems = [];
  console.log('⚡ Iniciando Auditoría Rápida en:', currentAuditWarehouse);

  attachQuickAuditExitGuards();

  const normalForm = document.getElementById('audit-normal-form');
  if (normalForm?.classList) normalForm.classList.add('hidden');

  const quickContainer = document.getElementById('audit-quick-scan-container');
  if (quickContainer?.classList) quickContainer.classList.remove('hidden');

  const quickBtn = document.getElementById('btn-quick-audit-mode');
  if (quickBtn) {
    quickBtn.textContent = '⏹️ Terminar Auditoría Rápida';
    if (quickBtn.classList) {
      quickBtn.classList.remove('secondary');
      quickBtn.classList.add('warning');
    }
  }

  renderQuickAuditList();

  if (typeof window.openScanner === 'function') {
    try {
      const openResult = window.openScanner({
        onScan: (barcode) => {
          if (!isQuickAuditMode || sessionId !== quickAuditSessionId) return;
          return handleQuickAuditScan(barcode, sessionId);
        },
        continuous: true
      });
      if (openResult && typeof openResult.then === 'function') {
        openResult.then(() => {
          if (!isQuickAuditMode) {
            stopQuickAuditScanner();
          }
        }).catch((err) => {
          console.warn('⚠️ [AUDIT] Error abriendo escáner en Auditoría Rápida:', err);
        });
      }
    } catch (err) {
      console.warn('⚠️ [AUDIT] Error abriendo escáner en Auditoría Rápida:', err);
    }
  }
}

async function handleQuickAuditScan(barcode, sessionId = quickAuditSessionId) {
  if (sessionId !== quickAuditSessionId) return;
  const trimmedCode = String(barcode || '').trim();
  if (!trimmedCode) return;

  const lockKey = (typeof sanitizeBarcode === 'function' ? sanitizeBarcode(trimmedCode) : null) || trimmedCode;
  if (quickAuditInFlightBarcodes.has(lockKey)) return;
  quickAuditInFlightBarcodes.add(lockKey);

  try {
    const existingItem = quickAuditItems.find(i =>
      i.codigoBarras === trimmedCode ||
      ((typeof sanitizeBarcode === 'function' ? sanitizeBarcode(i.codigoBarras) : null) === lockKey)
    );

    if (existingItem) {
      existingItem.quantity++;
      showToast(`+1 ${existingItem.nombre} (${existingItem.quantity} total)`, 'info');
      renderQuickAuditList();
      return;
    }

    const productData = await fetchProductDataForBodega(trimmedCode);
    if (sessionId !== quickAuditSessionId) return;
    if (productData?.variasCaducidades) {
      showToast(`⚠️ ${productData.nombre} tiene varias caducidades en esta bodega: cuéntalo en auditoría normal`, 'warning');
    } else if (productData) {
      const duplicateItem = quickAuditItems.find(i =>
        i.codigoBarras === trimmedCode ||
        ((typeof sanitizeBarcode === 'function' ? sanitizeBarcode(i.codigoBarras) : null) === lockKey)
      );
      if (duplicateItem) {
        duplicateItem.quantity++;
        showToast(`+1 ${duplicateItem.nombre} (${duplicateItem.quantity} total)`, 'info');
      } else {
        quickAuditItems.push({ ...productData, quantity: 1 });
        showToast(`+1 ${productData.nombre}`, 'info');
      }
    } else {
      showToast(`❌ Código ${trimmedCode} no encontrado`, 'error');
    }
    renderQuickAuditList();
  } finally {
    quickAuditInFlightBarcodes.delete(lockKey);
  }
}

// Busca el lote del producto en la bodega activa
async function fetchProductDataForBodega(barcode) {
  const det = getStoreId();
  if (!det) return null;

  const activeWarehouse = normalizeAuditWarehouse(currentAuditWarehouse);
  if (!activeWarehouse) return null;

  const safeCode = sanitizeBarcode(barcode);
  if (!safeCode) return null;

  try {
    const producto = await buscarProductoPorCodigo(barcode);
    if (!producto || !producto._exists) return null;

    // Buscar lote en la bodega activa con normalización coherente
    const lotes = Array.isArray(producto.lotes) ? producto.lotes : [];
    const activeWarehouseKey = activeWarehouse.toLowerCase();
    const lotesEnBodega = lotes.filter((l) => {
      if (!l || typeof l !== 'object') return false;
      const loteWarehouse = getNormalizedLoteWarehouse(l);
      return Boolean(loteWarehouse) && loteWarehouse.toLowerCase() === activeWarehouseKey
        && (parseFloat(l.stock) || 0) > 0;
    });
    // Fase 0: con varias caducidades no se atribuye todo al primer lote.
    const variasCaducidades = lotesEnBodega.length > 1;
    const loteEnBodega = variasCaducidades ? null : (lotesEnBodega[0] || null);

    return {
      id:             safeCode,
      nombre:         producto.nombre,
      marca:          producto.marca,
      codigoBarras:   String(barcode || '').trim(),
      stockSistema:   lotesEnBodega.reduce((a, l) => a + (parseFloat(l.stock) || 0), 0),
      loteId:         loteEnBodega?.loteId || null,
      fechaCaducidad: loteEnBodega?.fechaCaducidad || '',
      variasCaducidades,
      lotes:          producto.lotes
    };
  } catch (e) {
    return null;
  }
}

function renderQuickAuditList() {
  const container = document.getElementById('quick-audit-list');
  if (!container) return;

  if (quickAuditItems.length === 0) {
    container.innerHTML = `
      <p style="text-align:center;color:#9ca3af;padding:20px;">
        Escanea productos en <strong>${escapeAuditHtml(currentAuditWarehouse || '')}</strong> para comenzar...
      </p>`;
    return;
  }

  const formatBoxes = window.formatCajas || (v => Number((Number(v) || 0).toFixed(2)));

  container.innerHTML = quickAuditItems.map((item, index) => {
    const stockNum   = parseFloat(item.stockSistema) || 0;
    const qtyNum     = parseFloat(item.quantity) || 0;
    const diferencia = Math.round((qtyNum - stockNum) * 100) / 100;
    const diffColor  = diferencia === 0 ? '#10b981' : diferencia > 0 ? '#f59e0b' : '#ef4444';
    const diffText   = diferencia === 0 ? '✅ Exacto'
                     : diferencia > 0  ? `+${diferencia} sobrante`
                     : `${diferencia} faltante`;

    const nombre = escapeAuditHtml(item.nombre);
    const codigo = escapeAuditHtml(item.codigoBarras);
    const stockSistema = escapeAuditHtml(formatBoxes(stockNum));

    return `
      <div style="
        display:flex;justify-content:space-between;align-items:center;
        padding:12px;border-bottom:1px solid #f3f4f6;
        background:${diferencia !== 0 ? 'rgba(245,158,11,0.05)' : 'white'};
      ">
        <div style="flex:1;">
          <strong style="color:#1f2937;">${nombre}</strong>
          <small style="color:#6b7280;display:block;">${codigo}</small>
          <small style="color:#9ca3af;">Sistema: ${stockSistema} cajas</small>
        </div>
        <div style="display:flex;align-items:center;gap:12px;">
          <span style="font-size:11px;color:${diffColor};font-weight:600;">${diffText}</span>
          <button data-audit-qty="-1" data-index="${index}"
            style="background:none;border:none;font-size:20px;color:#ef4444;cursor:pointer;padding:4px;">−</button>
          <span style="font-size:1.2em;font-weight:bold;min-width:30px;text-align:center;">
            ${escapeAuditHtml(qtyNum)}
          </span>
          <button data-audit-qty="1" data-index="${index}"
            style="background:none;border:none;font-size:20px;color:#22c55e;cursor:pointer;padding:4px;">+</button>
        </div>
      </div>`;
  }).join('');

  container.querySelectorAll?.('button[data-audit-qty]')?.forEach((btn) => {
    btn.addEventListener('click', () => {
      window.updateQuickAuditItemQuantity(parseInt(btn.dataset.index, 10), parseInt(btn.dataset.auditQty, 10));
    });
  });
}

function updateQuickAuditItemQuantity(index, change) {
  const item = quickAuditItems[index];
  if (!item) return;
  item.quantity += change;
  if (item.quantity <= 0) quickAuditItems.splice(index, 1);
  renderQuickAuditList();
}

async function saveQuickAudit() {
  if (isSavingQuickAudit) return;

  if (quickAuditItems.length === 0) {
    showToast('⚠️ No hay productos en la lista', 'warning');
    return;
  }

  const det = getStoreId();
  if (!det || String(det).trim() === '') {
    if (typeof showToast === 'function') showToast('⚠️ No se identificó la determinante de tienda activa', 'error');
    return;
  }

  const bodegaDestino = normalizeAuditWarehouse(currentAuditWarehouse);
  if (!bodegaDestino) {
    showToast('⚠️ Selecciona primero una bodega válida', 'warning');
    return;
  }
  currentAuditWarehouse = bodegaDestino;

  isSavingQuickAudit = true;
  const usuario = firebase.auth().currentUser?.email || 'sistema';
  const saveQuickBtn = document.getElementById('btn-save-quick-audit');
  if (saveQuickBtn) saveQuickBtn.disabled = true;

  showToast('💾 Procesando auditoría rápida...', 'info');

  let successCount = 0;
  let failCount = 0;
  const itemsToSave = quickAuditItems.slice();

  try {
    for (const item of itemsToSave) {
      try {
        const safeCode = sanitizeBarcode(item.codigoBarras);
        if (!safeCode) continue;

        const excedenteItem = Math.round((item.quantity - (parseFloat(item.stockSistema) || 0)) * 100) / 100;
        const candidatasItem = excedenteItem > 0 ? candidatasTrasladoAudit(item, bodegaDestino) : [];
        let decisionItem = null;
        let origenItem = null;
        if (candidatasItem.length > 0) {
          const eleccion = await pedirDecisionExcedenteAudit({ nombre: item.nombre, excedente: excedenteItem, candidatas: candidatasItem, fechaConteo: item.fechaCaducidad || '' });
          if (!eleccion) { failCount++; continue; }
          decisionItem = eleccion.decision;
          origenItem = eleccion.origen;
        }
        const resultado = await window.reubicarStockAuditoria({
          codigoBarras: safeCode,
          bodegaDestino,
          cajasContadas: item.quantity,
          fechaCaducidad: item.fechaCaducidad || '',
          loteDestinoId: item.loteId,
          decisionExcedente: decisionItem,
          origenTraslado: origenItem,
          operationId: nuevoOperationIdAudit()
        });

        const meta = resultado.metadata;

        // Registrar Historial
        await firebase.database().ref(`auditorias/${det}`).push({
          producto: item.nombre,
          codigo: item.codigoBarras,
          bodega: bodegaDestino,
          loteId: meta.destLoteId,
          esperado: meta.stockDestinoPrevio,
          contado: item.quantity,
          reubicado: meta.cajasReubicadas,
          excedenteNeto: meta.excedenteNuevo,
          origenesReubicados: meta.bodegasAfectadas,
          fecha: getLocalISOString(),
          usuario,
          decisionExcedente: meta.decisionExcedente || null,
          origenTraslado: meta.origenTraslado || null,
          pendienteVerificar: Boolean(meta.pendienteVerificar),
          modo: 'rapido_reubicacion_v3'
        });

        recordAuditSessionItem({
          codigo: safeCode,
          nombre: item.nombre,
          marca: item.marca,
          bodega: bodegaDestino,
          stockPrevio: meta.stockDestinoPrevio,
          contado: item.quantity,
          reubicado: meta.cajasReubicadas,
          excedenteNeto: meta.excedenteNuevo
        });

        if (resultado?.snapshot && typeof window.sincronizarProductoEnMemoria === 'function') {
          window.sincronizarProductoEnMemoria(safeCode, resultado.snapshot);
        }

        successCount++;
      } catch (error) {
        console.error(`❌ Falló item ${item.codigoBarras}:`, error.message);
        failCount++;
      }
    }
  } finally {
    isSavingQuickAudit = false;
    if (saveQuickBtn) saveQuickBtn.disabled = false;
  }

  if (failCount === 0 && successCount > 0) {
    showToast(`✅ Auditoría Rápida completada: ${successCount} productos actualizados`, 'success');
    endQuickAudit();
    if (typeof window.sincronizarProductoEnMemoria !== 'function' && typeof window.cargarInventario === 'function') {
      window.cargarInventario();
    }
    renderAuditDifferencesPanel();
  } else if (successCount > 0 && failCount > 0) {
    showToast(`⚠️ Auditoría parcial: ${successCount} guardados / ${failCount} con error`, 'warning');
    endQuickAudit();
    if (typeof window.sincronizarProductoEnMemoria !== 'function' && typeof window.cargarInventario === 'function') {
      window.cargarInventario();
    }
    renderAuditDifferencesPanel();
  } else {
    showToast(`❌ Auditoría fallida: 0 guardados / ${failCount} con error`, 'error');
  }
}

function endQuickAudit() {
  const wasActive = isQuickAuditMode;
  quickAuditSessionId++;
  quickAuditInFlightBarcodes.clear();
  isQuickAuditMode = false;
  quickAuditItems  = [];

  detachQuickAuditExitGuards();

  const modal = document.getElementById('scanner-modal');
  const svc = window.ScannerService;
  const scannerLooksActive = Boolean(
    svc?.isScanning ||
    svc?.persistentStream ||
    svc?.activeVideoElement ||
    svc?.continuousMode ||
    modal?.classList?.contains?.('active')
  );

  if (wasActive || scannerLooksActive) {
    stopQuickAuditScanner();
  }

  const normalForm = document.getElementById('audit-normal-form');
  if (normalForm?.classList) normalForm.classList.remove('hidden');

  const quickContainer = document.getElementById('audit-quick-scan-container');
  if (quickContainer?.classList) quickContainer.classList.add('hidden');

  const quickBtn = document.getElementById('btn-quick-audit-mode');
  if (quickBtn) {
    quickBtn.textContent = '⚡ Activar Modo de Auditoría Rápida';
    if (quickBtn.classList) {
      quickBtn.classList.remove('warning');
      quickBtn.classList.add('secondary');
    }
  }

  renderQuickAuditList();
}

// ============================================================
// TERMINAR AUDITORÍA NORMAL
// ============================================================
function finishNormalAudit() {
  if (isQuickAuditMode) {
    endQuickAudit();
  }

  currentAuditWarehouse = null;
  currentAuditProduct   = null;
  currentAuditLoteId    = null;

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(AUDIT_WAREHOUSE_STORAGE_KEY);
    }
  } catch (_) {}

  const warehouseInput  = document.getElementById('audit-warehouse');
  const saveBtn         = document.getElementById('save-warehouse-btn');
  const display         = document.getElementById('current-warehouse-display');
  const finishBtn       = document.getElementById('finish-audit-btn');

  if (warehouseInput) {
    warehouseInput.value    = '';
    warehouseInput.disabled = false;
  }
  const manualInput = document.getElementById('audit-warehouse-manual');
  if (manualInput) {
    manualInput.value = '';
    manualInput.disabled = false;
  }
  if (saveBtn && saveBtn.style) saveBtn.style.display   = 'block';
  if (finishBtn && finishBtn.style) finishBtn.style.display = 'none';
  if (display) {
    display.innerHTML       = 'Ninguna bodega seleccionada';
    display.style.cssText   = `
      padding:12px;background:var(--bg);border-radius:8px;
      color:var(--muted);text-align:center;margin-bottom:20px;`;
  }

  limpiarCamposAudit();
  showToast('✅ Auditoría finalizada', 'success');
}

// ============================================================
// LIMPIAR CAMPOS
// ============================================================
function limpiarCamposAudit() {
  const clearField = (id) => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  };
  clearField('audit-barcode');
  clearField('audit-boxes');
  clearField('audit-loose-pieces');
  clearField('audit-nombre');
  clearField('audit-marca');
  clearField('audit-piezas');
  clearField('audit-expiry-date');
  const stockInfo = document.getElementById('audit-stock-info');
  if (stockInfo && stockInfo.style) stockInfo.style.display = 'none';
  currentAuditProduct = null;
  currentAuditLoteId  = null;
  renderAuditTotalPreview();
  document.getElementById('audit-barcode')?.focus?.();
}

// ============================================================
// GESTIÓN DE DIFERENCIAS DE SESIÓN DE AUDITORÍA
// ============================================================
function recordAuditSessionItem({ codigo, nombre, marca, bodega, stockPrevio, contado, reubicado, excedenteNeto }) {
  if (!codigo) return;
  if (!auditSessionDifferences[codigo]) {
    auditSessionDifferences[codigo] = {
      codigo,
      nombre,
      marca,
      conteosPorBodega: {},
      stockSistemaInicial: stockPrevio,
      totalReubicado: 0,
      totalExcedenteNeto: 0,
      excedentePorBodega: {},
      reubicadoPorBodega: {}
    };
  }

  const item = auditSessionDifferences[codigo];
  item.conteosPorBodega[bodega] = contado;
  item.excedentePorBodega = item.excedentePorBodega || {};
  item.reubicadoPorBodega = item.reubicadoPorBodega || {};
  item.excedentePorBodega[bodega] = excedenteNeto || 0;
  item.reubicadoPorBodega[bodega] = reubicado || 0;
  item.totalReubicado = Object.values(item.reubicadoPorBodega).reduce((a, b) => a + b, 0);
  item.totalExcedenteNeto = Object.values(item.excedentePorBodega).reduce((a, b) => a + b, 0);

  // Actualizar contadores visuales en la tarjeta superior
  const totalAuditadas = Object.values(auditSessionDifferences)
    .reduce((acc, it) => acc + Object.values(it.conteosPorBodega).reduce((sum, c) => sum + c, 0), 0);
  const totalProds = Object.keys(auditSessionDifferences).length;

  const totalCountEl = document.getElementById('audit-total-count');
  if (totalCountEl) totalCountEl.textContent = totalAuditadas;
  const prodsCountEl = document.getElementById('audit-products-count');
  if (prodsCountEl) prodsCountEl.textContent = totalProds;
}

function renderAuditDifferencesPanel() {
  let panel = document.getElementById('audit-differences-panel');
  if (!panel) {
    const auditContainer = document.getElementById('tab-audit')?.querySelector('.card');
    if (!auditContainer) return;
    panel = document.createElement('div');
    panel.id = 'audit-differences-panel';
    panel.style.marginTop = '24px';
    const auditHistory = document.getElementById('audit-history');
    if (auditHistory) {
      auditContainer.insertBefore(panel, auditHistory);
    } else {
      auditContainer.appendChild(panel);
    }
  }

  const items = Object.values(auditSessionDifferences);
  if (items.length === 0) {
    panel.innerHTML = '';
    return;
  }

  // Filtrar ítems con alguna diferencia o reubicación relevante
  let rowsHtml = '';
  let discrepanciesCount = 0;

  for (const it of items) {
    const totalContado = Object.values(it.conteosPorBodega).reduce((a, b) => a + b, 0);
    const reubicado = it.totalReubicado;
    const excedente = it.totalExcedenteNeto;

    let badgeClass = 'background:#d1fae5;color:#065f46;';
    let badgeText = '✅ Cuadra Exacto';
    let causaSugerida = 'Stock en orden sin faltantes ni excedentes.';

    if (reubicado > 0 && excedente === 0) {
      badgeClass = 'background:#e0f2fe;color:#0369a1;';
      badgeText = `🔄 Reubicadas: ${reubicado} cjs`;
      causaSugerida = 'Cajas reubicadas desde otra bodega según tu elección al contar.';
    } else if (excedente > 0) {
      discrepanciesCount++;
      badgeClass = 'background:#fef3c7;color:#92400e;';
      badgeText = `📈 Sobrante: +${excedente} cjs`;
      causaSugerida = '📥 ¿Posible llegada de mercancía no registrada en sistema?';
    }

    const bodegasStr = Object.entries(it.conteosPorBodega)
      .map(([b, c]) => `${escapeAuditHtml(b)}: <strong>${c}</strong>`)
      .join(', ');

    rowsHtml += `
      <div style="padding:12px;border-bottom:1px solid #e5e7eb;display:flex;flex-direction:column;gap:4px;background:var(--card-bg);">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
          <div>
            <strong style="color:var(--text);font-size:14px;">${escapeAuditHtml(it.nombre)}</strong>
            <small style="color:var(--muted);display:block;">${escapeAuditHtml(it.codigo)} · ${escapeAuditHtml(it.marca || 'Gamesa')}</small>
          </div>
          <span style="font-size:12px;font-weight:700;padding:4px 8px;border-radius:6px;${badgeClass}">
            ${badgeText}
          </span>
        </div>
        <div style="font-size:12px;color:var(--text);margin-top:2px;">
          📍 Bodegas auditadas: ${bodegasStr} (Total contado: <strong>${totalContado}</strong> cjs)
        </div>
        <div style="font-size:12px;color:var(--muted);font-style:italic;">
          💡 Diagnóstico: ${causaSugerida}
        </div>
      </div>
    `;
  }

  panel.innerHTML = `
    <div style="border:2px solid var(--border);border-radius:10px;overflow:hidden;background:var(--card-bg);">
      <div style="padding:14px;background:var(--bg);border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;">
        <div>
          <strong style="font-size:15px;color:var(--text);display:block;">📋 Resumen de Diferencias de Auditoría</strong>
          <small style="color:var(--muted);">Auditoría continua: si cuentas de más y hay stock en otra bodega, eliges si vino de ahí, es adicional o queda pendiente.</small>
        </div>
        <button id="btn-clear-audit-session" style="padding:6px 12px;font-size:12px;background:var(--card-bg);border:1px solid var(--border);border-radius:6px;cursor:pointer;">
          🧹 Nueva Sesión
        </button>
      </div>
      <div style="max-height:350px;overflow-y:auto;">
        ${rowsHtml}
      </div>
    </div>
  `;

  document.getElementById('btn-clear-audit-session')?.addEventListener('click', () => {
    auditSessionDifferences = {};
    const totalCountEl = document.getElementById('audit-total-count');
    if (totalCountEl) totalCountEl.textContent = '0';
    const prodsCountEl = document.getElementById('audit-products-count');
    if (prodsCountEl) prodsCountEl.textContent = '0';
    renderAuditDifferencesPanel();
    showToast('🧹 Sesión de auditoría reiniciada', 'info');
  });
}

// ============================================================
// EXPONER
// ============================================================
window.normalizeAuditWarehouse      = normalizeAuditWarehouse;
window.initAuditBindings            = initAuditBindings;
window.cleanupAudit                 = cleanupAudit;
window.saveBodega                   = saveBodega;
window.hydrateAuditWarehouseOptions = hydrateAuditWarehouseOptions;
window.buscarProductoAudit          = buscarProductoAudit;
window.registrarConteo              = registrarConteo;
window.toggleQuickAuditMode         = toggleQuickAuditMode;
window.startQuickAudit              = startQuickAudit;
window.handleQuickAuditScan         = handleQuickAuditScan;
window.fetchProductDataForBodega    = fetchProductDataForBodega;
window.renderQuickAuditList         = renderQuickAuditList;
window.saveQuickAudit               = saveQuickAudit;
window.endQuickAudit                = endQuickAudit;
window.finishNormalAudit            = finishNormalAudit;
window.updateQuickAuditItemQuantity = updateQuickAuditItemQuantity;
window.seleccionarLoteAudit         = window.seleccionarLoteAudit;
window.resumenOtrasBodegasAudit     = resumenOtrasBodegasAudit;
window.pedirDecisionExcedenteAudit  = pedirDecisionExcedenteAudit;
window.renderAuditDifferencesPanel  = renderAuditDifferencesPanel;
window.recordAuditSessionItem       = recordAuditSessionItem;
window.parseAuditBoxes              = parseAuditBoxes;
window.calcularCajasAuditadas       = calcularCajasAuditadas;

console.log('✅ audit.js V3 (Por Bodega + Reubicación Inteligente) cargado correctamente');

