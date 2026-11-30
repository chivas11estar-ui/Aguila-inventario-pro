// ============================================================
// Águila Inventario Pro - Módulo: analytics-refill-dropdown.js
// Lista desplegable de productos y cantidades rellenadas SOLO DE HOY
// Endurecido: dedup estricta, sin parpadeo de teclado, sin fuga de periodo
// Copyright © 2026 José A. G. Betancourt
// ============================================================

'use strict';

(function initAnalyticsRefillDropdown() {
  const DROPDOWN_ID = 'analytics-refill-products-dropdown';
  const LIST_BODY_ID = 'analytics-dropdown-list-body';
  const SEARCH_INPUT_ID = 'analytics-dropdown-search';
  const REFILL_TYPES = new Set(['salida', 'entrada_directa_anaquel']);
  const INVALID_OP_STATES = new Set([
    'pending',
    'cancelled',
    'stock_confirmado_movimiento_pendiente'
  ]);
  const MAX_REASONABLE_BOXES = 100000;

  window.ANALYTICS_DROPDOWN_STATE = window.ANALYTICS_DROPDOWN_STATE || {
    isOpen: false,
    searchTerm: '',
    lastSummary: null,
    _observerInstalled: false,
    _renderWrapped: false,
    _isInjecting: false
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

  // ============================================================
  // 2. AGREGACIÓN CON DEDUPLICACIÓN ESTRICTA (SOLO HOY)
  // ============================================================
  function mergeMovements(...sources) {
    const byOpId = new Map();
    const byFp = new Map();

    sources.forEach((rawList) => {
      const list = normalizeMovementArray(rawList);
      list.forEach((m) => {
        if (!m || typeof m !== 'object') return;
        const opId = String(m.operationId || m._key || '').trim();
        const fp = buildFingerprint(m);

        if (opId) {
          const prev = byOpId.get(opId) || byFp.get(fp) || {};
          const merged = { ...prev, ...m, operationId: opId };
          byOpId.set(opId, merged);
          byFp.set(fp, merged);
        } else {
          const existing = byFp.get(fp);
          if (existing) {
            if (existing.operationId) {
              const merged = { ...m, ...existing };
              byOpId.set(existing.operationId, merged);
              byFp.set(fp, merged);
            } else {
              byFp.set(fp, { ...existing, ...m });
            }
          } else {
            byFp.set(fp, { ...m });
          }
        }
      });
    });

    const seen = new Set();
    const out = [];
    byOpId.forEach((item) => { if (!seen.has(item)) { seen.add(item); out.push(item); } });
    byFp.forEach((item) => { if (!seen.has(item)) { seen.add(item); out.push(item); } });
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
    const todayStateMatchesStore = !activeDet
      || !window.REFILLS_TODAY_STATE?.determinante
      || window.REFILLS_TODAY_STATE.determinante === activeDet;

    const movimientos = Array.isArray(params.movimientos)
      ? mergeMovements(params.movimientos)
      : mergeMovements(
          readOfflineTodayCache(todayStr),
          analyticsState.movimientos || [],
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
  // 3. RENDERIZADO DESPLEGABLE (SIN RECREAR INPUT NI BUCLE ONTOGGLE)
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
    if (labelEl) labelEl.textContent = isOpen ? 'Ocultar' : 'Ver lista';
    if (iconEl) iconEl.textContent = isOpen ? 'expand_less' : 'expand_more';
  }

  function updateDropdownListOnly(summary) {
    const listBody = document.getElementById(LIST_BODY_ID);
    if (!listBody) return;
    listBody.innerHTML = buildListBodyMarkup(summary, window.ANALYTICS_DROPDOWN_STATE.searchTerm);
  }

  function renderAnalyticsRefillDropdown(customParams) {
    if (typeof document === 'undefined') return null;
    const statsContainer = document.getElementById('stats-container');
    if (!statsContainer) return null;

    const summary = buildAnalyticsProductRefillList(customParams);
    const state = window.ANALYTICS_DROPDOWN_STATE;
    state.lastSummary = summary;

    state._isInjecting = true;
    try {
      const host = (typeof statsContainer.querySelector === 'function' && statsContainer.querySelector('.analytics-walmart'))
        || statsContainer;

      let detailsEl = document.getElementById(DROPDOWN_ID);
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

      // Sin re-renderizar innerHTML en ontoggle (evita doble disparo y pérdida de foco)
      detailsEl.ontoggle = () => {
        const nextOpen = Boolean(detailsEl.open);
        if (nextOpen === Boolean(state.isOpen)) return;
        state.isOpen = nextOpen;
        syncToggleBadge(detailsEl);
      };

      const searchInput = document.getElementById(SEARCH_INPUT_ID);
      if (searchInput) {
        let debounceId = null;
        searchInput.addEventListener('input', (e) => {
          state.searchTerm = e.target.value;
          clearTimeout(debounceId);
          debounceId = setTimeout(() => {
            updateDropdownListOnly(state.lastSummary || summary);
          }, 80);
        });
      }
    } finally {
      state._isInjecting = false;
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
        if (state._isInjecting) return;
        const dropdownEl = document.getElementById(DROPDOWN_ID);
        const touchedOutside = !dropdownEl || mutations.some((m) => !dropdownEl.contains(m.target));
        if (!touchedOutside) return;

        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          renderAnalyticsRefillDropdown();
        }, 80);
      });
      observer.observe(statsContainer, { childList: true, subtree: true });
      state._observerInstalled = true;
    }
  }

  window.resolveActiveAnalyticsPeriod = resolveActiveAnalyticsPeriod;
  window.buildAnalyticsProductRefillList = buildAnalyticsProductRefillList;
  window.renderAnalyticsRefillDropdown = renderAnalyticsRefillDropdown;
  window.refreshAnalyticsRefillDropdown = () => {
    installAnalyticsHooks();
    // Si el usuario abrió Datos directo sin cargar el listener de hoy, iniciar en segundo plano
    if (window.APP_STATE?.activeTab === 'analytics'
      && typeof window.loadRefillsToday === 'function'
      && !window.REFILLS_TODAY_STATE?._subscribedDet) {
      window.loadRefillsToday().catch(() => {});
    }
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

console.log('✅ analytics-refill-dropdown.js cargado correctamente (solo hoy endurecido)');