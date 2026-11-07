// ============================================
// ARCHIVO: analytics-ui.js (COMPLETO Y CORREGIDO)
// ============================================

window.renderAnalyticsUI = function() {
    const container = document.getElementById('stats-container');
    if (!container) {
        console.error('Contenedor stats-container no encontrado');
        return;
    }

    // Obtener datos del estado global
    const res = window.ANALYTICS_STATE?.resumen || {};
    const movs = window.ANALYTICS_STATE?.movimientos || [];

    // Preparar datos para las metricas
    const analyticsData = {
        refillsToday: res.totalRellenosHoy || 0,
        boxesMoved: res.cajasMovidasHoy || 0,
        audits: res.auditoriasHoy || 0,
        totalProducts: res.productosDistintos || 0,
        refillAverages: res.dailyAveragePiecesPerProduct || []
    };

    container.innerHTML = `
        <div class="analytics-walmart">
            ${createMetricsGrid(analyticsData)}
            ${createTopByBrandSection(analyticsData.refillAverages)}
            ${createProductSearchSection()}
            <button id="btn-generate-top-sellers" class="btn-main mt-4">&#128203; Ver Reporte Completo</button>
            <div id="top-sellers-container"></div>
        </div>
    `;

    // Asignar evento al boton de reporte
    const btn = document.getElementById('btn-generate-top-sellers');
    if (btn && typeof window.generateAndRenderTop10 === 'function') {
        btn.addEventListener('click', window.generateAndRenderTop10);
    }
};

/**
 * Crea el grid 2x2 de metricas principales.
 */
function createMetricsGrid(data) {
    return `
        <div class="metrics-grid">
            <div class="metric-card">
                <span class="material-icons-round" style="color:var(--primary);margin-bottom:8px;">autorenew</span>
                <span class="metric-value">${data.refillsToday}</span>
                <span class="metric-label">Rellenos Hoy</span>
            </div>
            <div class="metric-card">
                <span class="material-icons-round" style="color:var(--primary);margin-bottom:8px;">inventory_2</span>
                <span class="metric-value">${data.boxesMoved}</span>
                <span class="metric-label">Cajas Movidas</span>
            </div>
            <div class="metric-card">
                <span class="material-icons-round" style="color:var(--success);margin-bottom:8px;">fact_check</span>
                <span class="metric-value">${data.audits}</span>
                <span class="metric-label">Auditorías</span>
            </div>
            <div class="metric-card">
                <span class="material-icons-round" style="color:var(--success);margin-bottom:8px;">sell</span>
                <span class="metric-value">${data.totalProducts}</span>
                <span class="metric-label">Productos</span>
            </div>
        </div>
    `;
}

/**
 * Crea la seccion "Top 3 por Marca"
 */
