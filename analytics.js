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

const ANALYTICS_REFILL_TYPES = new Set(['salida', 'entrada_directa_anaquel']);
const ANALYTICS_INVALID_OP_STATES = new Set([
    'pending',
    'cancelled',
    'stock_confirmado_movimiento_pendiente'
]);
const ANALYTICS_EXCLUDED_TYPES = new Set([
    'operacion_pendiente',
    'cancelado',
    'fallido'
]);

function isRefillMovement(m) {
    if (!m || typeof m !== 'object') return false;
    if (m.requiereReconciliacion === true) return false;
    const tipo = String(m.tipo || '').trim();
    const estado = String(m.estadoOperacion || '').trim();
    if (ANALYTICS_INVALID_OP_STATES.has(estado)) return false;
    if (ANALYTICS_EXCLUDED_TYPES.has(tipo)) return false;
    return ANALYTICS_REFILL_TYPES.has(tipo);
}

function getEffectiveAnalyticsNow() {
    const offset = Number(window.REFILLS_TODAY_STATE?.serverTimeOffsetMs) || 0;
    return new Date(Date.now() + offset);
}

function getEffectiveTodayDateKey() {
    const now = getEffectiveAnalyticsNow();
    if (typeof getLocalDateString === 'function') return getLocalDateString(now);
    if (typeof window.getLocalDateString === 'function') return window.getLocalDateString(now);
    return now.toISOString().slice(0, 10);
}

