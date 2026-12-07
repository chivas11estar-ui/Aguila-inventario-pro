// ============================================================
// Águila Inventario Pro - Módulo: inventory-ui.js
// Copyright © 2026 José A. G. Betancourt
// ============================================================

// ============================================================
// RENDERIZAR INVENTARIO COMPLETO
// ============================================================
// Redondea cajas a máx. 2 decimales sin ceros sobrantes (evita 443.66999999999996)
function formatCajas(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}
window.formatCajas = formatCajas;

// Helper local para parsear YYYY-MM-DD en fecha local sin rollover y mantener timestamps ISO
function parseLocalCalendarDate(value) {
  if (!value || value === 'sin-fecha' || typeof value === 'boolean') return null;
  if (typeof window.parseLocalDate === 'function') {
    const parsed = window.parseLocalDate(value);
    return parsed && !isNaN(parsed.getTime()) ? parsed : null;
  }
  if (value instanceof Date) {
    return !isNaN(value.getTime()) ? value : null;
  }
  const raw = String(value).trim();
  if (!raw || raw.toLowerCase() === 'sin-fecha') return null;
  const ymdMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymdMatch) {
    const y = Number(ymdMatch[1]);
    const m = Number(ymdMatch[2]);
    const d = Number(ymdMatch[3]);
    const dt = new Date(y, m - 1, d);
    if (
      isNaN(dt.getTime()) ||
      dt.getFullYear() !== y ||
      dt.getMonth() !== m - 1 ||
      dt.getDate() !== d
    ) {
      return null;
    }
    return dt;
  }
  const dt = new Date(value);
  return !isNaN(dt.getTime()) ? dt : null;
}

// Helpers para resolución y gestión de lotes (R2)
function findGroupedProduct(codigoBarras) {
  const safeCode = String(codigoBarras || '').trim().toLowerCase();
  if (!safeCode) return null;
  const productos = (window.INVENTORY_STATE && window.INVENTORY_STATE.productos) || [];

  let match = productos.find(p => {
    const c = String(p.codigoBarras || p.codigo || p.id || '').trim().toLowerCase();
    return c === safeCode;
  });
  if (match && Array.isArray(match.bodegas) && match.bodegas.length > 0) {
    return match;
  }

  const filtrados = (window.INVENTORY_STATE && window.INVENTORY_STATE.productosFiltrados) || [];
  match = filtrados.find(p => {
    const c = String(p.codigoBarras || p.codigo || p.id || '').trim().toLowerCase();
    return c === safeCode;
  });
  if (match && Array.isArray(match.bodegas) && match.bodegas.length > 0) {
    return match;
  }

  if (typeof window.groupProductsByBarcode === 'function') {
    const grouped = window.groupProductsByBarcode(productos);
    match = grouped.find(p => {
      const c = String(p.codigoBarras || p.codigo || p.id || '').trim().toLowerCase();
      return c === safeCode;
    });
    if (match) return match;
  }

  return match || null;
}
window.findGroupedProduct = findGroupedProduct;

function obtenerLotesActivosProducto(product) {
  const lotes = [];
  if (!product) return lotes;
  const bodegas = Array.isArray(product.bodegas) ? product.bodegas : [];
  bodegas.forEach(b => {
    if (Array.isArray(b.lotes) && b.lotes.length > 0) {
      b.lotes.forEach(l => {
        const cajas = parseFloat(l.cajas != null ? l.cajas : l.stock) || 0;
        if (cajas > 0) {
          const ubi = b.ubicacion || b.bodega || l.ubicacion || l.bodega || 'General';
          const fecha = l.fechaCaducidad || '';
          const lId = l.id || l.loteId || `${ubi}_${fecha || 'sin-fecha'}`;
          lotes.push({
            id: lId,
            loteId: lId,
            cajas: cajas,
            piezas: parseInt(l.piezas != null ? l.piezas : l.piezasSueltas) || 0,
            fechaCaducidad: fecha,
            ubicacion: ubi
          });
        }
      });
    } else {
      const cajas = parseFloat(b.cajas != null ? b.cajas : b.stock) || 0;
      if (cajas > 0) {
        const ubi = b.ubicacion || b.bodega || 'General';
        const fecha = b.fechaCaducidad || '';
        const bId = b.id || b.loteId || `${ubi}_${fecha || 'sin-fecha'}`;
        lotes.push({
          id: bId,
          loteId: bId,
          cajas: cajas,
          piezas: parseInt(b.piezas != null ? b.piezas : b.piezasSueltas) || 0,
          fechaCaducidad: fecha,
          ubicacion: ubi
        });
      }
    }
  });
  return lotes;
}
window.obtenerLotesActivosProducto = obtenerLotesActivosProducto;

function obtenerTodosLosLotesProducto(product) {
  const lotes = [];
  if (!product) return lotes;
  const bodegas = Array.isArray(product.bodegas) ? product.bodegas : [];
  bodegas.forEach(b => {
    if (Array.isArray(b.lotes) && b.lotes.length > 0) {
      b.lotes.forEach(l => {
        const ubi = b.ubicacion || b.bodega || l.ubicacion || l.bodega || 'General';
        const fecha = l.fechaCaducidad || '';
        const lId = l.id || l.loteId || `${ubi}_${fecha || 'sin-fecha'}`;
        lotes.push({
          id: lId,
          loteId: lId,
          cajas: parseFloat(l.cajas != null ? l.cajas : l.stock) || 0,
          piezas: parseInt(l.piezas != null ? l.piezas : l.piezasSueltas) || 0,
          fechaCaducidad: fecha,
          ubicacion: ubi
        });
      });
    } else {
      const ubi = b.ubicacion || b.bodega || 'General';
      const fecha = b.fechaCaducidad || '';
      const bId = b.id || b.loteId || `${ubi}_${fecha || 'sin-fecha'}`;
      lotes.push({
        id: bId,
        loteId: bId,
        cajas: parseFloat(b.cajas != null ? b.cajas : b.stock) || 0,
        piezas: parseInt(b.piezas != null ? b.piezas : b.piezasSueltas) || 0,
        fechaCaducidad: fecha,
        ubicacion: ubi
      });
    }
  });
  return lotes;
}
window.obtenerTodosLosLotesProducto = obtenerTodosLosLotesProducto;

function renderInventoryUI(productos, targetId = 'inventory-list', options = {}) {
  try {
    const listElement = document.getElementById(targetId);
    if (!listElement) {
      console.warn(`⚠️ Elemento ${targetId} no encontrado`);
      return;
    }

    console.log(`🎨 Renderizando ${targetId}:`, productos.length, 'productos');

    // Validar que hay productos
    if (productos.length === 0) {
      const emptyMsg = targetId === 'inventory-list'
        ? '✅ Sin productos con stock disponible'
        : '✨ No hay productos agotados';

      listElement.innerHTML = `
        <p style="color: var(--muted); text-align: center; padding: 40px;">
          ${typeof window.escapeHtml === 'function' ? window.escapeHtml(emptyMsg) : emptyMsg}
        </p>
      `;
      return;
    }

    // 1. Agrupar por código de barras (omitir si ya vienen pre-agrupados)
    const productosAgrupados = options && options.isPreGrouped
      ? productos
      : (typeof window.groupProductsByBarcode === 'function' ? window.groupProductsByBarcode(productos) : productos);

    // 2. Agrupar por marca
    const productosPorMarca = window.groupProductsByBrand(productosAgrupados);

    // 3. Ordenar marcas (prioridad predefinida + marcas dinámicas)
    const priorityBrands = ['Sabritas', 'Gamesa', 'Quaker', "Sonric's", 'Cacahuates'];
    const foundBrands = Object.keys(productosPorMarca);
    const knownBrands = priorityBrands.filter(m => productosPorMarca[m]);
    const extraBrands = foundBrands
      .filter(m => !priorityBrands.includes(m) && m !== 'Otra')
      .sort((a, b) => a.localeCompare(b, 'es-MX'));
    const marcasOrdenadas = [
      ...knownBrands,
      ...extraBrands,
      ...(productosPorMarca['Otra'] ? ['Otra'] : [])
    ];

    // 4. Renderizar HTML
    let html = '';

    marcasOrdenadas.forEach(marca => {
      html += renderBrandSection(marca, productosPorMarca[marca], targetId);
    });

    listElement.innerHTML = html;

    // 5. Configurar eventos de click
    setupBrandClickEvents();

    // 6. Aplicar estados de marcas (expandidas/contraídas)
    applyBrandStates();

    console.log(`✅ ${targetId} renderizado correctamente`);
  } catch (error) {
    console.error(`❌ [RENDER ERROR] ${targetId}:`, error);
    const listElement = document.getElementById(targetId);
    if (listElement) {
      listElement.innerHTML = `
        <p style="color: var(--muted); text-align: center; padding: 40px;">
          ⚠️ Error al cargar inventario. Por favor recarga la página.
        </p>
      `;
    }
  }
}