function createTopByBrandSection(refillAverages) {
    if (!refillAverages || refillAverages.length === 0) {
        return `
            <div class="top-by-brand">
                <h2>&#127942; Top 3 por Marca</h2>
                <p style="text-align: center; color: var(--muted);">No hay datos disponibles</p>
            </div>
        `;
    }

    // Agrupar por marca usando datos de movimientos y cruce con inventario
    const movimientos = window.ANALYTICS_STATE?.movimientos || [];
    const baseDate = new Date();
    const hace30Base = new Date(baseDate);
    hace30Base.setDate(hace30Base.getDate() - 29);
    const hace30BaseStr = typeof window.getLocalDateString === 'function' ? window.getLocalDateString(hace30Base) : (typeof getLocalDateString === 'function' ? getLocalDateString(hace30Base) : hace30Base.toISOString().slice(0, 10));
    const last30DateKeys = getRecentAnalyticsDateKeys(30, baseDate);

    const movimientos30Dias = movimientos.filter((m) => {
        const dKey = getAnalyticsMovementDateKey(m);
        return last30DateKeys.has(dKey) || (dKey && dKey >= hace30BaseStr);
    });
    const productosPorMarca = {};

    movimientos30Dias.forEach(m => {
        if (m.tipo !== 'salida' && m.tipo !== 'entrada_directa_anaquel') return;
        
        // Intentar obtener datos mas recientes del inventario cargado (que ya vienen desencriptados)
        const mCode = String(m.productoCodigo || m.codigoBarra || '').trim().toLowerCase();
        let mName = String(m.productoNombre || '').trim();
        if (typeof window.decryptData === 'function') {
            mName = window.decryptData(mName) || mName;
        }
        const mNameLower = mName.toLowerCase();
        const productInInventory = window.INVENTORY_STATE?.productos?.find(p => {
            const pCode = String(p.codigoBarras || p.codigo || p.id || '').trim().toLowerCase();
            let pName = String(p.nombre || '').trim();
            if (typeof window.decryptData === 'function') {
                pName = window.decryptData(pName) || pName;
            }
            const pNameLower = pName.toLowerCase();
            return (mCode && pCode && pCode === mCode) || (mNameLower && pNameLower && pNameLower === mNameLower);
        });
        
        // RECUPERAR Y DESENCRIPTAR (Fallback a datos de movimiento si no esta en inventario local)
        let marca = productInInventory ? productInInventory.marca : m.marca || 'SIN MARCA';
        let producto = productInInventory ? productInInventory.nombre : m.productoNombre || 'Desconocido';

        // Doble capa de seguridad: asegurar desencriptacion si los datos vienen de m (movimiento)
        if (typeof window.decryptData === 'function') {
            marca = window.decryptData(marca) || marca;
            producto = window.decryptData(producto) || producto;
        }
        
        if (!productosPorMarca[marca]) {
            productosPorMarca[marca] = {};
        }
        
        const codigo = m.productoCodigo || m.codigoBarra || (productInInventory ? (productInInventory.codigoBarras || productInInventory.codigo || productInInventory.id) : '');
        const prodKey = String(codigo || producto).trim().toLowerCase();

        if (!productosPorMarca[marca][prodKey]) {
            productosPorMarca[marca][prodKey] = {
                nombre: producto,
                codigo: codigo,
                piezas: 0,
                earliestDateKey: null
            };
        }
        
        const parsedPieces = parseInt(m.piezasMovidas, 10);
        const pieces = (!Number.isNaN(parsedPieces) && parsedPieces > 0)
            ? parsedPieces
            : Math.round((parseFloat(m.cajasMovidas) || 0) * (parseInt(m.piezasPorCaja, 10) || 1));
        productosPorMarca[marca][prodKey].piezas += pieces;
        const movDateKey = getAnalyticsMovementDateKey(m);
        if (movDateKey) {
            if (!productosPorMarca[marca][prodKey].earliestDateKey || movDateKey < productosPorMarca[marca][prodKey].earliestDateKey) {
                productosPorMarca[marca][prodKey].earliestDateKey = movDateKey;
            }
        }
    });

    const analytics = window.ANALYTICS_STATE?.resumen?.analyticsPerProduct || {};
    const hoyStr = typeof window.getLocalDateString === 'function' ? window.getLocalDateString(new Date()) : new Date().toISOString().slice(0, 10);
    const calcDaysFn = window.calculateActiveCalendarDays || ((first, today) => {
        if (!first || !today) return 1;
        if (first > today) return 1;
        const parts1 = String(first).split('-').map(Number);
        const parts2 = String(today).split('-').map(Number);
        if (parts1.length !== 3 || parts2.length !== 3 || parts1.some(isNaN) || parts2.some(isNaN)) return 1;
        const diff = Math.round((Date.UTC(parts2[0], parts2[1] - 1, parts2[2]) - Date.UTC(parts1[0], parts1[1] - 1, parts1[2])) / (24 * 60 * 60 * 1000));
        return Math.min(30, Math.max(1, diff + 1));
    });

    // Generar HTML para cada marca
    let brandGroupsHTML = '';
    const medals = ['&#129351;', '&#129352;', '&#129353;'];

    for (const brandName in productosPorMarca) {
        const productos = Object.values(productosPorMarca[brandName])
            .map(p => {
                const codeKey = String(p.codigo || '').trim().toLowerCase();
                const nameKey = String(p.nombre || '').trim().toLowerCase();
                const stats = (codeKey && analytics[codeKey]) || (nameKey && analytics[nameKey]) || (p.nombre && analytics[p.nombre]);
                let daily;
                if (stats && (stats.daily !== undefined && stats.daily !== null)) {
                    daily = Math.round((Number(stats.daily) || 0) * 10) / 10;
                } else {
                    const activeDays = 30; // Promedio diario = mensual / 30 días del mes
                    daily = p.piezas > 0 ? Math.round(((p.piezas || 0) / activeDays) * 10) / 10 : 0;
                }
                return { ...p, daily };
            })
            .sort((a, b) => b.daily - a.daily || b.piezas - a.piezas)
            .slice(0, 3);

        if (productos.length > 0) {
            brandGroupsHTML += `
                <div class="brand-group">
                    <h3>${window.escapeHtml(brandName)}</h3>
                    ${productos.map((p, index) => {
                        return `
                            <div>
                                ${medals[index]} ${window.escapeHtml(p.nombre)} - <strong>${p.daily} pzs/dia</strong>
                            </div>
                        `;
                    }).join('')}
                </div>
            `;
        }
    }

    return `
        <div class="top-by-brand">
            <h2><span class="material-icons-round" style="vertical-align:middle;color:var(--primary);">workspace_premium</span> Top 3 por Marca</h2>
            ${brandGroupsHTML}
        </div>
    `;
}

