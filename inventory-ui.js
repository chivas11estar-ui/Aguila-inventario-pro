// ============================================================
// Águila Inventario Pro - Módulo: inventory-ui.js
// Fase 2 - Módulo 2.1: Inventario Inteligente por Marca
// RENDER HTML - Versión Pro Multi-Tab (Stock y Agotados)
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
        class="aguila-brand-header"
        style="
          background: ${finalBg} !important;
          color: ${finalText} !important;
          padding: 14px 16px;
          margin-bottom: 12px;
          cursor: pointer;
          display: flex;
          justify-content: space-between;
          align-items: center;
          border: 1px solid var(--border);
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
            <span style="font-size: 11px; opacity: 0.8; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em;">
              ${totales.totalProductos} productos • ${formatCajas(totales.totalCajas)} cajas
            </span>
          </div>
        </div>
        <span data-brand-arrow class="material-icons-round" style="font-size: 20px; transition: transform 0.3s; pointer-events: none;">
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

  const editAction = bodegas.length === 1 && firstBodega?.id
    ? `window.editarProducto(${firstBodegaIdArg}, ${productCodeArg})`
    : `if(typeof showToast==="function") showToast("Sin lote/bodega para editar","info")`;
  const moveAction = bodegas.length === 1 && firstBodega?.id
    ? `event.stopPropagation(); window.moverProducto && window.moverProducto(${firstBodegaIdArg}, ${productCodeArg})`
    : `if(typeof showToast==="function") showToast("Sin lote/bodega para mover","info")`;

  const tieneMuchasBodegas = bodegas.length > 1;
  const totalCajas = parseFloat(product.totalCajas || product.cajas) || 0;
  const totalPiezas = parseInt(product.totalPiezas || product.piezas || product.piezasSueltas) || 0;
  const totalAntiguo = parseFloat(product.stockTotal) || 0;
  const isOutOfStock = totalCajas <= 0 && totalPiezas <= 0 && totalAntiguo <= 0;
  
  const productName = product.nombre;

  // Calcular info de caducidad
  const expiryInfo = window.calculateExpiryInfo(product, window.BRAND_EXPIRY_CONFIG);
  
  const expiryTag = expiryInfo.text ? `
    <div style="margin-top: 6px; display: flex; align-items: center; gap: 4px;">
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
            <div style="display:grid; grid-template-columns: repeat(3, 1fr); gap:8px; margin-top:12px;">
              <div style="background:var(--surface-dim); padding:8px 6px; border-radius:12px; text-align:center; border: 1.5px solid var(--border); box-shadow: var(--shadow-sm);">
                <div style="font-size:10px; color:var(--primary); font-weight:900; text-transform:uppercase; letter-spacing:0.04em;">Día</div>
                <div style="font-size:16px; font-weight:900; color:var(--text); margin-top:2px;">${dailyDisplay}</div>
              </div>
              <div style="background:var(--surface-dim); padding:8px 6px; border-radius:12px; text-align:center; border: 1.5px solid var(--border); box-shadow: var(--shadow-sm);">
                <div style="font-size:10px; color:var(--secondary); font-weight:900; text-transform:uppercase; letter-spacing:0.04em;">Sem</div>
                <div style="font-size:16px; font-weight:900; color:var(--text); margin-top:2px;">${Math.round(Number(analytics.weekly) || 0)}</div>
              </div>
              <div style="background:var(--surface-dim); padding:8px 6px; border-radius:12px; text-align:center; border: 1.5px solid var(--border); box-shadow: var(--shadow-sm);">
                <div style="font-size:10px; color:#ec4899; font-weight:900; text-transform:uppercase; letter-spacing:0.04em;">Mes</div>
                <div style="font-size:16px; font-weight:900; color:var(--text); margin-top:2px;">${Math.round(Number(analytics.monthly) || 0)}</div>
              </div>
            </div>

            ${expiryTag}
          </div>
        </div>

        <div class="product-stock" style="background: ${isOutOfStock ? 'var(--error-container)' : 'var(--primary-container)'}; color: white; box-shadow: var(--shadow-md);">
          <div style="display: flex; flex-direction: column; align-items: center;">
            <span style="font-size: 24px; font-weight: 900;">${formatCajas(product.totalCajas)}</span>
            <span style="font-size: 10px; font-weight: 800; text-transform: uppercase; margin-top: -4px; opacity: 0.9;">cajas</span>
            <div style="width: 24px; height: 1.5px; background: rgba(255,255,255,0.3); margin: 4px 0;"></div>
            <span style="font-size: 11px; font-weight: 700;">${totalPiezas} pzs</span>
          </div>
        </div>
      </div>

      <div style="margin-top: 16px;">
        <!-- Detalle Bodegas -->
        ${tieneMuchasBodegas 
          ? renderMultipleWarehouses(product, dailyDisplay) 
          : renderSingleWarehouse(product, dailyDisplay)
        }

        <!-- Con varios lotes, cada fila muestra sus propias acciones. -->
        ${!tieneMuchasBodegas ? `
        <div style="margin-top: 16px; display: flex; gap: 10px;">
          <button 
            onclick='${editAction}'
            class="secondary"
            style="flex: 1; padding: 10px; font-size: 13px; margin: 0; background: var(--surface-container); color: var(--text);"
          >
            <span class="material-icons-round" style="font-size:18px;">edit</span>
            Editar
          </button>
          
          ${isOutOfStock ? `
            <button 
              data-resurtir
              class="primary"
              style="flex: 1.5; padding: 10px; font-size: 13px; margin: 0; background: var(--success);"
            >
              <span class="material-icons-round" style="font-size:18px;">add_shopping_cart</span>
              Resurtir
            </button>
          ` : `
            <button 
              onclick='${moveAction}'
              class="primary"
              style="flex: 1.5; padding: 10px; font-size: 13px; margin: 0;"
            >
              <span class="material-icons-round" style="font-size:18px;">sync_alt</span>
              Mover
            </button>
          `}
        </div>
        ` : `
          <div style="margin-top: 10px; color: var(--muted); font-size: 11px; font-weight: 700; text-align: center;">
            Elige Editar o Mover en el lote correspondiente
          </div>
        `}
      </div>
    </div>
  `;
}