// ============================================================
// RENDERIZAR SECCIÓN DE MARCA
// ============================================================
function renderBrandSection(marca, productos, targetId) {
  const totales = window.calculateBrandTotals(productos);
  const isExpanded = window.INVENTORY_STATE.marcasExpandidas[marca] !== false;

  // Mapa de colores por marca (Identificación Visual Rápida)
  const brandStyles = {
    'Sabritas': { bg: '#ffcc00', text: '#1a1b25' },    // Amarillo Sabritas
    'Gamesa': { bg: '#0056b3', text: '#ffffff' },      // Azul Gamesa
    'Quaker': { bg: '#e65100', text: '#ffffff' },      // Naranja Fuerte
    'Cacahuates': { bg: '#fff9c4', text: '#5d4037' },  // Crema/Café sutil
    "Sonric's": { bg: '#d81b60', text: '#ffffff' },    // Rosa Sonric's
    'default': { bg: '#0021e4', text: '#ffffff' }
  };

  const style = brandStyles[marca] || brandStyles['default'];
  const finalBg = 'var(--brand-header-bg)';
  const finalText = 'var(--text)';
  const railColor = targetId === 'inventory-list' ? style.bg : '#565e74';

  let html = `
    <div class="aguila-brand-section" data-brand-section="${window.escapeHtml(marca)}" data-container="${window.escapeHtml(targetId)}">
      <!-- Header de marca -->
      <div 
        data-brand-header 
        data-brand-name="${window.escapeHtml(marca)}"
        class="aguila-brand-header ${isExpanded ? 'expanded' : ''}"
        style="
          background: ${finalBg} !important;
          color: ${finalText} !important;
          padding: 14px 16px;
          margin-bottom: 12px;
          cursor: pointer;
          display: flex;
          justify-content: space-between;
          align-items: center;
          border: 1.5px solid var(--border);
          border-radius: 18px;
          box-shadow: var(--shadow-glass);
        "
      >
        <div style="display: flex; align-items: center; gap: 16px; pointer-events: none;">
          <span class="aguila-brand-rail" style="background:${railColor};"></span>
          <span class="material-icons-round" style="font-size: 22px; color: var(--primary); opacity: 0.9;">
            ${targetId === 'inventory-list' ? 'local_offer' : 'block'}
          </span>
          <div style="display: flex; flex-direction: column;">
            <span style="font-size: 16px; font-weight: 800; letter-spacing: -0.02em;">${window.escapeHtml(marca)}</span>
            <span class="brand-summary-badge" style="font-size: 11px; opacity: 0.85; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em;">
              ${totales.totalProductos} productos • ${formatCajas(totales.totalCajas)} cajas
            </span>
          </div>
        </div>
        <span data-brand-arrow class="material-icons-round brand-arrow-icon ${isExpanded ? 'rotated' : ''}" style="font-size: 20px; transition: transform 0.28s cubic-bezier(0.4, 0, 0.2, 1); pointer-events: none; transform: ${isExpanded ? 'rotate(0deg)' : 'rotate(-90deg)'};">
          ${isExpanded ? 'expand_more' : 'chevron_right'}
        </span>
      </div>

      <!-- Lista de productos -->
      <div 
        data-products-list 
        style="
          display: ${isExpanded ? 'block' : 'none'};
          transition: all 0.3s ease;
        "
      >
        ${productos.map(product => renderProductCard(product, targetId)).join('')}
      </div>
    </div>
  `;

  return html;
}

// ============================================================
// RENDERIZAR TARJETA DE PRODUCTO
// ============================================================