/**
 * Crea la seccion del buscador
 */
function createProductSearchSection() {
    return `
        <div class="product-search">
            <h2><span class="material-icons-round" style="vertical-align:middle;color:var(--primary);">manage_search</span> Buscar Producto Individual</h2>
            <div class="search-controls">
                <button onclick="openProductScanner()"><span class="material-icons-round">qr_code_scanner</span></button>
                <input type="text" id="search-input" placeholder="Nombre o código de barras...">
                <button onclick="searchProduct()"><span class="material-icons-round">search</span></button>
            </div>
            <div id="search-results-container"></div>
        </div>
    `;
}

/**
 * Abre el escaner
 */
window.openProductScanner = function() {
    if (typeof window.openScanner === 'function') {
        window.showToast && window.showToast('Abriendo escáner...', 'info');
        window.openScanner((codigo) => {
            const input = document.getElementById('search-input');
            if (input) {
                input.value = codigo;
                searchProduct();
            }
        });
    } else {
        window.showToast && window.showToast('Escáner no disponible', 'error');
        console.error('window.openScanner no esta definida');
    }
};



/**
 * Renderiza resultado de busqueda
 */
function renderSearchResult(data) {
    const container = document.getElementById('search-results-container');
    if (!container) return;

    if (!data) {
        container.innerHTML = `
            <div class="search-result-card-empty" style="background: var(--surface-dim); color: var(--muted); border-radius: 16px; padding: 24px; border: 1px solid var(--border); text-align: center;">
                &#128269; Producto no encontrado
            </div>
        `;
        return;
    }

    container.innerHTML = `
        <div class="search-result-card" style="background: var(--primary); color: var(--on-primary); border-radius: 16px; padding: 24px; border: none; position: relative; overflow: hidden;">
            <h3 style="color: var(--on-primary);">${window.escapeHtml(data.nombre)}</h3>
            <p class="brand-code" style="color: var(--on-primary); opacity: 0.8;">${window.escapeHtml(data.marca)} - ${window.escapeHtml(data.codigo)}</p>
            <div class="result-metrics">
                <div class="metric-display daily-metric" style="background: rgba(255,255,255,0.12); color: white;">
                    <span class="metric-value">${Number(data.piezasPorDia)}</span>
                    <span class="metric-label">pzs/dia</span>
                </div>
                <div class="metric-display daily-metric" style="background: rgba(255,255,255,0.12); color: white;">
                    <span class="metric-value">${Number(data.piezasSemana || Math.round((data.piezasPorDia || 0) * 7))}</span>
                    <span class="metric-label">pzs/sem</span>
                </div>
                <div class="metric-display monthly-metric" style="background: rgba(255,255,255,0.12); color: white;">
                    <span class="metric-value">${Number(data.promedioMensual)}</span>
                    <span class="metric-label">pzs/mes (est.)</span>
                </div>
            </div>
            <p class="info-text" style="color: var(--on-primary); opacity: 0.7;">*Cálculos basados en salidas de los últimos 30 días</p>
        </div>
    `;
}

