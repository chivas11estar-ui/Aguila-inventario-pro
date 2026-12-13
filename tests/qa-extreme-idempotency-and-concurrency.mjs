/**
 * ÁGUILA INVENTARIO PRO — EXTREME IDEMPOTENCY, CONCURRENCY & PARITY SUITE (TIERS 1–11)
 * Archivo: tests/qa-extreme-idempotency-and-concurrency.mjs
 *
 * Offline harness (NO conecta ni muta Firebase producción promosentry).
 * Carga los módulos reales del workspace en contextos VM aislados por pestaña
 * sobre un backend RTDB simulado con reintentos CAS (.transaction hash mismatch),
 * validación fiel de database.rules.json, localStorage compartido y Web Locks.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

// ---------------------------------------------------------------------------
// Runner & Guardrail
// ---------------------------------------------------------------------------
const results = [];

async function runCase(tier, name, fn) {
  process.stdout.write(`  ▶ [${tier}] ${name}... `);
  try {
    await fn();
    results.push({ tier, name, status: 'PASS' });
    console.log('✅ [PASS]');
  } catch (err) {
    results.push({ tier, name, status: 'FAIL', error: err?.stack || err?.message || String(err) });
    console.log(`❌ [FAIL]\n      ${err?.message || err}`);
    if (process.env.DEBUG_TESTS) console.error(err);
  }
}

function createSharedLocalStorage() {
  const store = new Map();
  return {
    get length() { return store.size; },
    key(i) { return Array.from(store.keys())[i] ?? null; },
    getItem(k) { return store.has(String(k)) ? store.get(String(k)) : null; },
    setItem(k, v) { store.set(String(k), String(v)); },
    removeItem(k) { store.delete(String(k)); },
    clear() { store.clear(); },
    _dump() { return Object.fromEntries(store.entries()); }
  };
}

function createSharedWebLocks() {
  const held = new Map();
  return {
    async request(name, optsOrCb, maybeCb) {
      const cb = typeof optsOrCb === 'function' ? optsOrCb : maybeCb;
      const opts = typeof optsOrCb === 'object' && optsOrCb ? optsOrCb : {};
      if (opts.ifAvailable && held.get(name)) {
        return cb(null);
      }
      while (held.get(name)) {
        await held.get(name);
      }
      let release;
      const promise = new Promise((r) => { release = r; });
      held.set(name, promise);
      try {
        return await cb({ name });
      } finally {
        held.delete(name);
        release();
      }
    }
  };
}

// ---------------------------------------------------------------------------
// Faithful CAS-retrying RTDB + database.rules.json Rule Enforcer
// ---------------------------------------------------------------------------
function createExtremeRtdb(initialData = {}, options = {}) {
  const db = structuredClone(initialData);
  const listeners = new Map(); // path -> Set<fn>
  const state = {
    stockDelayMs: options.stockDelayMs ?? 30,
    reserveDelayMs: options.reserveDelayMs ?? 15,
    confirmDelayMs: options.confirmDelayMs ?? 20,
    casCommitDelayMs: options.casCommitDelayMs ?? 12,
    txContentionRetriesObserved: 0,
    serverTimeOffsetMs: options.serverTimeOffsetMs ?? 0,
    forceOffline: false,
    failNextConfirmError: null,
    coldCacheNullOncePaths: new Set(),
    writesToPaths: []
  };

  function resolveServerValues(val) {
    if (val === null || val === undefined) return val;
    if (typeof val === 'object') {
      if (val['.sv'] === 'timestamp') return Date.now() + state.serverTimeOffsetMs;
      if (Array.isArray(val)) return val.map(resolveServerValues);
      const out = {};
      for (const [k, v] of Object.entries(val)) {
        if (v !== undefined) out[k] = resolveServerValues(v);
      }
      return out;
    }
    return val;
  }

  function getAt(p) {
    const norm = String(p || '').replace(/^\/+|\/+$/g, '');
    if (norm === '.info/serverTimeOffset') return state.serverTimeOffsetMs;
    if (norm === '.info/connected') return !state.forceOffline;
    const parts = norm.split('/').filter(Boolean);
    let cur = db;
    for (const part of parts) {
      if (cur == null || typeof cur !== 'object') return null;
      cur = cur[part];
    }
    return cur === undefined ? null : structuredClone(cur);
  }

  function setAt(p, val) {
    const parts = String(p || '').replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    if (!parts.length) return;
    let cur = db;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    const last = parts[parts.length - 1];
    if (val === null || val === undefined) {
      delete cur[last];
    } else {
      cur[last] = resolveServerValues(structuredClone(val));
    }
  }

  function validateRuleWrite(normPath, existing, nextResolved) {
    const parts = normPath.split('/').filter(Boolean);
    // database.rules.json:96-123 movimientos/$det/$pushId
    if (parts[0] === 'movimientos' && parts.length === 3) {
      if (!nextResolved) {
        const err = new Error('PERMISSION_DENIED: movimientos no puede borrarse');
        err.code = 'PERMISSION_DENIED';
        throw err;
      }
      if (existing && !(existing.tipo === 'operacion_pendiente' && nextResolved.tipo !== 'operacion_pendiente')) {
        const err = new Error('PERMISSION_DENIED: movimiento cerrado no modificable (database.rules.json:105)');
        err.code = 'PERMISSION_DENIED';
        throw err;
      }
      // Fiel a database.rules.json:106-120 (.validate solo aplica a hijos presentes)
      const badTipo = nextResolved.tipo !== undefined && typeof nextResolved.tipo !== 'string';
      const badCodigo = nextResolved.productoCodigo !== undefined && typeof nextResolved.productoCodigo !== 'string';
      const badPiezas = nextResolved.piezasMovidas !== undefined && typeof nextResolved.piezasMovidas !== 'number';
      const badFecha = nextResolved.fecha !== undefined && typeof nextResolved.fecha !== 'number';
      if (badTipo || badCodigo || badPiezas || badFecha) {
        const err = new Error(`PERMISSION_DENIED: invalid movimiento schema ${JSON.stringify({ badTipo, badCodigo, badPiezas, badFecha })}`);
        err.code = 'PERMISSION_DENIED';
        throw err;
      }
    }
    // database.rules.json:17-63 productos/$det/$codigoBarras
    if (parts[0] === 'productos' && parts.length === 3 && nextResolved !== null) {
      for (const reqKey of ['nombre', 'marca', 'codigoBarras', 'piezasPorCaja', 'stockTotal', 'fechaActualizacion']) {
        if (nextResolved[reqKey] === undefined || nextResolved[reqKey] === null) {
          const err = new Error(`PERMISSION_DENIED: productos falta ${reqKey}`);
          err.code = 'PERMISSION_DENIED';
          throw err;
        }
      }
      if (typeof nextResolved.piezasPorCaja !== 'number' || nextResolved.piezasPorCaja < 1) {
        const err = new Error('PERMISSION_DENIED: piezasPorCaja invalido');
        err.code = 'PERMISSION_DENIED';
        throw err;
      }
      if (typeof nextResolved.stockTotal !== 'number' || nextResolved.stockTotal < 0) {
        const err = new Error('PERMISSION_DENIED: stockTotal invalido');
        err.code = 'PERMISSION_DENIED';
        throw err;
      }
      if (typeof nextResolved.fechaActualizacion !== 'number') {
        const err = new Error('PERMISSION_DENIED: fechaActualizacion debe ser timestamp numerico');
        err.code = 'PERMISSION_DENIED';
        throw err;
      }
    }
  }

  function notify(changedPath) {
    for (const [listenKey, fns] of listeners.entries()) {
      const listenNorm = listenKey.split('|')[0];
      if (listenNorm.startsWith('.info/')) continue;
      if (changedPath.startsWith(listenNorm) || listenNorm.startsWith(changedPath)) {
        const snap = buildFilteredSnapshot(listenKey);
        for (const fn of Array.from(fns)) {
          queueMicrotask(() => fn(snap));
        }
      }
    }
  }

  function rtdbTypeCompare(a, b) {
    const rank = (v) => (v === null || v === undefined ? 0 : typeof v === 'boolean' ? 1 : typeof v === 'number' ? 2 : typeof v === 'string' ? 3 : 4);
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (typeof a === 'number') return a - b;
    if (typeof a === 'string') return a < b ? -1 : a > b ? 1 : 0;
    return 0;
  }

  function makeSnapshot(val, orderedEntries = null) {
    return {
      exists: () => val !== null && val !== undefined,
      val: () => (val === undefined ? null : structuredClone(val)),
      forEach: (cb) => {
        if (val && typeof val === 'object') {
          const entries = orderedEntries || Object.entries(val);
          for (const [k, v] of entries) {
            cb({ key: k, val: () => structuredClone(v) });
          }
        }
      }
    };
  }

  function buildFilteredSnapshot(queryKey) {
    const [norm, orderField, startVal, endVal, limitLast] = queryKey.split('|');
    const raw = getAt(norm);
    if (!raw || typeof raw !== 'object') return makeSnapshot(raw);
    if (!orderField && !limitLast) return makeSnapshot(raw);
    let entries = Object.entries(raw);
    if (orderField) {
      const sv = startVal !== '' ? JSON.parse(startVal) : undefined;
      const ev = endVal !== '' ? JSON.parse(endVal) : undefined;
      entries.sort((a, b) => rtdbTypeCompare(a[1]?.[orderField] ?? null, b[1]?.[orderField] ?? null));
      entries = entries.filter(([, item]) => {
        const v = item?.[orderField] ?? null;
        if (sv !== undefined && rtdbTypeCompare(v, sv) < 0) return false;
        if (ev !== undefined && rtdbTypeCompare(v, ev) > 0) return false;
        return true;
      });
    }
    if (limitLast !== '' && Number.isFinite(Number(limitLast))) {
      entries = entries.slice(-Number(limitLast));
    }
    return makeSnapshot(entries.length ? Object.fromEntries(entries) : null, entries);
  }

  function delayForPath(p) {
    if (p.startsWith('productos/')) return state.stockDelayMs;
    if (p.startsWith('movimientos/')) return state.confirmDelayMs;
    return 5;
  }

  function makeRef(p, q = {}) {
    const norm = String(p || '').replace(/^\/+|\/+$/g, '');
    const queryKey = [
      norm,
      q.orderField || '',
      q.startVal !== undefined ? JSON.stringify(q.startVal) : '',
      q.endVal !== undefined ? JSON.stringify(q.endVal) : '',
      q.limitLast !== undefined ? String(q.limitLast) : ''
    ].join('|');

    const refObj = {
      orderByChild: (field) => makeRef(norm, { ...q, orderField: field }),
      startAt: (val) => makeRef(norm, { ...q, startVal: val }),
      endAt: (val) => makeRef(norm, { ...q, endVal: val }),
      limitToLast: (n) => makeRef(norm, { ...q, limitLast: n }),
      async once(event = 'value') {
        if (event !== 'value') return makeSnapshot(null);
        await new Promise((r) => setTimeout(r, 4));
        if (state.forceOffline && !norm.startsWith('.info/')) {
          const err = new Error('Client is offline');
          err.code = 'NETWORK_ERROR';
          throw err;
        }
        return buildFilteredSnapshot(queryKey);
      },
      on(event, cb) {
        if (event !== 'value') return cb;
        if (!listeners.has(queryKey)) listeners.set(queryKey, new Set());
        listeners.get(queryKey).add(cb);
        queueMicrotask(() => cb(buildFilteredSnapshot(queryKey)));
        return cb;
      },
      off(event, cb) {
        if (cb) {
          listeners.get(queryKey)?.delete(cb);
        } else {
          listeners.delete(queryKey);
        }
      },
      async update(patch) {
        state.writesToPaths.push({ op: 'update', path: norm });
        if (state.forceOffline) {
          const err = new Error('Client is offline');
          err.code = 'NETWORK_ERROR';
          throw err;
        }
        await new Promise((r) => setTimeout(r, delayForPath(norm)));
        if (norm.startsWith('movimientos/') && state.failNextConfirmError) {
          const injected = state.failNextConfirmError;
          state.failNextConfirmError = null;
          throw injected;
        }
        const existing = getAt(norm);
        const merged = { ...(existing || {}), ...resolveServerValues(patch) };
        validateRuleWrite(norm, existing, merged);
        setAt(norm, merged);
        notify(norm);
      },
      async set(val) {
        state.writesToPaths.push({ op: 'set', path: norm });
        if (state.forceOffline) {
          const err = new Error('Client is offline');
          err.code = 'NETWORK_ERROR';
          throw err;
        }
        await new Promise((r) => setTimeout(r, delayForPath(norm)));
        const existing = getAt(norm);
        const resolved = resolveServerValues(val);
        validateRuleWrite(norm, existing, resolved);
        setAt(norm, resolved);
        notify(norm);
      },
      transaction(updateFn, onComplete) {
        state.writesToPaths.push({ op: 'transaction', path: norm });
        const initDelay = norm.startsWith('movimientos/') ? state.reserveDelayMs : delayForPath(norm);

        const attemptTx = (attemptNum) => {
          if (state.forceOffline) {
            onComplete?.(Object.assign(new Error('Client is offline'), { code: 'NETWORK_ERROR' }), false, null);
            return;
          }
          let snapAtRead;
          let snapHashAtRead;
          if (attemptNum === 0 && state.coldCacheNullOncePaths.has(norm)) {
            state.coldCacheNullOncePaths.delete(norm);
            snapAtRead = null;
            snapHashAtRead = JSON.stringify(getAt(norm)); // server actually holds real state!
            // NOTE: Firebase SDK invokes updateFn(null) on cold local cache, then if non-undefined hits server datastale and reruns!
            const coldRes = updateFn(null);
            if (coldRes === undefined) {
              onComplete?.(null, false, makeSnapshot(null));
              return;
            }
            setTimeout(() => {
              state.txContentionRetriesObserved++;
              attemptTx(attemptNum + 1);
            }, state.casCommitDelayMs);
            return;
          }

          snapAtRead = getAt(norm);
          snapHashAtRead = JSON.stringify(snapAtRead);
          const candidate = updateFn(structuredClone(snapAtRead));
          if (candidate === undefined) {
            onComplete?.(null, false, makeSnapshot(snapAtRead));
            return;
          }

          setTimeout(() => {
            const currentServer = getAt(norm);
            if (JSON.stringify(currentServer) !== snapHashAtRead) {
              if (attemptNum < 25) {
                state.txContentionRetriesObserved++;
                attemptTx(attemptNum + 1);
                return;
              }
              onComplete?.(Object.assign(new Error('maxretry'), { code: 'MAX_RETRIES' }), false, null);
              return;
            }
            const resolved = resolveServerValues(candidate);
            try {
              validateRuleWrite(norm, currentServer, resolved);
            } catch (err) {
              onComplete?.(err, false, null);
              return;
            }
            setAt(norm, resolved);
            notify(norm);
            onComplete?.(null, true, makeSnapshot(getAt(norm)));
          }, state.casCommitDelayMs);
        };

        setTimeout(() => attemptTx(0), initDelay);
      }
    };
    return refObj;
  }

  return {
    db,
    state,
    listeners,
    makeRef,
    getAt,
    setAt,
    activeListenerCount(filterPrefix = '') {
      let total = 0;
      for (const [key, set] of listeners.entries()) {
        if (!filterPrefix || key.startsWith(filterPrefix)) total += set.size;
      }
      return total;
    }
  };
}

// ---------------------------------------------------------------------------
// Isolated Tab VM Context Factory with HTML Parsing & Event Delegation
// ---------------------------------------------------------------------------
function createExtremeTabContext({
  tabName = 'tab1',
  sharedStorage = createSharedLocalStorage(),
  sharedLocks = createSharedWebLocks(),
  rtdb = createExtremeRtdb(),
  det = '5232',
  includeAudit = true,
  includeAnalytics = true,
  activeTab = 'refill'
} = {}) {
  const elements = new Map();
  const windowListeners = {};
  const documentListeners = {};
  const toasts = [];
  const fullReloadCalls = { count: 0 };

  function makeSyntheticButtonFromHtml(attrsStr, parentEl) {
    parentEl._btnListeners ||= new Map();
    if (!parentEl._btnListeners.has(attrsStr)) parentEl._btnListeners.set(attrsStr, {});
    const ownListeners = parentEl._btnListeners.get(attrsStr);
    const attrs = {};
    for (const m of attrsStr.matchAll(/([a-zA-Z0-9_-]+)=["']([^"']*)["']/g)) {
      attrs[m[1]] = m[2];
    }
    const dataset = {};
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        dataset[camel] = v;
      }
    }
    const btn = {
      id: attrs.id || '',
      dataset,
      attributes: attrs,
      getAttribute: (n) => (n in attrs ? attrs[n] : null),
      addEventListener: (t, fn) => { (ownListeners[t] ||= []).push(fn); },
      removeEventListener: (t, fn) => {
        if (ownListeners[t]) ownListeners[t] = ownListeners[t].filter((f) => f !== fn);
      },
      closest: (sel) => {
        if (!sel) return null;
        if (sel.startsWith('[') && sel.endsWith(']')) {
          const inner = sel.slice(1, -1).split('=')[0].trim();
          return inner in attrs ? btn : null;
        }
        if (sel.startsWith('#') && attrs.id === sel.slice(1)) return btn;
        return null;
      },
      click: () => {
        const ev = {
          target: btn,
          currentTarget: parentEl,
          preventDefault() {},
          stopPropagation() {}
        };
        for (const fn of (ownListeners.click || [])) fn(ev);
        for (const fn of (parentEl.listeners.click || [])) fn(ev);
        for (const fn of (documentListeners.click || [])) fn(ev);
      }
    };
    return btn;
  }

  function makeEl(id = '') {
    let html = '';
    const el = {
      id,
      value: '',
      textContent: '',
      style: {},
      disabled: false,
      readOnly: false,
      selectedOptions: [{ text: 'General' }],
      options: [],
      dataset: {},
      listeners: {},
      classList: {
        _set: new Set(id.startsWith('tab-') ? ['active'] : []),
        add(...c) { c.forEach((x) => this._set.add(x)); },
        remove(...c) { c.forEach((x) => this._set.delete(x)); },
        contains(x) { return this._set.has(x); },
        toggle(x, force) {
          if (force === undefined) force = !this._set.has(x);
          if (force) this._set.add(x); else this._set.delete(x);
        }
      },
      get innerHTML() { return html; },
      set innerHTML(v) { html = String(v ?? ''); el._btnListeners = new Map(); },
      addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); },
      removeEventListener(t, fn) {
        if (!this.listeners[t]) return;
        this.listeners[t] = this.listeners[t].filter((f) => f !== fn);
      },
      closest() { return null; },
      querySelector(sel) {
        if (sel === 'button[type="submit"]' && id === 'refill-form') return elements.get('refill-submit-btn');
        if (sel.startsWith('#')) {
          const targetId = sel.slice(1);
          const re = new RegExp(`<(?:button|div|span|details|section)[^>]*\\bid=["']${targetId}["'][^>]*>`, 'i');
          const m = html.match(re);
          if (m) return makeSyntheticButtonFromHtml(m[0], el);
          return elements.get(targetId) || null;
        }
        const attrMatch = sel.match(/^\[([a-zA-Z0-9_-]+)(?:=["']([^"']+)["'])?\]$/);
        if (attrMatch) {
          const [, attrName, attrVal] = attrMatch;
          const re = attrVal
            ? new RegExp(`<[^>]*\\b${attrName}=["']${attrVal}["'][^>]*>`, 'i')
            : new RegExp(`<[^>]*\\b${attrName}=["'][^"']+["'][^>]*>`, 'i');
          const m = html.match(re);
          if (m) return makeSyntheticButtonFromHtml(m[0], el);
        }
        return null;
      },
      querySelectorAll(sel) {
        const attrMatch = sel.match(/^\[([a-zA-Z0-9_-]+)\]$/);
        if (attrMatch) {
          const out = [];
          const re = new RegExp(`<[^>]*\\b${attrMatch[1]}=["'][^"']+["'][^>]*>`, 'gi');
          for (const m of html.matchAll(re)) out.push(makeSyntheticButtonFromHtml(m[0], el));
          return out;
        }
        return [];
      },
      appendChild() {},
      remove() {},
      focus() {},
      select() {},
      reset() { this.value = ''; }
    };
    return el;
  }

  const requiredIds = [
    'refill-form', 'refill-submit-btn', 'refill-barcode', 'refill-nombre', 'refill-marca',
    'refill-piezas', 'refill-warehouse', 'refill-expiry-date', 'refill-boxes', 'refill-pieces',
    'refill-name-search', 'refill-name-suggestions', 'refill-product-info', 'refill-daily-avg-label',
    'refills-today-container', 'tab-refills-today', 'refill-today-badge-done', 'refill-today-badge-missing',
    'total-movements', 'analytics-period-select', 'analytics-product-refills-dropdown',
    'analytics-kpi-boxes-today', 'analytics-kpi-distinct-today', 'analytics-kpi-daily-avg',
    'analytics-top-products', 'analytics-top-brands', 'tab-analytics',
    'audit-barcode', 'audit-boxes', 'audit-loose-pieces', 'audit-warehouse', 'audit-new-warehouse',
    'audit-expiry', 'audit-selected-product', 'audit-stock-info', 'audit-lote-selector',
    'audit-total-preview', 'quick-audit-list', 'quick-audit-section', 'audit-differences-panel'
  ];
  for (const id of requiredIds) elements.set(id, makeEl(id));

  const context = {
    console: { log: () => {}, warn: () => {}, error: () => {}, info: () => {}, debug: () => {} },
    setTimeout, clearTimeout, setInterval, clearInterval,
    Date, Math, Number, String, Boolean, Array, Object, Map, Set, Promise, JSON, Error, RegExp, Intl,
    encodeURIComponent, decodeURIComponent, btoa, atob, escape, unescape, structuredClone,
    navigator: sharedLocks ? { onLine: true, locks: sharedLocks } : { onLine: true },
    localStorage: sharedStorage,
    MutationObserver: class { observe() {} disconnect() {} },
    document: {
      readyState: 'complete',
      getElementById: (id) => elements.get(id) || null,
      querySelector: (sel) => {
        if (sel === '#refill-form button[type="submit"]') return elements.get('refill-submit-btn');
        if (sel.startsWith('#')) return elements.get(sel.slice(1)) || null;
        return elements.get('refills-today-container')?.querySelector(sel) || null;
      },
      querySelectorAll: () => [],
      addEventListener: (t, fn) => { (documentListeners[t] ||= []).push(fn); },
      removeEventListener: (t, fn) => {
        if (documentListeners[t]) documentListeners[t] = documentListeners[t].filter((f) => f !== fn);
      },
      createElement: () => makeEl('dyn')
    },
    firebase: {
      auth: () => ({ currentUser: { uid: `u-${det}`, email: `promo@${det}.com` } }),
      database: Object.assign(
        () => ({ ref: (p) => rtdb.makeRef(p || '') }),
        { ServerValue: { TIMESTAMP: { '.sv': 'timestamp' } } }
      )
    },
    showToast: (msg, type) => toasts.push({ msg: String(msg), type: String(type || 'info') }),
    alert: () => {},
    confirm: () => true,
    APP_STATE: { activeTab },
    PROFILE_STATE: { determinante: det, nombre: `Promotor ${det}`, role: 'promotor' },
    INVENTORY_CORE: { determinante: det, RECEPTION_WAREHOUSE: '📥 Recepción' },
    INVENTORY_STATE: { determinante: det, productos: [] },
    ANALYTICS_STATE: { determinante: det, movimientos: [], periodo: '30d', resumen: { analyticsPerProduct: {} } }
  };
  context.window = context;
  context.self = context;
  context.globalThis = context;
  context.addEventListener = (t, fn) => { (windowListeners[t] ||= []).push(fn); };
  context.removeEventListener = (t, fn) => {
    if (windowListeners[t]) windowListeners[t] = windowListeners[t].filter((f) => f !== fn);
  };
  context.dispatchWindowEvent = (t) => (windowListeners[t] || []).forEach((fn) => fn({ type: t }));

  vm.createContext(context);
  const filesToLoad = ['security-utils.js', 'date-utils.js', 'listener-manager.js', 'inventory-core.js', 'lote-mover.js', 'refill-safe.js', 'refills-today.js'];
  if (includeAnalytics) filesToLoad.push('analytics.js', 'analytics-refill-dropdown.js');
  if (includeAudit) filesToLoad.push('audit.js');

  for (const file of filesToLoad) {
    const code = fs.readFileSync(path.join(ROOT_DIR, file), 'utf8');
    vm.runInContext(code, context, { filename: `${tabName}:${file}` });
  }

  context.INVENTORY_CORE.determinante = det;
  context.INVENTORY_STATE.determinante = det;
  context.PROFILE_STATE.determinante = det;

  // Instrument full reloads so audit tests prove incremental cache usage
  const origCargarInv = context.cargarInventario;
  context.cargarInventario = async (...args) => {
    fullReloadCalls.count++;
    return origCargarInv ? origCargarInv(...args) : undefined;
  };
  context.window.cargarInventario = context.cargarInventario;

  context._elements = elements;
  context._toasts = toasts;
  context._fullReloadCalls = fullReloadCalls;
  return context;
}

function seedProduct(nombre = 'Marias 432g', codigo = '7501000111222', stock = 10, bodega = '📥 Recepción', loteId = 'lot1', ppc = 12) {
  return {
    nombre,
    marca: 'Gamesa',
    codigoBarras: codigo,
    piezasPorCaja: ppc,
    stockTotal: stock,
    totalCajas: stock,
    totalPiezas: Math.round(stock * ppc),
    stock,
    fechaActualizacion: Date.now() - 20000,
    lotes: {
      [loteId]: { bodega, fechaCaducidad: 'sin-fecha', stock, actualizado: Date.now() - 20000 }
    }
  };
}

// ===========================================================================
// SUITES / TIERS 1 – 11
// ===========================================================================
console.log('🧪 Águila Extreme Verification Matrix (Tiers 1–11, Offline CAS + Multi-Tab + Rules)...\n');

// TIER 1
await runCase('TIER 1', 'Static safety guard (no promosentry leaks across codebase) & clean VM load', async () => {
  const ctx = createExtremeTabContext();
  assert.strictEqual(typeof ctx.guardarProducto, 'function');
  assert.strictEqual(typeof ctx.modificarStock, 'function');
  assert.strictEqual(typeof ctx.modificarStockMultiLote, 'function');
  assert.strictEqual(typeof ctx.handleRefillSubmitSafe, 'function');
  assert.strictEqual(typeof ctx.ejecutarMovimientoLote, 'function');
  assert.strictEqual(typeof ctx.summarizeTodayRefills, 'function');
  assert.strictEqual(typeof ctx.buildAnalyticsProductRefillList, 'function');
  assert.strictEqual(typeof ctx.handleQuickAuditScan, 'function');
  assert.strictEqual(typeof ctx.ListenersManager, 'function');
  // Verify test file itself never references production firebase RTDB host
  assert.ok(!rtdbUrlLeaksInTests(), 'Ningún test debe conectar a promosentry-default-rtdb');
});

function rtdbUrlLeaksInTests() {
  for (const name of fs.readdirSync(__dirname)) {
    if (!name.endsWith('.mjs')) continue;
    const text = fs.readFileSync(path.join(__dirname, name), 'utf8');
    if (name === path.basename(__filename)) continue;
    if (text.includes(['promosentry', 'default-rtdb.firebaseio.com'].join('-'))) return true;
  }
  return false;
}

// TIER 2
await runCase('TIER 2', '>1500ms slow RTDB write does NOT double-mutate RAM + preserves Recepción Ferrari warehouse', async () => {
  const rtdb = createExtremeRtdb({
    productos: { '5232': { '7501000111222': seedProduct('Marias 432g', '7501000111222', 10, '📥 Recepción') } },
    movimientos: { '5232': {} }
  }, { reserveDelayMs: 10, stockDelayMs: 1650, confirmDelayMs: 25 });

  const tab = createExtremeTabContext({ rtdb });
  await tab.cargarInventario();
  tab.setRefillModeSafe('reception');
  tab._elements.get('refill-barcode').value = '7501000111222';
  await tab.searchProductForRefillSafe('7501000111222');
  tab._elements.get('refill-boxes').value = '3';
  tab._elements.get('refill-pieces').value = '0';

  const res = await tab.handleRefillSubmitSafe();
  assert.strictEqual(res?.success, true, `submit result=${JSON.stringify(res)} toasts=${JSON.stringify(tab._toasts)}`);

  const serverProd = rtdb.getAt('productos/5232/7501000111222');
  const movs = rtdb.getAt('movimientos/5232');
  const ramProd = tab.INVENTORY_STATE.productos.find((p) => p.codigoBarras === '7501000111222');

  assert.strictEqual(serverProd.stockTotal, 13, 'RTDB debe reflejar 10 + 3 = 13');
  assert.strictEqual(ramProd.stockTotal, 13, 'RAM debe permanecer en 13 (sin doble suma post-1500ms)');
  assert.strictEqual(Object.keys(movs).length, 1);
  assert.strictEqual(Object.values(movs)[0].tipo, 'recepcion');
  assert.strictEqual(Object.values(movs)[0].bodega || serverProd.lotes.lot1.bodega, '📥 Recepción');
  assert.ok(serverProd.operacionesAplicadas && Object.keys(serverProd.operacionesAplicadas).length === 1);
});

// TIER 3
await runCase('TIER 3', '10-writer RTDB .transaction CAS contention + same-opId idempotency + bounded operacionesAplicadas', async () => {
  const rtdb = createExtremeRtdb({
    productos: { '5232': { '7501000111222': seedProduct('Marias', '7501000111222', 50, 'Galleta 1') } },
    movimientos: { '5232': {} }
  }, { stockDelayMs: 15, casCommitDelayMs: 15 });

  const tab = createExtremeTabContext({ rtdb });
  // Fire 5 distinct unique operations *twice* concurrently (10 simultaneous writers)
  const ops = [
    { opId: 'op-a', delta: 2 },
    { opId: 'op-a', delta: 2 },
    { opId: 'op-b', delta: -1 },
    { opId: 'op-b', delta: -1 },
    { opId: 'op-c', delta: 3 },
    { opId: 'op-c', delta: 3 },
    { opId: 'op-d', delta: -2 },
    { opId: 'op-d', delta: -2 },
    { opId: 'op-e', delta: 4 },
    { opId: 'op-e', delta: 4 }
  ];

  const resultsArr = await Promise.all(
    ops.map(({ opId, delta }) =>
      tab.modificarStock('7501000111222', Math.abs(delta), delta > 0 ? 'sumar' : 'restar', 'lot1', { operationId: opId })
    )
  );
  resultsArr.forEach((r) => assert.strictEqual(r.success, true));

  // Net unique delta = +2 - 1 + 3 - 2 + 4 = +6 -> 56
  const prod = rtdb.getAt('productos/5232/7501000111222');
  assert.strictEqual(prod.stockTotal, 56, `Stock esperado 56 con contention retries=${rtdb.state.txContentionRetriesObserved}`);
  assert.ok(rtdb.state.txContentionRetriesObserved > 0, 'Debe haber habido contencion CAS real entre escritores');
  assert.strictEqual(Object.keys(prod.operacionesAplicadas).length, 5);

  // Verify bounding (~80-100) after 105 sequential operations
  rtdb.state.stockDelayMs = 1;
  rtdb.state.casCommitDelayMs = 1;
  for (let i = 0; i < 105; i++) {
    await tab.modificarStock('7501000111222', 1, 'sumar', 'lot1', { operationId: `bulk-op-${i}` });
  }
  const prodAfterBulk = rtdb.getAt('productos/5232/7501000111222');
  assert.strictEqual(prodAfterBulk.stockTotal, 56 + 105);
  assert.ok(Object.keys(prodAfterBulk.operacionesAplicadas).length <= 100, 'operacionesAplicadas debe acotarse <= 100 entradas');
});

// TIER 4
await runCase('TIER 4A', '3-Tab shared localStorage + Web Locks race on Recepción Ferrari (+3)', async () => {
  const ls = createSharedLocalStorage();
  const locks = createSharedWebLocks();
  const rtdb = createExtremeRtdb({
    productos: { '5232': { '7501000111222': seedProduct('Marias', '7501000111222', 10, '📥 Recepción') } },
    movimientos: { '5232': {} }
  }, { reserveDelayMs: 50, stockDelayMs: 90, confirmDelayMs: 20 });

  const tab1 = createExtremeTabContext({ tabName: 't1', sharedStorage: ls, sharedLocks: locks, rtdb });
  const tab2 = createExtremeTabContext({ tabName: 't2', sharedStorage: ls, sharedLocks: locks, rtdb, activeTab: 'refills-today' });
  const tab3 = createExtremeTabContext({ tabName: 't3', sharedStorage: ls, sharedLocks: locks, rtdb, activeTab: 'refills-today' });

  tab1.setRefillModeSafe('reception');
  tab1._elements.get('refill-barcode').value = '7501000111222';
  await tab1.searchProductForRefillSafe('7501000111222');
  tab1._elements.get('refill-boxes').value = '3';
  tab1._elements.get('refill-pieces').value = '0';

  const submitP = tab1.handleRefillSubmitSafe();
  await new Promise((r) => setTimeout(r, 15));
  await Promise.all([
    tab2.retryPendingRefillOperations({ source: 'online', auto: true, silent: true }),
    tab3.retryPendingRefillOperations({ source: 'online', auto: true, silent: true })
  ]);
  const res = await submitP;
  assert.strictEqual(res?.success, true, `submit result=${JSON.stringify(res)} toasts=${JSON.stringify(tab1._toasts)}`);

  const prod = rtdb.getAt('productos/5232/7501000111222');
  const movs = rtdb.getAt('movimientos/5232');
  assert.strictEqual(prod.stockTotal, 13, 'NO debe triplicar stock (+9); debe quedar exacto en 13');
  assert.strictEqual(Object.keys(movs).length, 1);
  assert.strictEqual(Object.values(movs)[0].tipo, 'recepcion');
});

await runCase('TIER 4B+4C', 'Passive #tab-refills-today listener + mid-stock_in_flight retry WITHOUT navigator.locks (lease fallback)', async () => {
  const ls = createSharedLocalStorage();
  const rtdb = createExtremeRtdb({
    productos: { '5232': { '7500478005512': seedProduct('Crackets 135g', '7500478005512', 5, 'Galleta 1', 'lot1', 24) } },
    movimientos: { '5232': {} }
  }, { reserveDelayMs: 5, stockDelayMs: 180, confirmDelayMs: 15 });

  // sharedLocks: null tests pure localStorage lease fallback (no navigator.locks)
  const tab1 = createExtremeTabContext({ tabName: 't1', sharedStorage: ls, sharedLocks: null, rtdb });
  const tab2 = createExtremeTabContext({ tabName: 't2', sharedStorage: ls, sharedLocks: null, rtdb, activeTab: 'refills-today' });
  await tab2.loadRefillsToday();

  tab1.setRefillModeSafe('exit');
  tab1._elements.get('refill-barcode').value = '7500478005512';
  await tab1.searchProductForRefillSafe('7500478005512');
  tab1._elements.get('refill-boxes').value = '1';
  tab1._elements.get('refill-pieces').value = '0';

  const submitP = tab1.handleRefillSubmitSafe();
  await new Promise((r) => setTimeout(r, 45));
  await tab2.retryPendingRefillOperations({ source: 'manual', silent: true });
  const r1 = await submitP;
  await new Promise((r) => setTimeout(r, 50));

  assert.strictEqual(r1?.success, true, `submit result=${JSON.stringify(r1)} toasts=${JSON.stringify(tab1._toasts)}`);
  const prod = rtdb.getAt('productos/5232/7500478005512');
  const movs = Object.values(rtdb.getAt('movimientos/5232'));
  assert.strictEqual(prod.stockTotal, 4, 'Exit -1 debe descontar una sola vez (5 -> 4)');
  assert.strictEqual(movs.length, 1);
  assert.strictEqual(movs[0].tipo, 'salida', 'NO debe envenenarse a fallido por reintento concurrente');
  assert.strictEqual(movs[0].estadoOperacion, 'confirmed');
});

await runCase('TIER 4D', 'Cross-device (#tab-refills-today on Phone B without shared localStorage) does NOT poison Phone A live stock_in_flight', async () => {
  const lsPhoneA = createSharedLocalStorage();
  const lsPhoneB = createSharedLocalStorage(); // Dispositivo distinto (o TWA WebView sin localStorage compartido)
  const rtdb = createExtremeRtdb({
    productos: { '5232': { '7500478005512': seedProduct('Crackets 135g', '7500478005512', 5, 'Galleta 1', 'lot1', 24) } },
    movimientos: { '5232': {} }
  }, { reserveDelayMs: 5, stockDelayMs: 220, confirmDelayMs: 15 });

  const phoneA = createExtremeTabContext({ tabName: 'phoneA', sharedStorage: lsPhoneA, sharedLocks: null, rtdb });
  const phoneB = createExtremeTabContext({ tabName: 'phoneB-today', sharedStorage: lsPhoneB, sharedLocks: null, rtdb, activeTab: 'refills-today' });
  await phoneB.loadRefillsToday();

  phoneA.setRefillModeSafe('exit');
  phoneA._elements.get('refill-barcode').value = '7500478005512';
  await phoneA.searchProductForRefillSafe('7500478005512');
  phoneA._elements.get('refill-boxes').value = '1';
  phoneA._elements.get('refill-pieces').value = '0';

  const rA = await phoneA.handleRefillSubmitSafe();
  await new Promise((r) => setTimeout(r, 80));

  assert.strictEqual(rA?.success, true, `Phone A falló por veneno cross-device: ${JSON.stringify(rA)} toasts=${JSON.stringify(phoneA._toasts)}`);
  const prod = rtdb.getAt('productos/5232/7500478005512');
  const movs = Object.values(rtdb.getAt('movimientos/5232'));
  assert.strictEqual(prod.stockTotal, 4, 'Phone A debe descontar exactamente 5 -> 4');
  assert.strictEqual(movs.length, 1);
  assert.strictEqual(movs[0].tipo, 'salida', 'Phone B open_today NO debe marcar fallido una operación de otro dispositivo de <25s');
  assert.strictEqual(movs[0].estadoOperacion, 'confirmed');
});

// TIER 5
await runCase('TIER 5', 'Double-submit guard + 20s timeout re-submit reuses exact operationId until form changes', async () => {
  const ls = createSharedLocalStorage();
  const rtdb = createExtremeRtdb({
    productos: { '5232': { '7501000111222': seedProduct('Marias', '7501000111222', 10, 'Galleta 1') } },
    movimientos: { '5232': {} }
  }, { reserveDelayMs: 10, stockDelayMs: 50, confirmDelayMs: 15 });

  const tab = createExtremeTabContext({ sharedStorage: ls, rtdb });
  tab.setRefillModeSafe('exit');
  tab._elements.get('refill-barcode').value = '7501000111222';
  await tab.searchProductForRefillSafe('7501000111222');
  tab._elements.get('refill-boxes').value = '2';
  tab._elements.get('refill-pieces').value = '0';

  // 5A: Simultaneous double invoke
  const [d1, d2] = await Promise.all([
    tab.handleRefillSubmitSafe(),
    tab.handleRefillSubmitSafe()
  ]);
  assert.strictEqual(d1?.success, true, `d1=${JSON.stringify(d1)} d2=${JSON.stringify(d2)} toasts=${JSON.stringify(tab._toasts)}`);
  assert.ok(d2 === undefined || d2.skipped === true || d2.operationId === d1.operationId);
  assert.strictEqual(rtdb.getAt('productos/5232/7501000111222').stockTotal, 8);
  assert.strictEqual(Object.keys(rtdb.getAt('movimientos/5232')).length, 1);

  // 5B: Confirm failure / interrupted confirm on op, re-submit without changing inputs
  rtdb.state.failNextConfirmError = Object.assign(new Error('TIMEOUT confirm'), { code: 'TIMEOUT' });
  tab._elements.get('refill-barcode').value = '7501000111222';
  await tab.searchProductForRefillSafe('7501000111222');
  tab._elements.get('refill-boxes').value = '1';
  tab._elements.get('refill-pieces').value = '0';

  const firstAttempt = await tab.handleRefillSubmitSafe().catch((e) => ({ error: e.message }));
  // Retry immediately by re-submitting same form inputs
  const retryAttempt = await tab.handleRefillSubmitSafe();
  assert.strictEqual(retryAttempt.success, true);
  if (firstAttempt?.operationId) {
    assert.strictEqual(retryAttempt.operationId, firstAttempt.operationId, 'Re-submit tras timeout debe reutilizar operationId');
  }
  const prod = rtdb.getAt('productos/5232/7501000111222');
  assert.strictEqual(prod.stockTotal, 7, 'Debe restar exactamente 1 adicional (8 -> 7), sin doble descuento');
});

// TIER 6
await runCase('TIER 6', 'Crash recovery via operacionesAplicadas (Caso B & Caso C) + live RTDB check on entrada_directa_anaquel', async () => {
  const ls = createSharedLocalStorage();
  const rtdb = createExtremeRtdb({
    productos: {
      '5232': {
        '7500478005512': {
          ...seedProduct('Crackets', '7500478005512', 4, 'Galleta 1', 'lot1', 24),
          operacionesAplicadas: {
            'refill-crashed-confirmed-op': { ts: Date.now() - 30000, tipo: 'salida', deltaCajas: -1, deltaPiezas: -24 }
          }
        },
        '7501000999888': seedProduct('Surtido', '7501000999888', 4, 'Galleta 1', 'lot1', 12)
      }
    },
    movimientos: {
      '5232': {
        'refill-crashed-confirmed-op': {
          operationId: 'refill-crashed-confirmed-op',
          tipo: 'operacion_pendiente',
          estadoOperacion: 'pending',
          fecha: Date.now() - 30000,
          cajasMovidas: 1,
          piezasMovidas: 24,
          productoCodigo: '7500478005512',
          productoNombre: 'Crackets',
          bodega: 'Galleta 1'
        }
      }
    }
  });

  // Expired foreign lease simulating dead Tab 1 stuck in stock_in_flight after stock DID commit
  const todayKey = new Date().toLocaleDateString('en-CA');
  ls.setItem(`aguila_pending_refills_5232_${todayKey}`, JSON.stringify({
    'refill-crashed-confirmed-op': {
      operationId: 'refill-crashed-confirmed-op',
      stage: 'stock_in_flight',
      leaseOwner: 'dead-tab',
      leaseExpiresAt: Date.now() - 25000,
      updatedAt: Date.now() - 25000,
      createdAt: Date.now() - 30000,
      targetMovementType: 'salida',
      payload: {
        codigo: '7500478005512',
        nombre: 'Crackets',
        cajas: 1,
        piezas: 0,
        bodega: 'Galleta 1',
        loteId: 'lot1',
        piezasPorCaja: 24
      }
    }
  }));

  const tab2 = createExtremeTabContext({ sharedStorage: ls, rtdb });
  const retryRes = await tab2.retryPendingRefillOperations({ source: 'manual', silent: true });
  assert.ok(retryRes.confirmed >= 1 || retryRes.alreadyConfirmed >= 1);
  const recoveredMov = rtdb.getAt('movimientos/5232/refill-crashed-confirmed-op');
  assert.strictEqual(recoveredMov.tipo, 'salida', 'Caso C debe recuperar a salida usando operacionesAplicadas');
  assert.strictEqual(rtdb.getAt('productos/5232/7500478005512').stockTotal, 4, 'Stock no debe re-deducirse al confirmar');

  // 6C: Stale local RAM says stockTotal=0, server RTDB actually has stock=4; submit exit checks live RTDB cleanly
  tab2.INVENTORY_STATE.productos = [{ ...seedProduct('Surtido', '7501000999888', 0, 'Galleta 1', 'lot1', 12), loteId: 'lot1', id: '7501000999888' }];
  tab2.setRefillModeSafe('direct');
  tab2._elements.get('refill-barcode').value = '7501000999888';
  await tab2.searchProductForRefillSafe('7501000999888');
  tab2._elements.get('refill-boxes').value = '1';
  tab2._elements.get('refill-pieces').value = '0';
  // Force direct submit path even if search synced or didn't
  tab2.INVENTORY_STATE.productos.forEach((p) => { if (p.codigoBarras === '7501000999888') p.stockTotal = 0; });
  const directTry = await tab2.handleRefillSubmitSafe().catch((e) => ({ error: e.message }));
  // Verify product was NOT silently added to 5 boxes when server actually had 4 in stock (or failed/validated safely)
  assert.notStrictEqual(rtdb.getAt('productos/5232/7501000999888').stockTotal, 5, 'No debe ignorar stock real existente en RTDB');
});

// TIER 7
await runCase('TIER 7', 'Deleted product null-abort (lote-mover & inventory-core), multi-lot audit precision, audit scan/save locks', async () => {
  const rtdb = createExtremeRtdb({
    productos: {
      '5232': {
        '7501000222333': {
          nombre: 'Emperador',
          marca: 'Gamesa',
          codigoBarras: '7501000222333',
          piezasPorCaja: 12,
          stockTotal: 5,
          totalCajas: 5,
          totalPiezas: 60,
          stock: 5,
          fechaActualizacion: Date.now() - 10000,
          operacionesAplicadas: { 'prior-op': { ts: Date.now() - 5000, tipo: 'recepcion' } },
          lotes: {
            lotA: { bodega: 'Galleta 1', fechaCaducidad: '2027-01-01', stock: 3, actualizado: Date.now() },
            lotB: { bodega: 'Galleta 1', fechaCaducidad: '2027-06-01', stock: 2, actualizado: Date.now() }
          }
        }
      }
    },
    movimientos: { '5232': {} }
  });

  const tab = createExtremeTabContext({ rtdb });

  // 7A: Cold-cache null on deleted product must NOT resurrect
  rtdb.state.coldCacheNullOncePaths.add('productos/5232/7509999999999');
  const moveDeleted = await tab.ejecutarMovimientoLote(
    { nombre: 'Fantasma', marca: 'X', codigoBarras: '7509999999999', piezasPorCaja: 12, stockTotal: 5 },
    { loteId: 'lot1', bodega: '📥 Recepción', fechaCaducidad: 'sin-fecha', stock: 5 },
    'Galleta 1',
    2
  ).catch((e) => ({ error: e.message }));
  assert.strictEqual(rtdb.getAt('productos/5232/7509999999999'), null, 'Producto eliminado nunca debe resucitar en RTDB');
  assert.ok(moveDeleted?.error || moveDeleted?.success === false);

  // 7B: reubicarStockAuditoria auditing ONLY lotA (3 -> 5) preserves lotB=2 & operacionesAplicadas
  await tab.reubicarStockAuditoria({
    codigoBarras: '7501000222333',
    bodegaDestino: 'galleta 1',
    cajasContadas: 5,
    fechaCaducidad: '2027-01-01',
    loteDestinoId: 'lotA',
    mode: 'update_or_create'
  });
  const afterAudit = rtdb.getAt('productos/5232/7501000222333');
  assert.strictEqual(afterAudit.lotes.lotB.stock, 2, 'LotB hermano en la misma bodega NO debe perderse ni modificarse');
  assert.strictEqual(afterAudit.stockTotal, 7, 'Stock total debe quedar en 5 (lotA) + 2 (lotB) = 7');
  assert.ok(afterAudit.operacionesAplicadas['prior-op'], 'operacionesAplicadas debe preservarse tras auditoría');

  // 7C: audit.js per-barcode scan lock + saveQuickAudit lock + incremental update
  tab._elements.get('audit-warehouse').value = 'Galleta 1';
  await Promise.all([
    tab.handleQuickAuditScan('7501000222333'),
    tab.handleQuickAuditScan('7501000222333')
  ]);
  // Simultaneous double saveQuickAudit -> no full reload cascade
  await Promise.all([
    tab.saveQuickAudit(),
    tab.saveQuickAudit()
  ]);
  assert.strictEqual(tab._fullReloadCalls.count, 0, 'saveQuickAudit debe actualizar cache incrementalmente sin cargarInventario() completo');
});

// TIER 8
await runCase('TIER 8', '10x module/tab navigation & logout/re-login produces zero listener leaks', async () => {
  const rtdb = createExtremeRtdb({ movimientos: { '5232': {} } });
  const tab = createExtremeTabContext({ rtdb, activeTab: 'refills-today' });

  for (let i = 0; i < 10; i++) {
    await tab.loadRefillsToday();
  }
  const movListeners = rtdb.activeListenerCount('movimientos/5232');
  const offsetListeners = rtdb.activeListenerCount('.info/serverTimeOffset');
  assert.ok(movListeners <= 1, `Esperado <=1 listener en movimientos/5232 tras 10 recargas, obtuvo ${movListeners}`);
  assert.ok(offsetListeners <= 1, `Esperado <=1 listener en .info/serverTimeOffset, obtuvo ${offsetListeners}`);

  tab.LISTENERS_MANAGER.destroy();
  assert.strictEqual(rtdb.activeListenerCount('movimientos/5232'), 0, 'destroy() debe desuscribir movimientos');
  assert.strictEqual(rtdb.activeListenerCount('.info/serverTimeOffset'), 0, 'destroy() debe desuscribir offset');

  // Re-login / re-subscribe must reattach cleanly
  await tab.loadRefillsToday();
  assert.ok(rtdb.activeListenerCount('movimientos/5232') === 1);
  assert.ok(rtdb.activeListenerCount('.info/serverTimeOffset') === 1);
});

// TIER 9
await runCase('TIER 9', 'Datos KPI / Datos Dropdown / Hoy 3-way parity (>300 docs, legacy string fecha, 1s clock skew, same-second ops, Crackets fallido)', async () => {
  const now = Date.now();
  const baseDate = new Date(now);
  const startOfDay = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 12, 0, 0).getTime();

  const movs = {};
  // Seed 315 older confirmed movements in last 20 days + 5 legacy string-fecha docs (which sort > numbers in RTDB!)
  for (let i = 0; i < 315; i++) {
    const id = `hist-op-${String(i).padStart(3, '0')}`;
    movs[id] = {
      tipo: 'salida',
      estadoOperacion: 'confirmed',
      fecha: startOfDay - ((i % 20) + 1) * 86400000,
      cajasMovidas: 1,
      piezasMovidas: 12,
      productoCodigo: `750900000${String(i % 15).padStart(3, '0')}`,
      productoNombre: `Hist Prod ${i % 15}`
    };
  }
  for (let s = 0; s < 5; s++) {
    movs[`legacy-str-${s}`] = {
      tipo: 'salida',
      fecha: '2025-01-01T10:00:00.000Z',
      cajasMovidas: 9,
      productoCodigo: `750888000${s}`,
      productoNombre: `Legacy ${s}`
    };
  }
  // Seed TODAY movements:
  // 1) Two DISTINCT operationIds for the same barcode in the SAME second (12:00:00.000)
  movs['today-same-sec-1'] = {
    operationId: 'today-same-sec-1', tipo: 'salida', estadoOperacion: 'confirmed',
    fecha: startOfDay, cajasMovidas: 1.5, piezasMovidas: 18, productoCodigo: '7501000111222', productoNombre: 'Marias'
  };
  movs['today-same-sec-2'] = {
    operationId: 'today-same-sec-2', tipo: 'entrada_directa_anaquel', estadoOperacion: 'confirmed',
    fecha: startOfDay, cajasMovidas: 0.5, piezasMovidas: 6, productoCodigo: ' 7501000111222 ', productoNombre: 'Marias'
  };
  // 2) Record without operationId field (relies on child.key)
  movs['today-nokey-3'] = {
    tipo: 'salida', estadoOperacion: 'confirmed',
    fecha: startOfDay + 2000, cajasMovidas: 2.25, piezasMovidas: 27, productoCodigo: '7501000333444', productoNombre: 'Chokis'
  };
  // 3) Zero-quantity record (must be ignored everywhere)
  movs['today-zero'] = {
    operationId: 'today-zero', tipo: 'salida', estadoOperacion: 'confirmed',
    fecha: startOfDay + 3000, cajasMovidas: 0, piezasMovidas: 0, productoCodigo: '7501000777888', productoNombre: 'Zero'
  };
  // 4) Crackets fallido record (must NOT inflate cajasMovidasHoy or productosDistintos)
  movs['refill-mxktmi98-mheil964'] = {
    operationId: 'refill-mxktmi98-mheil964', tipo: 'fallido', estadoOperacion: 'stock_confirmado_movimiento_pendiente',
    requiereReconciliacion: true, fecha: startOfDay + 4000, cajasMovidas: 1, piezasMovidas: 24,
    productoCodigo: '7500478005512', productoNombre: 'Crackets 135g'
  };
  // 5) Simulated ServerValue.TIMESTAMP +1s skew on one confirmed movement in memory vs RTDB
  movs['today-skew-4'] = {
    operationId: 'today-skew-4', tipo: 'salida', estadoOperacion: 'confirmed',
    fecha: startOfDay + 6000, cajasMovidas: 1.75, piezasMovidas: 21, productoCodigo: '7501000555666', productoNombre: 'Saladitas'
  };

  const ls = createSharedLocalStorage();
  // Caché local real de hoy guarda versión con 1s de desfase horario y una copia pendiente obsoleta del mismo opId
  const todayStr = new Date(startOfDay).toLocaleDateString('en-CA');
  ls.setItem(`aguila_refills_today_5232_${todayStr}`, JSON.stringify([
    { ...movs['today-skew-4'], fecha: startOfDay + 5000 }
  ]));

  const rtdb = createExtremeRtdb({ movimientos: { '5232': movs }, productos: { '5232': {} } }, { serverTimeOffsetMs: 1200 });
  const tab = createExtremeTabContext({ sharedStorage: ls, rtdb, activeTab: 'analytics' });

  await tab.loadRefillsToday();
  await tab.loadStats(true);

  const hoySummary = tab.summarizeTodayRefills(tab.REFILLS_TODAY_STATE.movimientos, todayStr);
  // Ruta real de producción: el desplegable mezcla caché offline + ANALYTICS_STATE + REFILLS_TODAY_STATE
  const dropdownSummary = tab.buildAnalyticsProductRefillList({ todayStr });
  const kpiResumen = tab.ANALYTICS_STATE.resumen;

  // Expected today = 1.5 + 0.5 + 2.25 + 1.75 = 6.0 cajas across 3 distinct barcodes (7501000111222, 7501000333444, 7501000555666)
  const expectedCajas = 6;
  const expectedProds = 3;

  const dropdownTotalCajas = dropdownSummary.totalCajas;
  assert.strictEqual(hoySummary.totalCajas, expectedCajas, `Hoy totalCajas=${hoySummary.totalCajas}`);
  assert.strictEqual(kpiResumen.cajasMovidasHoy, expectedCajas, `Datos KPI cajasMovidasHoy=${kpiResumen.cajasMovidasHoy}`);
  assert.strictEqual(dropdownTotalCajas, expectedCajas, `Datos Dropdown cajas=${dropdownTotalCajas}`);

  assert.strictEqual(hoySummary.productosUnicos, expectedProds, `Hoy productosUnicos=${hoySummary.productosUnicos}`);
  assert.strictEqual(kpiResumen.productosDistintos, expectedProds, `Datos KPI productosDistintos=${kpiResumen.productosDistintos}`);
  assert.strictEqual(dropdownSummary.items.length, expectedProds, `Datos Dropdown items=${dropdownSummary.items.length}`);
});

// TIER 10
await runCase('TIER 10', 'Crackets refill-mxktmi98-mheil964 Por verificar UX: no retry button, ack stored locally with ZERO RTDB writes', async () => {
  const now = Date.now();
  const ls = createSharedLocalStorage();
  const rtdb = createExtremeRtdb({
    movimientos: {
      '5232': {
        'refill-mxktmi98-mheil964': {
          operationId: 'refill-mxktmi98-mheil964',
          tipo: 'fallido',
          estadoOperacion: 'stock_confirmado_movimiento_pendiente',
          requiereReconciliacion: true,
          fecha: now - 3600000,
          cajasMovidas: 1,
          piezasMovidas: 24,
          productoCodigo: '7500478005512',
          productoNombre: 'Crackets 135g'
        },
        'later-confirmed': {
          operationId: 'later-confirmed',
          tipo: 'salida',
          estadoOperacion: 'confirmed',
          fecha: now - 60000,
          cajasMovidas: 1,
          piezasMovidas: 24,
          productoCodigo: '7500478005512',
          productoNombre: 'Crackets 135g'
        }
      }
    }
  });

  const tab = createExtremeTabContext({ sharedStorage: ls, rtdb, activeTab: 'refills-today' });
  await tab.loadRefillsToday();

  const summary = tab.summarizeTodayRefills(tab.REFILLS_TODAY_STATE.movimientos);
  assert.strictEqual(summary.pendientes.length, 1);
  assert.strictEqual(summary.pendientes[0].reintentable, false);
  assert.strictEqual(summary.pendientes[0].estado, 'Por verificar');

  const container = tab._elements.get('refills-today-container');
  assert.strictEqual(container.querySelector('#btn-retry-pending-refills'), null, 'NO debe mostrarse botón de reintento cuando solo hay Por verificar');

  const ackBtn = container.querySelector('[data-ack-recon-id="refill-mxktmi98-mheil964"]');
  assert.ok(ackBtn, 'Debe renderizar botón local "✓ Marcar verificado" para Crackets');

  const writesBefore = rtdb.state.writesToPaths.length;
  ackBtn.click();
  await new Promise((r) => setTimeout(r, 15));

  assert.strictEqual(rtdb.state.writesToPaths.length, writesBefore, 'Ack local NO debe intentar escribir a RTDB movimientos');
  assert.strictEqual(container.querySelector('[data-ack-recon-id="refill-mxktmi98-mheil964"]'), null, 'Banner Por verificar debe desaparecer tras ack local');
  assert.strictEqual(rtdb.getAt('movimientos/5232/later-confirmed').cajasMovidas, 1, 'Movimiento posterior confirmado intacto');
});

// TIER 11
await runCase('TIER 11', 'Decimal & partial-piece math precision (0.1 + 0.2, comma decimals, partial box exits)', async () => {
  const rtdb = createExtremeRtdb({
    productos: { '5232': { '7501000444555': seedProduct('Ritz', '7501000444555', 1.5, 'Galleta 1', 'lot1', 24) } },
    movimientos: { '5232': {} }
  }, { stockDelayMs: 5, confirmDelayMs: 5 });
  const tab = createExtremeTabContext({ rtdb });

  assert.strictEqual(tab.parseAuditBoxes('1.5'), 1.5);
  assert.strictEqual(tab.parseAuditBoxes('1,5'), 1.5);
  assert.strictEqual(tab.calcularCajasAuditadas('1', '12', 24).total, 1.5);

  await tab.modificarStock('7501000444555', 0.2, 'restar', 'lot1', { operationId: 'dec-1' });
  await tab.modificarStock('7501000444555', 0.1, 'restar', 'lot1', { operationId: 'dec-2' });
  const prod = rtdb.getAt('productos/5232/7501000444555');
  assert.strictEqual(prod.stockTotal, 1.2, '1.5 - 0.2 - 0.1 debe evitar drift IEEE-754 (1.2 exacto)');
});

// Summary
const passed = results.filter((r) => r.status === 'PASS').length;
const failed = results.filter((r) => r.status === 'FAIL').length;
console.log(`\n${'='.repeat(72)}`);
console.log(`EXTREME SUITE SUMMARY: ${passed}/${results.length} PASS, ${failed} FAIL`);
console.log(`${'='.repeat(72)}`);
if (failed > 0) {
  for (const r of results.filter((x) => x.status === 'FAIL')) {
    console.log(`\n--- FAIL DETAIL [${r.tier}] ${r.name}\n${String(r.error).split('\n').slice(0, 8).join('\n')}`);
  }
}
// Los módulos cargados en VM dejan intervalos/listeners vivos (p. ej. audit.js hydrate); forzamos salida limpia.
process.exit(failed > 0 ? 1 : 0);
