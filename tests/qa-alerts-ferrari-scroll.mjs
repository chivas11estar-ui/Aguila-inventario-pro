// ============================================================
// Águila Inventario Pro - Suite QA: Alertas, Ferrari Caducidad y Scroll Buscador
// Pruebas aisladas exclusivamente en tienda ficticia 88550 (nunca 5232)
// Ejecutar con: node tests/qa-alerts-ferrari-scroll.mjs
// ============================================================

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const TEST_STORE = '88550';

console.log(`📁 Directorio raíz: ${rootDir}`);
console.log(`🧪 Iniciando Suite QA: Alertas + Ferrari Caducidad + Scroll Buscador (Tienda ${TEST_STORE})...\n`);

const results = { total: 0, passed: 0, failed: 0 };

function startSuite(name) {
  console.log('\n================================================================================');
  console.log(`🔷 ${name}`);
  console.log('================================================================================');
}

async function runTest(name, fn) {
  results.total++;
  process.stdout.write(`  ▶ ${name}... `);
  try {
    await fn();
    results.passed++;
    console.log('✅ [PASS]');
  } catch (err) {
    results.failed++;
    console.log(`❌ [FAIL]\n      Motivo: ${err?.message || err}`);
    if (process.env.DEBUG_TESTS && err?.stack) console.error(err.stack);
  }
}

class MockEvent {
  constructor(type, opts = {}) {
    this.type = type;
    this.bubbles = Boolean(opts.bubbles);
    this.key = opts.key || '';
    this.clientX = opts.clientX ?? 0;
    this.clientY = opts.clientY ?? 0;
    this.touches = opts.touches || null;
    this.changedTouches = opts.changedTouches || null;
    this.target = opts.target || null;
    this.currentTarget = opts.currentTarget || null;
    this.defaultPrevented = false;
    this.propagationStopped = false;
  }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this.propagationStopped = true; }
}

function parseAttributes(attrStr) {
  const attrs = {};
  const attrRegex = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = attrRegex.exec(attrStr)) !== null) {
    const key = m[1];
    const val = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : true));
    attrs[key] = val;
  }
  return attrs;
}

function decodeEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function parseHtmlFragment(html, parent) {
  const nodes = [];
  const stack = [];
  const tokenRegex = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)([^>]*?)(\/?)>/g;
  let lastIndex = 0;
  let m;

  function appendText(text) {
    if (!text) return;
    const target = stack.length > 0 ? stack[stack.length - 1] : null;
    if (target) target._rawText += text;
  }

  while ((m = tokenRegex.exec(html)) !== null) {
    if (m.index > lastIndex) appendText(html.slice(lastIndex, m.index));
    lastIndex = tokenRegex.lastIndex;
    if (m[0].startsWith('<!--')) continue;
    if (m[1]) {
      const closeTag = m[1].toUpperCase();
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tagName === closeTag) {
          const closed = stack.splice(i)[0];
          closed._innerHTML = html.slice(closed._contentStart, m.index);
          closed.textContent = decodeEntities(closed._rawText.replace(/\s+/g, ' ').trim());
          closed.innerText = closed.textContent;
          break;
        }
      }
      continue;
    }

    const tag = m[2].toUpperCase();
    const attrs = parseAttributes(m[3] || '');
    const selfClosing = Boolean(m[4]) || ['INPUT', 'IMG', 'BR', 'HR'].includes(tag);
    const el = new MockElement(attrs.id && attrs.id !== true ? attrs.id : '', tag);
    el._rawText = '';
    el._contentStart = tokenRegex.lastIndex;
    Object.entries(attrs).forEach(([k, v]) => {
      if (k === 'class') {
        String(v).split(/\s+/).filter(Boolean).forEach((c) => el.classList.add(c));
      } else if (k === 'hidden') {
        el.hidden = true;
      } else if (k === 'required') {
        el.required = true;
        el.setAttribute('required', v === true ? '' : decodeEntities(v));
      } else {
        el.setAttribute(k, v === true ? '' : decodeEntities(v));
      }
    });

    const cur = stack.length > 0 ? stack[stack.length - 1] : parent;
    if (cur) {
      el.parentNode = cur;
      if (stack.length > 0) cur.children.push(el);
      else nodes.push(el);
    } else {
      nodes.push(el);
    }
    if (!selfClosing) stack.push(el);
  }

  return nodes;
}

