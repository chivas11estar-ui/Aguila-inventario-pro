// ============================================================
// Águila Inventario Pro - alerts.js
// Alertas de caducidad (<= 30 días, diario), lento movimiento (semanal)
// y motor unificado de la pestaña «Alertas»
// ============================================================
'use strict';

(function () {
  const EXPIRY_DAYS = 30;          // días antes de caducar para avisar
  const SLOW_DAYS = 14;            // días sin salida/relleno = lento movimiento
  const SLOW_EVERY_DAYS = 7;       // frecuencia de la alerta de lento movimiento
  const LS_EXPIRY = 'aguila_alert_expiry_last';
  const LS_SLOW = 'aguila_alert_slow_last';
  const DAY = 86400000;
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const INVENTORY_REFRESH_DEBOUNCE_MS = 300;

  const ALERT_CATEGORIES = [
    {
      key: 'slow14',
      title: 'Sin movimiento 14+ días',
      shortLabel: 'Sin mov. 14+d',
      emoji: '🐢',
      tone: 'slow',
      emptyText: 'Sin productos estancados en los últimos 14 días.'
    },
    {
      key: 'lowStock',
      title: 'Stock bajo',
      shortLabel: 'Stock bajo',
      emoji: '🔴',
      tone: 'low',
      emptyText: 'Sin productos con cobertura crítica.'
    },
    {
      key: 'inWarehouseNoRefillToday',
      title: 'En bodega sin relleno hoy',
      shortLabel: 'Sin relleno hoy',
      emoji: '📦',
      tone: 'warehouse',
      emptyText: 'Todo lo disponible en bodega ya tuvo relleno hoy.'
    },
    {
      key: 'outOfStock',
      title: 'Agotados',
      shortLabel: 'Agotados',
      emoji: '🚫',
      tone: 'out',
      emptyText: 'Sin productos agotados.'
    }
  ];

  const VALID_FILTER_CATEGORIES = new Set(['all', 'slow14', 'lowStock', 'inWarehouseNoRefillToday', 'outOfStock']);

  window.ALERTS_STATE = window.ALERTS_STATE || {
    activeCategory: 'all'
  };
  if (!VALID_FILTER_CATEGORIES.has(window.ALERTS_STATE.activeCategory)) {
    window.ALERTS_STATE.activeCategory = 'all';
  }

  const todayKey = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const parseLocal = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  };
  const midnight = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function roundBoxes(value) {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return 0;
    return Number(num.toFixed(2));
  }

  function formatDisplayCount(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return '0';
    return String(Number(num.toFixed(2)));
  }

  function normalizeCode(code) {
    return String(code ?? '').trim().replace(/[.#$\[\]/]/g, '_').toLowerCase();
  }

  function normalizeWarehouseName(name) {
    const raw = String(name || '').trim();
    if (!raw) return '';
    if (typeof window.normalizarNombreBodega === 'function') {
      return window.normalizarNombreBodega(raw);
    }
    return raw;
  }

  function formatWarehousesString(bodegasActivas, emptyLabel = 'Sin bodega') {
    if (!Array.isArray(bodegasActivas) || bodegasActivas.length === 0) {
      return emptyLabel;
    }
    return bodegasActivas
      .map((b) => `${b.ubicacion} (${formatDisplayCount(b.cajas)} caj)`)
      .join(' · ');
  }

  function lookupDailyAvg(codigoBarras, nombre, analyticsMap) {
    if (!analyticsMap || typeof analyticsMap !== 'object') return 0;
    const rawCode = String(codigoBarras || '').trim();
    const lowerCode = rawCode.toLowerCase();
    const normCode = normalizeCode(rawCode);
    const rawName = String(nombre || '').trim();
    const lowerName = rawName.toLowerCase();
    const entry =
      (rawCode && analyticsMap[rawCode]) ||
      (lowerCode && analyticsMap[lowerCode]) ||
      (normCode && analyticsMap[normCode]) ||
      (rawName && analyticsMap[rawName]) ||
      (lowerName && analyticsMap[lowerName]) ||
      null;
    const avg = Number(entry?.daily);
    if (!Number.isFinite(avg) || avg <= 0) return 0;
    return Math.round(avg * 10) / 10;
  }

  function getExpiryGroups() {
    const productos = window.INVENTORY_STATE?.productos || [];
    const hoy = midnight();
    const groups = {};
    productos.forEach(p => {
      const f = parseLocal(p.fechaCaducidad);
      const cajas = parseFloat(p.stockTotal) || 0;
      if (!f || cajas <= 0) return;
      const dias = Math.round((f - hoy) / DAY);
      if (dias < 0 || dias > EXPIRY_DAYS) return;
      const piezas = Math.round(cajas * (parseFloat(p.piezasPorCaja) || 1));
      const key = p.fechaCaducidad;
      groups[key] = groups[key] || { fecha: f, dias, items: {} };
      const it = groups[key].items[p.codigoBarras] || { nombre: p.nombre, piezas: 0 };
      it.piezas += piezas;
      groups[key].items[p.codigoBarras] = it;
    });
    return Object.values(groups).sort((a, b) => a.fecha - b.fecha);
  }

  function extractActiveWarehousesFromGrouped(groupedEntry, fallbackPpc) {
    if (!groupedEntry || !Array.isArray(groupedEntry.bodegas)) return null;
    const ppc = parseFloat(groupedEntry.piezasPorCaja) || fallbackPpc || 1;
    const byLoc = new Map();
    groupedEntry.bodegas.forEach((b) => {
      if (!b || typeof b !== 'object') return;
      const bCajas = roundBoxes(b.cajas !== undefined ? b.cajas : b.stock);
      if (bCajas <= 0) return;
      const ubicacion = normalizeWarehouseName(b.ubicacion || b.bodega) || 'General';
      const key = ubicacion.toLowerCase();
      const prev = byLoc.get(key) || { ubicacion, rawCajas: 0, piezas: 0 };
      prev.rawCajas += bCajas;
      const explicitPiezas = Number(b.piezas);
      prev.piezas += (b.piezas !== undefined && b.piezas !== null && b.piezas !== '' && Number.isFinite(explicitPiezas))
        ? Math.max(0, Math.round(explicitPiezas))
        : Math.round(bCajas * ppc);
      byLoc.set(key, prev);
    });
    return Array.from(byLoc.values()).map((entry) => ({
      ubicacion: entry.ubicacion,
      cajas: roundBoxes(entry.rawCajas),
      piezas: entry.piezas
    }));
  }

  function getSlowMovers() {
    const productos = Array.isArray(window.INVENTORY_STATE?.productos) ? window.INVENTORY_STATE.productos : [];
    const movs = Array.isArray(window.ANALYTICS_STATE?.movimientos) ? window.ANALYTICS_STATE.movimientos : [];
    const analyticsMap = window.ANALYTICS_STATE?.resumen?.analyticsPerProduct || {};
    const limite = Date.now() - SLOW_DAYS * DAY;
    const conMovimiento = new Set();

    movs.forEach(m => {
      if (!m || (m.tipo !== 'salida' && m.tipo !== 'entrada_directa_anaquel')) return;
      const t = typeof m.fecha === 'number' ? m.fecha : Date.parse(m.fecha || m.timestamp || '');
      const movCode = m.productoCodigo || m.codigoBarra;
      if (t >= limite && movCode) {
        const cleanMovCode = String(movCode).trim();
        if (cleanMovCode) {
          conMovimiento.add(cleanMovCode);
          conMovimiento.add(cleanMovCode.toLowerCase());
        }
      }
    });

    let groupedByCode = null;
    const isAlreadyGrouped = productos.length > 0 && Array.isArray(productos[0]?.bodegas) && productos[0]?.totalCajas !== undefined;
    if (isAlreadyGrouped) {
      groupedByCode = new Map();
      productos.forEach((g) => {
        const gCode = String(g?.codigoBarras || g?.codigo || g?.id || '').trim();
        if (gCode) {
          groupedByCode.set(gCode, g);
          groupedByCode.set(gCode.toLowerCase(), g);
        }
      });
    } else if (typeof window.groupProductsByBarcode === 'function' && productos.length > 0) {
      try {
        const grouped = window.groupProductsByBarcode(productos);
        if (Array.isArray(grouped)) {
          groupedByCode = new Map();
          grouped.forEach((g) => {
            const gCode = String(g?.codigoBarras || g?.codigo || g?.id || '').trim();
            if (gCode) {
              groupedByCode.set(gCode, g);
              groupedByCode.set(gCode.toLowerCase(), g);
            }
          });
        }
      } catch (e) {
        console.warn('⚠️ [alerts] groupProductsByBarcode:', e.message);
      }
    }

    const stock = {};
    productos.forEach(p => {
      if (!p || typeof p !== 'object') return;
      const rawCode = String(p.codigoBarras || p.codigo || p.id || '').trim();
      const rawCajas = p.stockTotal !== undefined
        ? p.stockTotal
        : (p.totalCajas !== undefined ? p.totalCajas : p.cajas);
      const cajas = parseFloat(rawCajas) || 0;
      const hasMovement = rawCode && (conMovimiento.has(rawCode) || conMovimiento.has(rawCode.toLowerCase()));
      if (cajas <= 0 || hasMovement) return;

      const groupKey = rawCode || String(p.nombre || 'producto').trim();
      const ppc = parseFloat(p.piezasPorCaja) || 1;
      const lotPiezas = Math.round(cajas * ppc);

      if (!stock[groupKey]) {
        stock[groupKey] = {
          codigoBarras: rawCode,
          nombre: String(p.nombre || 'Producto sin nombre').trim() || 'Producto sin nombre',
          marca: String(p.marca || 'Otra').trim() || 'Otra',
          rawCajas: 0,
          piezas: 0,
          ppc,
          fallbackWarehouses: new Map()
        };
      }

      const s = stock[groupKey];
      s.rawCajas += cajas;
      s.piezas += lotPiezas;
      if ((!s.marca || s.marca === 'Otra') && p.marca) {
        s.marca = String(p.marca).trim() || 'Otra';
      }

      if (Array.isArray(p.bodegas) && p.bodegas.length > 0) {
        p.bodegas.forEach((b) => {
          const bCajas = roundBoxes(b?.cajas !== undefined ? b.cajas : b?.stock);
          if (bCajas <= 0) return;
          const ubi = normalizeWarehouseName(b.ubicacion || b.bodega) || 'General';
          const wKey = ubi.toLowerCase();
          const prevW = s.fallbackWarehouses.get(wKey) || { ubicacion: ubi, rawCajas: 0, piezas: 0 };
          prevW.rawCajas += bCajas;
          const bPiezasNum = Number(b.piezas);
          prevW.piezas += (b.piezas !== undefined && b.piezas !== null && b.piezas !== '' && Number.isFinite(bPiezasNum))
            ? Math.max(0, Math.round(bPiezasNum))
            : Math.round(bCajas * ppc);
          s.fallbackWarehouses.set(wKey, prevW);
        });
      } else {
        let addedFromLotes = false;
        if (p.lotes && typeof p.lotes === 'object') {
          const lotesList = Array.isArray(p.lotes) ? p.lotes : Object.values(p.lotes);
          lotesList.forEach((lote) => {
            if (!lote || typeof lote !== 'object') return;
            const rawStock = lote.stock !== undefined
              ? lote.stock
              : (lote.cajas !== undefined ? lote.cajas : lote.stockTotal);
            const lStock = parseFloat(rawStock);
            if (!(lStock > 0)) return;
            const lCajas = roundBoxes(lStock);
            const ubi = normalizeWarehouseName(lote.bodega || lote.ubicacion || p.ubicacion || p.bodega) || 'General';
            const wKey = ubi.toLowerCase();
            const prevW = s.fallbackWarehouses.get(wKey) || { ubicacion: ubi, rawCajas: 0, piezas: 0 };
            prevW.rawCajas += lCajas;
            const lPiezasNum = Number(lote.piezas);
            prevW.piezas += (lote.piezas !== undefined && lote.piezas !== null && lote.piezas !== '' && Number.isFinite(lPiezasNum))
              ? Math.max(0, Math.round(lPiezasNum))
              : Math.round(lCajas * ppc);
            s.fallbackWarehouses.set(wKey, prevW);
            addedFromLotes = true;
          });
        }
        if (!addedFromLotes) {
          const ubi = normalizeWarehouseName(p.ubicacion || p.bodega);
          if (ubi) {
            const wKey = ubi.toLowerCase();
            const prevW = s.fallbackWarehouses.get(wKey) || { ubicacion: ubi, rawCajas: 0, piezas: 0 };
            prevW.rawCajas += cajas;
            prevW.piezas += lotPiezas;
            s.fallbackWarehouses.set(wKey, prevW);
          }
        }
      }
    });

    return Object.values(stock)
      .map((s) => {
        const groupedEntry = groupedByCode
          ? (groupedByCode.get(s.codigoBarras) || groupedByCode.get(s.codigoBarras.toLowerCase()) || null)
          : null;
        let bodegasActivas = extractActiveWarehousesFromGrouped(groupedEntry, s.ppc);
        if (!bodegasActivas) {
          bodegasActivas = Array.from(s.fallbackWarehouses.values()).map((w) => ({
            ubicacion: w.ubicacion,
            cajas: roundBoxes(w.rawCajas),
            piezas: w.piezas
          }));
        }
        return {
          codigoBarras: s.codigoBarras,
          nombre: s.nombre,
          marca: s.marca || 'Otra',
          cajas: roundBoxes(s.rawCajas),
          piezas: s.piezas,
          bodegasActivas,
          bodega: formatWarehousesString(bodegasActivas, 'Sin bodega'),
          dailyAvg: lookupDailyAvg(s.codigoBarras, s.nombre, analyticsMap)
        };
      })
      .sort((a, b) => b.piezas - a.piezas);
  }

  function mapMissingAlertItem(item, analyticsPerProduct) {
    const codigoBarras = String(item?.codigoBarras || item?.codigo || item?.id || '').trim();
    const nombre = String(item?.nombre || 'Producto sin nombre').trim() || 'Producto sin nombre';
    const marca = String(item?.marca || 'Otra').trim() || 'Otra';
    const ppcRaw = parseFloat(item?.piezasPorCaja);
    const ppc = Number.isFinite(ppcRaw) && ppcRaw >= 1 ? Math.round(ppcRaw) : 1;
    const cajas = roundBoxes(
      item?.totalCajas !== undefined
        ? item.totalCajas
        : (item?.cajas !== undefined ? item.cajas : item?.stockTotal)
    );
    const rawPiezas = item?.totalPiezas !== undefined ? item.totalPiezas : item?.piezas;
    const piezasNum = Number(rawPiezas);
    const piezas = (rawPiezas !== null && rawPiezas !== undefined && rawPiezas !== '' && Number.isFinite(piezasNum))
      ? Math.max(0, Math.round(piezasNum))
      : Math.round(cajas * ppc);

    const bodegasActivas = Array.isArray(item?.bodegasActivas)
      ? item.bodegasActivas
          .map((b) => {
            if (!b || typeof b !== 'object') return null;
            const bCajas = roundBoxes(b.cajas !== undefined ? b.cajas : b.stock);
            if (bCajas <= 0) return null;
            const ubicacion = normalizeWarehouseName(b.ubicacion || b.bodega) || 'General';
            const bPiezasNum = Number(b.piezas);
            const bPiezas = (b.piezas !== undefined && b.piezas !== null && b.piezas !== '' && Number.isFinite(bPiezasNum))
              ? Math.max(0, Math.round(bPiezasNum))
              : Math.round(bCajas * ppc);
            return {
              ubicacion,
              cajas: bCajas,
              piezas: bPiezas
            };
          })
          .filter(Boolean)
      : [];

    const rawAvg = Number(item?.dailyAvg);
    const dailyAvg = (item?.dailyAvg !== undefined && item?.dailyAvg !== null && Number.isFinite(rawAvg) && rawAvg > 0)
      ? Math.round(rawAvg * 10) / 10
      : lookupDailyAvg(codigoBarras, nombre, analyticsPerProduct);

    return {
      codigoBarras,
      nombre,
      marca,
      cajas,
      piezas,
      bodegasActivas,
      bodega: formatWarehousesString(bodegasActivas, 'Sin stock en bodega'),
      dailyAvg
    };
  }

  let insideRefillsHook = false;

  function getRefillsReportSafe() {
    try {
      const state = window.REFILLS_TODAY_STATE;
      if (
        !insideRefillsHook &&
        typeof window.refreshRefillsTodaySummary === 'function' &&
        state &&
        (!Array.isArray(state.movimientos) || state.movimientos.length === 0) &&
        Array.isArray(window.ANALYTICS_STATE?.movimientos) &&
        window.ANALYTICS_STATE.movimientos.length > 0
      ) {
        insideRefillsHook = true;
        try {
          window.refreshRefillsTodaySummary({ fromInventoryHook: true });
        } finally {
          insideRefillsHook = false;
        }
      }
    } catch (e) {
      console.warn('⚠️ [alerts] refreshRefillsTodaySummary:', e.message);
    }

    if (typeof window.buildRefillsTodayReport === 'function') {
      try {
        const report = window.buildRefillsTodayReport();
        if (report && report.faltan && Array.isArray(report.faltan.items)) {
          return report;
        }
      } catch (e) {
        console.warn('⚠️ [alerts] buildRefillsTodayReport:', e.message);
      }
    }

    const cachedReport = window.REFILLS_TODAY_STATE?.lastReport;
    if (cachedReport && cachedReport.faltan && Array.isArray(cachedReport.faltan.items)) {
      return cachedReport;
    }

    return null;
  }

  function getAguilaAlertsReport() {
    const slow14 = getSlowMovers();
    const analyticsPerProduct = window.ANALYTICS_STATE?.resumen?.analyticsPerProduct || {};
    const refillsReport = getRefillsReportSafe();
    const missingItems = Array.isArray(refillsReport?.faltan?.items) ? refillsReport.faltan.items : [];

    const lowStock = [];
    const inWarehouseNoRefillToday = [];
    const outOfStock = [];

    missingItems.forEach((item) => {
      if (!item || typeof item !== 'object') return;
      if (item.priority === 'urgent') {
        lowStock.push(mapMissingAlertItem(item, analyticsPerProduct));
      } else if (item.priority === 'available') {
        inWarehouseNoRefillToday.push(mapMissingAlertItem(item, analyticsPerProduct));
      } else if (item.priority === 'out_of_stock') {
        outOfStock.push(mapMissingAlertItem(item, analyticsPerProduct));
      }
    });

    const total = slow14.length + lowStock.length + inWarehouseNoRefillToday.length + outOfStock.length;

    return {
      slow14,
      lowStock,
      inWarehouseNoRefillToday,
      outOfStock,
      counts: {
        slow14: slow14.length,
        lowStock: lowStock.length,
        inWarehouseNoRefillToday: inWarehouseNoRefillToday.length,
        outOfStock: outOfStock.length,
        total
      }
    };
  }

  function updateAlertsBadge() {
    const report = getAguilaAlertsReport();
    const total = Number(report?.counts?.total) || 0;
    if (typeof document === 'undefined') return report;

    const badge = (typeof document.getElementById === 'function' && document.getElementById('nav-alerts-badge'))
      || (typeof document.querySelector === 'function' && (
        document.querySelector('[data-tab="alerts"] #nav-alerts-badge') ||
        document.querySelector('[data-tab="alerts"] .nav-alerts-badge')
      ));

    if (!badge) return report;

    badge.textContent = total > 99 ? '99+' : String(total);
    if (badge.classList) {
      if (total <= 0) {
        badge.classList.add('hidden');
      } else {
        badge.classList.remove('hidden');
      }
    }
    if (typeof badge.setAttribute === 'function') {
      badge.setAttribute('aria-label', `${total} alertas activas`);
    }
    return report;
  }

  function findCardInScope(scope, targetCode, targetName) {
    if (!scope) return null;
    const cards = typeof scope.querySelectorAll === 'function'
      ? Array.from(scope.querySelectorAll('[data-product-code]'))
      : [];

    let card = null;
    if (targetCode) {
      card = cards.find((el) => String(el.getAttribute?.('data-product-code') ?? el.dataset?.productCode ?? '').trim() === targetCode) || null;
      if (!card) {
        const lowerCode = targetCode.toLowerCase();
        card = cards.find((el) => String(el.getAttribute?.('data-product-code') ?? el.dataset?.productCode ?? '').trim().toLowerCase() === lowerCode) || null;
      }
    }

    if (!card && targetName) {
      card = cards.find((el) => String(el.getAttribute?.('data-product-name') ?? el.dataset?.productName ?? '').trim().toLowerCase() === targetName) || null;
      if (!card && typeof scope.querySelectorAll === 'function') {
        const namedCards = Array.from(scope.querySelectorAll('[data-product-name]'));
        card = namedCards.find((el) => String(el.getAttribute?.('data-product-name') ?? el.dataset?.productName ?? '').trim().toLowerCase() === targetName) || null;
      }
    }

    if (!card && targetCode && typeof scope.querySelector === 'function') {
      const escaped = (typeof CSS !== 'undefined' && typeof CSS.escape === 'function')
        ? CSS.escape(targetCode)
        : targetCode.replace(/["\\]/g, '\\$&');
      try {
        card = scope.querySelector(`[data-product-code="${escaped}"]`);
      } catch (_) {}
    }

    return card;
  }

  function findProductCardInInventory(code, name) {
    if (typeof document === 'undefined') return null;
    const targetCode = String(code || '').trim();
    const targetName = String(name || '').trim().toLowerCase();
    const seen = new Set();
    const scopes = [];

    if (typeof document.getElementById === 'function') {
      ['inventory-list', 'tab-inventory', 'out-of-stock-list'].forEach((id) => {
        const el = document.getElementById(id);
        if (el && !seen.has(el)) {
          seen.add(el);
          scopes.push(el);
        }
      });
    }
    if (!seen.has(document)) {
      scopes.push(document);
    }

    for (const scope of scopes) {
      const found = findCardInScope(scope, targetCode, targetName);
      if (found) return found;
    }

    return null;
  }

  function findEnclosingBrandSection(card) {
    if (!card || typeof document === 'undefined') return null;
    if (typeof card.closest === 'function') {
      const direct = card.closest('[data-brand-section]');
      if (direct) return direct;
    }

    const seen = new Set();
    const scopes = [];
    if (typeof document.getElementById === 'function') {
      ['inventory-list', 'tab-inventory', 'out-of-stock-list'].forEach((id) => {
        const el = document.getElementById(id);
        if (el && !seen.has(el)) {
          seen.add(el);
          scopes.push(el);
        }
      });
    }
    if (!seen.has(document)) scopes.push(document);

    for (const scope of scopes) {
      if (typeof scope?.querySelectorAll !== 'function') continue;
      const sections = Array.from(scope.querySelectorAll('[data-brand-section]'));
      for (const sec of sections) {
        if (typeof sec.contains === 'function' && sec.contains(card)) return sec;
        const code = card.getAttribute?.('data-product-code') || card.dataset?.productCode || '';
        if (code && typeof sec.querySelector === 'function') {
          const escaped = (typeof CSS !== 'undefined' && typeof CSS.escape === 'function')
            ? CSS.escape(code)
            : code.replace(/["\\]/g, '\\$&');
          try {
            if (sec.querySelector(`[data-product-code="${escaped}"]`)) return sec;
          } catch (_) {}
        }
      }
    }

    let curr = card.parentNode;
    while (curr) {
      const attr = typeof curr.getAttribute === 'function' ? curr.getAttribute('data-brand-section') : null;
      if ((attr !== null && attr !== undefined && attr !== '') || (curr.dataset && curr.dataset.brandSection !== undefined)) {
        return curr;
      }
      curr = curr.parentNode;
    }
    return null;
  }

  function expandBrandSectionElement(section) {
    if (!section) return;
    const brandName = section.getAttribute?.('data-brand-section') || section.dataset?.brandSection || '';
    if (brandName && typeof window.isBrandExpanded === 'function' && !window.isBrandExpanded(brandName) && typeof window.toggleBrandState === 'function') {
      try {
        window.toggleBrandState(brandName);
      } catch (_) {}
    }
    if (brandName && window.INVENTORY_STATE) {
      window.INVENTORY_STATE.marcasExpandidas = window.INVENTORY_STATE.marcasExpandidas || {};
      window.INVENTORY_STATE.marcasExpandidas[brandName] = true;
    }
    if (section.classList) {
      section.classList.remove('hidden');
      section.classList.remove('collapsed');
      section.classList.add('expanded');
    }

    const header = typeof section.querySelector === 'function' ? section.querySelector('[data-brand-header]') : null;
    if (header) {
      if (header.classList) {
        header.classList.add('expanded');
        header.classList.remove('collapsed');
        header.classList.remove('hidden');
      }
      if (typeof header.setAttribute === 'function') {
        header.setAttribute('aria-expanded', 'true');
      }
    }

    const list = typeof section.querySelector === 'function' ? section.querySelector('[data-products-list]') : null;
    if (list) {
      if (list.classList) {
        list.classList.remove('hidden');
        list.classList.remove('collapsed');
      }
      if (list.style) {
        list.style.display = 'block';
      }
    }

    const arrow = typeof section.querySelector === 'function' ? section.querySelector('[data-brand-arrow]') : null;
    if (arrow) {
      arrow.textContent = 'expand_more';
      if (arrow.style) arrow.style.transform = 'rotate(0deg)';
      if (arrow.classList) arrow.classList.add('rotated');
    }
  }

  function openProductFromAlert(codigoBarras, nombre) {
    const code = codigoBarras !== null && codigoBarras !== undefined ? String(codigoBarras).trim() : '';
    const name = nombre !== null && nombre !== undefined ? String(nombre).trim() : '';
    const searchQuery = code || name;

    if (typeof window.switchTab === 'function') {
      window.switchTab('inventory');
    }

    window.INVENTORY_STATE = window.INVENTORY_STATE || {};
    if (typeof window.setInventoryStatusFilter === 'function') {
      window.setInventoryStatusFilter('todos');
    } else {
      window.INVENTORY_STATE.filtroEstado = 'todos';
    }
    if (Object.prototype.hasOwnProperty.call(window.INVENTORY_STATE, 'statusFilter')) {
      window.INVENTORY_STATE.statusFilter = 'todos';
    }

    if (typeof window.setInventoryBodegaFilter === 'function') {
      window.setInventoryBodegaFilter('all');
    } else {
      window.INVENTORY_STATE.filtroBodega = 'all';
    }
    if (Object.prototype.hasOwnProperty.call(window.INVENTORY_STATE, 'bodegaFilter')) {
      window.INVENTORY_STATE.bodegaFilter = 'todas';
    }

    if (typeof window.setSearchTerm === 'function') {
      window.setSearchTerm(searchQuery);
    } else {
      window.INVENTORY_STATE.searchTerm = searchQuery.toLowerCase();
      if (typeof window.applyFiltersAndRender === 'function') {
        window.applyFiltersAndRender();
      }
    }

    if (typeof document === 'undefined') return;

    const warehouseSelect = typeof document.getElementById === 'function'
      ? document.getElementById('inventory-warehouse-select')
      : null;
    if (warehouseSelect) {
      warehouseSelect.value = 'all';
    }

    const searchInput = typeof document.getElementById === 'function'
      ? document.getElementById('global-search-input')
      : null;
    if (searchInput) {
      searchInput.value = searchQuery;
    }

    const clearBtn = typeof document.getElementById === 'function'
      ? document.getElementById('btn-clear-search')
      : null;
    if (clearBtn) {
      clearBtn.hidden = !searchQuery;
      if (clearBtn.classList) {
        if (searchQuery) clearBtn.classList.remove('hidden');
        else clearBtn.classList.add('hidden');
      }
    }

    const summaryEl = typeof document.getElementById === 'function'
      ? document.getElementById('search-results-summary')
      : null;
    if (summaryEl) {
      const count = Array.isArray(window.INVENTORY_STATE?.productosFiltrados)
        ? window.INVENTORY_STATE.productosFiltrados.length
        : 0;
      summaryEl.textContent = searchQuery
        ? `${count} resultado${count === 1 ? '' : 's'} para “${searchQuery}”.`
        : 'Busca por nombre, marca o código de barras.';
    }

    const revealFoundCard = () => {
      const card = findProductCardInInventory(code, name);
      if (!card) return false;

      const brandSection = findEnclosingBrandSection(card);
      if (brandSection) {
        expandBrandSectionElement(brandSection);
      }

      if (card.classList) {
        card.classList.remove('hidden');
        card.classList.remove('collapsed');
      }

      if (typeof card.scrollIntoView === 'function') {
        try {
          card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (_) {
          try { card.scrollIntoView(); } catch (__) {}
        }
      }
      return true;
    };

    const foundNow = revealFoundCard();
    if (!foundNow && typeof setTimeout === 'function') {
      setTimeout(revealFoundCard, 80);
    }
  }

  function renderAlertItemCard(item, cat) {
    const stockText = `${formatDisplayCount(item.cajas)} caj · ${Math.max(0, Math.round(Number(item.piezas) || 0))} pzs`;
    const avgVal = Math.round((Number(item.dailyAvg) || 0) * 10) / 10;
    const avgText = `${avgVal} pzs/día`;

    return `
      <button type="button"
        class="alert-item-card alert-item-card--${cat.tone}"
        data-alert-category="${esc(cat.key)}"
        data-alert-code="${esc(item.codigoBarras)}"
        data-alert-name="${esc(item.nombre)}">
        <div class="alert-item-main">
          <div class="alert-item-title-row">
            <strong class="alert-item-name">${esc(item.nombre)}</strong>
          </div>
          <div class="alert-item-badges">
            <span class="alert-badge alert-badge--brand">${esc(item.marca)}</span>
            <span class="alert-badge alert-badge--stock">${esc(stockText)}</span>
            <span class="alert-badge alert-badge--avg">${esc(avgText)}</span>
          </div>
          <div class="alert-item-meta">
            <span class="alert-item-warehouse">📍 ${esc(item.bodega)}</span>
            ${item.codigoBarras ? `<span class="alert-item-code">#${esc(item.codigoBarras)}</span>` : ''}
          </div>
        </div>
        <span class="material-icons-round alert-item-chevron" aria-hidden="true">chevron_right</span>
      </button>
    `;
  }

  function renderAlertsTab(activeCategory) {
    ensureAlertsHooks();
    if (typeof activeCategory === 'string') {
      window.ALERTS_STATE.activeCategory = VALID_FILTER_CATEGORIES.has(activeCategory)
        ? activeCategory
        : 'all';
    }
    const currentCategory = VALID_FILTER_CATEGORIES.has(window.ALERTS_STATE.activeCategory)
      ? window.ALERTS_STATE.activeCategory
      : 'all';

    const report = getAguilaAlertsReport();
    const total = report.counts.total;

    if (typeof document !== 'undefined') {
      const container = (typeof document.getElementById === 'function' && document.getElementById('alerts-container'))
        || (typeof document.querySelector === 'function' && document.querySelector('#tab-alerts #alerts-container'))
        || null;

      if (container) {
        const visibleCategories = currentCategory === 'all'
          ? ALERT_CATEGORIES
          : ALERT_CATEGORIES.filter((cat) => cat.key === currentCategory);

        container.innerHTML = `
          <div class="alerts-panel">
            <div class="alerts-header">
              <div class="alerts-header-main">
                <h2>🔔 Alertas de Inventario</h2>
                <p class="alerts-subtitle">${total} alerta${total === 1 ? '' : 's'} activa${total === 1 ? '' : 's'} · Toca un producto para ubicarlo en Stock</p>
              </div>
              <button type="button" id="btn-refresh-alerts" class="secondary alerts-refresh-btn" aria-label="Actualizar alertas">
                <span class="material-icons-round" aria-hidden="true">refresh</span>
                <span>Actualizar</span>
              </button>
            </div>

            <div class="alerts-kpis-grid" role="region" aria-label="Resumen de alertas">
              ${ALERT_CATEGORIES.map((cat) => {
                const count = report.counts[cat.key] || 0;
                const isActive = currentCategory === cat.key;
                return `
                  <button type="button"
                    class="alerts-kpi-pill alerts-kpi-pill--${cat.tone} ${isActive ? 'active' : ''}"
                    data-alert-category="${esc(cat.key)}"
                    aria-pressed="${isActive ? 'true' : 'false'}">
                    <span class="alerts-kpi-top">
                      <span class="alerts-kpi-icon" aria-hidden="true">${cat.emoji}</span>
                      <span class="alerts-kpi-count">${count}</span>
                    </span>
                    <span class="alerts-kpi-label">${esc(cat.title)}</span>
                  </button>
                `;
              }).join('')}
            </div>

            <div class="alerts-filter-pills" role="tablist" aria-label="Filtrar alertas por categoría">
              <button type="button"
                class="alerts-filter-pill alerts-filter-pill--all ${currentCategory === 'all' ? 'active' : ''}"
                data-alert-filter="all"
                aria-pressed="${currentCategory === 'all' ? 'true' : 'false'}">
                Todas (${total})
              </button>
              ${ALERT_CATEGORIES.map((cat) => {
                const count = report.counts[cat.key] || 0;
                const isActive = currentCategory === cat.key;
                return `
                  <button type="button"
                    class="alerts-filter-pill alerts-filter-pill--${cat.tone} ${isActive ? 'active' : ''}"
                    data-alert-filter="${esc(cat.key)}"
                    aria-pressed="${isActive ? 'true' : 'false'}">
                    ${cat.emoji} ${esc(cat.shortLabel)} (${count})
                  </button>
                `;
              }).join('')}
            </div>

            <div class="alerts-sections-list">
              ${visibleCategories.map((cat) => {
                const items = Array.isArray(report[cat.key]) ? report[cat.key] : [];
                return `
                  <section class="alerts-section-card alerts-section-card--${cat.tone}" data-alert-section="${esc(cat.key)}">
                    <div class="alerts-section-header">
                      <h3 class="alerts-section-title">${cat.emoji} ${esc(cat.title)} (${items.length})</h3>
                      <span class="alerts-section-count">${items.length}</span>
                    </div>
                    ${items.length === 0
                      ? `<div class="alerts-empty-state">${esc(cat.emptyText)}</div>`
                      : `<div class="alerts-items-list">${items.map((item) => renderAlertItemCard(item, cat)).join('')}</div>`
                    }
                  </section>
                `;
              }).join('')}
            </div>
          </div>
        `;

        if (typeof container.querySelectorAll === 'function') {
          container.querySelectorAll('[data-alert-filter]').forEach((btn) => {
            if (typeof btn.addEventListener === 'function') {
              btn.addEventListener('click', () => {
                const catKey = btn.getAttribute?.('data-alert-filter') || 'all';
                if (typeof window.renderAlertsTab === 'function') {
                  window.renderAlertsTab(catKey);
                } else {
                  renderAlertsTab(catKey);
                }
              });
            }
          });

          container.querySelectorAll('.alerts-kpi-pill[data-alert-category]').forEach((btn) => {
            if (typeof btn.addEventListener === 'function') {
              btn.addEventListener('click', () => {
                const catKey = btn.getAttribute?.('data-alert-category') || 'all';
                const nextCat = currentCategory === catKey ? 'all' : catKey;
                if (typeof window.renderAlertsTab === 'function') {
                  window.renderAlertsTab(nextCat);
                } else {
                  renderAlertsTab(nextCat);
                }
              });
            }
          });

          container.querySelectorAll('.alert-item-card').forEach((btn) => {
            if (typeof btn.addEventListener === 'function') {
              btn.addEventListener('click', () => {
                const code = btn.getAttribute?.('data-alert-code') ?? btn.dataset?.alertCode ?? '';
                const name = btn.getAttribute?.('data-alert-name') ?? btn.dataset?.alertName ?? '';
                if (typeof window.openProductFromAlert === 'function') {
                  window.openProductFromAlert(code, name);
                } else {
                  openProductFromAlert(code, name);
                }
              });
            }
          });
        }

        const refreshBtn = (typeof container.querySelector === 'function' && container.querySelector('#btn-refresh-alerts'))
          || (typeof document.getElementById === 'function' && document.getElementById('btn-refresh-alerts'));
        if (refreshBtn && typeof refreshBtn.addEventListener === 'function') {
          refreshBtn.addEventListener('click', () => {
            try {
              if (typeof window.refreshRefillsTodaySummary === 'function') {
                window.refreshRefillsTodaySummary({ force: true });
              }
            } catch (_) {}
            if (typeof window.renderAlertsTab === 'function') {
              window.renderAlertsTab();
            } else {
              renderAlertsTab();
            }
          });
        }
      }
    }

    if (typeof window.updateAlertsBadge === 'function') {
      window.updateAlertsBadge();
    } else {
      updateAlertsBadge();
    }

    return report;
  }

  function isAlertsTabVisible() {
    if (typeof document === 'undefined') {
      return window.APP_STATE?.activeTab === 'alerts';
    }
    const tabEl = typeof document.getElementById === 'function' ? document.getElementById('tab-alerts') : null;
    if (tabEl) {
      const hasHidden = Boolean(tabEl.classList?.contains?.('hidden'));
      const hasActive = Boolean(tabEl.classList?.contains?.('active'));
      if (hasHidden) return false;
      if (hasActive) return true;
    }
    return window.APP_STATE?.activeTab === 'alerts';
  }

  function refreshAlertsSurface() {
    ensureAlertsHooks();
    try {
      if (typeof window.updateAlertsBadge === 'function') {
        window.updateAlertsBadge();
      } else {
        updateAlertsBadge();
      }
    } catch (e) {
      console.warn('⚠️ [alerts]', e.message);
    }
    try {
      if (isAlertsTabVisible()) {
        if (typeof window.renderAlertsTab === 'function') {
          window.renderAlertsTab();
        } else {
          renderAlertsTab();
        }
      }
    } catch (e) {
      console.warn('⚠️ [alerts]', e.message);
    }
  }

  function notify(title, body) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;
    try {
      if (navigator.serviceWorker?.ready) {
        navigator.serviceWorker.ready.then(r => r.showNotification(title, { body, icon: '/icon-192x192.png' }))
          .catch(() => new Notification(title, { body }));
      } else {
        new Notification(title, { body });
      }
      return true;
    } catch (e) { return false; }
  }

  function banner(id, title, lines, color) {
    document.getElementById(id)?.remove();
    const el = document.createElement('div');
    el.id = id;
    el.style.cssText = `position:fixed;left:12px;right:12px;bottom:80px;z-index:99997;max-height:50vh;overflow:auto;
      background:var(--card-bg,#1e293b);color:var(--text,#fff);border:1px solid var(--border,#334155);
      border-left:4px solid ${color};border-radius:12px;padding:14px 16px;box-shadow:var(--shadow-lg,0 10px 15px -3px rgba(0,0,0,.3));font-size:13px;`;
    el.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
        <strong style="font-size:14px;">${esc(title)}</strong>
        <button type="button" aria-label="Cerrar" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer;">✕</button>
      </div>${lines.map(l => `<div style="margin:3px 0;">${esc(l)}</div>`).join('')}`;
    el.querySelector('button').onclick = () => el.remove();
    document.body.appendChild(el);
  }

  function checkExpiry(force) {
    if (!force && localStorage.getItem(LS_EXPIRY) === todayKey()) return;
    const groups = getExpiryGroups();
    if (!groups.length) return;
    const lines = [];
    groups.forEach(g => {
      const fecha = `${g.fecha.getDate()} ${MESES[g.fecha.getMonth()]}`;
      const dias = g.dias === 0 ? 'hoy' : `${g.dias} día${g.dias === 1 ? '' : 's'}`;
      Object.values(g.items).forEach(it => lines.push(`${it.nombre}: ${it.piezas} piezas caducan el ${fecha} (${dias}).`));
    });
    const title = '⚠️ Productos por caducar';
    const tip = 'Repórtalo a tu gerente para acelerar la venta.';
    notify(title, `${lines.slice(0, 3).join(' ')}${lines.length > 3 ? ` (+${lines.length - 3} más)` : ''} ${tip}`);
    banner('aguila-alert-expiry', title, [...lines, tip], 'var(--error,#ef4444)');
    localStorage.setItem(LS_EXPIRY, todayKey());
  }

  function checkSlow(force) {
    const last = parseLocal(localStorage.getItem(LS_SLOW));
    if (!force && last && (midnight() - last) / DAY < SLOW_EVERY_DAYS) return;
    const slow = getSlowMovers();
    if (!slow.length) return;
    const title = `🐢 Sin movimiento en ${SLOW_DAYS}+ días`;
    const lines = slow.map(s => `${s.nombre}: ${s.piezas} piezas en inventario.`);
    notify(title, `${slow.length} producto(s) sin salida ni relleno. Revisa exhibición o repórtalo a tu gerente.`);
    banner('aguila-alert-slow', title, [...lines, 'Revisa exhibición o repórtalo a tu gerente.'], 'var(--primary,#6366f1)');
    localStorage.setItem(LS_SLOW, todayKey());
  }

  let _surfaceRefreshedDuringRun = false;
  window.runAguilaAlerts = function (force = false) {
    ensureAlertsHooks();
    if ((window.INVENTORY_STATE?.productos || []).length) {
      checkExpiry(force);
      if (window.ANALYTICS_STATE?.movimientos) checkSlow(force);
    }
    refreshAlertsSurface();
    _surfaceRefreshedDuringRun = true;
  };

  // Pedir permiso con un gesto del usuario (los navegadores bloquean el pedido automático)
  window.requestAguilaNotifications = function () {
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  };
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('click', window.requestAguilaNotifications, { once: true });
  }

  // Sincronización reactiva de badge/pestaña cuando inventario o rellenos de hoy cambian (sin disparar banners)
  let inventoryRefreshTimer = null;
  function scheduleInventoryAlertsRefresh() {
    if (typeof setTimeout !== 'function') return;
    if (typeof clearTimeout === 'function' && inventoryRefreshTimer !== null) {
      clearTimeout(inventoryRefreshTimer);
    }
    inventoryRefreshTimer = setTimeout(() => {
      inventoryRefreshTimer = null;
      refreshAlertsSurface();
    }, INVENTORY_REFRESH_DEBOUNCE_MS);
  }

  function ensureAlertsHooks() {
    if (!window.__aguilaAlertsInventoryHooked && typeof window.applyFiltersAndRender === 'function') {
      const originalApply = window.applyFiltersAndRender;
      if (!originalApply.__aguilaAlertsWrapped) {
        const wrappedApply = function wrappedApplyForAlerts(...args) {
          const res = originalApply.apply(this, args);
          try { scheduleInventoryAlertsRefresh(); } catch (_) {}
          return res;
        };
        wrappedApply.__aguilaAlertsWrapped = true;
        window.applyFiltersAndRender = wrappedApply;
      }
      window.__aguilaAlertsInventoryHooked = true;
    }

    if (!window.__aguilaAlertsRefillsHooked && typeof window.refreshRefillsTodaySummary === 'function') {
      const originalRefresh = window.refreshRefillsTodaySummary;
      if (!originalRefresh.__aguilaAlertsWrapped) {
        const wrappedRefresh = function wrappedRefreshRefillsTodaySummary(...args) {
          if (insideRefillsHook) {
            return originalRefresh.apply(this, args);
          }
          insideRefillsHook = true;
          let result;
          let isPromise = false;
          try {
            result = originalRefresh.apply(this, args);
            if (result && typeof result.then === 'function') {
              isPromise = true;
              return result.then(
                (resolved) => {
                  try {
                    refreshAlertsSurface();
                  } finally {
                    insideRefillsHook = false;
                  }
                  return resolved;
                },
                (err) => {
                  insideRefillsHook = false;
                  throw err;
                }
              );
            }
            refreshAlertsSurface();
            return result;
          } finally {
            if (!isPromise) {
              insideRefillsHook = false;
            }
          }
        };
        wrappedRefresh.__aguilaAlertsWrapped = true;
        window.refreshRefillsTodaySummary = wrappedRefresh;
      }
      window.__aguilaAlertsRefillsHooked = true;
    }
  }

  // Exponer API pública de Alertas
  window.getSlowMovers = getSlowMovers;
  window.getAguilaAlertsReport = getAguilaAlertsReport;
  window.updateAlertsBadge = updateAlertsBadge;
  window.openProductFromAlert = openProductFromAlert;
  window.renderAlertsTab = renderAlertsTab;
  window.ensureAlertsHooks = ensureAlertsHooks;

  // Ejecutar después de que analytics cargue movimientos (loadStats corre ~3 s después del login)
  const original = window.loadStats;
  if (typeof original === 'function') {
    window.loadStats = async function (...args) {
      const r = await original.apply(this, args);
      ensureAlertsHooks();
      _surfaceRefreshedDuringRun = false;
      try {
        if (typeof window.runAguilaAlerts === 'function') {
          window.runAguilaAlerts();
        }
      } catch (e) { console.warn('⚠️ [alerts]', e.message); }
      if (!_surfaceRefreshedDuringRun) {
        refreshAlertsSurface();
      }
      return r;
    };
  }

  const handledRefreshEvents = typeof WeakSet === 'function' ? new WeakSet() : null;
  function handleAlertsRefreshEvent(event) {
    if (event && handledRefreshEvents) {
      if (handledRefreshEvents.has(event)) return;
      handledRefreshEvents.add(event);
    }
    refreshAlertsSurface();
  }

  if (typeof window.addEventListener === 'function') {
    window.addEventListener('aguila:alerts-refresh', handleAlertsRefreshEvent);
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('aguila:alerts-refresh', handleAlertsRefreshEvent);
  }

  function initAlertsModule() {
    ensureAlertsHooks();
    refreshAlertsSurface();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading' && typeof document.addEventListener === 'function') {
      document.addEventListener('DOMContentLoaded', initAlertsModule);
    } else {
      initAlertsModule();
    }
  } else {
    initAlertsModule();
  }
})();