function renderProductCard(product, targetId) {
  const bodegas = Array.isArray(product.bodegas) ? product.bodegas : [];
  const firstBodega = bodegas[0] || null;
  const rawCode = product.codigoBarras || product.codigo || product.id || '';
  const productCodeArg = window.escapeHtml(`'${window.escapeJsStr(rawCode)}'`);
  const firstBodegaIdArg = window.escapeHtml(`'${window.escapeJsStr(firstBodega?.id || '')}'`);

  const activeLots = typeof obtenerLotesActivosProducto === 'function' ? obtenerLotesActivosProducto(product) : [];
  let editAction = '';
  if (activeLots.length > 1) {
    editAction = `event.stopPropagation(); window.abrirSelectorLoteEdicion(${productCodeArg})`;
  } else if (activeLots.length === 1) {
    const singleLoteId = activeLots[0].loteId || activeLots[0].id || '';
    const singleLoteIdArg = window.escapeHtml(`'${window.escapeJsStr(singleLoteId)}'`);
    editAction = `event.stopPropagation(); window.editarProducto(${singleLoteIdArg}, ${productCodeArg})`;
  } else if (firstBodega?.id) {
    editAction = `event.stopPropagation(); window.editarProducto(${firstBodegaIdArg}, ${productCodeArg})`;
  } else {
    editAction = `if(typeof showToast==="function") showToast("Sin lote/bodega para editar","info")`;
  }

  const activeBodegas = bodegas.filter(b => (parseFloat(b.cajas != null ? b.cajas : b.stock) || 0) > 0);
  const tieneMuchasBodegas = activeBodegas.length > 1;
  let moveAction = '';
  if (activeBodegas.length === 1) {
    const singleActiveBodega = activeBodegas[0];
    const singleActiveId = singleActiveBodega?.id || singleActiveBodega?.loteId || (activeLots.length === 1 ? (activeLots[0].loteId || activeLots[0].id) : '') || '';
    if (singleActiveId) {
      const singleActiveIdArg = window.escapeHtml(`'${window.escapeJsStr(singleActiveId)}'`);
      moveAction = `event.stopPropagation(); window.moverProducto && window.moverProducto(${singleActiveIdArg}, ${productCodeArg})`;
    } else {
      moveAction = `if(typeof showToast==="function") showToast("Sin lote/bodega para mover","info")`;
    }
  } else if (activeBodegas.length > 1) {
    moveAction = activeLots.length > 0
      ? `if(typeof showToast==="function") showToast("Elige Mover en el lote correspondiente","info")`
      : `if(typeof showToast==="function") showToast("Sin lote/bodega para mover","info")`;
  } else {
    moveAction = `if(typeof showToast==="function") showToast("Sin lote/bodega para mover","info")`;
  }
  const totalCajas = parseFloat(product.totalCajas || product.cajas) || 0;
  const totalPiezas = parseInt(product.totalPiezas || product.piezas || product.piezasSueltas) || 0;
  const totalAntiguo = parseFloat(product.stockTotal) || 0;
  const isOutOfStock = totalCajas <= 0 && totalPiezas <= 0 && totalAntiguo <= 0;
  
  const productName = product.nombre;

  // Calcular info de caducidad
  const expiryInfo = window.calculateExpiryInfo(product, window.BRAND_EXPIRY_CONFIG);
  
  const expiryTag = expiryInfo.text ? `
    <div class="expiry-capsule" style="margin-top: 8px; display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; border-radius: 9999px; background: ${expiryInfo.color}18; border: 1px solid ${expiryInfo.color}40;">
      <span class="material-icons-round" style="font-size: 14px; color: ${expiryInfo.color};">event_note</span>
      <span style="color: ${expiryInfo.color}; font-weight: 800; font-size: 11px; text-transform: uppercase; letter-spacing: 0.02em;">
        ${window.escapeHtml(expiryInfo.text)}
      </span>
    </div>
  ` : '';

  // Metadata Avanzada
  let analytics = { daily: 0, weekly: 0, monthly: 0 };
  const analyticsData = window.ANALYTICS_STATE?.resumen?.analyticsPerProduct || {};
  const productCode = rawCode;
  const productCodeKey = String(productCode).trim().toLowerCase();
  const productNameKey = String(productName || '').trim().toLowerCase();
  analytics = (productCode && analyticsData[productCode]) || (productCodeKey && analyticsData[productCodeKey]) || (productName && analyticsData[productName]) || (productNameKey && analyticsData[productNameKey]) || analytics;

  const dailyDisplay = Math.round((Number(analytics.daily) || 0) * 10) / 10;
  const diasInventario = dailyDisplay > 0 ? Math.ceil(totalPiezas / dailyDisplay) : 0;

  // Lógica de Colores de Estado (Indigo Horizon)
  let statusBorder = 'var(--border)';
  let statusIcon = '';
  
  if (isOutOfStock) {
    statusBorder = 'var(--error)';
  } else if (dailyDisplay > 0) {
    if (diasInventario <= 2) {
      statusBorder = 'var(--primary)'; // Pick urgente
      statusIcon = '<span class="aguila-status-badge pick" style="margin-left:8px;">Pick</span>';
    } else if (diasInventario <= 5) {
      statusBorder = 'var(--success)';
    }
  }
  if (!isOutOfStock && !statusIcon) {
    statusIcon = '<span class="aguila-status-badge ok" style="margin-left:8px;">OK</span>';
  }

  return `
    <div
      data-product-item
      data-product-name="${window.escapeHtml(productName)}"
      data-product-code="${window.escapeHtml(rawCode)}"
      class="product-card aguila-product-card"
      style="border-left: 6px solid ${statusBorder};"
    >
      <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 12px;">
        <div style="flex: 1;">
          <h4 style="margin: 0 0 8px 0; color: var(--text); font-size: 17px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.2;">
            ${window.escapeHtml(productName)} ${statusIcon}
          </h4>
          <div style="font-size: 13px; color: var(--muted); font-weight: 600; line-height: 1.4;">
            <div style="display: flex; align-items: center; gap: 6px;">
              <span class="material-icons-round" style="font-size: 15px; color: var(--primary);">qr_code_2</span>
              <span style="color: var(--text); font-weight: 700;">${window.escapeHtml(rawCode || 'N/A')}</span>
            </div>
            <div style="display: flex; align-items: center; gap: 6px; margin-top: 2px;">
              <span class="material-icons-round" style="font-size: 15px; color: var(--primary);">layers</span>
              <span style="color: var(--text); font-weight: 700;">${product.piezasPorCaja} pzs/caj</span>
            </div>

            <!-- Dashboard de Ventas Sutil (Alto Contraste) -->
            <div class="product-metrics-grid" style="display:grid; grid-template-columns: repeat(3, 1fr); gap:8px; margin-top:12px;">
              <div class="metric-chip metric-chip-day" style="background:var(--surface-dim); padding:8px 6px; border-radius:12px; text-align:center; border: 1.5px solid var(--border); box-shadow: var(--shadow-sm);">
                <div class="metric-label" style="font-size:10px; color:var(--primary); font-weight:900; text-transform:uppercase; letter-spacing:0.04em;">Día</div>
                <div class="metric-val" style="font-size:16px; font-weight:900; color:var(--text); margin-top:2px;">${dailyDisplay}</div>
              </div>
              <div class="metric-chip metric-chip-week" style="background:var(--surface-dim); padding:8px 6px; border-radius:12px; text-align:center; border: 1.5px solid var(--border); box-shadow: var(--shadow-sm);">
                <div class="metric-label" style="font-size:10px; color:var(--secondary); font-weight:900; text-transform:uppercase; letter-spacing:0.04em;">Sem</div>
                <div class="metric-val" style="font-size:16px; font-weight:900; color:var(--text); margin-top:2px;">${Math.round(Number(analytics.weekly) || 0)}</div>
              </div>
              <div class="metric-chip metric-chip-month" style="background:var(--surface-dim); padding:8px 6px; border-radius:12px; text-align:center; border: 1.5px solid var(--border); box-shadow: var(--shadow-sm);">
                <div class="metric-label" style="font-size:10px; color:#ec4899; font-weight:900; text-transform:uppercase; letter-spacing:0.04em;">Mes</div>
                <div class="metric-val" style="font-size:16px; font-weight:900; color:var(--text); margin-top:2px;">${Math.round(Number(analytics.monthly) || 0)}</div>
              </div>
            </div>

            ${expiryTag}
          </div>
        </div>

        <div class="product-stock" style="background: ${isOutOfStock ? 'var(--error-container)' : 'var(--primary-container)'}; color: white; box-shadow: var(--shadow-md);">
          <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%;">
            <span class="stock-boxes" style="font-size: 26px; font-weight: 900; line-height: 1;">${formatCajas(product.totalCajas)}</span>
            <span class="stock-label" style="font-size: 10px; font-weight: 800; text-transform: uppercase; margin-top: -2px; opacity: 0.9;">cajas</span>
            <div class="stock-divider" style="width: 28px; height: 1.5px; background: rgba(255,255,255,0.35); margin: 4px 0;"></div>
            <span class="stock-pieces" style="font-size: 11px; font-weight: 800;">${totalPiezas} pzs</span>
          </div>
        </div>
      </div>

      <div style="margin-top: 16px;">
        <!-- Detalle Bodegas -->
        ${tieneMuchasBodegas 
          ? renderMultipleWarehouses(product, dailyDisplay) 
          : renderSingleWarehouse(product, dailyDisplay)
        }

        <!-- Acciones de Edición y Stock -->
        <div class="product-actions-grid" style="margin-top: 16px; display: flex; gap: 10px;">
          <button 
            type="button"
            onclick='${editAction}'
            class="secondary btn-edit-product"
            style="flex: 1; min-height: 46px; padding: 10px 14px; font-size: 13.5px; font-weight: 800; margin: 0; background: var(--surface-container); color: var(--text); border-radius: 12px; display: inline-flex; align-items: center; justify-content: center; gap: 6px;"
          >
            <span class="material-icons-round" style="font-size:18px;">edit</span>
            Editar
          </button>
          
          ${isOutOfStock ? `
            <button 
              type="button"
              data-resurtir
              class="primary btn-resurtir-product"
              style="flex: 1.5; min-height: 46px; padding: 10px 14px; font-size: 13.5px; font-weight: 800; margin: 0; background: var(--success); color: #ffffff; border-radius: 12px; display: inline-flex; align-items: center; justify-content: center; gap: 6px;"
            >
              <span class="material-icons-round" style="font-size:18px;">add_shopping_cart</span>
              Resurtir
            </button>
          ` : `
            <button 
              type="button"
              onclick='${moveAction}'
              class="primary btn-move-product"
              style="flex: 1.5; min-height: 46px; padding: 10px 14px; font-size: 13.5px; font-weight: 800; margin: 0; border-radius: 12px; display: inline-flex; align-items: center; justify-content: center; gap: 6px;"
            >
              <span class="material-icons-round" style="font-size:18px;">sync_alt</span>
              Mover
            </button>
          `}
        </div>
        ${tieneMuchasBodegas ? `
          <div style="margin-top: 10px; color: var(--muted); font-size: 11px; font-weight: 700; text-align: center;">
            Elige Editar o Mover en el lote correspondiente
          </div>
        ` : ''}
      </div>
    </div>
  `;
}