class MockElement {
  constructor(id = '', tagName = 'DIV') {
    this.id = id;
    this.tagName = String(tagName || 'DIV').toUpperCase();
    this._value = '';
    this.textContent = '';
    this.innerText = '';
    this._innerHTML = '';
    this.style = {};
    this.disabled = false;
    this.hidden = false;
    this.required = false;
    this.readOnly = false;
    this.scrollTop = 0;
    this.dataset = {};
    this.attrs = {};
    this.listeners = {};
    this.children = [];
    this.parentNode = null;
    this.focused = false;
    this.scrolled = 0;
    this._classes = new Set();
    const self = this;
    this.classList = {
      add: (...t) => t.forEach((x) => self._classes.add(x)),
      remove: (...t) => t.forEach((x) => self._classes.delete(x)),
      contains: (x) => self._classes.has(x),
      toggle: (x, f) => {
        if (f === true) { self._classes.add(x); return true; }
        if (f === false) { self._classes.delete(x); return false; }
        if (self._classes.has(x)) { self._classes.delete(x); return false; }
        self._classes.add(x); return true;
      }
    };
  }
  get className() { return Array.from(this._classes).join(' '); }
  set className(v) {
    this._classes.clear();
    String(v || '').split(/\s+/).filter(Boolean).forEach((c) => this._classes.add(c));
  }
  get value() { return this._value; }
  set value(v) { this._value = String(v ?? ''); }
  get innerHTML() { return this._innerHTML; }
  set innerHTML(html) {
    this._innerHTML = String(html || '');
    this.children = parseHtmlFragment(this._innerHTML, this);
    this._registerSubtree(this.children);
  }
  _registerSubtree(list) {
    if (!this._ownerDoc) return;
    list.forEach((c) => {
      c._ownerDoc = this._ownerDoc;
      if (c.id) this._ownerDoc._elements.set(c.id, c);
      this._registerSubtree(c.children);
    });
  }
  appendChild(child) {
    child.parentNode = this;
    child._ownerDoc = this._ownerDoc;
    this.children.push(child);
    if (this._ownerDoc && child.id) this._ownerDoc._elements.set(child.id, child);
    return child;
  }
  remove() {
    if (this.parentNode) {
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    }
    if (this._ownerDoc && this.id) this._ownerDoc._elements.delete(this.id);
  }
  setAttribute(k, v) {
    const val = String(v ?? '');
    this.attrs[k] = val;
    if (k === 'id') this.id = val;
    if (k === 'required') this.required = true;
    if (k.startsWith('data-')) {
      const camel = k.slice(5).replace(/-([a-z])/g, (_, g) => g.toUpperCase());
      this.dataset[camel] = val;
    }
  }
  getAttribute(k) {
    if (k === 'id' && this.id) return this.id;
    return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
  }
  hasAttribute(k) {
    return Object.prototype.hasOwnProperty.call(this.attrs, k);
  }
  removeAttribute(k) {
    delete this.attrs[k];
    if (k === 'required') this.required = false;
  }
  addEventListener(type, fn) {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(fn);
  }
  removeEventListener(type, fn) {
    if (!this.listeners[type]) return;
    this.listeners[type] = this.listeners[type].filter((f) => f !== fn);
  }
  listenerCount(type) {
    return (this.listeners[type] || []).length;
  }
  async dispatchEvent(evtOrType) {
    const evt = typeof evtOrType === 'string' ? new MockEvent(evtOrType, { bubbles: true }) : evtOrType;
    if (!evt.target) evt.target = this;
    let curr = this;
    while (curr) {
      evt.currentTarget = curr;
      const list = [...(curr.listeners[evt.type] || [])];
      for (const fn of list) {
        const res = fn.call(curr, evt);
        if (res && typeof res.then === 'function') await res;
        if (evt.propagationStopped) break;
      }
      if (!evt.bubbles || evt.propagationStopped) break;
      curr = curr.parentNode;
    }
    return !evt.defaultPrevented;
  }
  click() { return this.dispatchEvent(new MockEvent('click', { bubbles: true })); }
  focus() { this.focused = true; }
  scrollIntoView() { this.scrolled++; }
  reset() {
    const walk = (node) => {
      if (node.tagName === 'INPUT' || node.tagName === 'SELECT') node.value = '';
      node.children.forEach(walk);
    };
    walk(this);
  }
  contains(target) {
    if (target === this) return true;
    return this.children.some((c) => c === target || c.contains(target));
  }
  _matches(sel) {
    const parts = sel.split(/\s+/).filter(Boolean);
    if (parts.length > 1) return false;
    const one = parts[0];
    if (one.startsWith('#')) return this.id === one.slice(1);
    const attrM = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(one);
    if (attrM) {
      const a = this.getAttribute(attrM[1]);
      return attrM[2] !== undefined ? a === attrM[2] : a !== null;
    }
    const clsAttrM = /^\.([a-zA-Z0-9_-]+)\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(one);
    if (clsAttrM) {
      const a = this.getAttribute(clsAttrM[2]);
      return this.classList.contains(clsAttrM[1]) && (clsAttrM[3] !== undefined ? a === clsAttrM[3] : a !== null);
    }
    if (one.startsWith('.')) return this.classList.contains(one.slice(1));
    return this.tagName === one.toUpperCase();
  }
  closest(sel) {
    let curr = this;
    while (curr) {
      if (curr._matches(sel)) return curr;
      curr = curr.parentNode;
    }
    return null;
  }
  querySelectorAll(sel) {
    const out = [];
    const tokens = sel.trim().split(/\s+/).filter(Boolean);
    const walk = (node) => {
      for (const c of node.children) {
        if (tokens.length === 1 && c._matches(tokens[0])) {
          out.push(c);
        } else if (tokens.length === 2 && c._matches(tokens[1])) {
          let anc = c.parentNode;
          while (anc) {
            if (anc._matches(tokens[0])) { out.push(c); break; }
            anc = anc.parentNode;
          }
        }
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
}

class MockDocument {
  constructor() {
    this._elements = new Map();
    this.listeners = {};
    this.readyState = 'complete';
    this.body = new MockElement('body', 'BODY');
    this.body._ownerDoc = this;
  }
  register(el) {
    el._ownerDoc = this;
    if (el.id) this._elements.set(el.id, el);
    return el;
  }
  getElementById(id) {
    return this._elements.get(id) || null;
  }
  createElement(tag) {
    const el = new MockElement('', tag);
    el._ownerDoc = this;
    return el;
  }
  querySelectorAll(sel) {
    const list = [];
    const seen = new Set();
    const collect = (arr) => arr.forEach((n) => {
      if (!seen.has(n)) { seen.add(n); list.push(n); }
    });
    if (sel.startsWith('#') && !sel.includes(' ')) {
      const hit = this.getElementById(sel.slice(1));
      return hit ? [hit] : [];
    }
    collect(this.body.querySelectorAll(sel));
    for (const el of this._elements.values()) {
      if (!this.body.contains(el)) {
        if (!sel.includes(' ') && el._matches(sel)) collect([el]);
        collect(el.querySelectorAll(sel));
      }
    }
    return list;
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
  addEventListener(type, fn) {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(fn);
  }
  removeEventListener(type, fn) {
    if (!this.listeners[type]) return;
    this.listeners[type] = this.listeners[type].filter((f) => f !== fn);
  }
  listenerCount(type) {
    return (this.listeners[type] || []).length;
  }
  async dispatchEvent(evtOrType) {
    const evt = typeof evtOrType === 'string' ? new MockEvent(evtOrType) : evtOrType;
    const list = [...(this.listeners[evt.type] || [])];
    for (const fn of list) {
      const res = fn.call(this, evt);
      if (res && typeof res.then === 'function') await res;
    }
  }
}

function createRtdbMock(seed = {}) {
  const data = JSON.parse(JSON.stringify(seed));
  const writes = [];
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const segs = (p) => String(p || '').replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  const getAt = (p) => {
    let curr = data;
    for (const s of segs(p)) {
      if (curr && typeof curr === 'object' && s in curr) curr = curr[s];
      else return null;
    }
    return clone(curr);
  };
  const setAt = (p, v) => {
    if (String(p).includes('5232')) {
      throw new Error('SECURITY_ABORT: Attempted write to production store 5232');
    }
    writes.push({ path: p, value: clone(v) });
    const parts = segs(p);
    let curr = data;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!curr[parts[i]] || typeof curr[parts[i]] !== 'object') curr[parts[i]] = {};
      curr = curr[parts[i]];
    }
    if (v === null) delete curr[parts[parts.length - 1]];
    else curr[parts[parts.length - 1]] = clone(v);
  };
  const snap = (k, v) => ({
    key: k,
    val: () => clone(v),
    exists: () => v !== null && v !== undefined,
    forEach: (cb) => {
      if (!v || typeof v !== 'object') return false;
      for (const [ck, cv] of Object.entries(v)) {
        if (cb(snap(ck, cv))) return true;
      }
      return false;
    }
  });
  let pushSeq = 1;
  const makeRef = (p = '') => {
    const clean = String(p || '').replace(/^\/+|\/+$/g, '');
    const key = clean ? segs(clean).slice(-1)[0] : null;
    const ref = {
      key,
      path: clean,
      child: (c) => makeRef(clean ? `${clean}/${c}` : c),
      orderByChild: () => ref,
      limitToLast: () => ref,
      once: async () => snap(key, getAt(clean)),
      on: (_ev, cb) => { cb(snap(key, getAt(clean))); return cb; },
      off: () => {},
      set: async (v) => setAt(clean, v),
      update: async (u) => {
        for (const [k, v] of Object.entries(u || {})) {
          setAt(k.startsWith('/') ? k.slice(1) : (clean ? `${clean}/${k}` : k), v);
        }
      },
      push: (v) => {
        const id = `push_${pushSeq++}`;
        const cr = makeRef(clean ? `${clean}/${id}` : id);
        if (v !== undefined) cr.set(v);
        return cr;
      },
      transaction: async (fn, onComplete) => {
        try {
          const cur = getAt(clean);
          const nxt = fn(clone(cur));
          if (nxt === undefined) {
            const s = snap(key, cur);
            if (typeof onComplete === 'function') onComplete(null, false, s);
            return { committed: false, snapshot: s };
          }
          setAt(clean, nxt);
          const s = snap(key, nxt);
          if (typeof onComplete === 'function') onComplete(null, true, s);
          return { committed: true, snapshot: s };
        } catch (err) {
          if (typeof onComplete === 'function') onComplete(err, false, null);
          throw err;
        }
      }
    };
    return ref;
  };
  return {
    data,
    writes,
    db: { ref: (p) => makeRef(p) }
  };
}

function createSandbox(seed = {}) {
  const doc = new MockDocument();
  const storageMap = new Map();
  storageMap.set('aguila_determinante', TEST_STORE);
  const localStorageMock = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k)
  };
  const rtdb = createRtdbMock(seed);
  const toasts = [];
  const winListeners = {};

