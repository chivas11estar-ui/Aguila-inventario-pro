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

// Fuente única de verdad — sin onAuthStateChanged propio
function getStoreId() {
  return window.PROFILE_STATE?.determinante
      || window.INVENTORY_CORE?.determinante;
}

// ============================================================
// INICIALIZACIÓN
// ============================================================
function initAuditBindings() {
  if (window.__aguilaAuditBindingsReady) return;
  window.__aguilaAuditBindingsReady = true;

  console.log('✓ [AUDIT V3] Inicializando módulo de Auditoría...');

  document.getElementById('save-warehouse-btn').onclick = saveBodega;

  document.getElementById('audit-barcode').onkeypress = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); buscarProductoAudit(); }
  };

  document.getElementById('audit-form').onsubmit = (e) => {
    e.preventDefault();
    registrarConteo();
  };

  // AG-AUDIT-PIEZAS: la conversión se muestra en vivo al teclear o al
  // usar los botones + / - (el stepper ya dispara eventos 'input').
  ['audit-boxes', 'audit-loose-pieces'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', renderAuditTotalPreview);
  });

  document.getElementById('finish-audit-btn').onclick    = finishNormalAudit;
  document.getElementById('btn-quick-audit-mode').onclick = toggleQuickAuditMode;
  document.getElementById('btn-save-quick-audit').onclick  = saveQuickAudit;
  document.getElementById('btn-cancel-quick-audit').onclick = endQuickAudit;

  // Cargar catálogo de bodegas al abrir y refrescarlo solo cuando la
  // pestaña de auditoría está activa (evita trabajo en background).
  hydrateAuditWarehouseOptions();
  window.__auditHydrateInterval = setInterval(() => {
    const auditTab = document.getElementById('tab-audit');
    if (auditTab && auditTab.classList.contains('active')) {
      hydrateAuditWarehouseOptions();
    }
  }, 10000);

  window.cleanupAudit = function() {
    if (window.__auditHydrateInterval) {
      clearInterval(window.__auditHydrateInterval);
      window.__auditHydrateInterval = null;
    }
  };

  document.addEventListener('click', (e) => {
    const tabBtn = e.target.closest('[data-tab="audit"]');
    if (tabBtn) {
      ensureManualWarehouseInput();
      setTimeout(hydrateAuditWarehouseOptions, 120);
    }
  });

  ensureManualWarehouseInput();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAuditBindings);
} else {
  initAuditBindings();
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

  const group = select.closest('.form-group');
  if (group) group.appendChild(manual);
}

// ============================================================
// FIJAR BODEGA
// ============================================================
function saveBodega() {
  const input   = document.getElementById('audit-warehouse');
  const manual  = document.getElementById('audit-warehouse-manual');
  const display = document.getElementById('current-warehouse-display');
  const valSelect = String(input?.value || '').trim();
  const valManual = String(manual?.value || '').trim();
  const val     = valSelect || valManual;

  if (!val) {
    showToast('⚠️ Selecciona una bodega de la lista o escríbela manualmente', 'warning');
    (manual || input).focus();
    return;
  }

  if (availableAuditWarehouses.length > 0 && !availableAuditWarehouses.includes(val) && val !== valManual) {
    showToast('⚠️ Selecciona una bodega válida de la lista', 'warning');
    input.focus();
    return;
  }

  currentAuditWarehouse = val;
  display.className = 'audit-warehouse-display';
  display.innerHTML = `📍 Auditando: <strong>${escapeAuditHtml(currentAuditWarehouse)}</strong>`;
  display.style.cssText = `
    background:#e0f2fe; color:#0369a1;
    padding:15px; border-radius:10px;
    border-left:5px solid #0ea5e9;
    margin-bottom:15px; font-size:14px;`;

  input.disabled = true;
  if (manual) manual.disabled = true;
  document.getElementById('save-warehouse-btn').style.display  = 'none';
  document.getElementById('finish-audit-btn').style.display    = 'block';

  showToast(`📍 Bodega fijada: ${currentAuditWarehouse}`, 'success');
  setTimeout(() => document.getElementById('audit-barcode').focus(), 300);
}