console.log('analytics-ui.js (Estilo Walmart) cargado correctamente');
// Override V3: buscar primero en inventario y usar estadistica por codigo de barras.
window.searchProduct = function() {
    const query = document.getElementById('search-input')?.value.trim().toLowerCase();
    if (!query) {
        window.showToast && window.showToast('Escribe algo para buscar', 'warning');
        return;
    }

    const movimientos = window.ANALYTICS_STATE?.movimientos || [];
    const inventario = window.INVENTORY_STATE?.productos || [];

    const productFromInventory = inventario.find(p => {
        const nombre = String(p.nombre || '').toLowerCase();
        const codigo = String(p.codigoBarras || p.codigo || p.id || '').toLowerCase();
        return (nombre && nombre.includes(query)) || (codigo && codigo.includes(query));
    });

    const productFromMovement = movimientos.find(m => {
        let nombre = String(m.productoNombre || '').trim();
        let codigo = String(m.productoCodigo || m.codigoBarra || '').trim().toLowerCase();
        if (typeof window.decryptData === 'function') {
            nombre = window.decryptData(nombre) || nombre;
        }
        const nombreLower = nombre.toLowerCase();
        return (nombreLower && nombreLower.includes(query)) || (codigo && codigo.includes(query));
    });

    const productInfo = productFromInventory || (productFromMovement ? {
        nombre: (typeof window.decryptData === 'function' ? window.decryptData(productFromMovement.productoNombre) : productFromMovement.productoNombre) || productFromMovement.productoNombre,
        marca: (typeof window.decryptData === 'function' ? window.decryptData(productFromMovement.marca) : productFromMovement.marca) || productFromMovement.marca,
        codigoBarras: productFromMovement.productoCodigo || productFromMovement.codigoBarra
    } : null);

    if (!productInfo) {
        renderSearchResult(null);
        return;
    }

    const productName = productInfo.nombre || productInfo.productoNombre;
    const productCode = productInfo.codigoBarras || productInfo.productoCodigo || productInfo.codigoBarra || '';
    const analytics = window.ANALYTICS_STATE?.resumen?.analyticsPerProduct || {};
    const codeKey = String(productCode).trim().toLowerCase();
    const nameKey = String(productName).trim().toLowerCase();
    const stats = (codeKey && analytics[codeKey]) || (nameKey && analytics[nameKey]) || calculateProductStatsFromMovements(productCode, productName, movimientos);

    renderSearchResult({
        nombre: productName,
        marca: productInfo.marca || 'N/A',
        codigo: productCode,
        piezasPorDia: Math.round(Number(stats.daily || 0) * 10) / 10,
        promedioMensual: Math.round(Number(stats.monthly || 0)),
        piezasSemana: Math.round(Number(stats.weekly || 0))
    });
};

function getAnalyticsLocalDateKey(fecha) {
    if (!fecha) return '';
    if (typeof window.analyticsDateKey === 'function') return window.analyticsDateKey(fecha);
    if (typeof window.isoToLocalDate === 'function') return window.isoToLocalDate(fecha);
    const d = new Date(fecha);
    if (Number.isNaN(d.getTime())) return '';
    return typeof window.getLocalDateString === 'function' ? window.getLocalDateString(d) : (typeof getLocalDateString === 'function' ? getLocalDateString(d) : d.toISOString().slice(0, 10));
}

function getAnalyticsMovementDateValue(m) {
    return m?.fecha || m?.timestamp || m?.createdAt || m?.date || '';
}

function getAnalyticsMovementDateKey(m) {
    return getAnalyticsLocalDateKey(getAnalyticsMovementDateValue(m));
}