  const win = {
    document: doc,
    localStorage: localStorageMock,
    sessionStorage: localStorageMock,
    navigator: { onLine: true },
    location: { hash: '' },
    APP_STATE: { activeTab: 'inventory', tienda: TEST_STORE },
    firebaseDB: rtdb.db,
    firebaseAuth: { currentUser: { uid: `uid_qa_${TEST_STORE}`, email: `qa_${TEST_STORE}@aguila.local` } },
    firebase: {
      database: Object.assign(() => rtdb.db, {
        ServerValue: { TIMESTAMP: { '.sv': 'timestamp' } }
      }),
      auth: () => ({ currentUser: { uid: `uid_qa_${TEST_STORE}`, email: `qa_${TEST_STORE}@aguila.local` } })
    },
    getStoreId: () => TEST_STORE,
    getDeterminante: () => TEST_STORE,
    getCurrentStoreId: () => TEST_STORE,
    getCurrentUserEmail: () => `qa_${TEST_STORE}@aguila.local`,
    withTimeout: async (p) => p,
    showToast: (msg, type = 'info') => toasts.push({ msg, type }),
    alert: () => {},
    confirm: () => true,
    addEventListener: (t, fn) => { (winListeners[t] = winListeners[t] || []).push(fn); },
    removeEventListener: (t, fn) => { if (winListeners[t]) winListeners[t] = winListeners[t].filter((f) => f !== fn); },
    dispatchEvent: (e) => { (winListeners[e.type] || []).forEach((f) => f(e)); },
    setTimeout,
    clearTimeout,
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    atob: (s) => Buffer.from(s, 'base64').toString('binary')
  };
  win.window = win;

  const ctx = vm.createContext({
    ...win,
    console: { log: () => {}, info: () => {}, warn: () => {}, error: () => {} },
    Date,
    Math,
    JSON,
    Object,
    Array,
    Set,
    Map,
    WeakSet,
    Promise,
    Number,
    String,
    Boolean,
    RegExp,
    Error,
    Event: MockEvent,
    CustomEvent: MockEvent,
    escape,
    unescape,
    encodeURIComponent,
    decodeURIComponent
  });

