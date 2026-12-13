// ============================================================
// Águila Inventario Pro - Módulo: analytics-refill-dropdown.js
// Lista desplegable de productos y cantidades rellenadas SOLO DE HOY
// Endurecido: sin recursión con refills-today y observer libre de bucles
// Copyright © 2026 José A. G. Betancourt
// ============================================================

'use strict';

(function initAnalyticsRefillDropdown() {
  const DROPDOWN_ID = 'analytics-refill-products-dropdown';
  const LIST_BODY_ID = 'analytics-dropdown-list-body';
  const SEARCH_INPUT_ID = 'analytics-dropdown-search';
  const REFILL_TYPES = new Set(['salida', 'entrada_directa_anaquel']);
  const CANCELLED_STATES = new Set(['cancelled']);
  const INVALID_OP_STATES = new Set([
    'pending',
    'cancelled',
    'stock_confirmado_movimiento_pendiente'
  ]);
  const CONFIRMED_EXTRA_TYPES = new Set(['entrada', 'recepcion']);
  const MAX_REASONABLE_BOXES = 100000;

  window.ANALYTICS_DROPDOWN_STATE = window.ANALYTICS_DROPDOWN_STATE || {
    isOpen: false,
    searchTerm: '',
    lastSummary: null,
    lastRenderSignature: '',
    _observer: null,
    _observedContainer: null,
    _observerInstalled: false,
    _renderWrapped: false
  };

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
    return Number(Math.min(num, MAX_REASONABLE_BOXES).toFixed(2));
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

  function getEffectiveNow(overrideNow) {
    if (overrideNow instanceof Date && !Number.isNaN(overrideNow.getTime())) {
      return overrideNow;
    }
    const offset = Number(window.REFILLS_TODAY_STATE?.serverTimeOffsetMs) || 0;
    return new Date(Date.now() + offset);
  }

  function getLocalDateStr(date = getEffectiveNow()) {
    if (typeof window !== 'undefined' && typeof window.getLocalDateString === 'function') {
      return window.getLocalDateString(date);
    }
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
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

  function extractLocalDate(mov) {
    if (!mov || typeof mov !== 'object') return '';
    const raw = mov.fecha ?? mov.timestamp ?? mov.confirmadaEn;
    if (!raw) return '';
    if (typeof window !== 'undefined' && typeof window.isoToLocalDate === 'function') {
      return window.isoToLocalDate(raw);
    }
    if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
      return raw.trim();
    }
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return '';
    return getLocalDateStr(parsed);
  }

  function isValidRefill(mov) {
    if (!mov || typeof mov !== 'object') return false;
    if (mov.requiereReconciliacion === true) return false;
    if (!REFILL_TYPES.has(String(mov.tipo || '').trim())) return false;
    if (INVALID_OP_STATES.has(String(mov.estadoOperacion || '').trim())) return false;
    return true;
  }

  function readOfflineTodayCache(todayStr) {
    try {
      const det = window.INVENTORY_CORE?.determinante
        || window.INVENTORY_STATE?.determinante
        || window.PROFILE_STATE?.determinante
        || '';
      if (!det || typeof localStorage === 'undefined') return [];
      const raw = localStorage.getItem(`aguila_refills_today_${det}_${todayStr}`);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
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

  function buildFingerprint(mov) {
    const tipo = String(mov.tipo || '').trim();
    const code = String(mov.productoCodigo || mov.codigoBarra || mov.productoNombre || '')
      .trim()
      .replace(/[.#$\[\]/]/g, '_')
      .toLowerCase();
    const tsSec = Math.floor(extractTimestampMs(mov) / 1000);
    const cajas = roundBoxes(mov.cajasMovidas ?? mov.cajasSolicitadas ?? 0);
    const user = String(mov.usuario || '').trim().toLowerCase();
    return `${tipo}|${code}|${tsSec}|${cajas}|${user}`;
  }

  // ============================================================
  // 1. PERIODO FIJO: SIEMPRE SOLO HOY
  // ============================================================
  function resolveActiveAnalyticsPeriod(_analyticsState = null, now = getEffectiveNow()) {
    const todayStr = getLocalDateStr(now);
    return {
      key: 'day',
      label: 'Hoy',
      startDate: todayStr,
      endDate: todayStr
    };
  }

  function isNeedsReconciliationMovement(mov) {
    if (!mov || typeof mov !== 'object') return false;
    const tipo = String(mov.tipo || '').trim();
    const estado = String(mov.estadoOperacion || '').trim();
    return mov.requiereReconciliacion === true
      || tipo === 'fallido'
      || estado === 'stock_confirmado_movimiento_pendiente';
  }

  function getMovementStatePriority(mov) {
    if (!mov || typeof mov !== 'object') return 0;
    const tipo = String(mov.tipo || '').trim();
    const estado = String(mov.estadoOperacion || '').trim();
    if (isNeedsReconciliationMovement(mov)) return 2;
    if (estado === 'confirmed' || REFILL_TYPES.has(tipo) || CONFIRMED_EXTRA_TYPES.has(tipo)) return 4;
    if (CANCELLED_STATES.has(estado) || tipo === 'cancelado') return 3;
    if (tipo === 'operacion_pendiente' || estado === 'pending') return 1;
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

  // ============================================================
  // 2. AGREGACIÓN CON DEDUPLICACIÓN ESTRICTA (SOLO HOY)
  // ============================================================
  function mergeMovements(...sources) {
    if (typeof window !== 'undefined' && typeof window.mergeMovementSources === 'function') {
      return window.mergeMovementSources(...sources);
    }

    const byOpId = new Map();
    const opIdToFp = new Map();
    const byFp = new Map();

    sources.forEach((rawList) => {
      const list = normalizeMovementArray(rawList);
      list.forEach((m) => {
        if (!m || typeof m !== 'object') return;
        const opId = String(m.operationId || m._key || '').trim();
        const fp = buildFingerprint(m);

        if (opId) {
          const prevByOp = byOpId.get(opId);
          const fpCandidate = byFp.get(fp);
          const fpCandidateOpId = fpCandidate ? String(fpCandidate.operationId || fpCandidate._key || '').trim() : '';
          const prevByFp = (fpCandidate && (!fpCandidateOpId || fpCandidateOpId === opId)) ? fpCandidate : null;
          const prev = prevByOp || prevByFp || null;
          const oldFp = opIdToFp.get(opId) || (prevByOp ? buildFingerprint(prevByOp) : '');

          const merged = mergeMovementRecords(prev, m, opId);
          const mergedFp = buildFingerprint(merged);

          if (oldFp && oldFp !== mergedFp && byFp.get(oldFp) === prevByOp) {
            byFp.delete(oldFp);
          }
          if (fp !== mergedFp && byFp.get(fp) === prev) {
            byFp.delete(fp);
          }

          byOpId.set(opId, merged);
          opIdToFp.set(opId, mergedFp);
          byFp.set(mergedFp, merged);
        } else {
          const existing = byFp.get(fp);
          if (existing) {
            const existingOpId = String(existing.operationId || existing._key || '').trim();
            if (existingOpId) {
              const oldFp = opIdToFp.get(existingOpId) || fp;
              const merged = mergeMovementRecords(existing, m, existingOpId);
              const mergedFp = buildFingerprint(merged);
              if (oldFp && oldFp !== mergedFp && byFp.get(oldFp) === existing) {
                byFp.delete(oldFp);
              }
              byOpId.set(existingOpId, merged);
              opIdToFp.set(existingOpId, mergedFp);
              byFp.set(mergedFp, merged);
            } else {
              const merged = mergeMovementRecords(existing, m, '');
              const mergedFp = buildFingerprint(merged);
              if (fp !== mergedFp) {
                byFp.delete(fp);
              }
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

  function buildAnalyticsProductRefillList(params = {}) {
    const now = getEffectiveNow(params.now);
    const todayStr = params.todayStr || getLocalDateStr(now);
    const period = {
      key: 'day',
      label: 'Hoy',
      startDate: todayStr,
      endDate: todayStr
    };

    const analyticsState = params.analyticsState || window.ANALYTICS_STATE || {};
    const activeDet = window.INVENTORY_CORE?.determinante
      || window.INVENTORY_STATE?.determinante
      || window.PROFILE_STATE?.determinante
      || '';
    const analyticsStateMatchesStore = !activeDet
      || !analyticsState.determinante
      || analyticsState.determinante === activeDet;
    const todayStateMatchesStore = !activeDet
      || !window.REFILLS_TODAY_STATE?.determinante
      || window.REFILLS_TODAY_STATE.determinante === activeDet;

    const movimientos = Array.isArray(params.movimientos)
      ? mergeMovements(params.movimientos)
      : mergeMovements(
          readOfflineTodayCache(todayStr),
          analyticsStateMatchesStore ? (analyticsState.movimientos || []) : [],
          todayStateMatchesStore ? (window.REFILLS_TODAY_STATE?.movimientos || []) : []
        );

    const grouped = new Map();
    let totalMovimientos = 0;

    movimientos.forEach((mov) => {
      if (!isValidRefill(mov)) return;

      // Regla estricta: solo registros cuya fecha local sea exactamente HOY
      const movDate = extractLocalDate(mov);
      if (!movDate || movDate !== todayStr) return;

      const ppcRaw = parseNonNegativeNumber(mov.piezasPorCaja);
      const ppc = ppcRaw && ppcRaw >= 1 ? Math.round(ppcRaw) : 1;
      const cajas = roundBoxes(mov.cajasMovidas ?? mov.cajasSolicitadas ?? 0);
      const explicitPieces = parseNonNegativeNumber(mov.piezasMovidas);
      const piezas = explicitPieces !== null
        ? Math.min(Math.round(explicitPieces), MAX_REASONABLE_BOXES * ppc)
        : Math.round(cajas * ppc);

      if (cajas <= 0 && piezas <= 0) return;

      const rawCode = String(mov.productoCodigo || mov.codigoBarra || '').trim();
      const nombre = String(mov.productoNombre || 'Producto sin nombre').trim();
      const marca = String(mov.marca || 'Otra').trim();
      const key = rawCode
        ? rawCode.replace(/[.#$\[\]/]/g, '_').toLowerCase()
        : stripAccents(nombre);

      if (!grouped.has(key)) {
        grouped.set(key, {
          codigo: rawCode,
          nombre,
          marca,
          cajas: 0,
          piezas: 0,
          registros: 0
        });
      }

      const entry = grouped.get(key);
      entry.cajas = roundBoxes(entry.cajas + cajas);
      entry.piezas += piezas;
      entry.registros += 1;
      totalMovimientos += 1;
    });

    const items = Array.from(grouped.values()).sort((a, b) => {
      if (b.cajas !== a.cajas) return b.cajas - a.cajas;
      if (b.piezas !== a.piezas) return b.piezas - a.piezas;
      return a.nombre.localeCompare(b.nombre, 'es-MX');
    });

    const totalCajas = roundBoxes(items.reduce((sum, it) => sum + it.cajas, 0));
    const totalPiezas = items.reduce((sum, it) => sum + it.piezas, 0);

    return {
      period,
      items,
      totalProductos: items.length,
      totalMovimientos,
      totalCajas,
      totalPiezas
    };
  }

  // ============================================================
  // 3. CONTROL DEL OBSERVER (IGNORA MUTACIONES PROPIAS)
  // ============================================================
  function isOwnDropdownNode(node, dropdownEl) {
    if (!node) return false;
    if (dropdownEl && node === dropdownEl) return true;
    return node.id === DROPDOWN_ID;
  }

  function isExternalMutation(mutation, dropdownEl) {
    if (!mutation) return false;
    const target = mutation.target;
    if (dropdownEl && (target === dropdownEl || (typeof dropdownEl.contains === 'function' && dropdownEl.contains(target)))) {
      return false;
    }
    if (mutation.type === 'childList') {
      const added = Array.from(mutation.addedNodes || []);
      const removed = Array.from(mutation.removedNodes || []);
      if (added.length === 0 && removed.length === 0) return false;
      const hasExternalAdded = added.some((n) => !isOwnDropdownNode(n, dropdownEl));
      const hasExternalRemoved = removed.some((n) => !isOwnDropdownNode(n, dropdownEl));
      return hasExternalAdded || hasExternalRemoved;
    }
    return true;
  }

  function pauseObserver() {
    const state = window.ANALYTICS_DROPDOWN_STATE;
    if (state._observer && typeof state._observer.disconnect === 'function') {
      state._observer.disconnect();
    }
  }

  function resumeObserver() {
    const state = window.ANALYTICS_DROPDOWN_STATE;
    if (state._observer && state._observedContainer && typeof state._observer.observe === 'function') {
      state._observer.observe(state._observedContainer, { childList: true, subtree: true });
    }
  }

  function computeRenderSignature(summary, isOpen, searchTerm) {
    const itemsSig = summary.items
      .map((it) => `${it.codigo || it.nombre}:${it.cajas}:${it.piezas}:${it.registros}`)
      .join('|');
    return `${summary.period.startDate}#${isOpen ? 1 : 0}#${searchTerm}#${itemsSig}`;
  }

  // ============================================================
  // 4. RENDERIZADO DESPLEGABLE (SIN RECREAR INPUT NI BUCLE ONTOGGLE)
  // ============================================================
  function buildListBodyMarkup(summary, searchTerm = '') {
    const query = stripAccents(searchTerm);
    const filtered = query
      ? summary.items.filter((it) =>
          stripAccents(`${it.nombre} ${it.marca} ${it.codigo}`).includes(query)
        )
      : summary.items;

    if (filtered.length === 0) {
      return `
        <div style="text-align: center; padding: 14px; color: var(--muted); font-size: 13px; font-weight: 600;">
          ${summary.items.length === 0
            ? 'Sin rellenos registrados hoy.'
            : 'Ningún producto coincide con el filtro.'}
        </div>
      `;
    }

    return `
      <ul style="list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px;">
        ${filtered.map((item) => `
          <li style="display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 12px; background: var(--surface-dim); border: 1px solid var(--border);">
            <div style="flex: 1; min-width: 0;">
              <div style="font-size: 13.5px; font-weight: 800; color: var(--text); line-height: 1.25; overflow-wrap: anywhere;">
                ${escapeText(item.nombre)}
              </div>
              <div style="font-size: 11px; font-weight: 600; color: var(--muted); margin-top: 2px;">
                ${escapeText(item.marca)} · ${item.registros} relleno${item.registros === 1 ? '' : 's'} hoy
              </div>
            </div>
            <div style="text-align: right; flex-shrink: 0;">
              <div style="font-size: 14px; font-weight: 900; color: var(--primary); line-height: 1.1;">
                ${formatDisplayNumber(item.cajas)} caj
              </div>
              <div style="font-size: 11px; font-weight: 700; color: var(--muted); margin-top: 2px;">
                ${formatDisplayNumber(item.piezas)} pzs
              </div>
            </div>
          </li>
        `).join('')}
      </ul>

      <div style="margin-top: 12px; padding: 10px 12px; border-radius: 10px; background: var(--surface-container); display: flex; justify-content: space-between; align-items: center; font-size: 12px; font-weight: 800; color: var(--text);">
        <span>Total de hoy</span>
        <span style="color: var(--success);">${formatDisplayNumber(summary.totalCajas)} caj · ${formatDisplayNumber(summary.totalPiezas)} pzs</span>
      </div>
    `;
  }

  function syncToggleBadge(detailsEl) {
    if (!detailsEl || typeof detailsEl.querySelector !== 'function') return;
    const isOpen = Boolean(detailsEl.open);
    const labelEl = detailsEl.querySelector('[data-dropdown-toggle-label]');
    const iconEl = detailsEl.querySelector('[data-dropdown-toggle-icon]');
    pauseObserver();
    try {
      if (labelEl) labelEl.textContent = isOpen ? 'Ocultar' : 'Ver lista';
      if (iconEl) iconEl.textContent = isOpen ? 'expand_less' : 'expand_more';
    } finally {
      resumeObserver();
    }
  }

  function updateDropdownListOnly(summary) {
    const listBody = document.getElementById(LIST_BODY_ID);
    if (!listBody) return;
    pauseObserver();
    try {
      listBody.innerHTML = buildListBodyMarkup(summary, window.ANALYTICS_DROPDOWN_STATE.searchTerm);
    } finally {
      resumeObserver();
    }
  }

  function renderAnalyticsRefillDropdown(customParams) {
    if (typeof document === 'undefined') return null;
    const statsContainer = document.getElementById('stats-container');
    if (!statsContainer) return null;

    const summary = buildAnalyticsProductRefillList(customParams);
    const state = window.ANALYTICS_DROPDOWN_STATE;
    state.lastSummary = summary;

    const host = (typeof statsContainer.querySelector === 'function' && statsContainer.querySelector('.analytics-walmart'))
      || statsContainer;

    let detailsEl = document.getElementById(DROPDOWN_ID);
    const nextSig = computeRenderSignature(summary, Boolean(state.isOpen), String(state.searchTerm || ''));

    // Si ya está montado en el host correcto y el contenido es idéntico, evitar reescribir el DOM
    if (detailsEl && detailsEl.parentNode === host && state.lastRenderSignature === nextSig) {
      return summary;
    }

    // Desconectar observer durante nuestras propias escrituras evita disparos asíncronos
    pauseObserver();
    try {
      if (!detailsEl) {
        detailsEl = document.createElement('details');
        detailsEl.id = DROPDOWN_ID;
        detailsEl.className = 'top-by-brand';
        detailsEl.style.marginTop = '16px';
        host.appendChild(detailsEl);
      } else if (detailsEl.parentNode !== host) {
        host.appendChild(detailsEl);
      }

      const showSearch = summary.items.length > 6 || String(state.searchTerm || '').trim().length > 0;

      detailsEl.open = Boolean(state.isOpen);
      detailsEl.innerHTML = `
        <summary style="cursor: pointer; list-style: none; display: flex; justify-content: space-between; align-items: center; gap: 10px; user-select: none;">
          <div style="min-width: 0;">
            <div style="font-size: 1rem; font-weight: 800; color: var(--text); display: flex; align-items: center; gap: 6px;">
              <span>📦</span>
              <span>Productos rellenados hoy</span>
            </div>
            <div style="font-size: 12px; font-weight: 600; color: var(--muted); margin-top: 2px;">
              ${summary.totalProductos} producto(s) · ${formatDisplayNumber(summary.totalCajas)} caj (${formatDisplayNumber(summary.totalPiezas)} pzs)
            </div>
          </div>
          <span style="display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 800; padding: 5px 10px; border-radius: 999px; background: var(--surface-container); color: var(--primary); flex-shrink: 0;">
            <span data-dropdown-toggle-label>${state.isOpen ? 'Ocultar' : 'Ver lista'}</span>
            <span data-dropdown-toggle-icon class="material-icons-round" style="font-size: 18px;">
              ${state.isOpen ? 'expand_less' : 'expand_more'}
            </span>
          </span>
        </summary>

        <div style="margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border);">
          ${showSearch ? `
            <div style="margin-bottom: 10px;">
              <input type="text" id="${SEARCH_INPUT_ID}" value="${escapeText(state.searchTerm)}"
                placeholder="Filtrar producto rellenado hoy..."
                style="min-height: 40px; padding: 8px 12px; font-size: 13px; border-radius: 10px;" />
            </div>
          ` : ''}
          <div id="${LIST_BODY_ID}">
            ${buildListBodyMarkup(summary, state.searchTerm)}
          </div>
        </div>
      `;

      state.lastRenderSignature = nextSig;

      detailsEl.ontoggle = () => {
        const nextOpen = Boolean(detailsEl.open);
        if (nextOpen === Boolean(state.isOpen)) return;
        state.isOpen = nextOpen;
        state.lastRenderSignature = computeRenderSignature(
          state.lastSummary || summary,
          state.isOpen,
          String(state.searchTerm || '')
        );
        syncToggleBadge(detailsEl);
      };

      const searchInput = document.getElementById(SEARCH_INPUT_ID);
      if (searchInput) {
        let debounceId = null;
        searchInput.addEventListener('input', (e) => {
          state.searchTerm = e.target.value;
          clearTimeout(debounceId);
          debounceId = setTimeout(() => {
            const activeSummary = state.lastSummary || summary;
            state.lastRenderSignature = computeRenderSignature(
              activeSummary,
              Boolean(state.isOpen),
              String(state.searchTerm || '')
            );
            updateDropdownListOnly(activeSummary);
          }, 80);
        });
      }
    } finally {
      resumeObserver();
    }

    return summary;
  }

  function installAnalyticsHooks() {
    const state = window.ANALYTICS_DROPDOWN_STATE;

    if (!state._renderWrapped && typeof window.renderAnalyticsUI === 'function') {
      const originalRender = window.renderAnalyticsUI;
      window.renderAnalyticsUI = function wrappedRenderAnalyticsUI(...args) {
        const result = originalRender.apply(this, args);
        try {
          renderAnalyticsRefillDropdown();
        } catch (err) {
          console.warn('⚠️ [analytics-dropdown] Error al actualizar lista:', err.message);
        }
        return result;
      };
      state._renderWrapped = true;
    }

    const statsContainer = typeof document !== 'undefined' ? document.getElementById('stats-container') : null;
    if (!state._observerInstalled && statsContainer && typeof MutationObserver === 'function') {
      let debounceTimer = null;
      const observer = new MutationObserver((mutations) => {
        const dropdownEl = document.getElementById(DROPDOWN_ID);
        const hasExternalChange = mutations.some((m) => isExternalMutation(m, dropdownEl));
        if (!hasExternalChange && dropdownEl) return;

        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          renderAnalyticsRefillDropdown();
        }, 80);
      });

      state._observer = observer;
      state._observedContainer = statsContainer;
      observer.observe(statsContainer, { childList: true, subtree: true });
      state._observerInstalled = true;
    }
  }

  window.resolveActiveAnalyticsPeriod = resolveActiveAnalyticsPeriod;
  window.buildAnalyticsProductRefillList = buildAnalyticsProductRefillList;
  window.renderAnalyticsRefillDropdown = renderAnalyticsRefillDropdown;

  // Solo instala hooks y renderiza el desplegable; NUNCA llama a loadRefillsToday()
  window.refreshAnalyticsRefillDropdown = () => {
    installAnalyticsHooks();
    if (window.APP_STATE?.activeTab === 'analytics' || document.getElementById(DROPDOWN_ID)) {
      return renderAnalyticsRefillDropdown();
    }
    return null;
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', installAnalyticsHooks);
    } else {
      installAnalyticsHooks();
    }
  }
})();

console.log('✅ analytics-refill-dropdown.js cargado correctamente (solo hoy, sin recursión)');