// ============================================================
// RENDERIZAR MÚLTIPLES BODEGAS
// ============================================================
function renderMultipleWarehouses(product, salesAvg = 0) {
  const productCodeArg = window.escapeHtml(`'${window.escapeJsStr(product.codigoBarras || product.codigo || product.id || '')}'`);
  const activeBodegas = product.bodegas.filter(b => b.cajas > 0);
  const formattedSalesAvg = Math.round((Number(salesAvg) || 0) * 10) / 10;
  return `
    <details class="bodega-details" style="background: var(--surface-dim); border-radius: 12px; border: 1.5px solid var(--border); overflow: hidden;">
      <summary style="cursor: pointer; font-weight: 800; color: var(--primary); padding: 12px 14px; font-size: 13px; display: flex; align-items: center; gap: 8px;">
        <span class="material-icons-round" style="font-size:18px;">place</span>
        Ubicado en ${Number(activeBodegas.length)} bodega(s) física(s)
      </summary>
      <ul style="list-style: none; padding: 0 12px 12px 12px; margin: 0; display: flex; flex-direction: column; gap: 8px;">
        ${activeBodegas.map(bodega => {
          const loteIdArg = window.escapeHtml(`'${window.escapeJsStr(bodega.id || '')}'`);
          const bodegaExpiry = bodega.fechaCaducidad ? new Date(bodega.fechaCaducidad) : null;
          const bodegaDays = bodegaExpiry 
            ? Math.ceil((bodegaExpiry.getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24))
            : null;

          return `
            <li style="padding: 12px; background: var(--card-bg); border-radius: 10px; border: 1.5px solid var(--border); display: flex; flex-direction: column; gap: 4px; box-shadow: var(--shadow-sm);">
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <span style="font-weight: 800; color: var(--text); font-size: 14px;">${window.escapeHtml(bodega.ubicacion)}</span>
                <span style="font-weight: 900; color: var(--primary); font-size: 15px;">${formatCajas(bodega.cajas)} <small style="font-weight:700; color:var(--muted);">caj</small></span>
              </div>
              <div style="font-size: 12px; color: var(--primary); font-weight: 700;">📈 Promedio: ${formattedSalesAvg} pzs/día</div>
              ${bodegaDays !== null ? `
                <div style="font-size: 12px; color: ${bodegaDays <= 30 ? 'var(--error)' : 'var(--muted)'}; font-weight: 700; margin-top: 2px;">
                  📅 Cad. próxima: <strong style="color:var(--text);">${window.escapeHtml(bodega.fechaCaducidad)}</strong> (${bodegaDays} días)
                </div>
              ` : ''}
              ${Array.isArray(bodega.lotes) && bodega.lotes.length > 1 ? `
                <div style="font-size: 11px; color: var(--text); margin-top: 4px; display: flex; flex-wrap: wrap; gap: 6px;">
                  ${bodega.lotes.map(l => `
                    <span style="background: var(--surface-container); border: 1px solid var(--border); padding: 3px 8px; border-radius: 6px; font-weight: 700;">
                      ${formatCajas(l.cajas)} caj (${l.fechaCaducidad || 'Sin fecha'})
                    </span>
                  `).join('')}
                </div>
              ` : ''}
              <div style="display:flex; gap:8px; margin-top:8px;">
                <button
                  type="button"
                  onclick='event.stopPropagation(); window.editarProducto(${loteIdArg}, ${productCodeArg})'
                  class="secondary"
                  style="flex:1; min-height:38px; margin:0; padding:8px; font-size:12px; font-weight:700; background:var(--surface-container); color:var(--text); border:1px solid var(--border);"
                >
                  <span class="material-icons-round" style="font-size:16px;">edit</span>
                  Editar
                </button>
                <button
                  type="button"
                  onclick='event.stopPropagation(); window.moverProducto && window.moverProducto(${loteIdArg}, ${productCodeArg})'
                  class="primary"
                  style="flex:1; min-height:38px; margin:0; padding:8px; font-size:12px; font-weight:700;"
                >
                  <span class="material-icons-round" style="font-size:16px;">sync_alt</span>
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
  const bodega = bodegas[0];
  const formattedSalesAvg = Math.round((Number(salesAvg) || 0) * 10) / 10;
  if (!bodega) {
    return `
      <div class="aguila-lote-card" style="background: var(--surface-dim); border: 1.5px solid var(--border); border-radius: 13px; padding: 12px 14px;">
        <div style="font-size: 13px; color: var(--muted); font-weight: 700;">Sin bodega/lote asociado</div>
        <div style="font-size: 12px; color: var(--primary); font-weight: 700; margin-top: 4px;">Promedio de venta: ${formattedSalesAvg} pzs/día</div>
      </div>
    `;
  }
  const bodegaExpiry = bodega.fechaCaducidad ? new Date(bodega.fechaCaducidad) : null;
  const bodegaDays = bodegaExpiry 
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
        <div style="font-size: 12px; color: ${bodegaDays <= 30 ? 'var(--error)' : 'var(--muted)'}; font-weight: 700;">
          📅 Caducidad: <strong style="color:var(--text);">${window.escapeHtml(bodega.fechaCaducidad)}</strong> (${bodegaDays || '?'} días)
        </div>
      ` : ''}
    </div>
  `;
}