  const load = (relPath) => {
    const full = path.join(rootDir, relPath);
    const code = fs.readFileSync(full, 'utf8');
    vm.runInContext(code, ctx, { filename: relPath });
  };

  return { ctx, win, doc, rtdb, toasts, load, storageMap };
}

// ============================================================================
// VERIFICACIONES ESTRUCTURALES
// ============================================================================
startSuite('Verificación estructural: Alertas, Ferrari Caducidad y Scroll Buscador');

await runTest('index.html, app.js, custom-styles.css, alerts.js, app-loader.js y service-worker.js cumplen contratos', async () => {
  const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(rootDir, 'app.js'), 'utf8');
  const customCss = fs.readFileSync(path.join(rootDir, 'custom-styles.css'), 'utf8');
  const alertsJs = fs.readFileSync(path.join(rootDir, 'alerts.js'), 'utf8');
  const appLoaderJs = fs.readFileSync(path.join(rootDir, 'app-loader.js'), 'utf8');
  const swJs = fs.readFileSync(path.join(rootDir, 'service-worker.js'), 'utf8');

  assert.ok(indexHtml.includes('data-tab="alerts"'), 'Debe existir botón de pestaña Alertas');
  assert.ok(indexHtml.includes('id="nav-alerts-badge"'), 'Debe existir badge de contador #nav-alerts-badge');
  assert.ok(indexHtml.includes('id="tab-alerts"'), 'Debe existir panel #tab-alerts');
  assert.ok(indexHtml.includes('id="alerts-container"'), 'Debe existir contenedor #alerts-container');
  assert.ok(indexHtml.includes('(opcional)'), 'Etiqueta de caducidad debe indicar opcional');
  assert.ok(appJs.includes("tabName === 'alerts'"), 'app.js debe soportar carga de pestaña alerts');
  assert.ok(customCss.includes('touch-action: pan-y'), 'custom-styles.css debe habilitar desplazamiento vertical táctil en sugerencias');
  assert.ok(!alertsJs.includes('computeMissingRefillsToday'), 'alerts.js no debe reimplementar computeMissingRefillsToday');
  assert.ok(alertsJs.includes('buildRefillsTodayReport'), 'alerts.js debe reusar buildRefillsTodayReport');
  assert.ok(appLoaderJs.includes('alerts.js?v='), 'app-loader.js debe incluir alerts.js');
  assert.ok(swJs.includes('CACHE_NAME'), 'service-worker.js debe definir CACHE_NAME');
});

// ============================================================================
// SUITE A: PESTAÑA ALERTAS (TIENDA 88550)
// ============================================================================
startSuite(`Suite A: Pestaña Alertas con reutilización 1:1 en tienda ${TEST_STORE}`);

await runTest('A1: getSlowMovers() coincide 1:1 con notificación, incluye p.lotes (Objeto/Array) y promedio analytics.js', async () => {
  const { ctx, load } = createSandbox();
  load('date-utils.js');
  load('inventory.js');
  load('alerts.js');

  const now = Date.now();
  const DAY = 86400000;
  let notifiedMsg = '';
  let bannerCount = 0;

  ctx.window.Notification = function(_t, opts) { notifiedMsg = opts.body; };
  ctx.window.Notification.permission = 'granted';
  ctx.Notification = ctx.window.Notification;

  ctx.window.INVENTORY_STATE.productos = [
    {
      id: 'l1',
      codigoBarras: '750885501',
      nombre: 'Doritos Nacho',
      marca: 'Sabritas',
      piezasPorCaja: 24,
      stockTotal: 2,
      ubicacion: 'Botana 1'
    },
    {
      id: 'l2',
      codigoBarras: '750885501',
      nombre: 'Doritos Nacho',
      marca: 'Sabritas',
      piezasPorCaja: 24,
      stockTotal: 1,
      ubicacion: 'Botana 2'
    },
    {
      codigoBarras: '750885502',
      nombre: "Sonric's Rockaleta",
      marca: "Sonric's",
      piezasPorCaja: 20,
      stockTotal: 1,
      ubicacion: 'Dulces 1'
    },
    {
      codigoBarras: '750885503',
      nombre: 'Con Salida Reciente',
      marca: 'Gamesa',
      piezasPorCaja: 12,
      stockTotal: 5,
      ubicacion: 'Galleta 1'
    },
    {
      codigoBarras: '750885504',
      nombre: 'Agotado Cero',
      marca: 'Gamesa',
      piezasPorCaja: 12,
      stockTotal: 0,
      ubicacion: 'Galleta 2'
    }
  ];
  ctx.window.ANALYTICS_STATE = {
    movimientos: [
      { tipo: 'salida', productoCodigo: '750885503', fecha: now - 2 * DAY },
      { tipo: 'salida', productoCodigo: '750885502', fecha: now - 16 * DAY }
    ],
    resumen: {
      analyticsPerProduct: {
        '750885502': { daily: 4.3 }
      }
    }
  };

  const slow = ctx.window.getSlowMovers();
  assert.equal(slow.length, 2, 'Deben aparecer exactamente los 2 productos sin movimiento >= 14 días y stock > 0');
  ctx.window.runAguilaAlerts(true);
  if (ctx.document.getElementById('aguila-alert-slow')) bannerCount = 1;
  assert.equal(bannerCount, 1);
  assert.ok(notifiedMsg.includes('2 producto(s)'), 'La notificación debe reportar exactamente 2 productos igual que slow14');

  const doritos = slow.find((i) => i.codigoBarras === '750885501');
  const rockaleta = slow.find((i) => i.codigoBarras === '750885502');
  assert.equal(doritos.piezas, 72);
  assert.ok(doritos.bodega.includes('Botana 1') && doritos.bodega.includes('Botana 2'));
  assert.equal(rockaleta.dailyAvg, 4.3);
  assert.ok(rockaleta.bodega.includes('Dulces 1'));

  // Probar fallback p.lotes (Objeto/Array) cuando no existe groupProductsByBarcode
  delete ctx.window.groupProductsByBarcode;
  ctx.window.INVENTORY_STATE.productos = [
    {
      codigoBarras: '750885501',
      nombre: 'Doritos Nacho',
      marca: 'Sabritas',
      piezasPorCaja: 24,
      stockTotal: 3,
      lotes: {
        l1: { bodega: 'Botana 1', stock: 2 },
        l2: { bodega: 'Botana 2', stock: 1 }
      }
    },
    {
      codigoBarras: '750885502',
      nombre: "Sonric's Rockaleta",
      marca: "Sonric's",
      piezasPorCaja: 20,
      stockTotal: 1,
      lotes: [{ bodega: 'Dulces 1', stock: 1 }]
    }
  ];
  const slowFallback = ctx.window.getSlowMovers();
  assert.ok(slowFallback.find((i) => i.codigoBarras === '750885501').bodega.includes('Botana 1'));
  assert.ok(slowFallback.find((i) => i.codigoBarras === '750885502').bodega.includes('Dulces 1'));
});

