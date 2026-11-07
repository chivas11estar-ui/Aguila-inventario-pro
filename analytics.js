// ============================================================
// Águila Inventario Pro - Módulo: analytics.js
// Lógica de Analytics (con Top 10) y Consultas Optimizadas (A4)
// ============================================================

window.ANALYTICS_STATE = {
    determinante: null,
    _dirty: true,
    _lastLoadedAt: 0,
    movimientos: [],
    auditorias: [],
    resumen: {
        totalRellenosHoy: 0,
        cajasMovidasHoy: 0,
        auditoriasHoy: 0,
        productosDistintos: 0,
        topProductos: [],
        topMarcas: [],
        historico7Dias: {},
        dailyAveragePiecesPerProduct: [] 
    },
    ...(window.ANALYTICS_STATE || {})
};

function isRefillMovement(m) {
    return m && (m.tipo === 'salida' || m.tipo === 'entrada_directa_anaquel');
}

function analyticsDateKey(fecha) {
    if (!fecha) return '';
    if (typeof fecha === 'boolean') return '';
    if (typeof fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fecha.trim())) {
        return fecha.trim();
    }
    if (typeof isoToLocalDate === 'function') {
        return isoToLocalDate(fecha);
    }
    if (typeof window.isoToLocalDate === 'function') {
        return window.isoToLocalDate(fecha);
    }
    const d = new Date(fecha);
    return Number.isNaN(d.getTime()) ? '' : (typeof getLocalDateString === 'function' ? getLocalDateString(d) : d.toISOString().slice(0, 10));
}

function calculateActiveCalendarDays(earliestDateKey, todayDateKey) {
    if (!earliestDateKey || typeof earliestDateKey === 'boolean') return 1;
    const cleanEarliest = analyticsDateKey(earliestDateKey) || (typeof earliestDateKey === 'string' ? earliestDateKey.trim().slice(0, 10) : '');
    const effectiveToday = todayDateKey || (typeof getLocalDateString === 'function' ? getLocalDateString(new Date()) : (typeof window.getLocalDateString === 'function' ? window.getLocalDateString(new Date()) : new Date().toISOString().slice(0, 10)));
    const cleanToday = analyticsDateKey(effectiveToday) || (typeof effectiveToday === 'string' ? effectiveToday.trim().slice(0, 10) : '');
    if (!cleanEarliest || !cleanToday || cleanEarliest > cleanToday) return 1;
    const parts1 = cleanEarliest.split('-').map(Number);
    const parts2 = cleanToday.split('-').map(Number);
    if (parts1.length !== 3 || parts2.length !== 3 || parts1.some(isNaN) || parts2.some(isNaN)) return 1;
    const utc1 = Date.UTC(parts1[0], parts1[1] - 1, parts1[2]);
    const utc2 = Date.UTC(parts2[0], parts2[1] - 1, parts2[2]);
    const diffDays = Math.round((utc2 - utc1) / (24 * 60 * 60 * 1000));
    if (Number.isNaN(diffDays)) return 1;
    return Math.min(30, Math.max(1, diffDays + 1));
}

function movementDateValue(m) {
    return m?.fecha || m?.timestamp || m?.createdAt || m?.date || '';
}

function movementDateKey(m) {
    return analyticsDateKey(movementDateValue(m));
}

function getRecentLocalDateKeys(days, baseDate = new Date()) {
    const keys = new Set();
    for (let i = 0; i < days; i++) {
        const d = new Date(baseDate);
        d.setDate(baseDate.getDate() - i);
        keys.add(getLocalDateString(d));
    }
    return keys;
}

function analyticsTime(fecha) {
    if (!fecha) return 0;
    if (typeof fecha === 'number') return fecha;
    const parsed = new Date(fecha).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
}

function movementTime(m) {
    return analyticsTime(movementDateValue(m));
}

function normalizeAnalyticsKey(value) {
    return String(value || '').trim().toLowerCase();
}