// ============================================================
// EDITAR PRODUCTO (GLOBAL WINDOW)
// ============================================================
window.editarProducto = async function(productId, codigoBarras = null) {
  console.log('✏️ Editando producto:', productId);

  const productos = (window.INVENTORY_STATE && window.INVENTORY_STATE.productos) || [];
  const safeCode = String(codigoBarras || '').trim();
  const product = safeCode
    ? productos.find(p => String(p.codigoBarras || p.codigo || p.id || '').trim() === safeCode && (p.id === productId || p.loteId === productId))
    : productos.find(p => p.id === productId || p.loteId === productId);

  if (!product) {
    if (typeof showToast === 'function') showToast('❌ Producto no encontrado', 'error');
    return;
  }

  if (typeof window.switchTab === 'function') window.switchTab('add');

  setTimeout(() => {
    document.getElementById('add-barcode').value = product.codigoBarras || product.codigo || product.id || '';
    document.getElementById('add-product-name').value = product.nombre || '';
    document.getElementById('add-brand').value = product.marca || '';
    document.getElementById('add-pieces-per-box').value = product.piezasPorCaja || '';
    document.getElementById('add-warehouse').value = product.ubicacion || '';
    document.getElementById('add-expiry-date').value = product.fechaCaducidad || '';
    document.getElementById('add-boxes').value = product.stockTotal || product.cajas || '';

    const formTitle = document.querySelector('#tab-add h2');
    if (formTitle) formTitle.textContent = '✏️ Editar Producto';

    const submitBtn = document.querySelector('#add-product-form button[type="submit"]');
    if (submitBtn) {
      submitBtn.textContent = '💾 Actualizar Producto';
      submitBtn.style.background = '#f59e0b';
    }

    window.EDITING_PRODUCT_ID = product.loteId || product.id || productId;
    if (typeof showToast === 'function') showToast('✏️ Editando: ' + product.nombre, 'info');
  }, 100);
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
  const allSections = document.querySelectorAll(`[data-brand-section="${window.escapeHtml(brandName)}"]`);

  console.log(`📍 Buscando secciones para marca "${brandName}":`, allSections.length, 'encontradas');

  allSections.forEach(section => {
    // Si se especificó containerId, solo actualizar si está en ese contenedor
    if (containerId && section.getAttribute('data-container') !== containerId) {
      return;
    }

    const productsList = section.querySelector('[data-products-list]');
    const arrow = section.querySelector('[data-brand-arrow]');

    console.log(`  - Actualizando lista de productos:`, !!productsList, 'arrow:', !!arrow);

    if (productsList) {
      productsList.style.display = isExpanded ? 'block' : 'none';
      console.log(`    ✅ Display cambiado a: ${isExpanded ? 'block' : 'none'}`);
    }

    if (arrow) {
      arrow.textContent = isExpanded ? 'expand_more' : 'chevron_right';
      console.log(`    Flecha cambiada a: ${isExpanded ? 'expand_more' : 'chevron_right'}`);
    }
  });
}