function hydrateAuditWarehouseOptions() {
  const select = document.getElementById('audit-warehouse');
  if (!select) return;

  const normFn = window.normalizarNombreBodega || (b => String(b || '').trim());
  const seen = new Set();
  const productos = window.INVENTORY_STATE?.productos || [];

  for (const p of productos) {
    const lotes = Array.isArray(p.lotes) ? p.lotes : [];
    for (const l of lotes) {
      const b = normFn(l?.bodega);
      if (b) seen.add(b);
    }

    const bodegas = Array.isArray(p.bodegas) ? p.bodegas : [];
    for (const b of bodegas) {
      const name = normFn(b?.ubicacion || b?.bodega);
      if (name) seen.add(name);
    }

    const legacyUbicacion = normFn(p?.ubicacion);
    if (legacyUbicacion) seen.add(legacyUbicacion);
  }

  const allBodegas = Array.from(seen);
  const stdList = window.BODEGAS_ESTANDAR_TODAS || [
    'Galleta 1', 'Galleta 2', 'Galleta 3', 'Galleta 4',
    'Botana 1', 'Botana 2', 'Botana 3', 'Botana 4',
    'Avena', 'Cereal', 'Dulces 1', 'Dulces 2', 'General'
  ];

  const presentStd = stdList.filter(s => allBodegas.some(b => b.toLowerCase() === s.toLowerCase()));
  const presentOcasionales = allBodegas
    .filter(b => !stdList.some(s => s.toLowerCase() === b.toLowerCase()))
    .sort((a, b) => a.localeCompare(b, 'es-MX'));

  availableAuditWarehouses = [...presentStd, ...presentOcasionales];

  const newOptionsKey = availableAuditWarehouses.join('|');
  if (newOptionsKey === window.__auditLastOptionsKey) return;
  window.__auditLastOptionsKey = newOptionsKey;

  const selectedBefore = select.value;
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
  const barcode = document.getElementById('audit-barcode').value.trim();

  if (!currentAuditWarehouse) {
    showToast('⚠️ Selecciona primero la bodega', 'warning');
    return;
  }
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

    // Buscar el lote que corresponde a esta bodega
    const lotes = producto.lotes || [];
    const lotesEnBodega = lotes.filter(l =>
      l.bodega.toLowerCase().trim() === currentAuditWarehouse.toLowerCase().trim()
    );

    document.getElementById('audit-nombre').value = producto.nombre;
    document.getElementById('audit-marca').value = producto.marca || '';
    document.getElementById('audit-piezas').value = producto.piezasPorCaja || '';

    // Calcular stock en otras bodegas
    const lotesOtrasBodegas = lotes.filter(l =>
      l.bodega.toLowerCase().trim() !== currentAuditWarehouse.toLowerCase().trim() && (parseFloat(l.stock) || 0) > 0
    );
    const stockOtrasBodegas = lotesOtrasBodegas.reduce((acc, l) => acc + (parseFloat(l.stock) || 0), 0);
    const resumenOtras = lotesOtrasBodegas.map(l => `${escapeAuditHtml(l.bodega)}: ${escapeAuditHtml(l.stock)}`).join(', ');

    if (lotesEnBodega.length === 0) {
      currentAuditLoteId = null;
      const info = document.getElementById('audit-stock-info');
      info.style.display = 'block';
      let extraHtml = '';
      if (stockOtrasBodegas > 0) {
        extraHtml = `<div class="audit-warehouse-other-notice" style="margin-top:6px;font-size:12px;color:#0369a1;background:#e0f2fe;padding:6px 8px;border-radius:6px;">
          📍 Registrado en otras bodegas (${stockOtrasBodegas} cjs total): ${resumenOtras}.<br>
          <em>Si las moviste aquí, solo cuenta y el sistema las reubicará sin duplicar.</em>
        </div>`;
      }
      info.innerHTML = `
        <div style="padding:12px;background:#fef3c7;border-left:4px solid #f59e0b;border-radius:8px;">
          <strong style="color:#92400e;">📦 ${escapeAuditHtml(producto.nombre)}</strong><br>
          <span style="font-size:13px;color:#b45309;">
            Sin stock previo registrado en "${escapeAuditHtml(currentAuditWarehouse)}".
          </span>
          ${extraHtml}
        </div>`;

      document.getElementById('audit-boxes').focus();
      return;
    }

    if (lotesEnBodega.length === 1) {
      // Un solo lote en esta bodega — seleccionar automáticamente
      currentAuditLoteId = lotesEnBodega[0].loteId;
      renderAuditStockInfo(lotesEnBodega[0]);
      document.getElementById('audit-boxes').focus();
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
  info.style.display = 'block';
  const bodega = escapeAuditHtml(lote.bodega);
  const fecha = escapeAuditHtml(lote.fechaCaducidad);
  info.innerHTML = `
    <div style="padding:12px;background:#d1fae5;border-left:4px solid #10b981;border-radius:8px;">
      <strong style="color:#065f46;">📦 Stock en sistema: ${escapeAuditHtml((window.formatCajas || (v => Number((Number(v) || 0).toFixed(2))))(lote.stock))} cajas</strong><br>
      <span style="font-size:13px;color:#047857;">
        📍 ${bodega}
        ${fecha ? ` · 📅 Vence: ${fecha}` : ''}
      </span>
    </div>`;
}

// ============================================================
// SELECTOR CUANDO HAY MÚLTIPLES LOTES EN LA BODEGA
// ============================================================
function renderAuditLoteSelector(lotes) {
  const info = document.getElementById('audit-stock-info');
  info.style.display = 'block';
  info.innerHTML = `
    <div class="audit-multi-dates-box" style="padding:12px;background:#e0f2fe;border-left:4px solid #0284c7;border-radius:8px;">
      <strong style="color:#0c4a6e;">📦 Hay ${escapeAuditHtml(lotes.length)} fechas en "${escapeAuditHtml(currentAuditWarehouse)}":</strong>
      <div style="margin-top:10px;display:flex;flex-direction:column;gap:6px;">
        ${lotes.map(l => `
          <div
            class="audit-lote-btn"
            data-lote-id="${escapeAuditHtml(l.loteId)}"
            data-stock="${escapeAuditHtml(l.stock)}"
            data-bodega="${escapeAuditHtml(l.bodega)}"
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
        `).join('')}
      </div>
    </div>`;

  // Delegación de eventos (evita inline onclick con datos sin escapar).
  info.querySelectorAll('.audit-lote-btn').forEach((btn) => {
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

  renderAuditStockInfo({ loteId, stock, bodega, fechaCaducidad: fecha });
  document.getElementById('audit-boxes').focus();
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
  const ppc = parseFloat(currentAuditProduct?.piezasPorCaja)
    || parseFloat(document.getElementById('audit-piezas')?.value) || 0;
  const resultado = calcularCajasAuditadas(
    document.getElementById('audit-boxes').value,
    document.getElementById('audit-loose-pieces').value,
    ppc
  );
  if (!resultado || resultado.error) {
    preview.style.display = 'none';
    preview.textContent = '';
    return;
  }
  const cajas = parseAuditBoxes(document.getElementById('audit-boxes').value) || 0;
  const piezas = parseAuditBoxes(document.getElementById('audit-loose-pieces').value) || 0;
  preview.style.display = 'block';
  preview.textContent = piezas > 0
    ? `Total a registrar: ${resultado.total} cajas (${cajas} cjs + ${piezas} pzs sueltas)`
    : `Total a registrar: ${resultado.total} cajas`;
}

async function registrarConteo() {
  const cajasEnteras = parseAuditBoxes(document.getElementById('audit-boxes').value) || 0;
  const piezasSueltas = parseAuditBoxes(document.getElementById('audit-loose-pieces').value) || 0;
  const piezasPorCaja = parseFloat(currentAuditProduct?.piezasPorCaja)
    || parseFloat(document.getElementById('audit-piezas')?.value) || 0;
  const resultado = calcularCajasAuditadas(
    document.getElementById('audit-boxes').value,
    document.getElementById('audit-loose-pieces').value,
    piezasPorCaja
  );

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
  const usuario = firebase.auth().currentUser?.email || 'sistema';
  const codigo = sanitizeBarcode(currentAuditProduct.codigoBarras);

  try {
    const submitBtn = document.querySelector('#audit-form button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    const loteDest = currentAuditProduct.lotes?.find(l => l.loteId === currentAuditLoteId);
    const fechaCad = loteDest?.fechaCaducidad || document.getElementById('audit-expiry-date')?.value || '';

    // Reubicación Atómica Multibodega (1 sola transacción Firebase)
    const resultado = await window.reubicarStockAuditoria({
      codigoBarras: codigo,
      bodegaDestino: currentAuditWarehouse,
      cajasContadas,
      fechaCaducidad: fechaCad,
      loteDestinoId: currentAuditLoteId
    });

    const meta = resultado.metadata;

    // Registrar en historial de auditorías
    await firebase.database().ref(`auditorias/${det}`).push({
      producto: currentAuditProduct.nombre,
      codigo,
      bodega: currentAuditWarehouse,
      loteId: meta.destLoteId,
      esperado: meta.stockDestinoPrevio,
      contado: cajasContadas,
      reubicado: meta.cajasReubicadas,
      excedenteNeto: meta.excedenteNuevo,
      origenesReubicados: meta.bodegasAfectadas,
      fecha: getLocalISOString(),
      usuario,
      modo: 'reubicacion_atomica_v3'
    });

    // Registrar en la sesión de auditoría para el panel de diferencias
    recordAuditSessionItem({
      codigo,
      nombre: currentAuditProduct.nombre,
      marca: currentAuditProduct.marca,
      bodega: currentAuditWarehouse,
      stockPrevio: meta.stockDestinoPrevio,
      contado: cajasContadas,
      reubicado: meta.cajasReubicadas,
      excedenteNeto: meta.excedenteNuevo
    });

    // Mensaje inmediato al promotor
    let toastMsg = `✅ ${escapeAuditHtml(currentAuditProduct.nombre)}: ${cajasContadas} cjs en ${escapeAuditHtml(currentAuditWarehouse)}`;
    if (piezasSueltas > 0) {
      toastMsg += ` (${cajasEnteras} cjs + ${piezasSueltas} pzs sueltas)`;
    }
    if (meta.cajasReubicadas > 0) {
      toastMsg += ` (${meta.cajasReubicadas} reubicadas de otras bodegas)`;
    }
    if (meta.excedenteNuevo > 0) {
      toastMsg += ` · Diferencia: +${meta.excedenteNuevo} cjs`;
    }
    showToast(toastMsg, 'success');

    limpiarCamposAudit();
    if (typeof window.cargarInventario === 'function') window.cargarInventario();
    renderAuditDifferencesPanel();

  } catch (e) {
    console.error('❌ Error en auditoría atómica:', e);
    showToast('❌ Error: ' + (e.message || 'Fallo de registro'), 'error');
  } finally {
    const submitBtn = document.querySelector('#audit-form button[type="submit"]');
    if (submitBtn) submitBtn.disabled = false;
  }
}

// ============================================================
// AUDITORÍA RÁPIDA
// ============================================================
function toggleQuickAuditMode() {
  isQuickAuditMode = !isQuickAuditMode;
  if (isQuickAuditMode) {
    if (!currentAuditWarehouse) {
      showToast('⚠️ Primero selecciona una bodega', 'warning');
      document.getElementById('audit-warehouse').focus();
      isQuickAuditMode = false;
      return;
    }
    startQuickAudit();
  } else {
    endQuickAudit();
  }
}

function startQuickAudit() {
  console.log('⚡ Iniciando Auditoría Rápida en:', currentAuditWarehouse);
  quickAuditItems = [];

  document.getElementById('audit-normal-form').classList.add('hidden');
  document.getElementById('audit-quick-scan-container').classList.remove('hidden');
  document.getElementById('btn-quick-audit-mode').textContent = '⏹️ Terminar Auditoría Rápida';
  document.getElementById('btn-quick-audit-mode').classList.replace('secondary', 'warning');

  renderQuickAuditList();

  window.openScanner({
    onScan: handleQuickAuditScan,
    continuous: true
  });
}

async function handleQuickAuditScan(barcode) {
  const existingItem = quickAuditItems.find(i => i.codigoBarras === barcode);

  if (existingItem) {
    existingItem.quantity++;
    showToast(`+1 ${existingItem.nombre} (${existingItem.quantity} total)`, 'info');
    renderQuickAuditList();
    return;
  }

  const productData = await fetchProductDataForBodega(barcode);
  if (productData) {
    quickAuditItems.push({ ...productData, quantity: 1 });
    showToast(`+1 ${productData.nombre}`, 'info');
  } else {
    showToast(`❌ Código ${barcode} no encontrado`, 'error');
  }
  renderQuickAuditList();
}

// Busca el lote del producto en la bodega activa
async function fetchProductDataForBodega(barcode) {
  const det = getStoreId();
  if (!det) return null;

  const safeCode = sanitizeBarcode(barcode);
  if (!safeCode) return null;

  try {
    const producto = await buscarProductoPorCodigo(barcode);
    if (!producto || !producto._exists) return null;

    // Buscar lote en la bodega activa
    const lotes = producto.lotes || [];
    const loteEnBodega = lotes.find(l =>
      l.bodega.toLowerCase().trim() === currentAuditWarehouse.toLowerCase().trim()
    );

    return {
      id:           safeCode,
      nombre:       producto.nombre,
      marca:        producto.marca,
      codigoBarras: barcode.trim(),
      stockSistema: loteEnBodega?.stock || 0,
      loteId:       loteEnBodega?.loteId || null,
      fechaCaducidad: loteEnBodega?.fechaCaducidad || ''
    };
  } catch (e) {
    return null;
  }
}

function renderQuickAuditList() {
  const container = document.getElementById('quick-audit-list');
  if (quickAuditItems.length === 0) {
    container.innerHTML = `
      <p style="text-align:center;color:#9ca3af;padding:20px;">
        Escanea productos en <strong>${escapeAuditHtml(currentAuditWarehouse)}</strong> para comenzar...
      </p>`;
    return;
  }

  container.innerHTML = quickAuditItems.map((item, index) => {
    const diferencia = item.quantity - item.stockSistema;
    const diffColor  = diferencia === 0 ? '#10b981' : diferencia > 0 ? '#f59e0b' : '#ef4444';
    const diffText   = diferencia === 0 ? '✅ Exacto'
                     : diferencia > 0  ? `+${diferencia} sobrante`
                     : `${diferencia} faltante`;

    const nombre = escapeAuditHtml(item.nombre);
    const codigo = escapeAuditHtml(item.codigoBarras);
    const stockSistema = escapeAuditHtml(item.stockSistema);

    return `
      <div style="
        display:flex;justify-content:space-between;align-items:center;
        padding:12px;border-bottom:1px solid #f3f4f6;
        background:${diferencia !== 0 ? 'rgba(245,158,11,0.05)' : 'white'};
      ">
        <div style="flex:1;">
          <strong style="color:#1f2937;">${nombre}</strong>
          <small style="color:#6b7280;display:block;">${codigo}</small>
          <small style="color:#9ca3af;">Sistema: ${(window.formatCajas || (v => Number((Number(v) || 0).toFixed(2))))(stockSistema)} cajas</small>
        </div>
        <div style="display:flex;align-items:center;gap:12px;">
          <span style="font-size:11px;color:${diffColor};font-weight:600;">${diffText}</span>
          <button data-audit-qty="-1" data-index="${index}"
            style="background:none;border:none;font-size:20px;color:#ef4444;cursor:pointer;padding:4px;">−</button>
          <span style="font-size:1.2em;font-weight:bold;min-width:30px;text-align:center;">
            ${item.quantity}
          </span>
          <button data-audit-qty="1" data-index="${index}"
            style="background:none;border:none;font-size:20px;color:#22c55e;cursor:pointer;padding:4px;">+</button>
        </div>
      </div>`;
  }).join('');

  container.querySelectorAll('button[data-audit-qty]').forEach((btn) => {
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
  if (quickAuditItems.length === 0) {
    showToast('⚠️ No hay productos en la lista', 'warning');
    return;
  }

  const det = getStoreId();
  if (!det || String(det).trim() === '') {
    if (typeof showToast === 'function') showToast('⚠️ No se identificó la determinante de tienda activa', 'error');
    return;
  }
  const usuario = firebase.auth().currentUser?.email || 'sistema';
  const RECEPTION = window.INVENTORY_CORE?.RECEPTION_WAREHOUSE || "📥 Recepción";

  showToast('💾 Procesando auditoría rápida...', 'info');

  let successCount = 0;
  let failCount = 0;

  for (const item of quickAuditItems) {
    try {
      const safeCode = sanitizeBarcode(item.codigoBarras);
      if (!safeCode) continue;

      const resultado = await window.reubicarStockAuditoria({
        codigoBarras: safeCode,
        bodegaDestino: currentAuditWarehouse,
        cajasContadas: item.quantity,
        fechaCaducidad: item.fechaCaducidad || '',
        loteDestinoId: item.loteId
      });

      const meta = resultado.metadata;

      // Registrar Historial
      await firebase.database().ref(`auditorias/${det}`).push({
        producto: item.nombre,
        codigo: item.codigoBarras,
        bodega: currentAuditWarehouse,
        loteId: meta.destLoteId,
        esperado: meta.stockDestinoPrevio,
        contado: item.quantity,
        reubicado: meta.cajasReubicadas,
        excedenteNeto: meta.excedenteNuevo,
        origenesReubicados: meta.bodegasAfectadas,
        fecha: getLocalISOString(),
        usuario,
        modo: 'rapido_reubicacion_v3'
      });

      recordAuditSessionItem({
        codigo: safeCode,
        nombre: item.nombre,
        marca: item.marca,
        bodega: currentAuditWarehouse,
        stockPrevio: meta.stockDestinoPrevio,
        contado: item.quantity,
        reubicado: meta.cajasReubicadas,
        excedenteNeto: meta.excedenteNuevo
      });

      successCount++;
    } catch (error) {
      console.error(`❌ Falló item ${item.codigoBarras}:`, error.message);
      failCount++;
    }
  }

  if (failCount === 0 && successCount > 0) {
    showToast(`✅ Auditoría Rápida completada: ${successCount} productos actualizados`, 'success');
    endQuickAudit();
    if (typeof window.cargarInventario === 'function') window.cargarInventario();
    renderAuditDifferencesPanel();
  } else if (successCount > 0 && failCount > 0) {
    showToast(`⚠️ Auditoría parcial: ${successCount} guardados / ${failCount} con error`, 'warning');
    endQuickAudit();
    if (typeof window.cargarInventario === 'function') window.cargarInventario();
    renderAuditDifferencesPanel();
  } else {
    showToast(`❌ Auditoría fallida: 0 guardados / ${failCount} con error`, 'error');
  }
}

function endQuickAudit() {
  if (window.scannerActive) window.closeScanner?.();
  isQuickAuditMode = false;
  quickAuditItems  = [];

  document.getElementById('audit-normal-form').classList.remove('hidden');
  document.getElementById('audit-quick-scan-container').classList.add('hidden');
  document.getElementById('btn-quick-audit-mode').textContent = '⚡ Activar Modo de Auditoría Rápida';
  document.getElementById('btn-quick-audit-mode').classList.replace('warning', 'secondary');
  renderQuickAuditList();
}

// ============================================================
// TERMINAR AUDITORÍA NORMAL
// ============================================================
function finishNormalAudit() {
  currentAuditWarehouse = null;
  currentAuditProduct   = null;
  currentAuditLoteId    = null;

  const warehouseInput  = document.getElementById('audit-warehouse');
  const saveBtn         = document.getElementById('save-warehouse-btn');
  const display         = document.getElementById('current-warehouse-display');
  const finishBtn       = document.getElementById('finish-audit-btn');

  warehouseInput.value    = '';
  warehouseInput.disabled = false;
  const manualInput = document.getElementById('audit-warehouse-manual');
  if (manualInput) {
    manualInput.value = '';
    manualInput.disabled = false;
  }
  saveBtn.style.display   = 'block';
  finishBtn.style.display = 'none';
  display.innerHTML       = 'Ninguna bodega seleccionada';
  display.style.cssText   = `
    padding:12px;background:var(--bg);border-radius:8px;
    color:var(--muted);text-align:center;margin-bottom:20px;`;

  limpiarCamposAudit();
  showToast('✅ Auditoría finalizada', 'success');
}

// ============================================================
// LIMPIAR CAMPOS
// ============================================================
function limpiarCamposAudit() {
  document.getElementById('audit-barcode').value  = '';
  document.getElementById('audit-boxes').value    = '';
  document.getElementById('audit-loose-pieces').value = '';
  document.getElementById('audit-nombre').value   = '';
  document.getElementById('audit-marca').value    = '';
  document.getElementById('audit-piezas').value   = '';
  document.getElementById('audit-stock-info').style.display = 'none';
  currentAuditProduct = null;
  currentAuditLoteId  = null;
  renderAuditTotalPreview();
  document.getElementById('audit-barcode').focus();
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
      totalExcedenteNeto: 0
    };
  }

  const item = auditSessionDifferences[codigo];
  item.conteosPorBodega[bodega] = contado;
  item.totalReubicado += (reubicado || 0);
  item.totalExcedenteNeto += (excedenteNeto || 0);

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
      causaSugerida = 'Cajas concentradas desde otras bodegas físicas (sin duplicar).';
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
          <small style="color:var(--muted);">Auditoría continua: el sistema reubica entre bodegas para no duplicar inventario.</small>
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
window.updateQuickAuditItemQuantity = updateQuickAuditItemQuantity;
window.seleccionarLoteAudit         = window.seleccionarLoteAudit;
window.renderAuditDifferencesPanel  = renderAuditDifferencesPanel;
window.recordAuditSessionItem       = recordAuditSessionItem;
window.parseAuditBoxes              = parseAuditBoxes;
window.calcularCajasAuditadas       = calcularCajasAuditadas;

console.log('✅ audit.js V3 (Por Bodega + Reubicación Inteligente) cargado correctamente');

