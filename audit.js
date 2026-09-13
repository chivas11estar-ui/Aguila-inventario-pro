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

    // Buscar el lote que corresponde a esta bodega
    const lotes = producto.lotes || [];
    const lotesEnBodega = lotes.filter(l =>
      l.bodega.toLowerCase().trim() === currentAuditWarehouse.toLowerCase().trim()
    );

    document.getElementById('audit-nombre').value = producto.nombre;

    if (lotesEnBodega.length === 0) {
      // Producto existe pero no tiene stock en esta bodega
      currentAuditLoteId = null;
      const info = document.getElementById('audit-stock-info');
      info.style.display = 'block';
      info.innerHTML = `
        <div style="padding:12px;background:#fef3c7;border-left:4px solid #f59e0b;border-radius:8px;">
          <strong style="color:#92400e;">⚠️ ${producto.nombre}</strong><br>
          <span style="font-size:13px;color:#b45309;">
            No hay stock registrado en "${currentAuditWarehouse}".<br>
            Si hay físicamente, ingresa la cantidad contada para crear el lote.
          </span>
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
      <strong style="color:#065f46;">📦 Stock en sistema: ${escapeAuditHtml(lote.stock)} cajas</strong><br>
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
    <div style="padding:12px;background:#e0f2fe;border-left:4px solid #0284c7;border-radius:8px;">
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
              ${escapeAuditHtml(l.stock)} cajas en sistema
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
// REGISTRAR CONTEO — Con Asignación Inteligente Atómica
// ============================================================
async function registrarConteo() {
  const cajasContadas = parseFloat(document.getElementById('audit-boxes').value);

  if (isNaN(cajasContadas) || !currentAuditProduct) {
    showToast('⚠️ Datos incompletos', 'warning');
    return;
  }

  const det = getStoreId();
  const usuario = firebase.auth().currentUser?.email || 'sistema';
  const codigo = sanitizeBarcode(currentAuditProduct.codigoBarras);
  const RECEPTION = window.INVENTORY_CORE?.RECEPTION_WAREHOUSE || "📥 Recepción";

  try {
    // 1. Obtener estado actual del producto para validaciones previas
    const producto = await buscarProductoPorCodigo(currentAuditProduct.codigoBarras);
    const lotes = producto.lotes || [];

    // Identificar lote de recepción para este producto/caducidad
    const loteActual = lotes.find(l => l.loteId === currentAuditLoteId);
    const stockActualSistema = loteActual ? parseFloat(loteActual.stock) || 0 : 0;
    const fechaCad = loteActual ? loteActual.fechaCaducidad : (document.getElementById('audit-expiry-date')?.value || '');

    let loteRecepcion = lotes.find(l => l.bodega === RECEPTION && l.fechaCaducidad === fechaCad && (parseFloat(l.stock) || 0) > 0);
    if (!loteRecepcion) {
      loteRecepcion = lotes.find(l => l.bodega === RECEPTION && (parseFloat(l.stock) || 0) > 0);
    }
    const stockRecepcion = loteRecepcion ? parseFloat(loteRecepcion.stock) || 0 : 0;

    const diferencia = cajasContadas - stockActualSistema;

    // 2. Manejo de Excedentes (Validación antes de la transacción)
    if (diferencia > stockRecepcion + 0.001) {
      const excedenteReal = diferencia - stockRecepcion;
      const msg = `⚠️ Sistema: ${stockActualSistema} en bodega + ${stockRecepcion} en recepción = ${stockActualSistema + stockRecepcion} total.\n\n` +
                  `Has contado ${cajasContadas} (${excedenteReal.toFixed(2)} cajas extra).\n\n` +
                  `¿Deseas agregar este excedente como stock nuevo o prefieres recontar?`;
      if (!confirm(msg)) return;
    }

    // 3. EJECUCIÓN TRANSACCIONAL
    let exito = false;
    let targetLoteId = currentAuditLoteId;

    if (diferencia > 0 && stockRecepcion > 0) {
      // CASO A: Hay stock en recepción para cubrir el hallazgo en bodega
      const cantidadAMover = Math.min(diferencia, stockRecepcion);

      // Si el lote destino no existe, lo creamos primero (atómico)
      if (!targetLoteId) {
          const arrival = await guardarProducto({
              codigoBarras: producto.codigoBarras,
              nombre: producto.nombre,
              marca: producto.marca,
              piezasPorCaja: producto.piezasPorCaja,
              ubicacion: currentAuditWarehouse,
              fechaCaducidad: fechaCad,
              cajas: 0 // Empezamos en 0 para que asignarStock lo llene
          });
          targetLoteId = arrival.loteId;
      }

      const res = await window.asignarStockDesdeRecepcion(codigo, currentAuditWarehouse, targetLoteId, cantidadAMover);

      if (!res || res.committed !== true || res.moved !== cantidadAMover) {
        showToast('⚠️ No se pudo completar el movimiento desde Recepción. El inventario cambió mientras realizabas la auditoría. Vuelve a intentar.', 'error');
        return;
      }

      // Si después de mover de recepción aún hay diferencia (excedente confirmado), ajustamos el remanente usando res.moved confirmado
      const diferenciaRestante = cajasContadas - (stockActualSistema + res.moved);
      if (Math.abs(diferenciaRestante) > 0.001) {
          await modificarStock(codigo, cajasContadas, 'establecer', targetLoteId);
      }
      exito = true;
    } else {
      // CASO B: Ajuste directo (No hay stock en recepción o es una resta)
      if (!targetLoteId) {
          // Crear lote nuevo si no existía
          const arrival = await guardarProducto({
              codigoBarras: producto.codigoBarras,
              nombre: producto.nombre,
              marca: producto.marca,
              piezasPorCaja: producto.piezasPorCaja,
              ubicacion: currentAuditWarehouse,
              fechaCaducidad: fechaCad,
              cajas: cajasContadas
          });
          targetLoteId = arrival.loteId;
      } else {
          await modificarStock(codigo, cajasContadas, 'establecer', targetLoteId);
      }
      exito = true;
    }

    if (exito) {
      // 4. Registrar en historial de auditoría
      await firebase.database().ref(`auditorias/${det}`).push({
        producto: producto.nombre,
        codigo,
        bodega: currentAuditWarehouse,
        loteId: targetLoteId,
        esperado: stockActualSistema,
        contado: cajasContadas,
        diferencia: cajasContadas - stockActualSistema,
        fecha: getLocalISOString(),
        usuario,
        modo: 'audit_v3_transaccional'
      });

      showToast('✅ Conteo registrado correctamente', 'success');
      limpiarCamposAudit();
      if (typeof window.cargarInventario === 'function') window.cargarInventario();
    }

  } catch (e) {
    console.error('❌ Error en auditoría:', e);
    showToast('❌ Error: ' + e.message, 'error');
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
          <small style="color:#9ca3af;">Sistema: ${stockSistema} cajas</small>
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
  const usuario = firebase.auth().currentUser?.email || 'sistema';
  const RECEPTION = window.INVENTORY_CORE?.RECEPTION_WAREHOUSE || "📥 Recepción";

  showToast('💾 Procesando auditoría rápida...', 'info');

  let successCount = 0;
  let failCount = 0;

  for (const item of quickAuditItems) {
    try {
      const safeCode = sanitizeBarcode(item.codigoBarras);
      if (!safeCode) continue;

      // 1. Obtener estado fresco del producto
      const producto = await buscarProductoPorCodigo(item.codigoBarras);
      const lotes = producto?.lotes || [];

      // Identificar stock en bodega y en recepción
      const stockActualBodega = item.loteId
          ? (lotes.find(l => l.loteId === item.loteId)?.stock || 0)
          : 0;

      const fechaCad = item.fechaCaducidad || (lotes.length > 0 ? lotes[0].fechaCaducidad : '');
      let loteRecepcion = lotes.find(l => l.bodega === RECEPTION && l.fechaCaducidad === fechaCad && (parseFloat(l.stock) || 0) > 0);
      if (!loteRecepcion) {
        loteRecepcion = lotes.find(l => l.bodega === RECEPTION && (parseFloat(l.stock) || 0) > 0);
      }
      const stockRecepcion = loteRecepcion ? parseFloat(loteRecepcion.stock) || 0 : 0;

      const diferencia = item.quantity - stockActualBodega;
      let targetLoteId = item.loteId;

      // 2. Ejecución Transaccional por Item
      if (diferencia > 0 && stockRecepcion > 0) {
        // Mover de recepción lo que se encontró en bodega
        const cantidadAMover = Math.min(diferencia, stockRecepcion);

        if (!targetLoteId) {
          const arrival = await guardarProducto({
            codigoBarras: item.codigoBarras,
            nombre: item.nombre,
            marca: item.marca,
            piezasPorCaja: producto?.piezasPorCaja || 24,
            ubicacion: currentAuditWarehouse,
            fechaCaducidad: fechaCad,
            cajas: 0
          });
          targetLoteId = arrival.loteId;
        }

        const res = await window.asignarStockDesdeRecepcion(safeCode, currentAuditWarehouse, targetLoteId, cantidadAMover);

        if (!res || res.committed !== true || res.moved !== cantidadAMover) {
          throw new Error('No se pudo completar el movimiento desde Recepción. El inventario cambió mientras realizabas la auditoría. Vuelve a intentar.');
        }

        const finalExpected = stockActualBodega + res.moved;
        if (Math.abs(item.quantity - finalExpected) > 0.001) {
          await modificarStock(safeCode, item.quantity, 'establecer', targetLoteId);
        }
      } else {
        // Ajuste directo (sin recepción)
        if (!targetLoteId) {
          const arrival = await guardarProducto({
            codigoBarras: item.codigoBarras,
            nombre: item.nombre,
            marca: item.marca,
            piezasPorCaja: producto?.piezasPorCaja || 24,
            ubicacion: currentAuditWarehouse,
            fechaCaducidad: fechaCad,
            cajas: item.quantity
          });
          targetLoteId = arrival.loteId;
        } else {
          await modificarStock(safeCode, item.quantity, 'establecer', targetLoteId);
        }
      }

      // 3. Registrar Historial (No crítico)
      await firebase.database().ref(`auditorias/${det}`).push({
        producto: item.nombre,
        codigo: item.codigoBarras,
        bodega: currentAuditWarehouse,
        loteId: targetLoteId,
        esperado: stockActualBodega,
        contado: item.quantity,
        diferencia: item.quantity - stockActualBodega,
        fecha: getLocalISOString(),
        usuario,
        modo: 'rapido_transaccional'
      });

      successCount++;
    } catch (error) {
      console.error(`❌ Falló item ${item.codigoBarras}:`, error.message);
      failCount++;
    }
  }

  if (failCount === 0 && successCount > 0) {
    showToast(`✅ Auditoría Rápida completada: ${successCount} PASS / 0 FAIL`, 'success');
    endQuickAudit();
    if (typeof window.cargarInventario === 'function') window.cargarInventario();
  } else if (successCount > 0 && failCount > 0) {
    showToast(`⚠️ Auditoría parcial: ${successCount} PASS / ${failCount} FAIL. No se pudo completar el movimiento desde Recepción para algunos productos.`, 'warning');
    endQuickAudit();
    if (typeof window.cargarInventario === 'function') window.cargarInventario();
  } else {
    showToast(`❌ Auditoría fallida: 0 PASS / ${failCount} FAIL. No se pudo completar el movimiento desde Recepción. El inventario cambió mientras realizabas la auditoría. Vuelve a intentar.`, 'error');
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
  document.getElementById('audit-nombre').value   = '';
  document.getElementById('audit-stock-info').style.display = 'none';
  currentAuditProduct = null;
  currentAuditLoteId  = null;
  document.getElementById('audit-barcode').focus();
}

// ============================================================
// EXPONER
// ============================================================
window.updateQuickAuditItemQuantity = updateQuickAuditItemQuantity;
window.seleccionarLoteAudit         = window.seleccionarLoteAudit;

console.log('✅ audit.js V3 (Por Bodega) cargado correctamente');