// ============================================================
// RENDERIZAR MÚLTIPLES BODEGAS
// ============================================================
function renderMultipleWarehouses(productOrBodegas, salesAvgOrProductCode = 0) {
  let product, bodegas, rawCode, salesAvg;
  if (Array.isArray(productOrBodegas)) {
    bodegas = productOrBodegas;
    rawCode = typeof salesAvgOrProductCode === 'string' ? salesAvgOrProductCode : '';
    salesAvg = 0;
  } else {
    product = productOrBodegas || {};
    bodegas = Array.isArray(product.bodegas) ? product.bodegas : [];
    rawCode = product.codigoBarras || product.codigo || product.id || '';
    salesAvg = typeof salesAvgOrProductCode === 'number' ? salesAvgOrProductCode : 0;
  }
  const productCodeArg = window.escapeHtml(`'${window.escapeJsStr(rawCode)}'`);
  const activeBodegas = bodegas.filter(b => (b.cajas != null ? b.cajas : b.stock) > 0);
  const formattedSalesAvg = Math.round((Number(salesAvg) || 0) * 10) / 10;
  return `
    <details class="bodega-details" style="background: var(--surface-dim); border-radius: 12px; border: 1.5px solid var(--border); overflow: hidden;">
      <summary style="cursor: pointer; font-weight: 800; color: var(--primary); padding: 12px 14px; font-size: 13px; display: flex; align-items: center; gap: 8px;">
        <span class="material-icons-round" style="font-size:18px;">place</span>
        Ubicado en ${Number(activeBodegas.length)} bodega(s) física(s)
      </summary>
      <ul style="list-style: none; padding: 0 12px 12px 12px; margin: 0; display: flex; flex-direction: column; gap: 8px;">
        ${activeBodegas.map(bodega => {
          const ubi = bodega.ubicacion || bodega.bodega || 'General';
          const defaultLoteId = bodega.id || bodega.loteId || `${ubi}_${bodega.fechaCaducidad || 'sin-fecha'}`;
          const loteIdArg = window.escapeHtml(`'${window.escapeJsStr(defaultLoteId)}'`);
          const bodegaExpiry = parseLocalCalendarDate(bodega.fechaCaducidad);
          const bodegaDays = (bodegaExpiry && !isNaN(bodegaExpiry.getTime()))
            ? Math.ceil((bodegaExpiry.getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24))
            : null;
          const bodegaBoxes = formatCajas(bodega.cajas != null ? bodega.cajas : bodega.stock);

          return `
            <li style="padding: 12px; background: var(--card-bg); border-radius: 10px; border: 1.5px solid var(--border); display: flex; flex-direction: column; gap: 4px; box-shadow: var(--shadow-sm);">
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <span style="font-weight: 800; color: var(--text); font-size: 14px;">${window.escapeHtml(ubi)}</span>
                <span style="font-weight: 900; color: var(--primary); font-size: 15px;">${bodegaBoxes} <small style="font-weight:700; color:var(--muted);">caj</small></span>
              </div>
              <div style="font-size: 12px; color: var(--primary); font-weight: 700;">📈 Promedio: ${formattedSalesAvg} pzs/día</div>
              ${bodegaDays !== null ? `
                <div style="font-size: 12px; color: ${bodegaDays <= 30 ? 'var(--error)' : 'var(--muted)'}; font-weight: 700; margin-top: 2px;">
                  📅 Cad. próxima: <strong style="color:var(--text);">${window.escapeHtml(bodega.fechaCaducidad)}</strong> (${bodegaDays} días)
                </div>
              ` : ''}
              ${Array.isArray(bodega.lotes) && bodega.lotes.length > 1 ? `
                <div style="font-size: 11px; color: var(--text); margin-top: 6px; display: flex; flex-direction: column; gap: 6px;">
                  ${bodega.lotes.map(l => {
                    const lId = l.id || l.loteId || `${ubi}_${l.fechaCaducidad || 'sin-fecha'}`;
                    const lIdArg = window.escapeHtml(`'${window.escapeJsStr(lId)}'`);
                    const lCajas = formatCajas(l.cajas != null ? l.cajas : l.stock);
                    const lFecha = l.fechaCaducidad || 'Sin fecha';
                    return `
                      <div style="display:flex; justify-content:space-between; align-items:center; background: var(--surface-container); border: 1px solid var(--border); padding: 4px 8px; border-radius: 6px;">
                        <span style="font-weight: 700;">
                          ${lCajas} caj (${window.escapeHtml(lFecha)})
                        </span>
                        <button type="button" class="secondary" style="padding:2px 8px; font-size:11px; min-height:auto; margin:0;" onclick='event.stopPropagation(); window.editarProducto(${lIdArg}, ${productCodeArg})'>✏️ Editar</button>
                      </div>
                    `;
                  }).join('')}
                </div>
              ` : ''}
              <div style="display:flex; gap:8px; margin-top:10px;">
                <button
                  type="button"
                  onclick='event.stopPropagation(); window.editarProducto(${loteIdArg}, ${productCodeArg})'
                  class="secondary btn-edit-product"
                  style="flex:1; min-height:46px; margin:0; padding:10px 12px; font-size:13px; font-weight:800; background:var(--surface-container); color:var(--text); border:1px solid var(--border); border-radius:12px; display:inline-flex; align-items:center; justify-content:center; gap:6px;"
                >
                  <span class="material-icons-round" style="font-size:17px;">edit</span>
                  Editar
                </button>
                <button
                  type="button"
                  onclick='event.stopPropagation(); window.moverProducto && window.moverProducto(${loteIdArg}, ${productCodeArg})'
                  class="primary btn-move-product"
                  style="flex:1; min-height:46px; margin:0; padding:10px 12px; font-size:13px; font-weight:800; border-radius:12px; display:inline-flex; align-items:center; justify-content:center; gap:6px;"
                >
                  <span class="material-icons-round" style="font-size:17px;">sync_alt</span>
                  Mover
                </button>
              </div>
            </li>
          `;
        }).join('')}
      </ul>
    </details>
  `;
}

// ============================================================
// RENDERIZAR BODEGA ÚNICA
// ============================================================
function renderSingleWarehouse(product, salesAvg = 0) {
  const bodegas = Array.isArray(product.bodegas) ? product.bodegas : [];
  const activeBodegas = bodegas.filter(b => (parseFloat(b.cajas != null ? b.cajas : b.stock) || 0) > 0);
  const bodega = activeBodegas[0] || bodegas[0];
  const formattedSalesAvg = Math.round((Number(salesAvg) || 0) * 10) / 10;
  if (!bodega) {
    return `
      <div class="aguila-lote-card" style="background: var(--surface-dim); border: 1.5px solid var(--border); border-radius: 13px; padding: 12px 14px;">
        <div style="font-size: 13px; color: var(--muted); font-weight: 700;">Sin bodega/lote asociado</div>
        <div style="font-size: 12px; color: var(--primary); font-weight: 700; margin-top: 4px;">Promedio de venta: ${formattedSalesAvg} pzs/día</div>
      </div>
    `;
  }
  const bodegaExpiry = parseLocalCalendarDate(bodega.fechaCaducidad);
  const bodegaDays = (bodegaExpiry && !isNaN(bodegaExpiry.getTime()))
    ? Math.ceil((bodegaExpiry.getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24))
    : null;
  
  return `
    <div class="aguila-lote-card" style="display: flex; flex-direction: column; gap: 6px; background: var(--surface-dim); border: 1.5px solid var(--border); border-radius: 13px; padding: 12px 14px;">
      <div style="display: flex; justify-content: space-between; align-items: center;">
        <span style="font-size: 13px; color: var(--text); display: flex; align-items: center; gap: 6px; font-weight: 700;">
          <span class="material-icons-round" style="font-size:18px; color:var(--primary);">business</span>
          <span><strong>Bodega:</strong> ${window.escapeHtml(bodega.ubicacion)}</span>
        </span>
      </div>
      <div style="font-size: 12px; color: var(--primary); font-weight: 700;">📈 Promedio de venta: ${formattedSalesAvg} pzs/día</div>
      ${bodega.fechaCaducidad ? `
        <div style="font-size: 12px; color: ${bodegaDays !== null && bodegaDays <= 30 ? 'var(--error)' : 'var(--muted)'}; font-weight: 700;">
          📅 Caducidad: <strong style="color:var(--text);">${window.escapeHtml(bodega.fechaCaducidad)}</strong> (${bodegaDays !== null && Number.isFinite(bodegaDays) ? bodegaDays : '?'} días)
        </div>
      ` : ''}
    </div>
  `;
}