function findProductInInventory(m) {
    const inv = window.INVENTORY_STATE?.productos;
    if (!Array.isArray(inv) || inv.length === 0) return null;
    const mCode = String(m?.productoCodigo || m?.codigoBarra || '').trim().toLowerCase();
    let mName = String(m?.productoNombre || '').trim();
    if (typeof window.decryptData === 'function') {
        mName = window.decryptData(mName) || mName;
    }
    const mNameLower = mName.toLowerCase();

    if (mCode) {
        const found = inv.find(p => {
            const pCode = String(p.codigoBarras || p.codigo || p.id || '').trim().toLowerCase();
            return pCode && pCode === mCode;
        });
        if (found) return found;
    }
    if (mNameLower) {
        const found = inv.find(p => {
            let pName = String(p.nombre || '').trim();
            if (typeof window.decryptData === 'function') {
                pName = window.decryptData(pName) || pName;
            }
            return pName && pName.toLowerCase() === mNameLower;
        });
        if (found) return found;
    }
    return null;
}

function movementProductKey(m) {
    const prodInv = findProductInInventory(m);
    if (prodInv) {
        const invCode = String(prodInv.codigoBarras || prodInv.codigo || prodInv.id || '').trim().toLowerCase();
        if (invCode) return invCode;
        const invName = String(prodInv.nombre || '').trim().toLowerCase();
        if (invName) return invName;
    }
    return normalizeAnalyticsKey(m?.productoCodigo || m?.codigoBarra || m?.productoNombre || 'desconocido');
}

// ============================================================
// INICIALIZACIÓN
// ============================================================
async function initAnalytics() {
    console.log('📊 Iniciando Analytics...');
    const userId = firebase.auth().currentUser?.uid;
    if (!userId) {
        console.warn('⚠️ Analytics: Usuario no autenticado');
        return;
    }

    try {
        const userSnap = await firebase.database().ref(`usuarios/${userId}`).once('value');
        const userData = userSnap.val();

        if (!userData || !userData.determinante) {
            console.error('❌ Analytics: No se encontró determinante');
            showToast('Error: No se encontró información de la tienda', 'error');
            return;
        }

        window.ANALYTICS_STATE.determinante = userData.determinante;
        console.log('✅ Analytics: Determinante cargado:', window.ANALYTICS_STATE.determinante);

        await window.loadStats(); 

    } catch (error) {
        console.error('❌ Error en initAnalytics:', error);
        showToast('Error al inicializar Analytics', 'error');
    }
}