function stripAccentsAnalytics(value) {
    return String(value ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

function extractAnalyticsMovementQuantities(m) {
    const ppcRaw = Number(m?.piezasPorCaja);
    const ppc = (Number.isFinite(ppcRaw) && ppcRaw >= 1) ? Math.round(ppcRaw) : 1;
    const cajasRaw = Number(m?.cajasMovidas ?? m?.cajasSolicitadas ?? 0);
    const cajas = (Number.isFinite(cajasRaw) && cajasRaw >= 0)
        ? Number(Math.min(cajasRaw, 100000).toFixed(2))
        : 0;
    const rawPieces = m?.piezasMovidas;
    const explicitPieces = (rawPieces !== null && rawPieces !== undefined && rawPieces !== '' && typeof rawPieces !== 'boolean')
        ? Number(rawPieces)
        : NaN;
    const piezas = (Number.isFinite(explicitPieces) && explicitPieces >= 0)
        ? Math.min(Math.round(explicitPieces), 100000 * ppc)
        : Math.round(cajas * ppc);
    return { cajas, piezas };
}

function getAnalyticsDistinctProductKey(m) {
    const rawCode = String(m?.productoCodigo || m?.codigoBarra || '').trim();
    if (rawCode) {
        return rawCode.replace(/[.#$\[\]/]/g, '_').toLowerCase();
    }
    let nombre = String(m?.productoNombre || '').trim();
    if (typeof window.decryptData === 'function' && nombre) {
        nombre = window.decryptData(nombre) || nombre;
    }
    return stripAccentsAnalytics(nombre);
}

function readOfflineTodayCacheForAnalytics(det, todayStr) {
    try {
        if (!det || !todayStr || typeof localStorage === 'undefined') return [];
        const raw = localStorage.getItem(`aguila_refills_today_${det}_${todayStr}`);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
        return [];
    }
}

function dedupeAnalyticsMovements(...sources) {
    if (typeof window !== 'undefined' && typeof window.mergeMovementSources === 'function') {
        return window.mergeMovementSources(...sources);
    }

    const byOpId = new Map();
    const opIdToFp = new Map();
    const byFp = new Map();

    const getPriority = (mov) => {
        if (!mov || typeof mov !== 'object') return 0;
        const tipo = String(mov.tipo || '').trim();
        const estado = String(mov.estadoOperacion || '').trim();
        if (mov.requiereReconciliacion === true || tipo === 'fallido' || estado === 'stock_confirmado_movimiento_pendiente') {
            return 2;
        }
        if (estado === 'confirmed' || ANALYTICS_REFILL_TYPES.has(tipo) || tipo === 'entrada' || tipo === 'recepcion') {
            return 4;
        }
        if (estado === 'cancelled' || tipo === 'cancelado') return 3;
        return 1;
    };

    const getTs = (mov) => {
        const ms = analyticsTime(mov?.fecha ?? mov?.timestamp ?? mov?.confirmadaEn);
        return Number.isFinite(ms) ? ms : 0;
    };

    const buildFp = (mov) => {
        const tipo = String(mov?.tipo || '').trim();
        const code = String(mov?.productoCodigo || mov?.codigoBarra || mov?.productoNombre || '')
            .trim()
            .replace(/[.#$\[\]/]/g, '_')
            .toLowerCase();
        const tsSec = Math.floor(getTs(mov) / 1000);
        const cajas = extractAnalyticsMovementQuantities(mov).cajas;
        const user = String(mov?.usuario || '').trim().toLowerCase();
        return `${tipo}|${code}|${tsSec}|${cajas}|${user}`;
    };

    const mergeRec = (prev, incoming, canonicalOpId = '') => {
        if (!prev) {
            return canonicalOpId ? { ...incoming, operationId: canonicalOpId } : { ...incoming };
        }
        const prevPrio = getPriority(prev);
        const nextPrio = getPriority(incoming);
        let winner;
        let loser;
        if (prevPrio !== nextPrio) {
            winner = prevPrio > nextPrio ? prev : incoming;
            loser = prevPrio > nextPrio ? incoming : prev;
        } else if (getTs(prev) > getTs(incoming)) {
            winner = prev;
            loser = incoming;
        } else {
            winner = incoming;
            loser = prev;
        }
        const merged = { ...loser, ...winner };
        if (canonicalOpId) merged.operationId = canonicalOpId;
        if (getPriority(winner) >= 3) {
            if (winner.requiereReconciliacion !== true) delete merged.requiereReconciliacion;
            if (!winner.errorMovimiento) delete merged.errorMovimiento;
        }
        return merged;
    };

    sources.forEach((rawList) => {
        const list = Array.isArray(rawList) ? rawList : [];
        list.forEach((m) => {
            if (!m || typeof m !== 'object') return;
            const opId = String(m.operationId || m._key || '').trim();
            const fp = buildFp(m);

            if (opId) {
                const prevByOp = byOpId.get(opId);
                const fpCandidate = byFp.get(fp);
                const fpCandidateOpId = fpCandidate ? String(fpCandidate.operationId || fpCandidate._key || '').trim() : '';
                const prevByFp = (fpCandidate && (!fpCandidateOpId || fpCandidateOpId === opId)) ? fpCandidate : null;
                const prev = prevByOp || prevByFp || null;
                const oldFp = opIdToFp.get(opId) || (prevByOp ? buildFp(prevByOp) : '');

                const merged = mergeRec(prev, m, opId);
                const mergedFp = buildFp(merged);

                if (oldFp && oldFp !== mergedFp && byFp.get(oldFp) === prevByOp) byFp.delete(oldFp);
                if (fp !== mergedFp && byFp.get(fp) === prev) byFp.delete(fp);

                byOpId.set(opId, merged);
                opIdToFp.set(opId, mergedFp);
                byFp.set(mergedFp, merged);
            } else {
                const existing = byFp.get(fp);
                if (existing) {
                    const existingOpId = String(existing.operationId || existing._key || '').trim();
                    if (existingOpId) {
                        const oldFp = opIdToFp.get(existingOpId) || fp;
                        const merged = mergeRec(existing, m, existingOpId);
                        const mergedFp = buildFp(merged);
                        if (oldFp && oldFp !== mergedFp && byFp.get(oldFp) === existing) byFp.delete(oldFp);
                        byOpId.set(existingOpId, merged);
                        opIdToFp.set(existingOpId, mergedFp);
                        byFp.set(mergedFp, merged);
                    } else {
                        const merged = mergeRec(existing, m, '');
                        const mergedFp = buildFp(merged);
                        if (fp !== mergedFp) byFp.delete(fp);
                        byFp.set(mergedFp, merged);
                    }
                } else {
                    byFp.set(fp, { ...m });
                }
            }
        });
    });

    const seenOpIds = new Set();
    const seen = new Set();
    const out = [];
    byOpId.forEach((item, opId) => {
        seenOpIds.add(opId);
        if (!seen.has(item)) {
            seen.add(item);
            out.push(item);
        }
    });
    byFp.forEach((item) => {
        const itemOpId = String(item.operationId || item._key || '').trim();
        if (itemOpId && seenOpIds.has(itemOpId)) return;
        if (!seen.has(item)) {
            seen.add(item);
            out.push(item);
        }
    });
    return out;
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

    const hoy = getEffectiveAnalyticsNow();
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
    hace30Dias.setHours(0, 0, 0, 0);
    const hace30DiasMs = hace30Dias.getTime();
    const hace30DiasStr = typeof getLocalDateString === 'function' ? getLocalDateString(hace30Dias) : (typeof window.getLocalDateString === 'function' ? window.getLocalDateString(hace30Dias) : hace30Dias.toISOString().slice(0, 10));

    const loadPromise = (async () => {
        try {
            console.log(`📡 [ARCHITECT] Consultando Firebase para Tienda: ${det} (Modo Optimizado)`);

            const movOrdered = firebase.database().ref(`movimientos/${det}`).orderByChild('fecha');
            const movQuery = (typeof movOrdered.startAt === 'function')
                ? (typeof movOrdered.endAt === 'function'
                    ? movOrdered.startAt(hace30DiasMs).endAt(9999999999999)
                    : movOrdered.startAt(hace30DiasMs))
                : movOrdered.limitToLast(300);

            const [movSnap, auditSnap] = await Promise.all([
                movQuery.once('value'),
                firebase.database().ref(`auditorias/${det}`)
                    .orderByChild('fecha')
                    .limitToLast(100)
                    .once('value')
            ]);

            const movimientos = [];
            movSnap.forEach(child => {
                const val = child.val();
                if (!val || typeof val !== 'object') return;
                const opId = val.operationId || child.key;
                movimientos.push(opId && !val.operationId ? { ...val, operationId: opId } : val);
            });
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
    const movs = dedupeAnalyticsMovements(window.ANALYTICS_STATE.movimientos || []);
    const audits = window.ANALYTICS_STATE.auditorias || [];
    const res = window.ANALYTICS_STATE.resumen;
    const refillMovements = movs.filter(isRefillMovement);

    const hoyStr = fechaHoy || getEffectiveTodayDateKey();
    const baseDate = (fechaHoy && /^\d{4}-\d{2}-\d{2}$/.test(String(fechaHoy).trim()))
        ? new Date(String(fechaHoy).trim() + 'T12:00:00')
        : getEffectiveAnalyticsNow();

    const activeDet = window.ANALYTICS_STATE?.determinante
        || window.PROFILE_STATE?.determinante
        || window.INVENTORY_CORE?.determinante
        || window.INVENTORY_STATE?.determinante
        || '';
    const todayStateMatchesStore = !activeDet
        || !window.REFILLS_TODAY_STATE?.determinante
        || window.REFILLS_TODAY_STATE.determinante === activeDet;
    const shouldReadOfflineToday = Boolean(activeDet && hoyStr === getEffectiveTodayDateKey());
    const offlineToday = shouldReadOfflineToday ? readOfflineTodayCacheForAnalytics(activeDet, hoyStr) : [];

    const todayMerged = dedupeAnalyticsMovements(
        offlineToday,
        movs,
        todayStateMatchesStore ? (window.REFILLS_TODAY_STATE?.movimientos || []) : []
    );

    const movsHoy = todayMerged.filter((m) => {
        if (!isRefillMovement(m)) return false;
        if (movementDateKey(m) !== hoyStr) return false;
        const q = extractAnalyticsMovementQuantities(m);
        return q.cajas > 0 || q.piezas > 0;
    });

    res.totalRellenosHoy = movsHoy.length;
    res.cajasMovidasHoy = Number(
        movsHoy.reduce((acc, m) => acc + extractAnalyticsMovementQuantities(m).cajas, 0).toFixed(2)
    );
    res.piezasMovidasHoy = movsHoy.reduce((acc, m) => acc + extractAnalyticsMovementQuantities(m).piezas, 0);
    res.auditoriasHoy = audits.filter(a => a.fecha && analyticsDateKey(a.fecha) === hoyStr).length;
    res.productosDistintos = new Set(movsHoy.map(getAnalyticsDistinctProductKey).filter(Boolean)).size;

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
        if (fechaStr === hoyStr) {
            res.historico7Dias[fechaStr] = movsHoy.length;
        } else {
            const movimientosDia = refillMovements.filter(m => movementDateKey(m) === fechaStr);
            res.historico7Dias[fechaStr] = movimientosDia.length;
        }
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
    const hoyStr = getEffectiveTodayDateKey();
    procesarMetricas(hoyStr);
    if (typeof window.applyFiltersAndRender === 'function') {
        window.applyFiltersAndRender();
    }
};

// Recarga de estadísticas con debounce: varios movimientos seguidos
// producen una sola consulta a Firebase. No se crea bucle porque
// loadStats() limpia _dirty al terminar y no vuelve a registrar.
let _analyticsReloadTimer = null;
window.programarRecargaEstadisticas = function () {
    if (_analyticsReloadTimer) clearTimeout(_analyticsReloadTimer);
    _analyticsReloadTimer = setTimeout(() => {
        _analyticsReloadTimer = null;
        if (typeof window.loadStats === 'function') {
            window.loadStats(true);
        }
    }, 6000);
    if (_analyticsReloadTimer && typeof _analyticsReloadTimer.unref === 'function') {
        _analyticsReloadTimer.unref();
    }
};

// Al entrar a Stock/Datos: si las estadísticas están sucias o tienen
// más de 30 s, recargar en segundo plano (loadStats repinta al llegar).
window.recargarEstadisticasSiViejas = function () {
    const st = window.ANALYTICS_STATE;
    if (!st || typeof window.loadStats !== 'function') return null;
    const edad = st._lastLoadedAt ? (Date.now() - st._lastLoadedAt) : Infinity;
    if (st._dirty || edad > 30000) {
        return window.loadStats(true);
    }
    if (typeof window.renderAnalyticsUI === 'function') {
        window.renderAnalyticsUI();
    }
    return null;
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
    // Conservar la ventana completa de 30 días que usa el promedio.
    // Antes se recortaba a los últimos 300 movimientos de todos los
    // tipos y en tiendas con mucho movimiento el promedio salía bajo
    // (ej. Hotcakes 630g: 170 pzs en vez de 280 reales en 30 días).
    const hace30 = new Date(getEffectiveAnalyticsNow());
    hace30.setDate(hace30.getDate() - 29);
    hace30.setHours(0, 0, 0, 0);
    const hace30Str = typeof getLocalDateString === 'function'
        ? getLocalDateString(hace30)
        : hace30.toISOString().slice(0, 10);
    window.ANALYTICS_STATE.movimientos = window.ANALYTICS_STATE.movimientos.filter((mov) => {
        if (mov === m) return true;
        const fechaMov = movementDateKey(mov);
        return !fechaMov || fechaMov >= hace30Str;
    });
    const det = window.PROFILE_STATE?.determinante || window.ANALYTICS_STATE?.determinante;
    if (det) {
        window.ANALYTICS_STATE._lastLoadedDeterminante = det;
        window.ANALYTICS_STATE.determinante = det;
    }
    // No fingir una carga fresca de Firebase: el movimiento local ya
    // actualiza las métricas al momento, pero el estado queda sucio y
    // se programa una recarga real con debounce para traer también
    // movimientos de otros teléfonos.
    window.ANALYTICS_STATE._dirty = true;
    window.recalcularMetricasLocales();
    window.programarRecargaEstadisticas();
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