// ============================================================
// EDITAR PRODUCTO (GLOBAL WINDOW)
// ============================================================
window.editarProducto = async function(loteId, codigoBarras = null) {
  console.log('✏️ Editando producto/lote:', loteId, codigoBarras);

  const safeCodeInput = String(codigoBarras || '').trim();
  const safeLoteInput = String(loteId || '').trim();

  const productos = (window.INVENTORY_STATE && window.INVENTORY_STATE.productos) || [];
  const filtrados = (window.INVENTORY_STATE && window.INVENTORY_STATE.productosFiltrados) || [];

  let product = null;
  let targetLoteId = safeLoteInput;
  let targetBarcode = safeCodeInput;

  // 1. Si sólo se pasó un argumento y coincide con un código de barras
  if (!targetBarcode && targetLoteId) {
    const byCode = productos.find(p => String(p.codigoBarras || p.codigo || '').trim() === targetLoteId)
      || filtrados.find(p => String(p.codigoBarras || p.codigo || '').trim() === targetLoteId);
    if (byCode) {
      targetBarcode = targetLoteId;
      targetLoteId = '';
    }
  }

  // 2. Si se especificó targetLoteId, buscar el lote puntual directamente en productos planos
  let targetLot = null;
  let targetBodegaName = '';
  if (targetLoteId) {
    const directLot = productos.find(p => p.id === targetLoteId || p.loteId === targetLoteId)
      || filtrados.find(p => p.id === targetLoteId || p.loteId === targetLoteId);
    if (directLot) {
      targetLot = directLot;
      targetBodegaName = directLot.ubicacion || directLot.bodega || '';
      if (!targetBarcode) {
        targetBarcode = String(directLot.codigoBarras || directLot.codigo || directLot.id || '').trim();
      }
    }
  }

  // 3. Resolver el producto agrupado completo para obtener metadatos consistentes y bodegas
  if (targetBarcode) {
    if (typeof findGroupedProduct === 'function') {
      product = findGroupedProduct(targetBarcode);
    } else if (typeof window.findGroupedProduct === 'function') {
      product = window.findGroupedProduct(targetBarcode);
    }
  }

  if (!product && targetBarcode) {
    if (typeof window.groupProductsByBarcode === 'function') {
      const grouped = window.groupProductsByBarcode(productos);
      product = grouped.find(p => String(p.codigoBarras || p.codigo || p.id || '').trim() === targetBarcode);
    }
    if (!product) {
      product = productos.find(p => String(p.codigoBarras || p.codigo || p.id || '').trim() === targetBarcode)
        || filtrados.find(p => String(p.codigoBarras || p.codigo || p.id || '').trim() === targetBarcode);
    }
  }

  // 4. Si aún no hay producto pero hay targetLoteId
  if (!product && targetLoteId) {
    product = productos.find(p => p.id === targetLoteId || p.loteId === targetLoteId)
      || filtrados.find(p => p.id === targetLoteId || p.loteId === targetLoteId);
  }

  if (!product && !targetLot) {
    if (typeof showToast === 'function') showToast('❌ Producto no encontrado', 'error');
    return;
  }

  if (!targetBarcode) {
    targetBarcode = String(product?.codigoBarras || product?.codigo || product?.id || targetLot?.codigoBarras || '').trim();
  }

  // 5. Encontrar lotes activos del producto si no se especificó un lote puntual
  const activeLots = (product && typeof obtenerLotesActivosProducto === 'function') ? obtenerLotesActivosProducto(product) : [];
  if (!targetLoteId) {
    if (activeLots.length > 1) {
      if (typeof window.abrirSelectorLoteEdicion === 'function') {
        window.abrirSelectorLoteEdicion(targetBarcode);
        return;
      }
    } else if (activeLots.length === 1) {
      targetLoteId = activeLots[0].loteId || activeLots[0].id || '';
    } else {
      targetLoteId = product?.bodegas?.[0]?.id || product?.id || '';
    }
  }

  // 6. Si targetLot no se encontró en el paso 2, buscar dentro de product.bodegas / product.lotes
  if (!targetLot && product) {
    if (Array.isArray(product.bodegas)) {
      for (const b of product.bodegas) {
        if (b.id === targetLoteId || b.loteId === targetLoteId) {
          targetLot = b;
          targetBodegaName = b.ubicacion || b.bodega || '';
          break;
        }
        if (Array.isArray(b.lotes)) {
          const found = b.lotes.find(l => (l.id === targetLoteId || l.loteId === targetLoteId));
          if (found) {
            targetLot = found;
            targetBodegaName = b.ubicacion || b.bodega || '';
            break;
          }
        }
      }
    }
    if (!targetLot && product.lotes && typeof product.lotes === 'object' && product.lotes[targetLoteId]) {
      targetLot = product.lotes[targetLoteId];
      targetBodegaName = targetLot.bodega || targetLot.ubicacion || '';
    }
  }

  // 7. Normalizar valores para el formulario de edición
  const preBarcode = targetBarcode;
  const preName = product?.nombre || targetLot?.nombre || '';
  const preBrand = product?.marca || targetLot?.marca || '';
  const prePiezas = (product?.piezasPorCaja !== undefined && product?.piezasPorCaja !== '')
    ? product.piezasPorCaja
    : (targetLot?.piezasPorCaja || '');
  const preWarehouse = targetBodegaName || targetLot?.ubicacion || targetLot?.bodega || product?.ubicacion || product?.bodega || 'General';

  const rawDate = targetLot?.fechaCaducidad != null ? targetLot.fechaCaducidad : (product?.fechaCaducidad || '');
  const parsedDate = parseLocalCalendarDate(rawDate);
  const isDateValid = Boolean(parsedDate && !isNaN(parsedDate.getTime()));
  const preDate = isDateValid ? String(rawDate).split('T')[0] : '';

  const rawBoxes = targetLot?.cajas != null
    ? targetLot.cajas
    : (targetLot?.stock != null
      ? targetLot.stock
      : (targetLot?.stockTotal != null
        ? targetLot.stockTotal
        : (product?.cajas != null ? product.cajas : (product?.totalCajas != null ? product.totalCajas : product?.stockTotal))));
  const preBoxes = (rawBoxes !== undefined && rawBoxes !== null && rawBoxes !== '') ? rawBoxes : 0;

  const finalLoteId = targetLoteId || targetLot?.loteId || targetLot?.id || product?.id || targetBarcode;

  // Cambiar a pestaña 'add' con isEdit = true para no reiniciar campos
  if (typeof window.switchTab === 'function') {
    window.switchTab('add', true, true);
  }

  const applyFormPopulation = () => {
    const elBarcode = document.getElementById('add-barcode');
    const elName = document.getElementById('add-product-name');
    const elBrand = document.getElementById('add-brand');
    const elPiezas = document.getElementById('add-pieces-per-box');
    const elWarehouse = document.getElementById('add-warehouse');
    const elDate = document.getElementById('add-expiry-date');
    const elBoxes = document.getElementById('add-boxes');
    const elLoteId = document.getElementById('add-lote-id');

    if (elBarcode) elBarcode.value = preBarcode;
    if (elName) elName.value = preName;
    if (elBrand) elBrand.value = preBrand;
    if (elPiezas) elPiezas.value = prePiezas;
    if (elWarehouse) elWarehouse.value = preWarehouse;
    if (elDate) elDate.value = preDate;
    if (elBoxes) elBoxes.value = preBoxes;
    if (elLoteId) elLoteId.value = finalLoteId;

    const formTitle = document.querySelector('#tab-add h2');
    if (formTitle) formTitle.textContent = '✏️ Editar Producto';

    const submitBtn = document.querySelector('#add-product-form button[type="submit"]');
    if (submitBtn) {
      submitBtn.textContent = '💾 Actualizar Producto';
      submitBtn.style.background = '#f59e0b';
    }

    window.EDITING_PRODUCT_ID = finalLoteId;
    window.EDITING_LOTE_ID = finalLoteId;
  };

  applyFormPopulation();
  setTimeout(applyFormPopulation, 50);

  if (typeof showToast === 'function') {
    showToast('✏️ Editando: ' + (product.nombre || 'Producto'), 'info');
  }
};