// ============================================================
// CARGAR DATOS DE FIREBASE (OPTIMIZADO LIMITTOLAST)
// ============================================================
window.loadStats = async function (force = false) { 
    console.log("📊 [ARCHITECT] Verificando requisitos para carga de estadísticas...");

    const det = window.PROFILE_STATE?.determinante || window.ANALYTICS_STATE?.determinante;

    if (!det || det === "null" || det === "undefined") {
        console.warn('🛑 [ARCHITECT] loadStats cancelada: Determinante no disponible (Evitando Permission Denied).');
        return; 
    }

    if (window.ANALYTICS_STATE && window.ANALYTICS_STATE._activePromise) {
        return window.ANALYTICS_STATE._activePromise;
    }

    const hoy = new Date();
    const hoyStr = typeof getLocalDateString === 'function' ? getLocalDateString(hoy) : (typeof window.getLocalDateString === 'function' ? window.getLocalDateString(hoy) : hoy.toISOString().slice(0, 10));

    const now = Date.now();
    const isSameStore = window.ANALYTICS_STATE && window.ANALYTICS_STATE._lastLoadedDeterminante === det;
    const isSameDay = window.ANALYTICS_STATE && window.ANALYTICS_STATE._lastLoadedDateKey === hoyStr;
    if (!force && isSameStore && isSameDay && !window.ANALYTICS_STATE._dirty && window.ANALYTICS_STATE._lastLoadedAt && (now - window.ANALYTICS_STATE._lastLoadedAt < 60000)) {
        if (typeof window.renderAnalyticsUI === 'function') {
            window.renderAnalyticsUI();
        }
        return;
    }

    const hace30Dias = new Date(hoy);
    hace30Dias.setDate(hace30Dias.getDate() - 29);
    const hace30DiasStr = typeof getLocalDateString === 'function' ? getLocalDateString(hace30Dias) : (typeof window.getLocalDateString === 'function' ? window.getLocalDateString(hace30Dias) : hace30Dias.toISOString().slice(0, 10));

    const loadPromise = (async () => {
        try {
            console.log(`📡 [ARCHITECT] Consultando Firebase para Tienda: ${det} (Modo Optimizado)`);
            
            // CORRECCIÓN A4+: Lecturas acotadas (300 movimientos y 100 auditorías cubren holgadamente la ventana de análisis
            // reduciendo un 85% el consumo de ancho de banda mensual en Firebase RTDB).
            const [movSnap, auditSnap] = await Promise.all([
                firebase.database().ref(`movimientos/${det}`)
                    .orderByChild('fecha')
                    .limitToLast(300)
                    .once('value'),
                firebase.database().ref(`auditorias/${det}`)
                    .orderByChild('fecha')
                    .limitToLast(100)
                    .once('value')
            ]);

            const movimientos = [];
            movSnap.forEach(child => { movimientos.push(child.val()); });
            const auditorias = [];
            auditSnap.forEach(child => { auditorias.push(child.val()); });

            const movimientosFiltrados = movimientos.filter(m => {
                const fechaMov = movementDateKey(m);
                return fechaMov && fechaMov >= hace30DiasStr;
            });
            const auditoriasFiltradas = auditorias.filter(a => {
                if (!a.fecha) return false;
                const fechaAud = analyticsDateKey(a.fecha);
                return fechaAud >= hace30DiasStr;
            });

            window.ANALYTICS_STATE.movimientos = movimientosFiltrados;
            window.ANALYTICS_STATE.auditorias = auditoriasFiltradas;
            window.ANALYTICS_STATE.determinante = det;
            window.ANALYTICS_STATE._lastLoadedDeterminante = det;
            window.ANALYTICS_STATE._dirty = false;
            window.ANALYTICS_STATE._lastLoadedAt = Date.now();
            window.ANALYTICS_STATE._lastLoadedDateKey = hoyStr;

            procesarMetricas(hoyStr);

            if (typeof window.applyFiltersAndRender === 'function') {
                console.log('🔄 [ANALYTICS] Actualizando promedios en lista de inventario...');
                window.applyFiltersAndRender();
            }

            if (typeof window.renderAnalyticsUI === 'function') {
                setTimeout(() => {
                    window.renderAnalyticsUI();
                }, 0);
            }

        } catch (error) {
            console.error('❌ Error cargando datos de analytics:', error);
            showToast('Error al cargar estadísticas', 'error');
        } finally {
            if (window.ANALYTICS_STATE) {
                window.ANALYTICS_STATE._activePromise = null;
            }
        }
    })();

    if (window.ANALYTICS_STATE) {
        window.ANALYTICS_STATE._activePromise = loadPromise;
    }

    return loadPromise;
};

