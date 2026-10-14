// ============================================================
// Águila Inventario Pro - alerts.js
// Alertas de caducidad (<= 30 días, diario) y lento movimiento (semanal)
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

  function getSlowMovers() {
    const productos = window.INVENTORY_STATE?.productos || [];
    const movs = window.ANALYTICS_STATE?.movimientos || [];
    const limite = Date.now() - SLOW_DAYS * DAY;
    const conMovimiento = new Set();
    movs.forEach(m => {
      if (m.tipo !== 'salida' && m.tipo !== 'entrada_directa_anaquel') return;
      const t = typeof m.fecha === 'number' ? m.fecha : Date.parse(m.fecha || m.timestamp || '');
      if (t >= limite && m.productoCodigo) conMovimiento.add(String(m.productoCodigo));
    });
    const stock = {};
    productos.forEach(p => {
      const cajas = parseFloat(p.stockTotal) || 0;
      if (cajas <= 0 || conMovimiento.has(String(p.codigoBarras))) return;
      const s = stock[p.codigoBarras] || { nombre: p.nombre, piezas: 0 };
      s.piezas += Math.round(cajas * (parseFloat(p.piezasPorCaja) || 1));
      stock[p.codigoBarras] = s;
    });
    return Object.values(stock).sort((a, b) => b.piezas - a.piezas);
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

  window.runAguilaAlerts = function (force = false) {
    if (!(window.INVENTORY_STATE?.productos || []).length) return;
    checkExpiry(force);
    if (window.ANALYTICS_STATE?.movimientos) checkSlow(force);
  };

  // Pedir permiso con un gesto del usuario (los navegadores bloquean el pedido automático)
  window.requestAguilaNotifications = function () {
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  };
  document.addEventListener('click', window.requestAguilaNotifications, { once: true });

  // Ejecutar después de que analytics cargue movimientos (loadStats corre ~3 s después del login)
  const original = window.loadStats;
  if (typeof original === 'function') {
    window.loadStats = async function (...args) {
      const r = await original.apply(this, args);
      try { window.runAguilaAlerts(); } catch (e) { console.warn('⚠️ [alerts]', e.message); }
      return r;
    };
  }
})();