// ============================================================
// SELECTOR MODAL INTELIGENTE DE LOTES (R2)
// ============================================================
window.abrirSelectorLoteEdicion = function(codigoBarras) {
  const safeCode = String(codigoBarras || '').trim();
  console.log('📦 Abriendo selector inteligente de lotes para:', safeCode);

  const product = (typeof findGroupedProduct === 'function') ? findGroupedProduct(safeCode) : null;
  if (!product) {
    if (typeof showToast === 'function') showToast('❌ Producto no encontrado', 'error');
    return;
  }

  let activeLots = (typeof obtenerLotesActivosProducto === 'function') ? obtenerLotesActivosProducto(product) : [];
  if (activeLots.length === 0) {
    activeLots = (typeof obtenerTodosLosLotesProducto === 'function') ? obtenerTodosLosLotesProducto(product) : [];
  }

  if (activeLots.length <= 1) {
    const singleLoteId = activeLots[0]?.loteId || activeLots[0]?.id || product.id || safeCode;
    window.editarProducto(singleLoteId, safeCode);
    return;
  }

  let modal = document.getElementById('modal-select-lote');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'modal-select-lote';
    modal.className = 'modal-overlay hidden';
    modal.style.cssText = 'display:none; position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.5); z-index:2000; align-items:center; justify-content:center;';
    modal.innerHTML = `
      <div class="modal-content card" style="max-width: 480px; width: 90%; max-height: 85vh; overflow-y: auto; padding: 22px; position: relative; border-radius: 14px; box-shadow: 0 10px 25px rgba(0,0,0,0.25);">
        <button type="button" style="position: absolute; top: 12px; right: 12px; background: none; border: none; font-size: 22px; cursor: pointer; color: var(--muted);" onclick="window.cerrarSelectorLoteEdicion()">✕</button>
        <h3 id="modal-select-lote-title" style="color: var(--primary); margin: 0 0 6px 0; font-size: 1.15em; font-weight: 800;">✏️ Seleccionar Lote a Editar</h3>
        <p id="modal-select-lote-subtitle" style="margin: 0 0 16px 0; color: var(--muted); font-size: 13px; font-weight: 600;"></p>
        <div id="modal-select-lote-items" style="display: flex; flex-direction: column; gap: 10px; margin-bottom: 16px;"></div>
        <button type="button" class="secondary" style="width: 100%; padding: 10px; font-weight: 700;" onclick="window.cerrarSelectorLoteEdicion()">✕ Cancelar</button>
      </div>
    `;
    document.body.appendChild(modal);
  }

  const titleEl = document.getElementById('modal-select-lote-title');
  if (titleEl) titleEl.textContent = '✏️ Seleccionar Lote a Editar';

  const subEl = document.getElementById('modal-select-lote-subtitle');
  if (subEl) {
    const totalCajasDisplay = typeof formatCajas === 'function' ? formatCajas(product.totalCajas || product.cajas) : (product.totalCajas || 0);
    subEl.textContent = `${product.nombre || 'Producto'} · Código: ${safeCode} · Total: ${totalCajasDisplay} caj`;
  }

  const itemsContainer = document.getElementById('modal-select-lote-items');
  if (itemsContainer) {
    itemsContainer.innerHTML = '';
    activeLots.forEach((lot) => {
      const lotDiv = document.createElement('div');
      lotDiv.className = 'modal-select-lote-card';
      lotDiv.style.cssText = 'display:flex; justify-content:space-between; align-items:center; background:var(--surface-container); border:1.5px solid var(--border); border-radius:10px; padding:12px; gap:12px; box-shadow:var(--shadow-sm); cursor:pointer;';

      const cajasFormatted = typeof formatCajas === 'function' ? formatCajas(lot.cajas) : lot.cajas;
      let fechaText = '📅 Sin fecha de caducidad';
      if (lot.fechaCaducidad && lot.fechaCaducidad !== 'sin-fecha') {
        const expDate = parseLocalCalendarDate(lot.fechaCaducidad);
        const days = (expDate && !isNaN(expDate.getTime()))
          ? Math.ceil((expDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
          : null;
        fechaText = days !== null
          ? `📅 Vence: ${lot.fechaCaducidad} (${days} días)`
          : `📅 Vence: ${lot.fechaCaducidad}`;
      }

      const icon = String(lot.ubicacion).includes('📥') ? '' : '🏢 ';

      lotDiv.innerHTML = `
        <div style="flex:1;">
          <div style="font-weight:800; font-size:14px; color:var(--text);">${icon}${typeof window.escapeHtml === 'function' ? window.escapeHtml(lot.ubicacion) : lot.ubicacion}</div>
          <div style="font-size:12px; font-weight:700; color:var(--primary); margin-top:2px;">${cajasFormatted} caj</div>
          <div style="font-size:11px; font-weight:600; color:var(--muted); margin-top:2px;">${window.escapeHtml ? window.escapeHtml(fechaText) : fechaText}</div>
        </div>
        <button type="button" class="primary" style="padding:8px 14px; font-size:12px; font-weight:800; border-radius:8px; white-space:nowrap; margin:0;">
          ✏️ Editar este
        </button>
      `;

      const editBtn = lotDiv.querySelector('button');
      if (editBtn) {
        editBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          window.cerrarSelectorLoteEdicion();
          window.editarProducto(lot.loteId || lot.id, safeCode);
        });
      }

      lotDiv.addEventListener('click', () => {
        window.cerrarSelectorLoteEdicion();
        window.editarProducto(lot.loteId || lot.id, safeCode);
      });

      itemsContainer.appendChild(lotDiv);
    });
  }

  modal.classList.remove('hidden');
  modal.style.display = 'flex';
};

window.cerrarSelectorLoteEdicion = function() {
  const modal = document.getElementById('modal-select-lote');
  if (modal) {
    modal.style.display = 'none';
    modal.classList.add('hidden');
  }
};

// ============================================================
// HELPERS UI
// ============================================================
let brandClickEventsSetup = false; // Bandera para evitar múltiples listeners

function setupBrandClickEvents() {
  if (brandClickEventsSetup) return; // Si ya se configuró, no configurar de nuevo

  // Usar delegación de eventos en el document
  document.addEventListener('click', function handleBrandClick(e) {
    // Buscar el elemento más cercano con data-brand-header
    const header = e.target.closest('[data-brand-header]');
    if (!header) return;

    const brandName = header.getAttribute('data-brand-name');
    const container = header.closest('[data-container]');
    const containerId = container ? container.getAttribute('data-container') : null;

    if (brandName) {
      console.log('🔄 Click en marca:', brandName);
      toggleBrandUI(brandName, containerId);
    }
  });

  brandClickEventsSetup = true;
  console.log('✅ Brand click events configurados');
}