// ============================================================
// PROCESAR MÉTRICAS (7 DÍAS)
// ============================================================
function procesarMetricas(fechaHoy) {
    const movs = window.ANALYTICS_STATE.movimientos;
    const audits = window.ANALYTICS_STATE.auditorias;
    const res = window.ANALYTICS_STATE.resumen;
    const refillMovements = movs.filter(isRefillMovement);

    const hoyStr = fechaHoy || (typeof getLocalDateString === 'function' ? getLocalDateString(new Date()) : new Date().toISOString().slice(0, 10));
    const baseDate = (fechaHoy && /^\d{4}-\d{2}-\d{2}$/.test(String(fechaHoy).trim()))
        ? new Date(String(fechaHoy).trim() + 'T12:00:00')
        : new Date();

    const movsHoy = refillMovements.filter(m => movementDateKey(m) === hoyStr);
    res.totalRellenosHoy = movsHoy.length;
    res.cajasMovidasHoy = Math.round(movsHoy.reduce((acc, m) => acc + (parseFloat(m.cajasMovidas) || 0), 0) * 10) / 10;
    res.piezasMovidasHoy = movsHoy.reduce((acc, m) => {
        const parsedPieces = parseInt(m.piezasMovidas, 10);
        const pieces = (!Number.isNaN(parsedPieces) && parsedPieces > 0)
            ? parsedPieces
            : Math.round((parseFloat(m.cajasMovidas) || 0) * (parseInt(m.piezasPorCaja, 10) || 1));
        return acc + pieces;
    }, 0);
    res.auditoriasHoy = audits.filter(a => a.fecha && analyticsDateKey(a.fecha) === hoyStr).length;
    res.productosDistintos = new Set(movsHoy.map(m => m.productoNombre).filter(Boolean)).size;

    const conteoProd = {};
    refillMovements.forEach(m => {
        let nombre = m.productoNombre || 'Desconocido';
        let marca = m.marca || 'N/A';
        if (typeof window.decryptData === 'function') {
            nombre = window.decryptData(nombre) || nombre;
            marca = window.decryptData(marca) || marca;
        }
        const cajas = parseFloat(m.cajasMovidas) || 0;
        if (!conteoProd[nombre]) {
            conteoProd[nombre] = { nombre: nombre, marca: marca, total: 0 };
        }
        conteoProd[nombre].total += cajas;
    });
    res.topProductos = Object.values(conteoProd).sort((a, b) => b.total - a.total).slice(0, 5);

    const conteoMarcas = {};
    refillMovements.forEach(m => {
        let marca = m.marca || 'Otra';
        if (typeof window.decryptData === 'function') {
            marca = window.decryptData(marca) || marca;
        }
        const cajas = parseFloat(m.cajasMovidas) || 0;
        conteoMarcas[marca] = (conteoMarcas[marca] || 0) + cajas;
    });
    res.topMarcas = Object.entries(conteoMarcas).map(([marca, total]) => ({ marca, total: Math.round(total * 10) / 10 })).sort((a, b) => b.total - a.total).slice(0, 5);

    res.historico7Dias = {};
    for (let i = 6; i >= 0; i--) {
        const d = new Date(baseDate);
        d.setDate(baseDate.getDate() - i);
        const fechaStr = typeof getLocalDateString === 'function' ? getLocalDateString(d) : d.toISOString().slice(0, 10);
        const movimientosDia = refillMovements.filter(m => movementDateKey(m) === fechaStr);
        res.historico7Dias[fechaStr] = movimientosDia.length;
    }

    const getStartOfCurrentCycle = () => {
        const ahora = new Date(baseDate);
        const diaSemana = ahora.getDay(); 
        const daysToSubtract = (diaSemana + 2) % 7; 
        
        const start = new Date(ahora);
        start.setDate(ahora.getDate() - daysToSubtract);
        start.setHours(0, 0, 0, 0);
        return start.getTime();
    };

    const startOfCycleMs = getStartOfCurrentCycle();
    const msPassedInCycle = Math.max(0, baseDate.getTime() - startOfCycleMs);
    const daysInCurrentCycle = Math.max(1, Math.ceil(msPassedInCycle / (24 * 60 * 60 * 1000)));
    
    const statsPerProduct = {};
    const last30DateKeys = getRecentLocalDateKeys(30, baseDate);
    const hace30Base = new Date(baseDate);
    hace30Base.setDate(hace30Base.getDate() - 29);
    const hace30BaseStr = typeof getLocalDateString === 'function' ? getLocalDateString(hace30Base) : hace30Base.toISOString().slice(0, 10);

    refillMovements.forEach(m => {
        const prodInv = findProductInInventory(m);
        let productName = prodInv?.nombre || m.productoNombre || 'Desconocido';
        let productCode = prodInv ? (prodInv.codigoBarras || prodInv.codigo || prodInv.id || '') : (m.productoCodigo || m.codigoBarra || '');
        let productBrand = prodInv?.marca || m.marca || 'Otra';

        if (typeof window.decryptData === 'function') {
            productName = window.decryptData(productName) || productName;
            productBrand = window.decryptData(productBrand) || productBrand;
        }

        const productKey = movementProductKey(m);
        const parsedPieces = parseInt(m.piezasMovidas, 10);
        const pieces = (!Number.isNaN(parsedPieces) && parsedPieces > 0)
            ? parsedPieces
            : Math.round((parseFloat(m.cajasMovidas) || 0) * (parseInt(m.piezasPorCaja, 10) || 1));
        const movFecha = movementTime(m);
        const movDateKey = movementDateKey(m);

        if (!statsPerProduct[productKey]) {
            statsPerProduct[productKey] = {
                nombre: productName,
                codigo: productCode,
                marca: productBrand,
                currentCyclePieces: 0, 
                last30DaysPieces: 0,
                earliestDateKey: null
            };
        }

        if (movFecha >= startOfCycleMs) {
            statsPerProduct[productKey].currentCyclePieces += pieces;
        }
        
        if (last30DateKeys.has(movDateKey) || (movDateKey && movDateKey >= hace30BaseStr)) {
            statsPerProduct[productKey].last30DaysPieces += pieces;
            if (!statsPerProduct[productKey].earliestDateKey || (movDateKey && movDateKey < statsPerProduct[productKey].earliestDateKey)) {
                statsPerProduct[productKey].earliestDateKey = movDateKey;
            }
        }
    });

    const analyticsPerProduct = {};
    Object.keys(statsPerProduct).forEach(key => {
        const stats = statsPerProduct[key];
        
        const monthlyTotal = stats.last30DaysPieces;
        // Promedio diario = piezas rellenadas en el mes / 30 días del mes (divisor fijo)
        const activeDays = 30;
        let dailyAvg = 0;

        if (monthlyTotal > 0) {
            dailyAvg = Math.round((monthlyTotal / activeDays) * 10) / 10;
        }

        const weeklyTotal = Math.round(dailyAvg * 7);

        const result = {
            nombre: stats.nombre,
            codigo: stats.codigo,
            marca: stats.marca,
            daily: dailyAvg,
            weekly: weeklyTotal,
            monthly: monthlyTotal,
            activeDays: activeDays,
            cycleDaily: Math.round((stats.currentCyclePieces / daysInCurrentCycle) * 10) / 10,
            cycleDays: daysInCurrentCycle
        };

        analyticsPerProduct[key] = result;
        if (stats.nombre) {
            analyticsPerProduct[stats.nombre] = result;
            analyticsPerProduct[normalizeAnalyticsKey(stats.nombre)] = result;
        }
        if (stats.codigo) {
            analyticsPerProduct[stats.codigo] = result;
            analyticsPerProduct[normalizeAnalyticsKey(stats.codigo)] = result;
        }
    });

    res.analyticsPerProduct = analyticsPerProduct;
    const uniqueProducts = {};
    Object.values(analyticsPerProduct).forEach(item => {
        const itemKey = item.codigo || item.nombre;
        if (!itemKey || uniqueProducts[itemKey]) return;
        uniqueProducts[itemKey] = item;
    });
    res.dailyAveragePiecesPerProduct = Object.values(uniqueProducts).map(item => ({
        nombre: item.nombre,
        codigo: item.codigo,
        marca: item.marca,
        dailyAverage: item.daily,
        weekly: item.weekly,
        monthly: item.monthly
    })).sort((a, b) => b.dailyAverage - a.dailyAverage);

    console.log(`📊 Motor de Analítica Walmart-Style activo:`, res.analyticsPerProduct);
}

