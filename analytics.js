// ============================================================
// Águila Inventario Pro - Módulo: analytics.js
// Lógica de Analytics (con Top 10) y Consultas Optimizadas (A4)
// ============================================================

window.ANALYTICS_STATE = {
    determinante: null,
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
    return isoToLocalDate(fecha);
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

function movementProductKey(m) {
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
window.loadStats = async function () { 
    console.log("📊 [ARCHITECT] Verificando requisitos para carga de estadísticas...");

    const det = window.PROFILE_STATE?.determinante || window.ANALYTICS_STATE?.determinante;

    if (!det || det === "null" || det === "undefined") {
        console.warn('🛑 [ARCHITECT] loadStats cancelada: Determinante no disponible (Evitando Permission Denied).');
        return; 
    }

    const hoy = new Date();
    const hoyStr = getLocalDateString(hoy); 

    const hace30Dias = new Date();
    hace30Dias.setDate(hace30Dias.getDate() - 29);
    const hace30DiasStr = getLocalDateString(hace30Dias);

    try {
        console.log(`📡 [ARCHITECT] Consultando Firebase para Tienda: ${det} (Modo Optimizado)`);
        
        // CORRECCIÓN A4: Lecturas acotadas. Se utiliza orderByChild('fecha') y limitToLast 
        // para no descargar todo el historial histórico y saturar la RAM del celular.
        const [movSnap, auditSnap] = await Promise.all([
            firebase.database().ref(`movimientos/${det}`)
                .orderByChild('fecha')
                .limitToLast(2000)
                .once('value'),
            firebase.database().ref(`auditorias/${det}`)
                .orderByChild('fecha')
                .limitToLast(300)
                .once('value')
        ]);

        const movimientos = [];
        movSnap.forEach(child => { movimientos.push(child.val()); });
        const auditorias = [];
        auditSnap.forEach(child => { auditorias.push(child.val()); });

        const movimientosFiltrados = movimientos.filter(m => {
            const fechaMov = movementDateKey(m);
            return fechaMov && fechaMov >= hace30DiasStr && fechaMov <= hoyStr;
        });
        const auditoriasFiltradas = auditorias.filter(a => {
            if (!a.fecha) return false;
            const fechaAud = analyticsDateKey(a.fecha);
            return fechaAud >= hace30DiasStr;
        });

        window.ANALYTICS_STATE.movimientos = movimientosFiltrados;
        window.ANALYTICS_STATE.auditorias = auditoriasFiltradas;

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
    }
}

// ============================================================
// PROCESAR MÉTRICAS (7 DÍAS)
// ============================================================
function procesarMetricas(fechaHoy) {
    const movs = window.ANALYTICS_STATE.movimientos;
    const audits = window.ANALYTICS_STATE.auditorias;
    const res = window.ANALYTICS_STATE.resumen;
    const refillMovements = movs.filter(isRefillMovement);

    const movsHoy = refillMovements.filter(m => movementDateKey(m) === fechaHoy);
    res.totalRellenosHoy = movsHoy.length;
    res.cajasMovidasHoy = movsHoy.reduce((acc, m) => acc + (parseFloat(m.cajasMovidas) || 0), 0);
    res.piezasMovidasHoy = movsHoy.reduce((acc, m) => acc + (parseInt(m.piezasMovidas) || 0), 0);
    res.auditoriasHoy = audits.filter(a => a.fecha && analyticsDateKey(a.fecha) === fechaHoy).length;
    res.productosDistintos = new Set(movsHoy.map(m => m.productoNombre).filter(Boolean)).size;

    const conteoProd = {};
    refillMovements.forEach(m => {
        const nombre = m.productoNombre || 'Desconocido';
        const cajas = parseFloat(m.cajasMovidas) || 0;
        if (!conteoProd[nombre]) {
            conteoProd[nombre] = { nombre: nombre, marca: m.marca || 'N/A', total: 0 };
        }
        conteoProd[nombre].total += cajas;
    });
    res.topProductos = Object.values(conteoProd).sort((a, b) => b.total - a.total).slice(0, 5);

    const conteoMarcas = {};
    refillMovements.forEach(m => {
        const marca = m.marca || 'Otra';
        const cajas = parseFloat(m.cajasMovidas) || 0;
        conteoMarcas[marca] = (conteoMarcas[marca] || 0) + cajas;
    });
    res.topMarcas = Object.entries(conteoMarcas).map(([marca, total]) => ({ marca, total })).sort((a, b) => b.total - a.total).slice(0, 5);

    res.historico7Dias = {};
    for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const fechaStr = getLocalDateString(d);
        const movimientosDia = refillMovements.filter(m => movementDateKey(m) === fechaStr);
        res.historico7Dias[fechaStr] = movimientosDia.length;
    }

    const getStartOfCurrentCycle = () => {
        const ahora = new Date();
        const diaSemana = ahora.getDay(); 
        const daysToSubtract = (diaSemana + 2) % 7; 
        
        const start = new Date(ahora);
        start.setDate(ahora.getDate() - daysToSubtract);
        start.setHours(0, 0, 0, 0);
        return start.getTime();
    };

    const startOfCycleMs = getStartOfCurrentCycle();
    const hoy = new Date();
    const msPassedInCycle = Date.now() - startOfCycleMs;
    const daysInCurrentCycle = Math.max(1, Math.ceil(msPassedInCycle / (24 * 60 * 60 * 1000)));
    
    const statsPerProduct = {};
    const last30DateKeys = getRecentLocalDateKeys(30, new Date());

    refillMovements.forEach(m => {
        const productName = m.productoNombre || 'Desconocido';
        const productKey = movementProductKey(m);
        const pieces = parseInt(m.piezasMovidas) || 0;
        const movFecha = movementTime(m);
        const movDateKey = movementDateKey(m);

        if (!statsPerProduct[productKey]) {
            statsPerProduct[productKey] = {
                nombre: productName,
                codigo: m.productoCodigo || m.codigoBarra || '',
                marca: m.marca || 'Otra',
                currentCyclePieces: 0, 
                last30DaysPieces: 0 
            };
        }

        if (movFecha >= startOfCycleMs) {
            statsPerProduct[productKey].currentCyclePieces += pieces;
        }
        
        if (last30DateKeys.has(movDateKey)) {
            statsPerProduct[productKey].last30DaysPieces += pieces;
        }
    });

    const analyticsPerProduct = {};
    Object.keys(statsPerProduct).forEach(key => {
        const stats = statsPerProduct[key];
        
        const monthlyTotal = stats.last30DaysPieces;
        const dailyAvg = Math.round(monthlyTotal / 30);
        const weeklyTotal = Math.round((monthlyTotal / 30) * 7);

        const result = {
            nombre: stats.nombre,
            codigo: stats.codigo,
            marca: stats.marca,
            daily: dailyAvg,
            weekly: weeklyTotal,
            monthly: monthlyTotal,
            cycleDaily: Math.round(stats.currentCyclePieces / daysInCurrentCycle),
            cycleDays: daysInCurrentCycle
        };

        analyticsPerProduct[key] = result;
        if (stats.nombre) analyticsPerProduct[normalizeAnalyticsKey(stats.nombre)] = result;
        if (stats.codigo) analyticsPerProduct[normalizeAnalyticsKey(stats.codigo)] = result;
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

// ============================================================
// LÓGICA DE EXPORTACIÓN A EXCEL/CSV (REPORTE COMPLETO)
// ============================================================
async function generateAndRenderTop10() {
    try {
        showToast('🔄 Generando reporte de inventario...', 'info');
        
        const productos = window.INVENTORY_STATE?.productos || [];
        const analytics = window.ANALYTICS_STATE?.resumen?.analyticsPerProduct || {};
        const movs = window.ANALYTICS_STATE?.movimientos || [];
        
        if (productos.length === 0) {
            showToast('⚠️ No hay productos en el inventario para exportar.', 'warning');
            return;
        }

        const reporteData = [];
        const hoyStr = getLocalDateString(new Date());

        const productosConsolidados = {};
        productos.forEach(p => {
            if (!productosConsolidados[p.nombre]) {
                productosConsolidados[p.nombre] = {
                    nombre: p.nombre,
                    marca: p.marca || 'Otra',
                    codigo: p.codigoBarras,
                    cajas: 0,
                    piezas: 0,
                    ubicaciones: []
                };
            }
            const cajas = parseFloat(p.stockTotal || p.cajas || p.totalCajas) || 0;
            const piezasPorCaja = parseInt(p.piezasPorCaja, 10) || 0;
            productosConsolidados[p.nombre].cajas += cajas;
            productosConsolidados[p.nombre].piezas += (parseInt(p.piezas || p.totalPiezas) || 0) || (cajas * piezasPorCaja);
            if (p.ubicacion && !productosConsolidados[p.nombre].ubicaciones.includes(p.ubicacion)) {
                productosConsolidados[p.nombre].ubicaciones.push(p.ubicacion);
            }
        });

        const encabezados = [
            "Producto", "Marca", "Codigo", "Ubicaciones", 
            "Stock (Cajas)", "Stock (Piezas)", 
            "Venta Diaria (Prom)", "Venta Semanal (Total)", 
            "Dias de Inventario", "Relleno Hoy (Cajas)", "Relleno Hoy (Piezas)"
        ];

        let csvContent = "\uFEFF"; 
        csvContent += encabezados.join(",") + "\n";

        Object.values(productosConsolidados).forEach(p => {
            const stats = analytics[p.nombre] || { daily: 0, weekly: 0 };
            const diasInv = stats.daily > 0 ? Math.ceil(p.piezas / stats.daily) : 0;
            
            const movsHoy = movs.filter(m => 
                m.productoNombre === p.nombre && 
                movementDateKey(m) === hoyStr &&
                isRefillMovement(m)
            );
            
            const refillCajasHoy = movsHoy.reduce((acc, m) => acc + (parseFloat(m.cajasMovidas) || 0), 0);
            const refillPiezasHoy = movsHoy.reduce((acc, m) => acc + (parseInt(m.piezasMovidas) || 0), 0);

            const fila = [
                `"${p.nombre}"`,
                `"${p.marca}"`,
                `"=""${p.codigo}"""`, 
                `"${p.ubicaciones.join('; ')}"`,
                p.cajas,
                p.piezas,
                stats.daily,
                stats.weekly,
                diasInv,
                Math.round(refillCajasHoy),
                refillPiezasHoy
            ];
            
            csvContent += fila.join(",") + "\n";
        });

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        const fechaArchivo = new Date().toISOString().slice(0, 10);
        
        link.setAttribute("href", url);
        link.setAttribute("download", `Inventario_Aguila_${fechaArchivo}.csv`);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        
        showToast('✅ Reporte descargado con éxito', 'success');
        console.log('📊 Reporte generado y descargado.');

    } catch (error) {
        console.error('❌ Error generando reporte:', error);
        showToast('Error al generar el archivo', 'error');
    }
}

// ============================================================
// INICIALIZACIÓN AUTOMÁTICA Y EVENTOS
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
    // Gestionada secuencialmente por auth.js
});

window.reloadAnalytics = async function () { await window.loadStats(); };
window.initAnalytics = initAnalytics;

// Exportador CSV v2 para supervisor
window.generateAndRenderTop10 = async function exportSupervisorReportV2() {
    try {
        showToast('Generando reporte de inventario...', 'info');
        if (window.ensureAguilaXLSX) {
            await window.ensureAguilaXLSX();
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
            const stats = analytics[p.codigo] || analytics[p.nombre] || { daily: 0, weekly: 0, monthly: 0 };
            const stockCajas = toInt(p.cajas);
            const stockPiezas = toInt(p.piezas);
            const ventaDiaria = toInt(stats.daily);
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
        if (!window.XLSX) {
            showToast('No se pudo cargar el motor de Excel. Recarga la app.', 'error');
            return;
        }
        const headers = ["Fecha", "Determinante", "Promotor", "Producto", "Marca", "Codigo", "Ubicacion Principal", "Ubicaciones", "Stock Cajas", "Stock Piezas", "Venta Diaria Pzas", "Venta Semanal Pzas", "Venta Mensual Pzas", "Dias Inventario", "Relleno Hoy Cajas", "Relleno Hoy Piezas", "Estado Operativo", "Prioridad", "Accion Sugerida", "Observaciones"];
        const summaryRows = [
            ['RESUMEN EJECUTIVO', ''],
            ['Fecha', fechaCorte],
            ['Tienda', determinante],
            ['Promotor', promotor],
            ['Total productos', totalProductos],
            ['Con stock', conStock],
            ['Agotados', agotados],
            ['Piezas totales inventario', piezasTotales],
            ['Piezas rellenadas hoy', piezasRellenadasHoy]
        ];
        if (top5Hoy.length > 0) top5Hoy.forEach((r, idx) => summaryRows.push([`Top ${idx + 1} relleno hoy`, `${r.producto} (${r.rellenoHoyPiezas} pzas)`]));
        else summaryRows.push(['Top relleno hoy', 'Sin movimientos']);

        const aoa = [];
        summaryRows.forEach((r) => aoa.push([r[0], r[1]]));
        aoa.push([]);
        aoa.push(headers);
        rows.forEach((r) => aoa.push([
            r.fecha, r.determinante, r.promotor, r.producto, r.marca, r.codigo, r.ubicPrincipal, r.ubicaciones,
            r.stockCajas, r.stockPiezas, r.ventaDiaria, r.ventaSemanal, r.ventaMensual, r.diasInventario,
            r.rellenoHoyCajas, r.rellenoHoyPiezas, r.estado, r.prioridad, r.accion, r.observaciones
        ]));

        const ws = XLSX.utils.aoa_to_sheet(aoa);
        ws["!cols"] = [
            { wch: 12 }, { wch: 12 }, { wch: 22 }, { wch: 34 }, { wch: 16 }, { wch: 16 },
            { wch: 22 }, { wch: 30 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 15 },
            { wch: 15 }, { wch: 15 }, { wch: 14 }, { wch: 14 }, { wch: 16 }, { wch: 12 }, { wch: 20 }, { wch: 22 }
        ];

        const range = XLSX.utils.decode_range(ws['!ref']);
        const styleCenter = { alignment: { horizontal: "center", vertical: "center", wrapText: true } };
        const styleLeft = { alignment: { horizontal: "left", vertical: "center", wrapText: true } };
        const headerRow = summaryRows.length + 2; 

        for (let r = 0; r <= range.e.r; r++) {
            for (let c = 0; c <= range.e.c; c++) {
                const addr = XLSX.utils.encode_cell({ r, c });
                if (!ws[addr]) continue;
                const row1 = r + 1;
                if (row1 === headerRow) {
                    ws[addr].s = { alignment: { horizontal: "center", vertical: "center", wrapText: true }, font: { bold: true } };
                } else if (row1 <= summaryRows.length) {
                    ws[addr].s = c === 0 ? { alignment: { horizontal: "left", vertical: "center", wrapText: true }, font: { bold: true } } : styleLeft;
                } else if (row1 > headerRow) {
                    ws[addr].s = ([3, 4, 6, 7, 16, 17, 18, 19].includes(c)) ? styleLeft : styleCenter;
                }
            }
        }

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Reporte");
        const fechaArchivo = new Date().toISOString().slice(0, 10);
        XLSX.writeFile(wb, `Inventario_Aguila_${fechaArchivo}.xlsx`);
        showToast('Reporte descargado con exito', 'success');
    } catch (error) {
        console.error('Error generando reporte supervisor:', error);
        showToast('Error al generar el archivo', 'error');
    }
};

console.log('✅ analytics.js (Optimizado con Límites Seguros) cargado correctamente');