function toggleBrandUI(brandName, containerId) {
  const isExpanded = window.toggleBrandState(brandName);

  // Buscar TODOS los elementos con data-brand-section que coincidan con la marca
  const allSections = Array.from(document.querySelectorAll('[data-brand-section]')).filter(
    el => el.getAttribute('data-brand-section') === brandName
  );

  console.log(`📍 Buscando secciones para marca "${brandName}":`, allSections.length, 'encontradas');

  allSections.forEach(section => {
    // Si se especificó containerId, solo actualizar si está en ese contenedor
    if (containerId && section.getAttribute('data-container') !== containerId) {
      return;
    }

    const header = section.querySelector('[data-brand-header]');
    const productsList = section.querySelector('[data-products-list]');
    const arrow = section.querySelector('[data-brand-arrow]');

    console.log(`  - Actualizando lista de productos:`, !!productsList, 'arrow:', !!arrow);

    if (header) {
      if (isExpanded) {
        header.classList.add('expanded');
      } else {
        header.classList.remove('expanded');
      }
    }

    if (productsList) {
      productsList.style.display = isExpanded ? 'block' : 'none';
      console.log(`    ✅ Display cambiado a: ${isExpanded ? 'block' : 'none'}`);
    }

    if (arrow) {
      arrow.textContent = isExpanded ? 'expand_more' : 'chevron_right';
      arrow.style.transform = isExpanded ? 'rotate(0deg)' : 'rotate(-90deg)';
      if (isExpanded) {
        arrow.classList.add('rotated');
      } else {
        arrow.classList.remove('rotated');
      }
      console.log(`    Flecha cambiada a: ${isExpanded ? 'expand_more' : 'chevron_right'}`);
    }
  });
}

function applyBrandStates() {
  Object.keys(window.INVENTORY_STATE.marcasExpandidas).forEach(marca => {
    const isExpanded = window.INVENTORY_STATE.marcasExpandidas[marca];
    Array.from(document.querySelectorAll('[data-brand-section]'))
      .filter(el => el.getAttribute('data-brand-section') === marca)
      .forEach(section => {
      const header = section.querySelector('[data-brand-header]');
      const productsList = section.querySelector('[data-products-list]');
      const arrow = section.querySelector('[data-brand-arrow]');
      if (header) {
        if (isExpanded) {
          header.classList.add('expanded');
        } else {
          header.classList.remove('expanded');
        }
      }
      if (productsList) productsList.style.display = isExpanded ? 'block' : 'none';
      if (arrow) {
        arrow.textContent = isExpanded ? 'expand_more' : 'chevron_right';
        arrow.style.transform = isExpanded ? 'rotate(0deg)' : 'rotate(-90deg)';
        if (isExpanded) {
          arrow.classList.add('rotated');
        } else {
          arrow.classList.remove('rotated');
        }
      }
    });
  });
}

function setupSearchBar() {
  if (window.SearchController) {
    window.SearchController.renderGlobalSearch('inventory-search-container');
  }
}

// ============================================================
// INICIALIZACIÓN
// ============================================================
function initInventoryUIModule() {
  console.log('📦 Inicializando módulo de inventario (UI)...');

  // Inyectar el buscador de inmediato si el contenedor existe
  if (document.getElementById('inventory-search-container')) {
    setupSearchBar();
  } else {
    // Si no existe (ej. cargando tab), reintentar en un momento
    setTimeout(setupSearchBar, 500);
  }

  // Delegación de eventos para el botón "Resurtir"
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-resurtir]');
    if (!btn) return;
    e.preventDefault();

    const card = btn.closest('[data-product-item]');
    const codigo = card?.getAttribute('data-product-code') || '';
    if (!codigo) {
      if (typeof showToast === 'function') showToast('No se pudo obtener el código de barras', 'error');
      return;
    }

    if (typeof window.switchTab === 'function') window.switchTab('refill');
    setTimeout(() => {
      const barcodeInput = document.getElementById('refill-barcode');
      if (barcodeInput) barcodeInput.value = codigo;
      if (typeof window.searchProductForRefillSafe === 'function') window.searchProductForRefillSafe(codigo);
      if (typeof window.setRefillModeSafe === 'function') window.setRefillModeSafe('entry');
    }, 100);
  });
}

// Ejecutar inicialización (maneja carga tardía)
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initInventoryUIModule);
} else {
  initInventoryUIModule();
}