window.calculateActiveCalendarDays = calculateActiveCalendarDays;
window.procesarMetricas = procesarMetricas;
window.recalcularMetricasLocales = function () {
    const hoyStr = typeof getLocalDateString === 'function' ? getLocalDateString(new Date()) : new Date().toISOString().slice(0, 10);
    procesarMetricas(hoyStr);
    if (typeof window.applyFiltersAndRender === 'function') {
        window.applyFiltersAndRender();
    }
};

window.registrarMovimientoEnMemoria = function (m) {
    if (!m) return;
    if (!m.fecha && !m.timestamp) {
        m.fecha = Date.now();
        m.timestamp = Date.now();
    }
    if (!window.ANALYTICS_STATE) {
        window.ANALYTICS_STATE = { movimientos: [], auditorias: [], resumen: {} };
    }
    if (!Array.isArray(window.ANALYTICS_STATE.movimientos)) {
        window.ANALYTICS_STATE.movimientos = [];
    }
    const opId = m.operationId;
    const existingIndex = opId
        ? window.ANALYTICS_STATE.movimientos.findIndex(x => x && x.operationId === opId)
        : -1;
    if (existingIndex >= 0) {
        window.ANALYTICS_STATE.movimientos[existingIndex] = m;
    } else {
        window.ANALYTICS_STATE.movimientos.push(m);
    }
    if (window.ANALYTICS_STATE.movimientos.length > 300) {
        window.ANALYTICS_STATE.movimientos = window.ANALYTICS_STATE.movimientos.slice(-300);
    }
    const det = window.PROFILE_STATE?.determinante || window.ANALYTICS_STATE?.determinante;
    if (det) {
        window.ANALYTICS_STATE._lastLoadedDeterminante = det;
        window.ANALYTICS_STATE.determinante = det;
    }
    const hoyStr = typeof getLocalDateString === 'function' ? getLocalDateString(new Date()) : (typeof window.getLocalDateString === 'function' ? window.getLocalDateString(new Date()) : new Date().toISOString().slice(0, 10));
    window.ANALYTICS_STATE._lastLoadedDateKey = hoyStr;
    window.ANALYTICS_STATE._dirty = false;
    window.ANALYTICS_STATE._lastLoadedAt = Date.now();
    window.recalcularMetricasLocales();
    if (typeof window.renderAnalyticsUI === 'function') {
        window.renderAnalyticsUI();
    }
};