function getRecentAnalyticsDateKeys(days, baseDate = new Date()) {
    const keys = new Set();
    for (let i = 0; i < days; i++) {
        const d = new Date(baseDate);
        d.setDate(baseDate.getDate() - i);
        if (typeof window.getLocalDateString === 'function') {
            keys.add(window.getLocalDateString(d));
        } else {
            keys.add(d.toISOString().slice(0, 10));
        }
    }
    return keys;
}

function calculateProductStatsFromMovements(productCode, productName, movimientos) {
    const baseDate = new Date();
    const hace30Base = new Date(baseDate);
    hace30Base.setDate(hace30Base.getDate() - 29);
    const hace30BaseStr = typeof window.getLocalDateString === 'function' ? window.getLocalDateString(hace30Base) : (typeof getLocalDateString === 'function' ? getLocalDateString(hace30Base) : hace30Base.toISOString().slice(0, 10));
    const last30DateKeys = getRecentAnalyticsDateKeys(30, baseDate);
    const code = String(productCode || '').trim().toLowerCase();
    const name = String(productName || '').trim().toLowerCase();

    const productMovs = (movimientos || []).filter(m => {
        const movCode = String(m.productoCodigo || m.codigoBarra || '').trim().toLowerCase();
        let movName = String(m.productoNombre || '').trim();
        if (typeof window.decryptData === 'function') {
            movName = window.decryptData(movName) || movName;
        }
        const movNameLower = movName.toLowerCase();
        const isRefill = m.tipo === 'salida' || m.tipo === 'entrada_directa_anaquel';
        if (!isRefill) return false;
        const matchCode = Boolean(code && movCode === code);
        const matchName = Boolean(name && movNameLower === name);
        return matchCode || matchName;
    });

    const windowMovs = productMovs.filter(m => {
        const dKey = getAnalyticsMovementDateKey(m);
        return last30DateKeys.has(dKey) || (dKey && dKey >= hace30BaseStr);
    });
    const monthly = windowMovs.reduce((sum, m) => {
        const parsedPieces = parseInt(m.piezasMovidas, 10);
        const pieces = (!Number.isNaN(parsedPieces) && parsedPieces > 0)
            ? parsedPieces
            : Math.round((parseFloat(m.cajasMovidas) || 0) * (parseInt(m.piezasPorCaja, 10) || 1));
        return sum + pieces;
    }, 0);

    let earliestDateKey = null;
    windowMovs.forEach(m => {
        const dKey = getAnalyticsMovementDateKey(m);
        if (dKey && (!earliestDateKey || dKey < earliestDateKey)) {
            earliestDateKey = dKey;
        }
    });

    const hoyStr = typeof window.getLocalDateString === 'function' ? window.getLocalDateString(new Date()) : new Date().toISOString().slice(0, 10);
    const calcDaysFn = window.calculateActiveCalendarDays || ((first, today) => {
        if (!first || !today) return 1;
        if (first > today) return 1;
        const parts1 = String(first).split('-').map(Number);
        const parts2 = String(today).split('-').map(Number);
        if (parts1.length !== 3 || parts2.length !== 3 || parts1.some(isNaN) || parts2.some(isNaN)) return 1;
        const diff = Math.round((Date.UTC(parts2[0], parts2[1] - 1, parts2[2]) - Date.UTC(parts1[0], parts1[1] - 1, parts1[2])) / (24 * 60 * 60 * 1000));
        if (Number.isNaN(diff)) return 1;
        return Math.min(30, Math.max(1, diff + 1));
    });

    const activeDays = 30; // Promedio diario = mensual / 30 días del mes
    const daily = monthly > 0 ? Math.round((monthly / activeDays) * 10) / 10 : 0;
    const weekly = Math.round(daily * 7);

    return { daily, weekly, monthly, activeDays };
}

window.calculateProductStatsFromMovements = calculateProductStatsFromMovements;
window.createTopByBrandSection = createTopByBrandSection;
window.renderSearchResult = renderSearchResult;