// ============================================================
// RENDERIZAR PANEL SUPERIOR DE RESUMEN Y FILTROS (R2)
// ============================================================
function renderInventorySummaryUI(resumen, activeStatus = 'todos', activeBodega = 'all') {
  if (!resumen) return;

  const escape = (s) => (typeof window.escapeHtml === 'function' ? window.escapeHtml(s) : String(s || ''));

  // 1. Renderizar Badge de Tienda / Determinante
  const storeBadge = document.getElementById('inventory-store-badge');
  if (storeBadge) {
    const det = (window.INVENTORY_STATE && window.INVENTORY_STATE.determinante) || 'General';
    storeBadge.textContent = `Tienda: ${det}`;
  }

  // 2. Renderizar Tarjetas de Métricas (KPI Grid)
  const kpiContainer = document.getElementById('inventory-kpi-container');
  if (kpiContainer) {
    const caducarTotal = (resumen.proximosCaducar || 0) + (resumen.caducados || 0);
    const bodegasCount = resumen.bodegas ? Object.values(resumen.bodegas).filter(b => (parseFloat(b.cajas) || 0) > 0).length : 0;
    const totalCajas = typeof formatCajas === 'function' ? formatCajas(resumen.totalCajas) : (resumen.totalCajas || 0);

    kpiContainer.innerHTML = `
      <div class="inventory-kpi-card ${activeStatus === 'con-existencia' ? 'active' : ''}" data-kpi-filter="con-existencia" role="button" tabindex="0">
        <div class="kpi-top">
          <div class="kpi-icon-wrap kpi-icon-con-existencia">
            <span class="material-icons-round kpi-icon" style="color: var(--success);">check_circle</span>
          </div>
          <span class="kpi-badge ok">${totalCajas} caj</span>
        </div>
        <div class="kpi-value">${resumen.conExistencia || 0}</div>
        <div class="kpi-label">Con existencia</div>
      </div>

      <div class="inventory-kpi-card ${activeStatus === 'agotados' ? 'active' : ''}" data-kpi-filter="agotados" role="button" tabindex="0">
        <div class="kpi-top">
          <div class="kpi-icon-wrap kpi-icon-agotados">
            <span class="material-icons-round kpi-icon" style="color: var(--error);">block</span>
          </div>
          <span class="kpi-badge alert">0 stock</span>
        </div>
        <div class="kpi-value">${resumen.agotados || 0}</div>
        <div class="kpi-label">Agotados</div>
      </div>

      <div class="inventory-kpi-card ${activeStatus === 'caducar' ? 'active' : ''}" data-kpi-filter="caducar" role="button" tabindex="0">
        <div class="kpi-top">
          <div class="kpi-icon-wrap kpi-icon-caducar">
            <span class="material-icons-round kpi-icon" style="color: var(--warning);">warning</span>
          </div>
          ${resumen.caducados > 0 ? `<span class="kpi-badge expired">${resumen.caducados} vencidos</span>` : ''}
        </div>
        <div class="kpi-value">${caducarTotal}</div>
        <div class="kpi-label">Por caducar</div>
      </div>

      <div class="inventory-kpi-card ${activeStatus === 'todos' ? 'active' : ''}" data-kpi-filter="todos" role="button" tabindex="0">
        <div class="kpi-top">
          <div class="kpi-icon-wrap kpi-icon-todos">
            <span class="material-icons-round kpi-icon" style="color: var(--primary);">inventory_2</span>
          </div>
          <span class="kpi-badge total">${bodegasCount} bodegas</span>
        </div>
        <div class="kpi-value">${resumen.totalProductos || 0}</div>
        <div class="kpi-label">Total catálogo</div>
      </div>
    `;

    if (typeof kpiContainer.querySelectorAll === 'function') {
      kpiContainer.querySelectorAll('[data-kpi-filter]').forEach(card => {
        if (typeof card.addEventListener === 'function') {
          card.addEventListener('click', () => {
            const targetFilter = card.getAttribute('data-kpi-filter');
            if (typeof window.setInventoryStatusFilter === 'function') {
              window.setInventoryStatusFilter(targetFilter);
            }
          });
        }
      });
    }
  }

  // 3. Renderizar Selector Desplegable de Bodegas (R3)
  const warehouseSelect = document.getElementById('inventory-warehouse-select');
  if (warehouseSelect) {
    const isAll = !activeBodega || activeBodega === 'all';
    const totalCajas = typeof formatCajas === 'function' ? formatCajas(resumen.totalCajas) : (resumen.totalCajas || 0);

    const standardList = window.BODEGAS_ESTANDAR_TODAS || [
      'Galleta 1', 'Galleta 2', 'Galleta 3', 'Galleta 4',
      'Botana 1', 'Botana 2', 'Botana 3', 'Botana 4',
      'Avena', 'Cereal',
      'Dulces 1', 'Dulces 2',
      'General', '📥 Recepción'
    ];

    let selectHtml = `<option value="all">🏢 Todas las bodegas (${totalCajas} caj)</option>`;
    const renderedBodegas = new Set();

    const bodegasConMercancia = [];

    // Solo recolectar bodegas que tengan mercancía activa (cajas > 0)
    if (resumen.bodegas) {
      Object.values(resumen.bodegas).forEach(b => {
        const c = parseFloat(b.cajas) || 0;
        if (c > 0 && b.nombre) {
          bodegasConMercancia.push({
            nombre: b.nombre,
            cajas: c
          });
        }
      });
    }

    // Ordenar: primero las que están en standardList en su orden estándar, luego el resto alfabéticamente
    bodegasConMercancia.sort((a, b) => {
      const idxA = standardList.findIndex(s => s.toLowerCase() === a.nombre.toLowerCase());
      const idxB = standardList.findIndex(s => s.toLowerCase() === b.nombre.toLowerCase());
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.nombre.localeCompare(b.nombre);
    });

    bodegasConMercancia.forEach(b => {
      renderedBodegas.add(b.nombre.toLowerCase());
      const formattedBoxes = typeof formatCajas === 'function' ? formatCajas(b.cajas) : b.cajas;
      const icon = b.nombre.includes('📥') ? '' : '📍 ';
      selectHtml += `<option value="${escape(b.nombre)}">${icon}${escape(b.nombre)} (${formattedBoxes} caj)</option>`;
    });

    // Si el usuario tenía seleccionada una bodega activa puntual que temporalmente no tiene mercancía, preservarla
    if (!isAll && !renderedBodegas.has(activeBodega.toLowerCase())) {
      const icon = activeBodega.includes('📥') ? '' : '📍 ';
      selectHtml += `<option value="${escape(activeBodega)}">${icon}${escape(activeBodega)} (0 caj)</option>`;
    }

    warehouseSelect.innerHTML = selectHtml;

    const normalizedActive = String(activeBodega || 'all').toLowerCase();
    if (warehouseSelect.options && warehouseSelect.options.length) {
      let matched = false;
      for (let i = 0; i < warehouseSelect.options.length; i++) {
        const opt = warehouseSelect.options[i];
        if (opt.value.toLowerCase() === normalizedActive) {
          warehouseSelect.selectedIndex = i;
          opt.selected = true;
          matched = true;
          break;
        }
      }
      if (!matched) {
        warehouseSelect.value = 'all';
      }
    } else {
      warehouseSelect.value = activeBodega || 'all';
    }

    warehouseSelect.onchange = function(e) {
      const val = (e && e.target ? e.target.value : this.value) || 'all';
      if (typeof window.setInventoryBodegaFilter === 'function') {
        window.setInventoryBodegaFilter(val);
      }
    };
  }

  // 4. Renderizar Selector de Bodegas Legacy (Scroll de Píldoras - preservado para pruebas)
  const warehousePills = document.getElementById('inventory-warehouse-pills');
  if (warehousePills) {
    const isAll = !activeBodega || activeBodega === 'all';
    const totalCajas = typeof formatCajas === 'function' ? formatCajas(resumen.totalCajas) : (resumen.totalCajas || 0);

    let pillsHtml = `
      <button type="button" class="inventory-pill ${isAll ? 'active' : ''}" data-bodega="all">
        🏢 Todas <span class="pill-badge">${totalCajas} caj</span>
      </button>
    `;

    const bodegasArr = resumen.bodegas ? Object.values(resumen.bodegas) : [];
    bodegasArr
      .sort((a, b) => (b.cajas || 0) - (a.cajas || 0))
      .forEach(b => {
        const isSelected = !isAll && String(activeBodega).toLowerCase() === String(b.nombre).toLowerCase();
        const bCajas = typeof formatCajas === 'function' ? formatCajas(b.cajas) : (b.cajas || 0);
        pillsHtml += `
          <button type="button" class="inventory-pill ${isSelected ? 'active' : ''}" data-bodega="${escape(b.nombre)}">
            📍 ${escape(b.nombre)} <span class="pill-badge">${bCajas} caj</span>
          </button>
        `;
      });

    warehousePills.innerHTML = pillsHtml;

    if (typeof warehousePills.querySelectorAll === 'function') {
      warehousePills.querySelectorAll('[data-bodega]').forEach(btn => {
        if (typeof btn.addEventListener === 'function') {
          btn.addEventListener('click', () => {
            const b = btn.getAttribute('data-bodega');
            const nextBodega = (!isAll && String(activeBodega).toLowerCase() === String(b).toLowerCase()) ? 'all' : b;
            if (typeof window.setInventoryBodegaFilter === 'function') {
              window.setInventoryBodegaFilter(nextBodega);
            }
          });
        }
      });
    }
  }

  // 5. Renderizar Filtros Rápidos por Estado Legacy (Scroll de Píldoras - preservado para pruebas)
  const statusPills = document.getElementById('inventory-status-pills');
  if (statusPills) {
    const caducarTotal = (resumen.proximosCaducar || 0) + (resumen.caducados || 0);
    statusPills.innerHTML = `
      <button type="button" class="inventory-pill ${activeStatus === 'todos' ? 'active' : ''}" data-status="todos">
        📋 Todos (${resumen.totalProductos || 0})
      </button>
      <button type="button" class="inventory-pill ${activeStatus === 'con-existencia' ? 'active' : ''}" data-status="con-existencia">
        ✅ Con existencia (${resumen.conExistencia || 0})
      </button>
      <button type="button" class="inventory-pill ${activeStatus === 'agotados' ? 'active' : ''}" data-status="agotados">
        🚫 Agotados (${resumen.agotados || 0})
      </button>
      <button type="button" class="inventory-pill ${activeStatus === 'caducar' ? 'active' : ''}" data-status="caducar">
        ⚠️ Próximos a caducar (${caducarTotal})
      </button>
    `;

    if (typeof statusPills.querySelectorAll === 'function') {
      statusPills.querySelectorAll('[data-status]').forEach(btn => {
        if (typeof btn.addEventListener === 'function') {
          btn.addEventListener('click', () => {
            const st = btn.getAttribute('data-status');
            if (typeof window.setInventoryStatusFilter === 'function') {
              window.setInventoryStatusFilter(st);
            }
          });
        }
      });
    }
  }
}

// ============================================================
// EXPONER FUNCIONES PÚBLICAS
// ============================================================
window.renderInventoryUI = renderInventoryUI;
window.renderInventorySummaryUI = renderInventorySummaryUI;
window.setupSearchBar = setupSearchBar;
window.editarProducto = window.editarProducto;
window.abrirSelectorLoteEdicion = window.abrirSelectorLoteEdicion;
window.cerrarSelectorLoteEdicion = window.cerrarSelectorLoteEdicion;
window.renderProductCard = renderProductCard;
window.renderMultipleWarehouses = renderMultipleWarehouses;

console.log('✅ inventory-ui.js V3 (Pro Multi-Container) cargado');