await runTest('A2: getAguilaAlertsReport + #nav-alerts-badge + renderAlertsTab cubren 4 categorías, XSS y apertura de producto', async () => {
  const { ctx, doc, load } = createSandbox();

  // Montar estructura mínima de DOM real para tabs, búsqueda, acordeones e badge
  const navBtn = doc.register(new MockElement('', 'A'));
  navBtn.setAttribute('data-tab', 'alerts');
  const badgeEl = doc.register(new MockElement('nav-alerts-badge', 'SPAN'));
  badgeEl.classList.add('hidden');
  navBtn.appendChild(badgeEl);
  doc.body.appendChild(navBtn);

  const tabAlerts = doc.register(new MockElement('tab-alerts', 'DIV'));
  const alertsContainer = doc.register(new MockElement('alerts-container', 'DIV'));
  tabAlerts.appendChild(alertsContainer);
  doc.body.appendChild(tabAlerts);

  const tabInventory = doc.register(new MockElement('tab-inventory', 'DIV'));
  const invList = doc.register(new MockElement('inventory-list', 'DIV'));
  const outList = doc.register(new MockElement('out-of-stock-list', 'DIV'));
  const searchInp = doc.register(new MockElement('global-search-input', 'INPUT'));
  const clearBtn = doc.register(new MockElement('btn-clear-search', 'BUTTON'));
  const whSelect = doc.register(new MockElement('inventory-warehouse-select', 'SELECT'));
  tabInventory.appendChild(invList);
  tabInventory.appendChild(searchInp);
  tabInventory.appendChild(clearBtn);
  tabInventory.appendChild(whSelect);
  doc.body.appendChild(tabInventory);
  doc.body.appendChild(outList);

  load('date-utils.js');
  load('inventory.js');
  load('refills-today.js');
  load('alerts.js');

  const now = Date.now();
  const DAY = 86400000;
  ctx.window.INVENTORY_STATE.productos = [
    {
      codigoBarras: '750885501',
      nombre: 'Doritos <Promo>',
      marca: 'Sabritas',
      piezasPorCaja: 24,
      stockTotal: 4,
      lotes: { l1: { bodega: 'Botana 1', stock: 4 } }
    },
    {
      codigoBarras: '750885502',
      nombre: "Sonric's Rockaleta",
      marca: "Sonric's",
      piezasPorCaja: 20,
      stockTotal: 0.5,
      lotes: { l2: { bodega: 'Dulces 1', stock: 0.5 } }
    },
    {
      codigoBarras: '750885504',
      nombre: 'Chokis Agotada',
      marca: 'Gamesa',
      piezasPorCaja: 24,
      stockTotal: 0,
      ubicacion: 'Galleta 2',
      lotes: {}
    }
  ];

  ctx.window.ANALYTICS_STATE = {
    movimientos: [
      { tipo: 'salida', productoCodigo: '750885502', fecha: now - 16 * DAY, cajasMovidas: 10, piezasMovidas: 200 }
    ],
    resumen: {
      analyticsPerProduct: {
        '750885502': { daily: 6.7 },
        '750885501': { daily: 1.2 }
      }
    }
  };
  ctx.window.REFILLS_TODAY_STATE.movimientos = ctx.window.ANALYTICS_STATE.movimientos;

  let toggledBrand = null;
  ctx.window.isBrandExpanded = () => false;
  ctx.window.toggleBrandState = (b) => { toggledBrand = b; return true; };

  let lastFilters = null;
  ctx.window.renderInventoryUI = () => {
    lastFilters = {
      status: ctx.window.INVENTORY_STATE.filtroEstado,
      bodega: ctx.window.INVENTORY_STATE.filtroBodega,
      term: ctx.window.INVENTORY_STATE.searchTerm
    };
    // Simular tarjetas renderizadas con acordeón colapsado al inicio (incluso marca con apóstrofe)
    const section = new MockElement('', 'DIV');
    section.setAttribute('data-brand-section', "Sonric's");
    const hdr = new MockElement('', 'DIV');
    hdr.setAttribute('data-brand-header', '');
    const arrow = new MockElement('', 'SPAN');
    arrow.setAttribute('data-brand-arrow', '');
    arrow.textContent = 'chevron_right';
    const list = new MockElement('', 'DIV');
    list.setAttribute('data-products-list', '');
    list.style.display = 'none';
    const card = new MockElement('', 'DIV');
    card.setAttribute('data-product-code', '750885502');
    list.appendChild(card);
    section.appendChild(hdr);
    section.appendChild(arrow);
    section.appendChild(list);
    invList.children = [section];

    const outCard = new MockElement('', 'DIV');
    outCard.setAttribute('data-product-code', '750885504');
    outList.children = [outCard];
  };

  let switchedTo = null;
  ctx.window.switchTab = (t) => { switchedTo = t; ctx.window.APP_STATE.activeTab = t; };
  ctx.window.ensureAlertsHooks();

  const report = ctx.window.renderAlertsTab();
  assert.equal(report.counts.slow14, 2);
  assert.equal(report.counts.lowStock, 1);
  assert.equal(report.counts.inWarehouseNoRefillToday, 1);
  assert.equal(report.counts.outOfStock, 1);
  assert.equal(report.counts.total, 5);
  assert.equal(badgeEl.textContent, '5');
  assert.equal(badgeEl.classList.contains('hidden'), false);

  // Verificar escape XSS en nombre de producto
  assert.ok(alertsContainer.innerHTML.includes('&lt;Promo&gt;'), 'Debe escapar etiquetas HTML');
  assert.ok(!alertsContainer.innerHTML.includes('<Promo>'));

  // Filtrar a Agotados y abrir producto agotado (#out-of-stock-list fallback)
  const outPill = alertsContainer.querySelector('[data-alert-filter="outOfStock"]');
  await outPill.click();
  const sectionsAfterFilter = alertsContainer.querySelectorAll('[data-alert-section]');
  assert.equal(sectionsAfterFilter.length, 1);
  assert.equal(sectionsAfterFilter[0].getAttribute('data-alert-section'), 'outOfStock');

  // Forzar filtros restrictivos previos para verificar que openProductFromAlert los limpia
  ctx.window.INVENTORY_STATE.filtroEstado = 'con-existencia';
  ctx.window.INVENTORY_STATE.filtroBodega = 'Botana 1';

  const outCardBtn = alertsContainer.querySelector('.alert-item-card[data-alert-code="750885504"]');
  await outCardBtn.click();
  assert.equal(switchedTo, 'inventory');
  assert.equal(lastFilters.status, 'todos');
  assert.equal(lastFilters.bodega, 'all');
  assert.equal(lastFilters.term, '750885504');
  assert.equal(searchInp.value, '750885504');
  assert.equal(clearBtn.hidden, false);

  // Abrir alerta con apóstrofe y comprobar expansión de acordeón y scroll
  ctx.window.renderAlertsTab('all');
  const rockBtn = alertsContainer.querySelector('.alert-item-card[data-alert-code="750885502"]');
  await rockBtn.click();
  assert.equal(toggledBrand, "Sonric's");
  assert.equal(invList.children[0].querySelector('[data-products-list]').style.display, 'block');
  assert.equal(invList.children[0].querySelector('[data-product-code="750885502"]').scrolled, 1);
});