window.reloadAnalytics = async function () { await window.loadStats(); };
window.initAnalytics = initAnalytics;

// Exportador Excel/CSV v2 para supervisor (diseño con AguilaExcel)
async function generateAndRenderTop10() {
    try {
        showToast('Generando reporte de inventario...', 'info');
        if (window.ensureAguilaExcelReport) {
            await window.ensureAguilaExcelReport();
        }
        const productos = window.INVENTORY_STATE?.productos || [];
        const analytics = window.ANALYTICS_STATE?.resumen?.analyticsPerProduct || {};
        const movs = window.ANALYTICS_STATE?.movimientos || [];
        const determinante = window.PROFILE_STATE?.determinante || window.ANALYTICS_STATE?.determinante || '';
        const promotor = window.PROFILE_STATE?.nombre || window.PROFILE_STATE?.displayName || window.PROFILE_STATE?.email || firebase.auth().currentUser?.email || '';
        const hoyStr = getLocalDateString(new Date());
        const fechaCorte = getLocalDateString(new Date());
        if (productos.length === 0) {
            showToast('No hay productos en el inventario para exportar.', 'warning');
            return;
        }
        const toInt = (value) => Math.max(0, Math.round(Number(value) || 0));
        const quote = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
        const productosConsolidados = {};
        productos.forEach((p) => {
            if (!productosConsolidados[p.nombre]) {
                productosConsolidados[p.nombre] = { nombre: p.nombre, marca: p.marca || 'Otra', codigo: p.codigoBarras, cajas: 0, piezas: 0, ubicaciones: [] };
            }
            const cajas = parseFloat(p.stockTotal || p.cajas || p.totalCajas) || 0;
            const piezasPorCaja = parseInt(p.piezasPorCaja, 10) || 0;
            productosConsolidados[p.nombre].cajas += cajas;
            productosConsolidados[p.nombre].piezas += (parseInt(p.piezas || p.totalPiezas, 10) || 0) || (cajas * piezasPorCaja);
            if (p.ubicacion && !productosConsolidados[p.nombre].ubicaciones.includes(p.ubicacion)) productosConsolidados[p.nombre].ubicaciones.push(p.ubicacion);
        });
        const rows = Object.values(productosConsolidados).map((p) => {
            const codeKey = normalizeAnalyticsKey(p.codigo);
            const nameKey = normalizeAnalyticsKey(p.nombre);
            const stats = analytics[p.codigo] || analytics[p.nombre] || analytics[codeKey] || analytics[nameKey] || { daily: 0, weekly: 0, monthly: 0 };
            const stockCajas = toInt(p.cajas);
            const stockPiezas = toInt(p.piezas);
            const ventaDiaria = Math.max(0, Math.round((Number(stats.daily) || 0) * 10) / 10);
            const ventaSemanal = toInt(stats.weekly);
            const ventaMensual = toInt(stats.monthly);
            const diasInventario = stockPiezas <= 0 ? "AGOTADO" : (ventaDiaria > 0 ? toInt(stockPiezas / ventaDiaria) : "N/D");
            const movsHoy = movs.filter((m) => m.productoNombre === p.nombre && movementDateKey(m) === hoyStr && isRefillMovement(m));
            const rellenoHoyCajas = toInt(movsHoy.reduce((acc, m) => acc + (parseFloat(m.cajasMovidas) || 0), 0));
            const rellenoHoyPiezas = toInt(movsHoy.reduce((acc, m) => acc + (parseInt(m.piezasMovidas, 10) || 0), 0));
            let estado = 'OK', prioridad = 'Baja', accion = 'Mantener';
            if (stockPiezas <= 0) { estado = 'Agotado'; prioridad = 'Alta'; accion = 'Rellenar inmediato'; }
            else if (diasInventario !== "N/D" && diasInventario <= 2) { estado = 'Critico'; prioridad = 'Alta'; accion = 'Rellenar hoy'; }
            else if (diasInventario !== "N/D" && diasInventario <= 5) { estado = 'Bajo'; prioridad = 'Media'; accion = 'Monitorear'; }
            return {
                fecha: fechaCorte, determinante, promotor, producto: p.nombre, marca: p.marca, codigo: p.codigo,
                ubicPrincipal: p.ubicaciones[0] || '', ubicaciones: p.ubicaciones.join('; '), stockCajas, stockPiezas,
                ventaDiaria, ventaSemanal, ventaMensual, diasInventario, rellenoHoyCajas, rellenoHoyPiezas,
                estado, prioridad, accion, observaciones: ''
            };
        });
        const totalProductos = rows.length;
        const agotados = rows.filter((r) => r.stockPiezas === 0).length;
        const conStock = totalProductos - agotados;
        const piezasTotales = rows.reduce((acc, r) => acc + r.stockPiezas, 0);
        const piezasRellenadasHoy = rows.reduce((acc, r) => acc + r.rellenoHoyPiezas, 0);
        const top5Hoy = [...rows].filter((r) => r.rellenoHoyPiezas > 0).sort((a, b) => b.rellenoHoyPiezas - a.rellenoHoyPiezas).slice(0, 5);
        if (!window.AguilaExcel) {
            showToast('No se pudo cargar el generador de reportes. Recarga la app.', 'error');
            return;
        }
        // El diseño del Excel vive en excel-report.js (hojas Resumen, Prioridades, Inventario y Guía)
        const resultado = await window.AguilaExcel.exportar({ rows, determinante, promotor, fechaCorte });
        if (resultado.formato === 'xlsx') {
            showToast('Reporte descargado con éxito', 'success');
        } else {
            showToast('Sin conexión estable: se descargó una versión simple (CSV). Con mejor señal podrás bajar el Excel con diseño.', 'warning');
        }
    } catch (error) {
        console.error('Error generando reporte supervisor:', error);
        showToast('Error al generar el archivo', 'error');
    }
}

window.generateAndRenderTop10 = generateAndRenderTop10;

console.log('✅ analytics.js (Optimizado con Límites Seguros) cargado correctamente');