function applyBrandStates() {
  Object.keys(window.INVENTORY_STATE.marcasExpandidas).forEach(marca => {
    const isExpanded = window.INVENTORY_STATE.marcasExpandidas[marca];
    document.querySelectorAll(`[data-brand-section="${window.escapeHtml(marca)}"]`).forEach(section => {
      const productsList = section.querySelector('[data-products-list]');
      const arrow = section.querySelector('[data-brand-arrow]');
      if (productsList) productsList.style.display = isExpanded ? 'block' : 'none';
      if (arrow) arrow.textContent = isExpanded ? 'expand_more' : 'chevron_right';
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
    const bodegasCount = resumen.bodegas ? Object.keys(resumen.bodegas).length : 0;
    const totalCajas = typeof formatCajas === 'function' ? formatCajas(resumen.totalCajas) : (resumen.totalCajas || 0);

    kpiContainer.innerHTML = `
      <div class="inventory-kpi-card ${activeStatus === 'con-existencia' ? 'active' : ''}" data-kpi-filter="con-existencia" role="button" tabindex="0">
        <div class="kpi-top">
          <span class="material-icons-round kpi-icon" style="color: var(--success);">check_circle</span>
          <span class="kpi-badge ok">${totalCajas} caj</span>
        </div>
        <div class="kpi-value">${resumen.conExistencia || 0}</div>
        <div class="kpi-label">Con existencia</div>
      </div>

      <div class="inventory-kpi-card ${activeStatus === 'agotados' ? 'active' : ''}" data-kpi-filter="agotados" role="button" tabindex="0">
        <div class="kpi-top">
          <span class="material-icons-round kpi-icon" style="color: var(--error);">block</span>
          <span class="kpi-badge alert">0 stock</span>
        </div>
        <div class="kpi-value">${resumen.agotados || 0}</div>
        <div class="kpi-label">Agotados</div>
      </div>

      <div class="inventory-kpi-card ${activeStatus === 'caducar' ? 'active' : ''}" data-kpi-filter="caducar" role="button" tabindex="0">
        <div class="kpi-top">
          <span class="material-icons-round kpi-icon" style="color: var(--warning);">warning</span>
          ${resumen.caducados > 0 ? `<span class="kpi-badge expired">${resumen.caducados} vencidos</span>` : ''}
        </div>
        <div class="kpi-value">${caducarTotal}</div>
        <div class="kpi-label">Por caducar</div>
      </div>

      <div class="inventory-kpi-card ${activeStatus === 'todos' ? 'active' : ''}" data-kpi-filter="todos" role="button" tabindex="0">
        <div class="kpi-top">
          <span class="material-icons-round kpi-icon" style="color: var(--primary);">inventory_2</span>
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

  // 3. Renderizar Selector de Bodegas (Scroll de Píldoras)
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

  // 4. Renderizar Filtros Rápidos por Estado (Scroll de Píldoras)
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

console.log('✅ inventory-ui.js V3 (Pro Multi-Container) cargado');