await runTest('A3: Contador badge #nav-alerts-badge muestra 99+ con >99 alertas y tolera falta de refills-today.js', async () => {
  const { ctx, doc, load } = createSandbox();
  const navBtn = doc.register(new MockElement('', 'A'));
  navBtn.setAttribute('data-tab', 'alerts');
  const badgeEl = doc.register(new MockElement('nav-alerts-badge', 'SPAN'));
  navBtn.appendChild(badgeEl);
  doc.body.appendChild(navBtn);

  load('date-utils.js');
  load('alerts.js');

  ctx.window.INVENTORY_STATE = {
    productos: Array.from({ length: 105 }, (_, i) => ({
      codigoBarras: `750885${String(i).padStart(3, '0')}`,
      nombre: `Prod ${i}`,
      piezasPorCaja: 10,
      stockTotal: 1,
      ubicacion: 'General'
    }))
  };
  ctx.window.ANALYTICS_STATE = { movimientos: [], resumen: { analyticsPerProduct: {} } };

  const rep = ctx.window.updateAlertsBadge();
  assert.equal(rep.counts.slow14, 105);
  assert.equal(badgeEl.textContent, '99+');
  assert.equal(badgeEl.classList.contains('hidden'), false);

  ctx.window.INVENTORY_STATE.productos = [];
  ctx.window.updateAlertsBadge();
  assert.equal(badgeEl.textContent, '0');
  assert.equal(badgeEl.classList.contains('hidden'), true);
});

// ============================================================================
// SUITE F: RECEPCIÓN FERRARI CADUCIDAD OPCIONAL (TIENDA 88550)
// ============================================================================
startSuite(`Suite F: Recepción Ferrari con caducidad opcional en tienda ${TEST_STORE}`);

await runTest('F1: Modo reception muestra #refill-expiry-date-group como opcional y exit lo oculta/limpia', async () => {
  const { ctx, doc, load } = createSandbox();
  const fields = [
    ['refill-form', 'FORM'], ['refill-barcode', 'INPUT'], ['refill-nombre', 'INPUT'],
    ['refill-marca', 'SELECT'], ['refill-piezas', 'INPUT'], ['refill-boxes', 'INPUT'],
    ['refill-pieces', 'INPUT'], ['refill-warehouse', 'INPUT'], ['refill-warehouse-group', 'DIV'],
    ['refill-expiry-date-group', 'DIV'], ['refill-expiry-date', 'INPUT'],
    ['refill-name-group', 'DIV'], ['refill-name-search', 'INPUT'], ['refill-name-suggestions', 'DIV'],
    ['refill-boxes-label', 'LABEL'], ['refill-submit-btn', 'BUTTON'],
    ['btn-refill-mode-exit', 'BUTTON'], ['btn-refill-mode-pieces', 'BUTTON'],
    ['btn-refill-mode-entry', 'BUTTON'], ['btn-refill-mode-reception', 'BUTTON']
  ];
  for (const [id, tag] of fields) doc.body.appendChild(doc.register(new MockElement(id, tag)));
  doc.getElementById('refill-expiry-date').setAttribute('required', '');

  load('date-utils.js');
  load('inventory-core.js');
  load('refill-safe.js');

  ctx.window.setRefillModeSafe('reception');
  const grp = doc.getElementById('refill-expiry-date-group');
  const inp = doc.getElementById('refill-expiry-date');
  const wh = doc.getElementById('refill-warehouse');
  assert.equal(grp.style.display, 'block');
  assert.equal(inp.required, false);
  assert.equal(inp.hasAttribute('required'), false);
  assert.equal(wh.readOnly, true);
  assert.equal(wh.value, '📥 Recepción');

  inp.value = '2028-04-20';
  ctx.window.setRefillModeSafe('exit');
  assert.equal(grp.style.display, 'none');
  assert.equal(inp.value, '');
});

