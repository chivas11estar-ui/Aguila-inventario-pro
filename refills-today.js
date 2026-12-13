// ============================================================
// Águila Inventario Pro - Módulo: refills-today.js
// Vista móvil "Rellenos de hoy" (Hechos hoy vs. Lo que falta)
// Endurecido: dedup sin huella vieja, reintento de pendientes,
// sin recursión, debounce en inventario, medianoche y offline
// Copyright © 2026 José A. G. Betancourt
// ============================================================

'use strict';

(function initRefillsTodayModule() {
  const REFILL_TYPES = new Set(['salida', 'entrada_directa_anaquel']);
  const CONFIRMED_MOVEMENT_TYPES = new Set(['salida', 'entrada_directa_anaquel', 'entrada', 'recepcion']);
  const PENDING_STATES = new Set([
    'pending',
    'stock_confirmado_movimiento_pendiente'
  ]);
  const CANCELLED_STATES = new Set(['cancelled']);
  const CACHE_PREFIX = 'aguila_refills_today_';
  const RECON_ACK_PREFIX = 'aguila_reconciled_ops_';
  const MAX_REASONABLE_BOXES = 100000;
  const CLOCK_SKEW_WARN_MS = 5 * 60 * 1000;
  const INVENTORY_HOOK_DEBOUNCE_MS = 250;

  window.REFILLS_TODAY_STATE = window.REFILLS_TODAY_STATE || {
    determinante: '',
    movimientos: [],
    missingFilter: 'actionable', // 'actionable' | 'urgent' | 'available' | 'out_of_stock' | 'all'
    searchTerm: '',
    showAllMissing: false,
    showAllDone: false,
    lastReport: null,
    lastRenderedDate: '',
    lastDataSignature: '',
    serverTimeOffsetMs: 0,
    clockSkewDetected: false,
    isLoading: false,
    isRetryingPending: false,
    _isSubscribing: false,
    _loadingPromise: null,
    _isRefreshingSummary: false,
    _inventoryRefreshTimer: null,
    _subscribedDet: null,
    _subscribedDate: '',
    _unsubscribe: null,
    _offsetSubscribed: false,
    _inventoryHooked: false,
    _subscriptionToken: 0,
    _autoRetriedOpIds: new Set()
  };

  if (!(window.REFILLS_TODAY_STATE._autoRetriedOpIds instanceof Set)) {
    window.REFILLS_TODAY_STATE._autoRetriedOpIds = new Set();
  }

  function escapeText(value) {
    if (typeof window !== 'undefined' && typeof window.escapeHtml === 'function') {
      return window.escapeHtml(value);
    }
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function stripAccents(value) {
    return String(value ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function parseNonNegativeNumber(value) {
    if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
      return null;
    }
    const num = Number(value);
    if (!Number.isFinite(num) || num < 0) return null;
    return num;
  }

  function roundBoxes(value) {
    const num = parseNonNegativeNumber(value);
    if (num === null) return 0;
    const clamped = Math.min(num, MAX_REASONABLE_BOXES);
    return Number(clamped.toFixed(2));
  }

  function formatDisplayNumber(num) {
    const safe = Number(num);
    if (!Number.isFinite(safe)) return '0';
    try {
      return safe.toLocaleString('es-MX', { maximumFractionDigits: 2 });
    } catch (_) {
      return String(Number(safe.toFixed(2)));
    }
  }

  function normalizeCode(code) {
    return String(code ?? '').trim().replace(/[.#$\[\]/]/g, '_').toLowerCase();
  }

  function hashMix(seed, str) {
    let h = seed >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h;
  }

  function getEffectiveNow(overrideNow) {
    if (overrideNow instanceof Date && !Number.isNaN(overrideNow.getTime())) {
      return overrideNow;
    }
    const offset = Number(window.REFILLS_TODAY_STATE?.serverTimeOffsetMs) || 0;
    return new Date(Date.now() + offset);
  }

  function getTodayLocalStr(now = getEffectiveNow()) {
    if (typeof window !== 'undefined' && typeof window.getLocalDateString === 'function') {
      return window.getLocalDateString(now);
    }
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function extractTimestampMs(mov) {
    if (!mov || typeof mov !== 'object') return 0;
    const raw = mov.fecha ?? mov.timestamp ?? mov.confirmadaEn;
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
    if (typeof raw === 'string' && raw.trim()) {
      const parsed = new Date(raw.trim()).getTime();
      return Number.isFinite(parsed) ? parsed : 0;
    }
    return 0;
  }

  function extractMovementLocalDate(mov) {
    if (!mov || typeof mov !== 'object') return '';
    const raw = mov.fecha ?? mov.timestamp ?? mov.confirmadaEn;
    if (!raw) return '';
    if (typeof window !== 'undefined' && typeof window.isoToLocalDate === 'function') {
      return window.isoToLocalDate(raw);
    }
    if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
      return raw.trim();
    }
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return '';
    return getTodayLocalStr(d);
  }

  function formatRefillHour(mov) {
    const ts = extractTimestampMs(mov);
    if (!ts) return 'Hora N/D';
    try {
      return new Intl.DateTimeFormat('es-MX', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      }).format(new Date(ts));
    } catch (_) {
      const d = new Date(ts);
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return `${hh}:${mm}`;
    }
  }

  function formatSpanishTodayHeader(now = getEffectiveNow()) {
    try {
      return new Intl.DateTimeFormat('es-MX', {
        weekday: 'short',
        day: 'numeric',
        month: 'short'
      }).format(now);
    } catch (_) {
      return getTodayLocalStr(now);
    }
  }

  function formatPromoterLabel(usuario) {
    const raw = String(usuario || '').trim();
    if (!raw || raw === 'sistema') return 'Promotor';

    const currentUserEmail = typeof firebase !== 'undefined' && firebase.auth?.().currentUser?.email
      ? String(firebase.auth().currentUser.email).trim().toLowerCase()
      : '';
    const profileName = String(window.PROFILE_STATE?.nombre || '').trim();

    if (currentUserEmail && raw.toLowerCase() === currentUserEmail && profileName) {
      return `${profileName} (${raw})`;
    }

    if (raw.includes('@')) {
      const alias = raw.split('@')[0]
        .replace(/[._-]+/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase());
      return `${alias} (${raw})`;
    }

    return raw;
  }

  function isPendingOrUnreconciledMovement(mov) {
    if (!mov || typeof mov !== 'object') return false;
    const tipo = String(mov.tipo || '').trim();
    const estado = String(mov.estadoOperacion || '').trim();
    if (CANCELLED_STATES.has(estado) || tipo === 'cancelado') return false;
    return tipo === 'operacion_pendiente'
      || PENDING_STATES.has(estado)
      || mov.requiereReconciliacion === true;
  }

  function isNeedsReconciliationMovement(mov) {
    if (!mov || typeof mov !== 'object') return false;
    const tipo = String(mov.tipo || '').trim();
    const estado = String(mov.estadoOperacion || '').trim();
    return mov.requiereReconciliacion === true
      || tipo === 'fallido'
      || estado === 'stock_confirmado_movimiento_pendiente';
  }

  function isRefillMovement(mov) {
    if (!mov || typeof mov !== 'object') return false;
    if (isPendingOrUnreconciledMovement(mov)) return false;
    const tipo = String(mov.tipo || '').trim();
    const estado = String(mov.estadoOperacion || '').trim();
    if (CANCELLED_STATES.has(estado) || tipo === 'cancelado' || tipo === 'fallido') return false;
    if (!REFILL_TYPES.has(tipo)) return false;
    return true;
  }

  function isMovementToday(mov, todayStr = getTodayLocalStr()) {
    return extractMovementLocalDate(mov) === todayStr;
  }

  function getMovementStatePriority(mov) {
    if (!mov || typeof mov !== 'object') return 0;
    const tipo = String(mov.tipo || '').trim();
    const estado = String(mov.estadoOperacion || '').trim();
    if (isNeedsReconciliationMovement(mov)) {
      return 2;
    }
    if (estado === 'confirmed' || REFILL_TYPES.has(tipo) || tipo === 'entrada' || tipo === 'recepcion') {
      return 4;
    }
    if (CANCELLED_STATES.has(estado) || tipo === 'cancelado') {
      return 3;
    }
    if (tipo === 'operacion_pendiente' || estado === 'pending') {
      return 1;
    }
    return 1;
  }

  function mergeMovementRecords(prev, incoming, canonicalOpId = '') {
    if (!prev) {
      return canonicalOpId ? { ...incoming, operationId: canonicalOpId } : { ...incoming };
    }
    const prevPrio = getMovementStatePriority(prev);
    const nextPrio = getMovementStatePriority(incoming);

    let winner;
    let loser;
    if (prevPrio > nextPrio) {
      winner = prev;
      loser = incoming;
    } else if (nextPrio > prevPrio) {
      winner = incoming;
      loser = prev;
    } else {
      const prevTs = extractTimestampMs(prev);
      const nextTs = extractTimestampMs(incoming);
      if (prevTs > nextTs) {
        winner = prev;
        loser = incoming;
      } else {
        winner = incoming;
        loser = prev;
      }
    }

    const merged = { ...loser, ...winner };
    if (canonicalOpId) merged.operationId = canonicalOpId;

    // Preservar historial descriptivo no vacío cuando un registro de reconciliación es parcial
    if (!String(merged.productoNombre || '').trim() && String(loser.productoNombre || '').trim()) {
      merged.productoNombre = loser.productoNombre;
    }
    if (!String(merged.productoCodigo || merged.codigoBarra || '').trim()) {
      const fallbackCode = String(loser.productoCodigo || loser.codigoBarra || '').trim();
      if (fallbackCode) merged.productoCodigo = fallbackCode;
    }
    if (!String(merged.marca || '').trim() && String(loser.marca || '').trim()) {
      merged.marca = loser.marca;
    }
    if ((merged.cajasSolicitadas === undefined || merged.cajasSolicitadas === null) && loser.cajasSolicitadas !== undefined) {
      merged.cajasSolicitadas = loser.cajasSolicitadas;
    }

    // Nunca contaminar un registro confirmado o cancelado con banderas obsoletas de reconciliación/error
    const winnerPrio = getMovementStatePriority(winner);
    if (winnerPrio >= 3) {
      if (winner.requiereReconciliacion !== true) {
        delete merged.requiereReconciliacion;
      }
      if (!winner.errorMovimiento) {
        delete merged.errorMovimiento;
      }
    }

    return merged;
  }

  function buildMovementFingerprint(mov) {
    const tipo = String(mov.tipo || '').trim();
    const code = normalizeCode(mov.productoCodigo || mov.codigoBarra || mov.productoNombre);
    const tsSec = Math.floor(extractTimestampMs(mov) / 1000);
    const cajas = roundBoxes(mov.cajasMovidas ?? mov.cajasSolicitadas ?? 0);
    const user = String(mov.usuario || '').trim().toLowerCase();
    return `${tipo}|${code}|${tsSec}|${cajas}|${user}`;
  }

  function normalizeMovementArray(source) {
    if (Array.isArray(source)) return source;
    if (source && typeof source === 'object') {
      return Object.entries(source).map(([key, val]) => (
        val && typeof val === 'object'
          ? { operationId: val.operationId || key, ...val }
          : null
      )).filter(Boolean);
    }
    return [];
  }

  function mergeMovementSources(...sources) {
    const byOpId = new Map();
    const opIdToFp = new Map();
    const byFingerprint = new Map();

    sources.forEach((rawSrc) => {
      const src = normalizeMovementArray(rawSrc);
      src.forEach((m) => {
        if (!m || typeof m !== 'object') return;
        const opId = String(m.operationId || m._key || '').trim();
        const fp = buildMovementFingerprint(m);

        if (opId) {
          const prevByOp = byOpId.get(opId);
          const fpCandidate = byFingerprint.get(fp);
          const fpCandidateOpId = fpCandidate ? String(fpCandidate.operationId || fpCandidate._key || '').trim() : '';
          // Evitar colisiones por huella entre dos operationId distintos
          const prevByFp = (fpCandidate && (!fpCandidateOpId || fpCandidateOpId === opId)) ? fpCandidate : null;
          const prev = prevByOp || prevByFp || null;
          const oldFp = opIdToFp.get(opId) || (prevByOp ? buildMovementFingerprint(prevByOp) : '');

          const merged = mergeMovementRecords(prev, m, opId);

          const mergedFp = buildMovementFingerprint(merged);
          // Eliminar huella anterior si el tipo, fecha o cantidad cambiaron al confirmar
          if (oldFp && oldFp !== mergedFp && byFingerprint.get(oldFp) === prevByOp) {
            byFingerprint.delete(oldFp);
          }
          if (fp !== mergedFp && byFingerprint.get(fp) === prev) {
            byFingerprint.delete(fp);
          }

          byOpId.set(opId, merged);
          opIdToFp.set(opId, mergedFp);
          byFingerprint.set(mergedFp, merged);
        } else {
          const existing = byFingerprint.get(fp);
          if (existing) {
            const existingOpId = String(existing.operationId || existing._key || '').trim();
            if (existingOpId) {
              const oldFp = opIdToFp.get(existingOpId) || fp;
              const merged = mergeMovementRecords(existing, m, existingOpId);
              const mergedFp = buildMovementFingerprint(merged);
              if (oldFp && oldFp !== mergedFp && byFingerprint.get(oldFp) === existing) {
                byFingerprint.delete(oldFp);
              }
              byOpId.set(existingOpId, merged);
              opIdToFp.set(existingOpId, mergedFp);
              byFingerprint.set(mergedFp, merged);
            } else {
              const merged = mergeMovementRecords(existing, m, '');
              const mergedFp = buildMovementFingerprint(merged);
              if (fp !== mergedFp) {
                byFingerprint.delete(fp);
              }
              byFingerprint.set(mergedFp, merged);
            }
          } else {
            byFingerprint.set(fp, { ...m });
          }
        }
      });
    });

    const seenOpIds = new Set();
    const unique = new Set();
    const result = [];
    byOpId.forEach((item, opId) => {
      seenOpIds.add(opId);
      if (!unique.has(item)) {
        unique.add(item);
        result.push(item);
      }
    });
    byFingerprint.forEach((item) => {
      const itemOpId = String(item.operationId || item._key || '').trim();
      if (itemOpId && seenOpIds.has(itemOpId)) return;
      if (!unique.has(item)) {
        unique.add(item);
        result.push(item);
      }
    });
    return result;
  }

  function computeSummarySignature(det, todayStr, rawProducts, movimientos, analyticsPerProduct) {
    let prodHash = 2166136261;
    const prods = Array.isArray(rawProducts) ? rawProducts : [];
    for (let i = 0; i < prods.length; i++) {
      const p = prods[i];
      if (!p) continue;
      const code = String(p.codigoBarras || p.codigo || p.id || '');
      const stock = Number(p.totalCajas ?? p.stockTotal ?? p.cajas ?? 0) || 0;
      const loc = String(p.ubicacion || p.bodega || '');
      prodHash = hashMix(prodHash, `${code}:${stock.toFixed(2)}:${loc};`);
    }

    let movHash = 2166136261;
    const movs = Array.isArray(movimientos) ? movimientos : [];
    for (let i = 0; i < movs.length; i++) {
      const m = movs[i];
      if (!m) continue;
      const opId = String(m.operationId || m._key || '');
      const tipo = String(m.tipo || '');
      const estado = String(m.estadoOperacion || '');
      const rec = m.requiereReconciliacion ? '1' : '0';
      const cajas = Number(m.cajasMovidas ?? m.cajasSolicitadas ?? 0) || 0;
      const ts = extractTimestampMs(m);
      movHash = hashMix(movHash, `${opId}:${tipo}:${estado}:${rec}:${cajas.toFixed(2)}:${ts};`);
    }

    const analyticsCount = analyticsPerProduct && typeof analyticsPerProduct === 'object'
      ? Object.keys(analyticsPerProduct).length
      : 0;

    return `${det}|${todayStr}|p:${prods.length}:${prodHash}|m:${movs.length}:${movHash}|a:${analyticsCount}`;
  }

  function isRefillsTodayTabVisible() {
    if (window.APP_STATE?.activeTab !== 'refills-today') return false;
    if (typeof document === 'undefined') return true;
    const tabEl = document.getElementById('tab-refills-today');
    if (!tabEl) return true;
    return !tabEl.classList.contains('hidden');
  }

  // ============================================================
  // 1. RESUMEN DE RELLENOS REGISTRADOS HOY (Y PENDIENTES DE RED)
  // ============================================================
  function summarizeTodayRefills(movimientos, todayStr = getTodayLocalStr(), analyticsPerProduct = {}) {
    const list = mergeMovementSources(movimientos);
    const items = [];
    const pendientes = [];
    const piecesByCode = new Map();
    const confirmedTimestampsByCode = new Map();

    list.forEach((mov, idx) => {
      if (!isMovementToday(mov, todayStr)) return;

      if (isPendingOrUnreconciledMovement(mov)) {
        const needsReview = isNeedsReconciliationMovement(mov);
        const opId = String(mov.operationId || '').trim();
        pendientes.push({
          id: opId || `pend_${idx}`,
          operationId: opId,
          productoNombre: String(mov.productoNombre || 'Producto sin nombre').trim(),
          productoCodigo: String(mov.productoCodigo || mov.codigoBarra || '').trim(),
          cajasSolicitadas: roundBoxes(mov.cajasMovidas ?? mov.cajasSolicitadas ?? 0),
          hora: formatRefillHour(mov),
          timestampMs: extractTimestampMs(mov),
          requiereReconciliacion: needsReview,
          reintentable: !needsReview,
          estado: needsReview ? 'Por verificar' : 'Pendiente de confirmar',
          posteriorConfirmedCount: 0
        });
        return;
      }

      const movTipo = String(mov.tipo || '').trim();
      const movEstado = String(mov.estadoOperacion || '').trim();
      if (!CANCELLED_STATES.has(movEstado) && movTipo !== 'cancelado' && movTipo !== 'fallido'
        && (movEstado === 'confirmed' || CONFIRMED_MOVEMENT_TYPES.has(movTipo))) {
        const confCode = normalizeCode(mov.productoCodigo || mov.codigoBarra || '');
        if (confCode) {
          const confTs = extractTimestampMs(mov);
          const arr = confirmedTimestampsByCode.get(confCode) || [];
          arr.push(confTs);
          confirmedTimestampsByCode.set(confCode, arr);
        }
      }

      if (!isRefillMovement(mov)) return;

      const ppcRaw = parseNonNegativeNumber(mov.piezasPorCaja);
      const ppc = ppcRaw && ppcRaw >= 1 ? Math.round(ppcRaw) : 1;
      const cajasMovidas = roundBoxes(mov.cajasMovidas ?? mov.cajasSolicitadas ?? 0);
      const explicitPieces = parseNonNegativeNumber(mov.piezasMovidas);
      const piezasMovidas = explicitPieces !== null
        ? Math.min(Math.round(explicitPieces), MAX_REASONABLE_BOXES * ppc)
        : Math.round(cajasMovidas * ppc);

      if (cajasMovidas <= 0 && piezasMovidas <= 0) return;

      const bodegas = Array.isArray(mov.bodegasafectadas)
        ? mov.bodegasafectadas
            .map((b) => String(b?.bodega || '').trim())
            .filter(Boolean)
        : [];

      const usuario = String(mov.usuario || 'sistema').trim();
      const timestampMs = extractTimestampMs(mov);
      const productoCodigo = String(mov.productoCodigo || mov.codigoBarra || '').trim();
      const normCode = normalizeCode(productoCodigo);

      if (normCode) {
        piecesByCode.set(normCode, (piecesByCode.get(normCode) || 0) + piezasMovidas);
      }

      items.push({
        id: String(mov.operationId || `mov_${idx}_${timestampMs}`),
        operationId: String(mov.operationId || '').trim(),
        productoNombre: String(mov.productoNombre || 'Producto sin nombre').trim(),
        productoCodigo,
        marca: String(mov.marca || 'Otra').trim(),
        piezasPorCaja: ppc,
        cajasMovidas,
        piezasMovidas,
        bodegas,
        origenStock: String(
          mov.origenStock ||
          (mov.tipo === 'entrada_directa_anaquel' ? 'entrada_directa_anaquel' : 'bodega')
        ),
        usuario,
        promotorLabel: formatPromoterLabel(usuario),
        hora: formatRefillHour(mov),
        timestampMs,
        esRellenoParcial: false
      });
    });

    const analyticsMap = analyticsPerProduct && typeof analyticsPerProduct === 'object'
      ? analyticsPerProduct
      : {};
    items.forEach((it) => {
      const normCode = normalizeCode(it.productoCodigo);
      const nameKey = String(it.productoNombre || '').trim().toLowerCase();
      const entry =
        (it.productoCodigo && analyticsMap[it.productoCodigo]) ||
        (normCode && analyticsMap[normCode]) ||
        (it.productoNombre && analyticsMap[it.productoNombre]) ||
        (nameKey && analyticsMap[nameKey]) ||
        null;
      const dailyAvg = Number(entry?.daily) || 0;
      const totalHoy = normCode ? (piecesByCode.get(normCode) || it.piezasMovidas) : it.piezasMovidas;
      if (dailyAvg >= 4 && totalHoy < dailyAvg * 0.5) {
        it.esRellenoParcial = true;
      }
    });

    pendientes.forEach((p) => {
      if (!p || p.reintentable) return;
      const pCode = normalizeCode(p.productoCodigo);
      const timestamps = pCode ? (confirmedTimestampsByCode.get(pCode) || []) : [];
      p.posteriorConfirmedCount = p.timestampMs
        ? timestamps.filter((ts) => ts >= p.timestampMs).length
        : timestamps.length;
    });

    items.sort((a, b) => b.timestampMs - a.timestampMs);

    const totalCajas = roundBoxes(items.reduce((sum, item) => sum + item.cajasMovidas, 0));
    const totalPiezas = items.reduce((sum, item) => sum + item.piezasMovidas, 0);
    const codigosUnicos = new Set(
      items.map((item) => normalizeCode(item.productoCodigo) || stripAccents(item.productoNombre)).filter(Boolean)
    );

    return {
      items,
      pendientes,
      totalRegistros: items.length,
      totalCajas,
      totalPiezas,
      productosUnicos: codigosUnicos.size
    };
  }

  // ============================================================
  // 2. CÁLCULO DE "LO QUE FALTA" HOY
  // ============================================================
  function computeMissingRefillsToday(groupedProducts, todayRefillItems, analyticsPerProduct = {}) {
    const products = Array.isArray(groupedProducts) ? groupedProducts : [];
    const doneItems = Array.isArray(todayRefillItems) ? todayRefillItems : [];
    const analyticsMap = analyticsPerProduct && typeof analyticsPerProduct === 'object'
      ? analyticsPerProduct
      : {};

    const refilledCodes = new Set();
    doneItems.forEach((item) => {
      if ((Number(item.cajasMovidas) || 0) <= 0 && (Number(item.piezasMovidas) || 0) <= 0) return;
      const norm = normalizeCode(item.productoCodigo || item.codigoBarra);
      if (norm) refilledCodes.add(norm);
    });

    const missing = [];
    let urgentesCount = 0;
    let disponiblesCount = 0;
    let agotadosCount = 0;

    products.forEach((prod) => {
      if (!prod || typeof prod !== 'object') return;
      const rawCode = String(prod.codigoBarras || prod.codigo || prod.id || '').trim();
      const normCode = normalizeCode(rawCode);
      if (normCode && refilledCodes.has(normCode)) return;

      const ppcRaw = parseNonNegativeNumber(prod.piezasPorCaja);
      const ppc = ppcRaw && ppcRaw >= 1 ? Math.round(ppcRaw) : 1;
      const totalCajas = roundBoxes(
        prod.totalCajas !== undefined
          ? prod.totalCajas
          : (prod.stockTotal !== undefined ? prod.stockTotal : prod.cajas)
      );
      const explicitTotalPieces = parseNonNegativeNumber(prod.totalPiezas);
      const totalPiezas = explicitTotalPieces !== null
        ? Math.round(explicitTotalPieces)
        : Math.round(totalCajas * ppc);

      const bodegasList = Array.isArray(prod.bodegas) ? prod.bodegas : [];
      const bodegasActivas = bodegasList
        .map((b) => ({
          ubicacion: String(b.ubicacion || b.bodega || 'General').trim(),
          cajas: roundBoxes(b.cajas !== undefined ? b.cajas : b.stock)
        }))
        .filter((b) => b.cajas > 0);

      const nameKey = String(prod.nombre || '').trim().toLowerCase();
      const analyticsEntry =
        (rawCode && analyticsMap[rawCode]) ||
        (normCode && analyticsMap[normCode]) ||
        (prod.nombre && analyticsMap[prod.nombre]) ||
        (nameKey && analyticsMap[nameKey]) ||
        null;

      const dailyAvg = Math.round((Number(analyticsEntry?.daily) || 0) * 10) / 10;
      const diasCobertura = dailyAvg > 0 && totalPiezas > 0
        ? Math.ceil(totalPiezas / dailyAvg)
        : null;

      let priority = 'available';
      let priorityRank = 2;
      let badgeText = '📦 En bodega sin relleno';
      let badgeColor = 'var(--primary)';
      let motivo = `${formatDisplayNumber(totalCajas)} caj (${formatDisplayNumber(totalPiezas)} pzs) disponibles en bodega sin relleno hoy`;

      if (totalCajas <= 0) {
        priority = 'out_of_stock';
        priorityRank = 3;
        badgeText = '🚫 Agotado (0 caj)';
        badgeColor = 'var(--error)';
        motivo = 'Sin existencia en bodega (0 caj) y sin relleno hoy';
        agotadosCount++;
      } else if ((diasCobertura !== null && diasCobertura <= 2) || (diasCobertura === null && totalCajas <= 1)) {
        priority = 'urgent';
        priorityRank = 1;
        badgeText = '🔴 Stock bajo / Pick';
        badgeColor = 'var(--warning)';
        motivo = diasCobertura !== null
          ? `Cobertura crítica (${diasCobertura} día${diasCobertura === 1 ? '' : 's'} · ${dailyAvg} pzs/día)`
          : `Stock bajo en bodega (${formatDisplayNumber(totalCajas)} caj) sin relleno hoy`;
        urgentesCount++;
      } else {
        disponiblesCount++;
      }

      missing.push({
        codigoBarras: rawCode,
        nombre: String(prod.nombre || 'Producto sin nombre').trim(),
        marca: String(prod.marca || 'Otra').trim(),
        piezasPorCaja: ppc,
        totalCajas,
        totalPiezas,
        bodegasActivas,
        dailyAvg,
        diasCobertura,
        priority,
        priorityRank,
        badgeText,
        badgeColor,
        motivo
      });
    });

    missing.sort((a, b) => {
      if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;
      if (b.dailyAvg !== a.dailyAvg) return b.dailyAvg - a.dailyAvg;
      if (a.priority === 'available' && b.priority === 'available') {
        return a.totalCajas - b.totalCajas;
      }
      return a.nombre.localeCompare(b.nombre, 'es-MX');
    });

    return {
      items: missing,
      totalAccionables: urgentesCount + disponiblesCount,
      totalFaltantes: missing.length,
      urgentesCount,
      disponiblesCount,
      agotadosCount
    };
  }

  function fallbackGroupProducts(rawProducts) {
    if (typeof window !== 'undefined' && typeof window.groupProductsByBarcode === 'function') {
      return window.groupProductsByBarcode(rawProducts);
    }
    const map = {};
    (Array.isArray(rawProducts) ? rawProducts : []).forEach((p) => {
      const code = String(p.codigoBarras || p.codigo || p.id || '').trim();
      if (!code) return;
      const cajas = roundBoxes(p.totalCajas ?? p.stockTotal ?? p.cajas ?? 0);
      const ppcRaw = parseNonNegativeNumber(p.piezasPorCaja);
      const ppc = ppcRaw && ppcRaw >= 1 ? Math.round(ppcRaw) : 1;
      if (!map[code]) {
        map[code] = {
          codigoBarras: code,
          nombre: p.nombre || 'Sin nombre',
          marca: p.marca || 'Otra',
          piezasPorCaja: ppc,
          bodegas: [],
          totalCajas: 0,
          totalPiezas: 0
        };
      }
      map[code].bodegas.push({
        ubicacion: p.ubicacion || p.bodega || 'General',
        cajas
      });
      map[code].totalCajas = roundBoxes(map[code].totalCajas + cajas);
      map[code].totalPiezas = Math.round(map[code].totalCajas * ppc);
    });
    return Object.values(map);
  }

  function buildRefillsTodayReport(params = {}) {
    const now = getEffectiveNow(params.now);
    const todayStr = params.todayStr || getTodayLocalStr(now);
    const rawProducts = Array.isArray(params.rawProducts)
      ? params.rawProducts
      : (window.INVENTORY_STATE?.productos || []);
    const movimientos = Array.isArray(params.movimientos)
      ? params.movimientos
      : (window.REFILLS_TODAY_STATE?.movimientos || []);
    const analyticsPerProduct = params.analyticsPerProduct
      || window.ANALYTICS_STATE?.resumen?.analyticsPerProduct
      || {};

    const groupedProducts = fallbackGroupProducts(rawProducts);
    const hechos = summarizeTodayRefills(movimientos, todayStr, analyticsPerProduct);
    const faltan = computeMissingRefillsToday(groupedProducts, hechos.items, analyticsPerProduct);

    return {
      determinante: params.determinante || getActiveDeterminanteSync(),
      todayStr,
      fechaHeader: formatSpanishTodayHeader(now),
      clockSkewDetected: Boolean(window.REFILLS_TODAY_STATE?.clockSkewDetected),
      hechos,
      faltan
    };
  }

  // ============================================================
  // 3. CACHÉ OFFLINE, LIMPIEZA, RELOJ SERVIDOR Y FIREBASE RTDB
  // ============================================================
  function getActiveDeterminanteSync() {
    return window.INVENTORY_CORE?.determinante
      || window.INVENTORY_STATE?.determinante
      || window.PROFILE_STATE?.determinante
      || '';
  }

  function resetStateIfStoreChanged(det) {
    const state = window.REFILLS_TODAY_STATE;
    if (!det || state.determinante === det) return;
    if (typeof state._unsubscribe === 'function') {
      try { state._unsubscribe(); } catch (_) {}
      state._unsubscribe = null;
    }
    state.determinante = det;
    state.movimientos = [];
    state.lastReport = null;
    state.lastDataSignature = '';
    state.searchTerm = '';
    state._subscribedDet = null;
    state._subscribedDate = '';
    state._subscriptionToken = (state._subscriptionToken || 0) + 1;
    if (state._autoRetriedOpIds instanceof Set) {
      state._autoRetriedOpIds.clear();
    }
  }

  function getLocalCacheKey(det, todayStr = getTodayLocalStr()) {
    return `${CACHE_PREFIX}${det || 'default'}_${todayStr}`;
  }

  function getReconAckKey(det, todayStr = getTodayLocalStr()) {
    return `${RECON_ACK_PREFIX}${det || 'default'}_${todayStr}`;
  }

  function pruneOldOfflineCaches(activeTodayStr = getTodayLocalStr()) {
    try {
      if (typeof localStorage === 'undefined' || typeof localStorage.length !== 'number') return;
      const toRemove = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        const isManaged = key.startsWith(CACHE_PREFIX) || key.startsWith(RECON_ACK_PREFIX);
        if (isManaged && !key.endsWith(`_${activeTodayStr}`)) {
          toRemove.push(key);
        }
      }
      toRemove.forEach((k) => localStorage.removeItem(k));
    } catch (_) {
      // Ignorar restricciones de almacenamiento
    }
  }

  function readAcknowledgedReconOps(det, todayStr = getTodayLocalStr()) {
    if (!det || typeof localStorage === 'undefined') return new Set();
    try {
      const raw = localStorage.getItem(getReconAckKey(det, todayStr));
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed.map(String));
      if (parsed && typeof parsed === 'object') return new Set(Object.keys(parsed));
      return new Set();
    } catch (_) {
      return new Set();
    }
  }

  function acknowledgeReconciliationOp(det, todayStr, opId, meta = {}) {
    if (!det || !opId || typeof localStorage === 'undefined') return false;
    try {
      pruneOldOfflineCaches(todayStr);
      const key = getReconAckKey(det, todayStr);
      let current = {};
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          current = parsed;
        }
      }
      current[String(opId)] = {
        acknowledgedAt: Date.now(),
        codigo: String(meta?.codigo || '').trim()
      };
      localStorage.setItem(key, JSON.stringify(current));
      return true;
    } catch (_) {
      return false;
    }
  }

  function readOfflineMovementsCache(det, todayStr = getTodayLocalStr()) {
    if (!det) return [];
    try {
      const raw = localStorage.getItem(getLocalCacheKey(det, todayStr));
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function writeOfflineMovementsCache(det, movimientos, todayStr = getTodayLocalStr()) {
    if (!det) return;
    try {
      pruneOldOfflineCaches(todayStr);
      const todayOnly = mergeMovementSources(movimientos)
        .filter((m) => isMovementToday(m, todayStr) && (isRefillMovement(m) || isPendingOrUnreconciledMovement(m)));
      localStorage.setItem(getLocalCacheKey(det, todayStr), JSON.stringify(todayOnly));
    } catch (_) {
      // Ignorar si localStorage está lleno o restringido
    }
  }

  function readLocalPendingRefillsForToday(det, todayStr) {
    if (typeof window.getPendingRefillsForToday === 'function') {
      try {
        return window.getPendingRefillsForToday(det, todayStr) || [];
      } catch (_) {
        return [];
      }
    }
    return [];
  }

  function triggerAutoRetryIfNeeded(report, source = 'open_today') {
    if (!isRefillsTodayTabVisible()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (typeof window.retryPendingRefillOperations !== 'function') return;

    const state = window.REFILLS_TODAY_STATE;
    if (!(state._autoRetriedOpIds instanceof Set)) {
      state._autoRetriedOpIds = new Set();
    }

    const retryable = (report?.hechos?.pendientes || []).filter(
      (p) => p && p.reintentable && p.operationId && !state._autoRetriedOpIds.has(p.operationId)
    );
    if (retryable.length === 0) return;

    const opIds = retryable.map((p) => p.operationId);
    opIds.forEach((opId) => state._autoRetriedOpIds.add(opId));
    Promise.resolve(
      window.retryPendingRefillOperations({ source, silent: true })
    ).then((res) => {
      if (res && res.skipped && (res.reason === 'offline' || res.reason === 'in_progress')) {
        opIds.forEach((opId) => state._autoRetriedOpIds.delete(opId));
      }
    }).catch(() => {
      opIds.forEach((opId) => state._autoRetriedOpIds.delete(opId));
    });
  }

  function initServerTimeOffsetListener() {
    const state = window.REFILLS_TODAY_STATE;
    if (state._offsetSubscribed) return;
    if (typeof firebase === 'undefined' || typeof firebase.database !== 'function') return;

    try {
      const offsetRef = firebase.database().ref('.info/serverTimeOffset');
      const onOffsetValue = (snap) => {
        const offset = Number(snap.val()) || 0;
        const prevDate = state.lastRenderedDate;
        state.serverTimeOffsetMs = offset;
        state.clockSkewDetected = Math.abs(offset) > CLOCK_SKEW_WARN_MS;
        const newDate = getTodayLocalStr(getEffectiveNow());
        if (prevDate && newDate !== prevDate) {
          checkRefillsTodayRollover();
        }
      };
      state._offsetSubscribed = true;
      offsetRef.on('value', onOffsetValue);

      const unsubOffset = () => {
        try { offsetRef.off('value', onOffsetValue); } catch (_) {}
        state._offsetSubscribed = false;
      };
      state._offsetUnsubscribe = unsubOffset;
      if (window.LISTENERS_MANAGER && typeof window.LISTENERS_MANAGER.register === 'function') {
        window.LISTENERS_MANAGER.register('refills_today_offset_listener', unsubOffset);
      }
    } catch (_) {
      state._offsetSubscribed = false;
    }
  }

  function scheduleInventorySummaryRefresh() {
    const state = window.REFILLS_TODAY_STATE;
    clearTimeout(state._inventoryRefreshTimer);
    state._inventoryRefreshTimer = setTimeout(() => {
      state._inventoryRefreshTimer = null;
      refreshRefillsTodaySummary({ fromInventoryHook: true });
    }, INVENTORY_HOOK_DEBOUNCE_MS);
  }

  function installInventorySyncHook() {
    const state = window.REFILLS_TODAY_STATE;
    if (state._inventoryHooked) return;
    if (typeof window.applyFiltersAndRender !== 'function') return;

    const originalApply = window.applyFiltersAndRender;
    window.applyFiltersAndRender = function wrappedApplyFiltersAndRender(...args) {
      const result = originalApply.apply(this, args);
      try {
        scheduleInventorySummaryRefresh();
      } catch (_) {}
      return result;
    };
    state._inventoryHooked = true;
  }

  function syncBadgesAndCounters(report) {
    if (!report) return;
    const doneCount = report.hechos.totalRegistros;
    const actionableCount = report.faltan.totalAccionables;

    const badgeDone = document.getElementById('refill-today-badge-done');
    if (badgeDone) badgeDone.textContent = `✅ ${doneCount} hoy`;

    const badgeMissing = document.getElementById('refill-today-badge-missing');
    if (badgeMissing) badgeMissing.textContent = `⚠️ ${actionableCount} faltan`;

    const totalMovEl = document.getElementById('total-movements');
    if (totalMovEl) totalMovEl.textContent = String(report.hechos.totalCajas);
  }

  function refreshRefillsTodaySummary(options = {}) {
    const state = window.REFILLS_TODAY_STATE;
    if (state._isRefreshingSummary) return state.lastReport;

    state._isRefreshingSummary = true;
    try {
      installInventorySyncHook();
      const det = getActiveDeterminanteSync();
      resetStateIfStoreChanged(det);

      const todayStr = getTodayLocalStr(getEffectiveNow());
      const fromInventoryHook = Boolean(options && options.fromInventoryHook);
      const force = Boolean(options && options.force);

      const needCacheRead = !fromInventoryHook || !state.lastReport || state.lastRenderedDate !== todayStr || force;
      const localPending = needCacheRead ? readLocalPendingRefillsForToday(det, todayStr) : [];
      const cached = needCacheRead ? readOfflineMovementsCache(det, todayStr) : [];
      const analyticsMovs = window.ANALYTICS_STATE?.movimientos || [];
      const merged = mergeMovementSources(localPending, cached, analyticsMovs, state.movimientos)
        .filter((m) => isMovementToday(m, todayStr));

      const rawProducts = window.INVENTORY_STATE?.productos || [];
      const analyticsPerProduct = window.ANALYTICS_STATE?.resumen?.analyticsPerProduct || {};
      const nextSignature = computeSummarySignature(det, todayStr, rawProducts, merged, analyticsPerProduct);

      // Si los datos de hoy y el inventario no cambiaron, evitar recalcular todo
      if (!force && state.lastReport && state.lastDataSignature === nextSignature) {
        if (isRefillsTodayTabVisible() && !document.getElementById('refills-today-missing-list')) {
          renderRefillsTodayUI(state.lastReport);
        }
        return state.lastReport;
      }

      state.movimientos = merged;
      state.lastRenderedDate = todayStr;
      state.lastDataSignature = nextSignature;

      const report = buildRefillsTodayReport({
        determinante: det,
        todayStr,
        rawProducts,
        movimientos: merged,
        analyticsPerProduct
      });
      state.lastReport = report;
      syncBadgesAndCounters(report);

      // Renderizar la vista Hoy únicamente si la pestaña está visible
      if (isRefillsTodayTabVisible()) {
        renderRefillsTodayUI(report);
      }

      // Los filtros/renders de inventario no alteran los rellenos de Estadísticas
      if (!fromInventoryHook && typeof window.refreshAnalyticsRefillDropdown === 'function') {
        window.refreshAnalyticsRefillDropdown();
      }
      return report;
    } finally {
      state._isRefreshingSummary = false;
    }
  }

  function resolveSafeTodayTimestamp(mov, effectiveNow, todayStr) {
    const existingTs = extractTimestampMs(mov);
    if (existingTs > 0) {
      if (isMovementToday(mov, todayStr)) return existingTs;
      // Si se acaba de generar con reloj local desfasado respecto al servidor, alinear con hora del servidor
      if (Math.abs(existingTs - Date.now()) < 60 * 1000) return effectiveNow.getTime();
      return existingTs;
    }
    return effectiveNow.getTime();
  }

  function applyMovementUpdateToState(mov, options = {}) {
    if (!mov || typeof mov !== 'object') return;
    const det = getActiveDeterminanteSync();
    resetStateIfStoreChanged(det);

    const effectiveNow = getEffectiveNow();
    const todayStr = getTodayLocalStr(effectiveNow);
    const tsToUse = resolveSafeTodayTimestamp(mov, effectiveNow, todayStr);
    const adjustedMov = {
      ...mov,
      fecha: tsToUse,
      timestamp: tsToUse
    };
    if (options.forceConfirmed) {
      adjustedMov.estadoOperacion = 'confirmed';
      delete adjustedMov.requiereReconciliacion;
      delete adjustedMov.errorMovimiento;
    }

    if (!isMovementToday(adjustedMov, todayStr)) return;

    const merged = mergeMovementSources(
      window.REFILLS_TODAY_STATE.movimientos,
      [adjustedMov]
    ).filter((m) => isMovementToday(m, todayStr));
    window.REFILLS_TODAY_STATE.movimientos = merged;
    writeOfflineMovementsCache(det, merged, todayStr);
    refreshRefillsTodaySummary({ force: true });
  }

  function onRefillMovementConfirmed(confirmedMov) {
    applyMovementUpdateToState(confirmedMov, { forceConfirmed: true });
  }

  function onRefillMovementUpdated(updatedMov) {
    applyMovementUpdateToState(updatedMov, { forceConfirmed: false });
  }

  function checkRefillsTodayRollover() {
    const state = window.REFILLS_TODAY_STATE;
    const currentToday = getTodayLocalStr(getEffectiveNow());
    if (state.lastRenderedDate && state.lastRenderedDate !== currentToday) {
      pruneOldOfflineCaches(currentToday);
      state.movimientos = [];
      state.lastRenderedDate = currentToday;
      state.lastDataSignature = '';
      if (state._autoRetriedOpIds instanceof Set) {
        state._autoRetriedOpIds.clear();
      }
      if (!state._isSubscribing) {
        loadRefillsToday(true);
      }
      if (typeof window.refreshAnalyticsRefillDropdown === 'function') {
        window.refreshAnalyticsRefillDropdown();
      }
      return true;
    }
    return false;
  }

  async function loadRefillsToday(forceReload = false) {
    const state = window.REFILLS_TODAY_STATE;

    // Candado anti-reentrancia: ninguna ruta puede reingresar mientras hay una carga en curso
    if (state._isSubscribing) {
      return state._loadingPromise || state.lastReport;
    }

    const syncDet = getActiveDeterminanteSync();
    const syncToday = getTodayLocalStr(getEffectiveNow());
    if (!forceReload
      && syncDet
      && state._subscribedDet === syncDet
      && state._subscribedDate === syncToday) {
      const report = refreshRefillsTodaySummary();
      triggerAutoRetryIfNeeded(report, 'open_today');
      return state.lastReport;
    }

    state._isSubscribing = true;

    let finishedSync = false;
    const runPromise = (async () => {
      try {
        initServerTimeOffsetListener();
        installInventorySyncHook();

        let det = getActiveDeterminanteSync();
        if (!det && typeof window.getCachedDeterminante === 'function') {
          det = await window.getCachedDeterminante();
        }
        resetStateIfStoreChanged(det);

        if ((!window.INVENTORY_STATE?.productos || window.INVENTORY_STATE.productos.length === 0)
          && typeof window.cargarInventario === 'function') {
          window.cargarInventario();
        }

        // 1. Renderizado inmediato (0ms) desde caché offline + memoria
        const initialReport = refreshRefillsTodaySummary({ force: true });
        triggerAutoRetryIfNeeded(initialReport, 'open_today');

        if (!det || typeof firebase === 'undefined' || typeof firebase.database !== 'function') {
          return state.lastReport;
        }

        const currentTodayStr = getTodayLocalStr(getEffectiveNow());
        if (state._subscribedDet === det
          && state._subscribedDate === currentTodayStr
          && !forceReload) {
          return state.lastReport;
        }

        if (typeof state._unsubscribe === 'function') {
          try { state._unsubscribe(); } catch (_) {}
          state._unsubscribe = null;
        }
        if (window.LISTENERS_MANAGER) {
          window.LISTENERS_MANAGER.unsubscribe('refills_today_listener');
        }

        // Marcar estado de suscripción ANTES de adjuntar on('value')
        state._subscribedDet = det;
        state._subscribedDate = currentTodayStr;
        state.isLoading = true;
        const subscriptionToken = (state._subscriptionToken || 0) + 1;
        state._subscriptionToken = subscriptionToken;

        // Ventana numérica de 72h sobre el índice 'fecha' (rápida en red móvil y segura en zona horaria)
        const nowRef = getEffectiveNow();
        const dayStart = new Date(nowRef.getFullYear(), nowRef.getMonth(), nowRef.getDate()).getTime();
        const windowStartMs = dayStart - 24 * 60 * 60 * 1000;
        const windowEndMs = dayStart + 48 * 60 * 60 * 1000 - 1;

        const baseRef = firebase.database().ref(`movimientos/${det}`);
        const movsQuery = typeof baseRef.orderByChild === 'function'
          ? baseRef.orderByChild('fecha').startAt(windowStartMs).endAt(windowEndMs)
          : baseRef.limitToLast(400);

        movsQuery.on('value', (snapshot) => {
          // Ignorar respuestas tardías de suscripciones previas o de otra tienda
          if (state._subscriptionToken !== subscriptionToken || (state.determinante && state.determinante !== det)) {
            return;
          }
          state.isLoading = false;
          // Calcular SIEMPRE la fecha actual dinámicamente (evita congelación en medianoche)
          const activeTodayStr = getTodayLocalStr(getEffectiveNow());
          const val = snapshot.val() || {};
          const remoteList = Object.entries(val).map(([key, item]) => ({
            operationId: item?.operationId || key,
            ...(item || {})
          }));

          const prevInMem = state.determinante === det ? state.movimientos : [];
          const merged = mergeMovementSources(
            readLocalPendingRefillsForToday(det, activeTodayStr),
            readOfflineMovementsCache(det, activeTodayStr),
            prevInMem,
            remoteList
          ).filter((m) => isMovementToday(m, activeTodayStr));

          const rawProducts = window.INVENTORY_STATE?.productos || [];
          const analyticsPerProduct = window.ANALYTICS_STATE?.resumen?.analyticsPerProduct || {};

          state.movimientos = merged;
          state.lastRenderedDate = activeTodayStr;
          state.lastDataSignature = computeSummarySignature(
            det,
            activeTodayStr,
            rawProducts,
            merged,
            analyticsPerProduct
          );
          writeOfflineMovementsCache(det, merged, activeTodayStr);

          const report = buildRefillsTodayReport({
            determinante: det,
            todayStr: activeTodayStr,
            rawProducts,
            movimientos: merged,
            analyticsPerProduct
          });
          state.lastReport = report;
          syncBadgesAndCounters(report);

          if (isRefillsTodayTabVisible()) {
            renderRefillsTodayUI(report);
            triggerAutoRetryIfNeeded(report, 'open_today');
          }
          const analyticsDet = window.ANALYTICS_STATE?.determinante || window.ANALYTICS_STATE?._lastLoadedDeterminante;
          if (!analyticsDet || analyticsDet === det) {
            if (typeof window.recalcularMetricasLocales === 'function') {
              window.recalcularMetricasLocales();
            } else if (typeof window.procesarMetricas === 'function') {
              window.procesarMetricas(activeTodayStr);
            }
            if (window.APP_STATE?.activeTab === 'analytics' && typeof window.renderAnalyticsUI === 'function') {
              window.renderAnalyticsUI();
            }
          }
          if (typeof window.refreshAnalyticsRefillDropdown === 'function') {
            window.refreshAnalyticsRefillDropdown();
          }
        }, () => {
          if (state._subscriptionToken !== subscriptionToken) return;
          state.isLoading = false;
          refreshRefillsTodaySummary({ force: true });
        });

        const unsub = () => {
          try { movsQuery.off('value'); } catch (_) {}
          state._subscribedDet = null;
          state._subscribedDate = '';
        };
        state._unsubscribe = unsub;
        if (window.LISTENERS_MANAGER) {
          window.LISTENERS_MANAGER.register('refills_today_listener', unsub);
        }

        return state.lastReport;
      } finally {
        finishedSync = true;
        state._isSubscribing = false;
        state._loadingPromise = null;
      }
    })();

    if (!finishedSync) {
      state._loadingPromise = runPromise;
    }
    return runPromise;
  }

  // ============================================================
  // 4. ACCIÓN RÁPIDA DE 1 TOQUE DESDE "LO QUE FALTA" (SIN ROBO DE FOCO)
  // ============================================================
  async function iniciarRellenoRapidoDesdeFaltante(codigoBarras, isOutOfStock = false) {
    const code = String(codigoBarras || '').trim();
    if (!code) return;

    if (typeof window.switchTab === 'function') {
      window.switchTab('refill');
    }

    await new Promise((resolve) => setTimeout(resolve, 60));

    if (typeof window.setRefillModeSafe === 'function') {
      window.setRefillModeSafe('exit');
    }
    const barcodeInput = document.getElementById('refill-barcode');
    if (barcodeInput) {
      barcodeInput.value = code;
    }
    if (typeof window.searchProductForRefillSafe === 'function') {
      try {
        await window.searchProductForRefillSafe(code);
      } catch (_) {}
    }

    // Esperar a que pase el foco automático de 200ms de setRefillModeSafe
    setTimeout(() => {
      const boxesInput = document.getElementById('refill-boxes');
      if (boxesInput) {
        if (boxesInput.value === '0') boxesInput.value = '';
        boxesInput.focus();
      }
      if (isOutOfStock && typeof window.showToast === 'function') {
        window.showToast('⚡ Producto en 0 caj: registra relleno directo o entrada', 'info');
      }
    }, 260);
  }

  // ============================================================
  // 5. RENDERIZADO UI MÓVIL (SIN DESTRUIR EL BUSCADOR AL ESCRIBIR)
  // ============================================================
  function filterMissingItems(faltan, filter, searchTerm) {
    const normQuery = stripAccents(searchTerm);
    return faltan.items.filter((item) => {
      if (filter === 'actionable' && item.priority === 'out_of_stock') return false;
      if (filter !== 'all' && filter !== 'actionable' && item.priority !== filter) return false;
      if (normQuery) {
        const hay = stripAccents(`${item.nombre} ${item.marca} ${item.codigoBarras}`);
        if (!hay.includes(normQuery)) return false;
      }
      return true;
    });
  }

  function renderMissingListOnly(report) {
    const listHost = document.getElementById('refills-today-missing-list');
    const titleEl = document.getElementById('refills-today-missing-heading');
    if (!listHost) return;

    const state = window.REFILLS_TODAY_STATE;
    const filteredMissing = filterMissingItems(report.faltan, state.missingFilter || 'actionable', state.searchTerm || '');
    const visibleMissing = state.showAllMissing ? filteredMissing : filteredMissing.slice(0, 25);
    const hasMoreMissing = filteredMissing.length > visibleMissing.length;

    if (titleEl) {
      titleEl.textContent = `⚠️ Lo que falta rellenar (${filteredMissing.length})`;
    }

    if (visibleMissing.length === 0) {
      listHost.innerHTML = `
        <div style="padding: 18px; border-radius: 14px; background: var(--surface-dim); border: 1px solid var(--border); text-align: center;">
          <div style="font-size: 24px; margin-bottom: 4px;">🎉</div>
          <strong style="font-size: 14px; color: var(--success); display: block;">
            ${report.faltan.totalAccionables === 0 ? '¡Todo lo que tiene stock en bodega ya se rellenó hoy!' : 'Sin pendientes en este filtro'}
          </strong>
          <small style="font-size: 12px; color: var(--muted);">
            No hay productos pendientes de registrar aquí por ahora.
          </small>
        </div>
      `;
      return;
    }

    listHost.innerHTML = `
      <div style="display: flex; flex-direction: column; gap: 10px;">
        ${visibleMissing.map((item) => {
          const bodegasText = item.bodegasActivas.length > 0
            ? item.bodegasActivas.map((b) => `${escapeText(b.ubicacion)}: ${formatDisplayNumber(b.cajas)} caj`).join(' · ')
            : 'Sin stock en bodega';
          const codeArg = escapeText(item.codigoBarras);
          return `
            <div class="aguila-product-card" style="margin-bottom: 0 !important; padding: 12px 14px !important; border-left: 5px solid ${item.badgeColor} !important;">
              <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 10px;">
                <div style="flex: 1; min-width: 0;">
                  <div style="display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 4px;">
                    <span style="font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 999px; background: var(--surface-container); color: var(--text);">
                      ${escapeText(item.badgeText)}
                    </span>
                    <span style="font-size: 11px; font-weight: 700; color: var(--muted);">
                      ${escapeText(item.marca)}
                    </span>
                  </div>
                  <strong style="font-size: 14px; font-weight: 800; color: var(--text); display: block; line-height: 1.25; overflow-wrap: anywhere;">
                    ${escapeText(item.nombre)}
                  </strong>
                  <div style="font-size: 12px; color: var(--muted); font-weight: 600; margin-top: 4px;">
                    ${escapeText(item.motivo)}
                  </div>
                  <div style="font-size: 11px; color: var(--primary); font-weight: 700; margin-top: 3px;">
                    📍 ${bodegasText}${item.dailyAvg > 0 ? ` · 📈 ${item.dailyAvg} pzs/día` : ''}
                  </div>
                </div>
                <button type="button" data-quick-refill-code="${codeArg}" data-out-of-stock="${item.totalCajas <= 0 ? '1' : '0'}"
                  class="primary"
                  style="min-height: 44px; padding: 8px 12px; font-size: 12px; border-radius: 12px; white-space: nowrap; flex-shrink: 0;">
                  ⚡ Rellenar
                </button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
      ${hasMoreMissing ? `
        <button type="button" id="btn-show-all-missing" class="secondary"
          style="width: 100%; margin-top: 10px; min-height: 42px; font-size: 13px; border-radius: 12px;">
          Mostrar todos (${filteredMissing.length})
        </button>
      ` : ''}
    `;

    document.getElementById('btn-show-all-missing')?.addEventListener('click', () => {
      window.REFILLS_TODAY_STATE.showAllMissing = true;
      renderMissingListOnly(report);
    });

    listHost.querySelectorAll('[data-quick-refill-code]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const code = btn.getAttribute('data-quick-refill-code');
        const outOfStock = btn.getAttribute('data-out-of-stock') === '1';
        iniciarRellenoRapidoDesdeFaltante(code, outOfStock);
      });
    });
  }

  function renderRefillsTodayUI(reportInput) {
    const container = document.getElementById('refills-today-container');
    if (!container) return;

    const report = reportInput || window.REFILLS_TODAY_STATE.lastReport || buildRefillsTodayReport();
    syncBadgesAndCounters(report);

    const { hechos, faltan, determinante, fechaHeader, clockSkewDetected, todayStr } = report;
    const state = window.REFILLS_TODAY_STATE;
    const activeDet = determinante || getActiveDeterminanteSync();
    const ackSet = readAcknowledgedReconOps(activeDet, todayStr || getTodayLocalStr());
    const retryablePendientes = (hechos.pendientes || []).filter((p) => p && p.reintentable);
    const reconPendientes = (hechos.pendientes || []).filter(
      (p) => p && !p.reintentable && (!p.operationId || !ackSet.has(p.operationId))
    );
    const filter = state.missingFilter || 'actionable';
    const filteredMissing = filterMissingItems(faltan, filter, state.searchTerm || '');

    const visibleDone = state.showAllDone ? hechos.items : hechos.items.slice(0, 30);
    const hasMoreDone = hechos.items.length > visibleDone.length;

    const detLabel = determinante ? `Tienda ${escapeText(determinante)}` : 'Tienda activa';
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

    container.innerHTML = `
      <div class="card" style="padding: 18px;">
        <!-- Encabezado -->
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 14px;">
          <button type="button" id="btn-back-to-refill" class="secondary"
            style="min-height: 42px; padding: 8px 12px; font-size: 13px; border-radius: 12px;">
            <span class="material-icons-round" style="font-size: 18px;">arrow_back</span>
            Rellenar
          </button>
          <div style="text-align: center; flex: 1; min-width: 0;">
            <h2 style="margin: 0; font-size: 18px; font-weight: 800; color: var(--text);">📋 Rellenos de hoy</h2>
            <div style="font-size: 11px; font-weight: 700; color: var(--muted); margin-top: 2px;">
              ${detLabel} · ${escapeText(fechaHeader)}${isOffline ? ' · 📴 Offline' : ''}
            </div>
          </div>
          <button type="button" id="btn-refresh-refills-today" class="btn-icon" title="Actualizar" aria-label="Actualizar rellenos de hoy">
            <span class="material-icons-round">refresh</span>
          </button>
        </div>

        ${clockSkewDetected ? `
          <div style="margin-bottom: 12px; padding: 10px 12px; border-radius: 12px; background: rgba(245, 158, 11, 0.14); border: 1px solid rgba(245, 158, 11, 0.45); font-size: 12px; font-weight: 700; color: var(--text);">
            ⏰ La hora de tu teléfono difiere del servidor. Se usa la fecha real del servidor para «Hoy».
          </div>
        ` : ''}

        ${retryablePendientes.length > 0 ? `
          <div style="margin-bottom: 14px; padding: 12px; border-radius: 12px; background: rgba(245, 158, 11, 0.14); border-left: 4px solid var(--warning); font-size: 12px; color: var(--text);">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 6px;">
              <strong style="font-size: 13px; color: var(--warning);">
                ⏳ ${retryablePendientes.length} movimiento(s) pendiente(s) de red hoy
              </strong>
              <button type="button" id="btn-retry-pending-refills" class="warning"
                ${state.isRetryingPending ? 'disabled' : ''}
                style="min-height: 36px; padding: 6px 12px; font-size: 12px; border-radius: 10px; font-weight: 800;">
                ${state.isRetryingPending ? '⏳ Reintentando...' : '🔄 Reintentar pendientes'}
              </button>
            </div>
            <div style="color: var(--muted); font-weight: 600; margin-bottom: 6px;">
              No vuelvas a escanearlos hasta confirmar conexión:
            </div>
            ${retryablePendientes.map((p) => `
              <div style="font-weight: 700; padding: 2px 0;">
                • ${escapeText(p.productoNombre)} (${formatDisplayNumber(p.cajasSolicitadas)} caj · ${escapeText(p.hora)} · ${escapeText(p.estado)})
              </div>
            `).join('')}
          </div>
        ` : ''}

        ${reconPendientes.length > 0 ? `
          <div id="refills-today-reconciliation-banner" style="margin-bottom: 14px; padding: 12px; border-radius: 12px; background: rgba(239, 68, 68, 0.10); border-left: 4px solid var(--error, #dc2626); font-size: 12px; color: var(--text);">
            <div style="font-weight: 800; font-size: 13px; color: var(--error, #dc2626); margin-bottom: 4px;">
              ⚠️ ${reconPendientes.length} movimiento(s) por verificar (no reintentable)
            </div>
            <div style="color: var(--muted); font-weight: 600; margin-bottom: 8px;">
              El registro no se completó en la nube pero el stock ya pudo haberse actualizado. No se reintentará automáticamente; revisa existencias físicas y márcalo verificado:
            </div>
            <div style="display: flex; flex-direction: column; gap: 6px;">
              ${reconPendientes.map((p) => {
                const hint = p.posteriorConfirmedCount > 0
                  ? ` · ${p.posteriorConfirmedCount} movimiento(s) confirmado(s) después`
                  : '';
                return `
                  <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; padding: 6px 8px; border-radius: 8px; background: var(--surface-dim); border: 1px solid var(--border);">
                    <div style="font-weight: 700; flex: 1; min-width: 160px;">
                      • ${escapeText(p.productoNombre)} (${formatDisplayNumber(p.cajasSolicitadas)} caj · ${escapeText(p.hora)} · ${escapeText(p.estado)}${escapeText(hint)})
                    </div>
                    ${p.operationId ? `
                      <button type="button" data-ack-recon-id="${escapeText(p.operationId)}" data-ack-recon-code="${escapeText(p.productoCodigo)}" class="secondary"
                        style="min-height: 32px; padding: 4px 10px; font-size: 11px; font-weight: 800; border-radius: 8px; flex-shrink: 0;">
                        ✓ Marcar verificado
                      </button>
                    ` : ''}
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}

        <!-- KPIs Resumen de un vistazo -->
        <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-bottom: 18px;">
          <div style="background: var(--surface-dim); border: 1.5px solid var(--border); border-radius: 14px; padding: 10px 8px; text-align: center;">
            <div style="font-size: 20px; font-weight: 900; color: var(--success); line-height: 1.1;">${hechos.totalRegistros}</div>
            <div style="font-size: 10px; font-weight: 800; color: var(--muted); text-transform: uppercase; margin-top: 4px;">Rellenos hoy</div>
          </div>
          <div style="background: var(--surface-dim); border: 1.5px solid var(--border); border-radius: 14px; padding: 10px 8px; text-align: center;">
            <div style="font-size: 20px; font-weight: 900; color: var(--primary); line-height: 1.1;">${formatDisplayNumber(hechos.totalCajas)}</div>
            <div style="font-size: 10px; font-weight: 800; color: var(--muted); text-transform: uppercase; margin-top: 4px;">Cajas (${formatDisplayNumber(hechos.totalPiezas)} pzs)</div>
          </div>
          <div style="background: var(--surface-dim); border: 1.5px solid var(--border); border-radius: 14px; padding: 10px 8px; text-align: center;">
            <div style="font-size: 20px; font-weight: 900; color: var(--warning); line-height: 1.1;">${faltan.totalAccionables}</div>
            <div style="font-size: 10px; font-weight: 800; color: var(--muted); text-transform: uppercase; margin-top: 4px;">Faltan (bodega)</div>
          </div>
        </div>

        <!-- SECCIÓN 1: LO QUE FALTA RELLENAR HOY -->
        <div style="margin-bottom: 24px;">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 10px;">
            <h3 id="refills-today-missing-heading" style="margin: 0; font-size: 15px; font-weight: 800; color: var(--text);">
              ⚠️ Lo que falta rellenar (${filteredMissing.length})
            </h3>
            <span style="font-size: 11px; font-weight: 700; color: var(--muted);">
              Sin registro hoy
            </span>
          </div>

          <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px;">
            <button type="button" data-missing-filter="actionable" class="${filter === 'actionable' ? 'primary' : 'secondary'}"
              style="min-height: 36px; padding: 6px 10px; font-size: 11px; border-radius: 999px;">
              Con stock (${faltan.totalAccionables})
            </button>
            <button type="button" data-missing-filter="urgent" class="${filter === 'urgent' ? 'warning' : 'secondary'}"
              style="min-height: 36px; padding: 6px 10px; font-size: 11px; border-radius: 999px;">
              🔴 Stock bajo (${faltan.urgentesCount})
            </button>
            <button type="button" data-missing-filter="available" class="${filter === 'available' ? 'primary' : 'secondary'}"
              style="min-height: 36px; padding: 6px 10px; font-size: 11px; border-radius: 999px;">
              📦 En bodega (${faltan.disponiblesCount})
            </button>
            <button type="button" data-missing-filter="out_of_stock" class="${filter === 'out_of_stock' ? 'error' : 'secondary'}"
              style="min-height: 36px; padding: 6px 10px; font-size: 11px; border-radius: 999px;">
              🚫 Agotados (${faltan.agotadosCount})
            </button>
          </div>

          <div style="margin-bottom: 12px;">
            <input type="text" id="refills-today-search" value="${escapeText(state.searchTerm)}"
              placeholder="Buscar producto o marca pendiente..."
              style="min-height: 42px; padding: 8px 12px; font-size: 13px; border-radius: 12px;" />
          </div>

          <div id="refills-today-missing-list"></div>
        </div>

        <!-- SECCIÓN 2: RELLENOS REGISTRADOS HOY -->
        <div>
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 10px;">
            <h3 style="margin: 0; font-size: 15px; font-weight: 800; color: var(--text);">
              ✅ Rellenos registrados hoy (${hechos.totalRegistros})
            </h3>
            <span style="font-size: 12px; font-weight: 800; color: var(--success);">
              ${formatDisplayNumber(hechos.totalCajas)} caj · ${formatDisplayNumber(hechos.totalPiezas)} pzs
            </span>
          </div>

          ${hechos.items.length === 0 ? `
            <div style="padding: 18px; border-radius: 14px; background: var(--surface-dim); border: 1px solid var(--border); text-align: center; color: var(--muted);">
              <strong style="font-size: 14px; display: block; color: var(--text);">Aún no hay rellenos registrados hoy</strong>
              <small style="font-size: 12px;">Cuando registres salidas en Rellenar aparecerán aquí al instante.</small>
            </div>
          ` : `
            <div style="display: flex; flex-direction: column; gap: 10px;">
              ${visibleDone.map((mov) => {
                const origenTxt = mov.bodegas.length > 0
                  ? `Desde: ${mov.bodegas.map(escapeText).join(', ')}`
                  : 'Entrada directa a anaquel';
                return `
                  <div class="aguila-product-card" style="margin-bottom: 0 !important; padding: 12px 14px !important; border-left: 5px solid var(--success) !important;">
                    <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 10px;">
                      <div style="flex: 1; min-width: 0;">
                        <strong style="font-size: 14px; font-weight: 800; color: var(--text); display: block; line-height: 1.25; overflow-wrap: anywhere;">
                          ${escapeText(mov.productoNombre)}
                        </strong>
                        <div style="font-size: 11px; font-weight: 700; color: var(--muted); margin-top: 3px;">
                          🏷️ ${escapeText(mov.marca)} · ${origenTxt}
                        </div>
                        <div style="font-size: 11px; font-weight: 700; color: var(--primary); margin-top: 4px;">
                          🕒 ${escapeText(mov.hora)} · 👤 ${escapeText(mov.promotorLabel)}
                        </div>
                        ${mov.esRellenoParcial ? `
                          <span style="display: inline-block; margin-top: 4px; font-size: 10px; font-weight: 800; padding: 2px 7px; border-radius: 999px; background: rgba(245, 158, 11, 0.16); color: var(--warning);">
                            ⚡ Relleno parcial vs rotación diaria
                          </span>
                        ` : ''}
                      </div>
                      <div style="text-align: right; background: rgba(16, 185, 129, 0.14); border: 1px solid rgba(16, 185, 129, 0.35); border-radius: 12px; padding: 6px 10px; flex-shrink: 0;">
                        <div style="font-size: 15px; font-weight: 900; color: var(--success); line-height: 1.1;">
                          ${formatDisplayNumber(mov.cajasMovidas)} caj
                        </div>
                        <div style="font-size: 11px; font-weight: 700; color: var(--text); margin-top: 2px;">
                          ${formatDisplayNumber(mov.piezasMovidas)} pzs
                        </div>
                      </div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>

            ${hasMoreDone ? `
              <button type="button" id="btn-show-all-done" class="secondary"
                style="width: 100%; margin-top: 10px; min-height: 42px; font-size: 13px; border-radius: 12px;">
                Mostrar todos los rellenos de hoy (${hechos.items.length})
              </button>
            ` : ''}

            <!-- Totales consolidados del día -->
            <div style="margin-top: 14px; padding: 14px; border-radius: 14px; background: var(--surface-container); border: 1.5px solid var(--border); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
              <div>
                <strong style="font-size: 13px; color: var(--text); display: block;">Totales de hoy</strong>
                <small style="font-size: 11px; color: var(--muted); font-weight: 700;">
                  ${hechos.totalRegistros} movimiento(s) · ${hechos.productosUnicos} producto(s) distintos
                </small>
              </div>
              <div style="text-align: right;">
                <strong style="font-size: 16px; color: var(--success); font-weight: 900;">
                  ${formatDisplayNumber(hechos.totalCajas)} cajas
                </strong>
                <span style="display: block; font-size: 11px; font-weight: 800; color: var(--muted);">
                  ${formatDisplayNumber(hechos.totalPiezas)} piezas totales
                </span>
              </div>
            </div>
          `}
        </div>
      </div>
    `;

    // Renderizar solo la lista de faltantes dentro de su sub-contenedor
    renderMissingListOnly(report);

    document.getElementById('btn-back-to-refill')?.addEventListener('click', () => {
      if (typeof window.switchTab === 'function') window.switchTab('refill');
    });

    document.getElementById('btn-refresh-refills-today')?.addEventListener('click', () => {
      loadRefillsToday(true);
      if (typeof window.showToast === 'function') {
        window.showToast('🔄 Rellenos de hoy actualizados', 'info');
      }
    });

    const formatManualRetryResultToast = (res) => {
      if (!res || typeof res !== 'object') return null;

      if (res.skipped && res.reason === 'offline') {
        return { message: '📴 Sin conexión. Se reintentará al volver internet.', type: 'warning' };
      }
      if (res.reason === 'in_progress') {
        return { message: '⏳ Ya hay un reintento de pendientes en curso', type: 'info' };
      }
      if (res.skipped === true) {
        return { message: '⚠️ No se pudo ejecutar el reintento en este momento', type: 'warning' };
      }

      const total = Number(res.total) || 0;
      const confirmed = Number(res.confirmed) || 0;
      const alreadyConfirmed = Number(res.alreadyConfirmed) || 0;
      const needsReconciliation = Number(res.needsReconciliation) || 0;
      const failed = Number(res.failed) || 0;
      const totalOk = confirmed + alreadyConfirmed;

      if (needsReconciliation > 0 && failed > 0) {
        return {
          message: totalOk > 0
            ? `⚠️ ${totalOk} confirmado(s) · ${needsReconciliation} "Por verificar" · ${failed} sin conexión estable`
            : `⚠️ ${needsReconciliation} marcado(s) "Por verificar" · ${failed} sin conexión estable`,
          type: 'warning'
        };
      }
      if (needsReconciliation > 0) {
        return {
          message: totalOk > 0
            ? `⚠️ ${totalOk} confirmado(s) · ${needsReconciliation} marcado(s) "Por verificar" para revisión manual`
            : `⚠️ ${needsReconciliation} marcado(s) "Por verificar" para revisión manual`,
          type: 'warning'
        };
      }
      if (failed > 0) {
        return {
          message: totalOk > 0
            ? `⚠️ ${totalOk} confirmado(s) · ${failed} pendiente(s) siguen sin conexión estable`
            : `⚠️ ${failed} pendiente(s) siguen sin conexión estable. Intenta de nuevo.`,
          type: 'warning'
        };
      }
      if (confirmed > 0 && alreadyConfirmed > 0) {
        return {
          message: `✅ ${confirmed} pendiente(s) confirmado(s) y ${alreadyConfirmed} ya confirmado(s)`,
          type: 'success'
        };
      }
      if (confirmed > 0) {
        return {
          message: `✅ ${confirmed} pendiente(s) confirmado(s)`,
          type: 'success'
        };
      }
      if (alreadyConfirmed > 0) {
        return {
          message: `✅ ${alreadyConfirmed} operación(es) ya confirmada(s)`,
          type: 'info'
        };
      }
      if (total === 0) {
        const currentReport = window.REFILLS_TODAY_STATE.lastReport || report;
        const currentAck = readAcknowledgedReconOps(activeDet, currentReport?.todayStr || getTodayLocalStr());
        const remainingRecon = (currentReport?.hechos?.pendientes || []).filter(
          (p) => p && !p.reintentable && (!p.operationId || !currentAck.has(p.operationId))
        );
        if (remainingRecon.length > 0) {
          return {
            message: 'ℹ️ Sin pendientes de red; revisa los avisos "Por verificar"',
            type: 'info'
          };
        }
        return {
          message: '✅ No hay pendientes de hoy por reintentar',
          type: 'info'
        };
      }
      return {
        message: 'ℹ️ Pendientes ya revisados o marcados "Por verificar"',
        type: 'info'
      };
    };

    document.getElementById('btn-retry-pending-refills')?.addEventListener('click', async () => {
      if (state.isRetryingPending) return;
      if (typeof window.retryPendingRefillOperations !== 'function') {
        if (typeof window.showToast === 'function') {
          window.showToast('⚠️ Módulo de reintento no disponible', 'warning');
        }
        return;
      }

      state.isRetryingPending = true;
      renderRefillsTodayUI(report);
      try {
        // silent: true delega a esta vista la única notificación exacta del resultado (evita doble toast)
        const res = await window.retryPendingRefillOperations({ source: 'manual', silent: true });
        refreshRefillsTodaySummary({ force: true });
        if (typeof window.showToast === 'function' && res) {
          const toastInfo = formatManualRetryResultToast(res);
          if (toastInfo) {
            window.showToast(toastInfo.message, toastInfo.type);
          }
        }
      } catch (err) {
        if (typeof window.showToast === 'function') {
          window.showToast('❌ Error al reintentar pendientes: ' + (err?.message || err), 'error');
        }
      } finally {
        state.isRetryingPending = false;
        if (isRefillsTodayTabVisible()) {
          renderRefillsTodayUI(window.REFILLS_TODAY_STATE.lastReport || report);
        }
      }
    });

    container.querySelectorAll('[data-ack-recon-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const opId = btn.getAttribute('data-ack-recon-id');
        const code = btn.getAttribute('data-ack-recon-code') || '';
        if (!opId) return;
        acknowledgeReconciliationOp(activeDet, todayStr || getTodayLocalStr(), opId, { codigo: code });
        renderRefillsTodayUI(window.REFILLS_TODAY_STATE.lastReport || report);
        if (typeof window.showToast === 'function') {
          window.showToast('✓ Aviso marcado como verificado en este dispositivo', 'info');
        }
      });
    });

    container.querySelectorAll('[data-missing-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.REFILLS_TODAY_STATE.missingFilter = btn.getAttribute('data-missing-filter') || 'actionable';
        window.REFILLS_TODAY_STATE.showAllMissing = false;
        renderRefillsTodayUI(report);
      });
    });

    document.getElementById('btn-show-all-done')?.addEventListener('click', () => {
      window.REFILLS_TODAY_STATE.showAllDone = true;
      renderRefillsTodayUI(report);
    });

    const searchInput = document.getElementById('refills-today-search');
    if (searchInput) {
      let debounceId = null;
      searchInput.addEventListener('input', (e) => {
        window.REFILLS_TODAY_STATE.searchTerm = e.target?.value ?? '';
        clearTimeout(debounceId);
        debounceId = setTimeout(() => {
          renderMissingListOnly(report);
        }, 80);
      });
    }
  }

  // Exponer API pública
  window.isRefillMovement = isRefillMovement;
  window.isMovementToday = isMovementToday;
  window.formatRefillHour = formatRefillHour;
  window.formatPromoterLabel = formatPromoterLabel;
  window.mergeMovementSources = mergeMovementSources;
  window.summarizeTodayRefills = summarizeTodayRefills;
  window.computeMissingRefillsToday = computeMissingRefillsToday;
  window.buildRefillsTodayReport = buildRefillsTodayReport;
  window.refreshRefillsTodaySummary = refreshRefillsTodaySummary;
  window.onRefillMovementConfirmed = onRefillMovementConfirmed;
  window.onRefillMovementUpdated = onRefillMovementUpdated;
  window.checkRefillsTodayRollover = checkRefillsTodayRollover;
  window.loadRefillsToday = loadRefillsToday;
  window.renderRefillsTodayUI = renderRefillsTodayUI;
  window.iniciarRellenoRapidoDesdeFaltante = iniciarRellenoRapidoDesdeFaltante;

  if (typeof document !== 'undefined') {
    installInventorySyncHook();
  }
})();

console.log('✅ refills-today.js cargado correctamente (dedup limpio + reintento pendientes)');