await runTest(`F2: Envío Recepción Ferrari en ${TEST_STORE} guarda caducidad explícita y sin fecha ("sin-fecha") sin tocar 5232`, async () => {
  const seed = {
    usuarios: {
      [`uid_qa_${TEST_STORE}`]: { determinante: TEST_STORE, email: `qa_${TEST_STORE}@aguila.local` }
    },
    catalogoProductos: {
      '750885515': { nombre: 'Test Ferrari Producto', marca: 'Sabritas', piezasPorCaja: 24 }
    },
    productos: { [TEST_STORE]: {} },
    movimientos: { [TEST_STORE]: {} }
  };
  const { ctx, doc, rtdb, load } = createSandbox(seed);
  const fields = [
    ['refill-form', 'FORM'], ['refill-barcode', 'INPUT'], ['refill-nombre', 'INPUT'],
    ['refill-marca', 'SELECT'], ['refill-piezas', 'INPUT'], ['refill-boxes', 'INPUT'],
    ['refill-warehouse', 'INPUT'], ['refill-expiry-date-group', 'DIV'], ['refill-expiry-date', 'INPUT'],
    ['refill-name-group', 'DIV'], ['refill-name-search', 'INPUT'], ['refill-name-suggestions', 'DIV'],
    ['refill-submit-btn', 'BUTTON']
  ];
  for (const [id, tag] of fields) doc.body.appendChild(doc.register(new MockElement(id, tag)));

  load('date-utils.js');
  load('inventory-core.js');
  load('refill-safe.js');

  ctx.window.INVENTORY_STATE = { productos: [] };
  ctx.window.setRefillModeSafe('reception');

  // Caso 1: Con fecha de caducidad opcional explícita
  doc.getElementById('refill-barcode').value = '750885515';
  await ctx.window.searchProductForRefillSafe('750885515');
  doc.getElementById('refill-boxes').value = '3';
  doc.getElementById('refill-expiry-date').value = '2028-04-20';
  const res1 = await ctx.window.handleRefillSubmitSafe(new MockEvent('submit'));
  assert.equal(res1.success, true);

  const savedProd = rtdb.data.productos[TEST_STORE]['750885515'];
  assert.ok(savedProd, 'Debe persistir el producto bajo productos/88550');
  const lots1 = Object.values(savedProd.lotes || {});
  assert.ok(lots1.some((l) => l.fechaCaducidad === '2028-04-20' && l.stock === 3 && l.bodega === '📥 Recepción'));
  assert.equal(savedProd.fechaCaducidad, '2028-04-20');
  assert.equal(doc.getElementById('refill-expiry-date').value, '', 'limpiarFormularioRefillSafe debe limpiar la fecha capturada');

  // Caso 2: Sin fecha de caducidad (campo vacío -> lote sin-fecha independiente)
  doc.getElementById('refill-barcode').value = '750885515';
  await ctx.window.searchProductForRefillSafe('750885515');
  doc.getElementById('refill-boxes').value = '2';
  doc.getElementById('refill-expiry-date').value = '';
  const res2 = await ctx.window.handleRefillSubmitSafe(new MockEvent('submit'));
  assert.equal(res2.success, true);

  const updatedProd = rtdb.data.productos[TEST_STORE]['750885515'];
  const lots2 = Object.values(updatedProd.lotes || {});
  assert.equal(lots2.length, 2, 'Debe conservar el lote fechado y agregar el lote sin-fecha por separado');
  assert.ok(lots2.some((l) => l.fechaCaducidad === 'sin-fecha' && l.stock === 2));
  assert.equal(updatedProd.stockTotal, 5);
  assert.equal(rtdb.writes.some((w) => String(w.path).includes('5232')), false);
});

// ============================================================================
// SUITE S: SCROLL VS TAP EN RESULTADOS DE BÚSQUEDA
// ============================================================================
startSuite('Suite S: Autocomplete sin selección accidental al deslizar/scroll');

await runTest('S1: Deslizar (pointermove/touchmove >8px o scroll) bloquea selección y NO bloquea scroll con preventDefault', async () => {
  const { ctx, doc, load } = createSandbox();
  const input = doc.body.appendChild(doc.register(new MockElement('refill-name-search', 'INPUT')));
  const suggestions = doc.body.appendChild(doc.register(new MockElement('refill-name-suggestions', 'DIV')));
  const barcode = doc.body.appendChild(doc.register(new MockElement('refill-barcode', 'INPUT')));

  ctx.window.buscarCatalogoPorNombre = async () => [
    { codigo: '750885511', nombre: 'Test Alpha', marca: 'Sabritas', piezasPorCaja: 24 },
    { codigo: '750885512', nombre: 'Test Beta', marca: 'Sabritas', piezasPorCaja: 24 }
  ];

  load('date-utils.js');
  load('refill-safe.js');

  ctx.window.initRefillAutocomplete();
  input.value = 'Test';
  await input.dispatchEvent(new MockEvent('input'));
  await new Promise((r) => setTimeout(r, 150));

  const item1 = suggestions.querySelectorAll('.suggestion-item')[0];
  const pdEvt = new MockEvent('pointerdown', { bubbles: true, clientX: 50, clientY: 100 });
  await item1.dispatchEvent(pdEvt);
  assert.equal(pdEvt.defaultPrevented, false, 'pointerdown no debe bloquear scroll nativo con preventDefault');
  assert.equal(barcode.value, '', 'pointerdown nunca debe seleccionar inmediatamente');

  await item1.dispatchEvent(new MockEvent('pointermove', { bubbles: true, clientX: 50, clientY: 145 }));
  await item1.dispatchEvent(new MockEvent('pointerup', { bubbles: true, clientX: 50, clientY: 145 }));
  await item1.dispatchEvent(new MockEvent('click', { bubbles: true, clientX: 50, clientY: 145 }));
  assert.equal(barcode.value, '', 'click posterior a desplazamiento >8px NO debe seleccionar el producto');

  // Repetir con touchstart + touchmove + touchend + click
  const tsEvt = new MockEvent('touchstart', { bubbles: true, touches: [{ clientX: 40, clientY: 120 }] });
  await item1.dispatchEvent(tsEvt);
  assert.equal(tsEvt.defaultPrevented, false);
  await item1.dispatchEvent(new MockEvent('touchmove', { bubbles: true, touches: [{ clientX: 40, clientY: 170 }] }));
  await item1.dispatchEvent(new MockEvent('touchend', { bubbles: true, changedTouches: [{ clientX: 40, clientY: 170 }] }));
  await item1.dispatchEvent(new MockEvent('click', { bubbles: true }));
  assert.equal(barcode.value, '', 'touchmove >8px NO debe seleccionar');
});

await runTest('S2: Un scroll previo a pointerdown no bloquea un toque claro posterior, pero un scroll sin gesto o durante gesto sí protege', async () => {
  const { ctx, doc, load } = createSandbox();
  const input = doc.body.appendChild(doc.register(new MockElement('refill-name-search', 'INPUT')));
  const suggestions = doc.body.appendChild(doc.register(new MockElement('refill-name-suggestions', 'DIV')));
  const barcode = doc.body.appendChild(doc.register(new MockElement('refill-barcode', 'INPUT')));

  load('date-utils.js');
  load('refill-safe.js');

  let selected = [];
  ctx.window.searchProductForRefillSafe = async (c) => { selected.push(c); };
  ctx.window.buscarCatalogoPorNombre = async () => [
    { codigo: '750885511', nombre: 'Test Alpha', marca: 'Sabritas', piezasPorCaja: 24 },
    { codigo: '750885515', nombre: 'Test Epsilon', marca: 'Sabritas', piezasPorCaja: 24 }
  ];

  ctx.window.initRefillAutocomplete();
  input.value = 'Test';
  await input.dispatchEvent(new MockEvent('input'));
  await new Promise((r) => setTimeout(r, 150));

  const items = suggestions.querySelectorAll('.suggestion-item');

  // Scroll sin pointerdown -> click inmediato (<200ms) debe ignorarse
  suggestions.scrollTop = 40;
  await suggestions.dispatchEvent(new MockEvent('scroll'));
  await items[0].dispatchEvent(new MockEvent('click', { bubbles: true }));
  assert.equal(barcode.value, '');

  // Scroll por alineación 10ms antes de un toque claro (pointerdown -> pointerup -> click sin mover) SÍ debe seleccionar
  suggestions.scrollTop = 52;
  await suggestions.dispatchEvent(new MockEvent('scroll'));
  await items[1].dispatchEvent(new MockEvent('pointerdown', { bubbles: true, clientX: 60, clientY: 200 }));
  await items[1].dispatchEvent(new MockEvent('pointerup', { bubbles: true, clientX: 60, clientY: 201 }));
  await items[1].dispatchEvent(new MockEvent('click', { bubbles: true, clientX: 60, clientY: 201 }));

  assert.equal(barcode.value, '750885515', 'Toque claro estacionario debe seleccionar aunque hubiese scroll previo al pointerdown');
  assert.deepEqual(selected, ['750885515']);
});

await runTest('S3: cleanupRefillAutocomplete limpia listeners de input, document y suggestions sin fugas', async () => {
  const { ctx, doc, load } = createSandbox();

  load('date-utils.js');
  load('refill-safe.js');

  const input = doc.body.appendChild(doc.register(new MockElement('refill-name-search', 'INPUT')));
  const suggestions = doc.body.appendChild(doc.register(new MockElement('refill-name-suggestions', 'DIV')));

  ctx.window.initRefillAutocomplete();
  ctx.window.initRefillAutocomplete();
  assert.equal(input.listenerCount('input'), 1);
  assert.equal(suggestions.listenerCount('pointerdown'), 1);
  assert.equal(suggestions.listenerCount('pointerup'), 1);
  assert.equal(suggestions.listenerCount('touchend'), 1);
  assert.equal(suggestions.listenerCount('scroll'), 1);

  ctx.window.cleanupRefillAutocomplete();
  assert.equal(input.listenerCount('input'), 0);
  assert.equal(doc.listenerCount('click'), 0);
  assert.equal(suggestions.listenerCount('pointerdown'), 0);
  assert.equal(suggestions.listenerCount('pointermove'), 0);
  assert.equal(suggestions.listenerCount('pointerup'), 0);
  assert.equal(suggestions.listenerCount('touchstart'), 0);
  assert.equal(suggestions.listenerCount('touchmove'), 0);
  assert.equal(suggestions.listenerCount('touchend'), 0);
  assert.equal(suggestions.listenerCount('scroll'), 0);
  assert.equal(suggestions.listenerCount('click'), 0);
});

console.log('\n================================================================================');
console.log(`📊 RESUMEN QA ALERTAS / FERRARI / SCROLL (Tienda ${TEST_STORE}): ${results.passed}/${results.total} PASS, ${results.failed} FAIL`);
console.log('================================================================================');
if (results.failed > 0) process.exit(1);
