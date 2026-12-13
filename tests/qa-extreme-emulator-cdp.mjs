/**
 * ÁGUILA INVENTARIO PRO — TIER 12: REAL FIREBASE EMULATOR + MULTI-TAB CHROME CDP E2E
 * Archivo: tests/qa-extreme-emulator-cdp.mjs
 *
 * STRICT GUARDRAILS:
 * - Solo conecta a Auth Emulator (127.0.0.1:9099) + RTDB Emulator (127.0.0.1:9000)
 *   bajo proyecto demo-aguila-qa y determinante 99922 (qa-runtime.js).
 * - NUNCA toca Firebase producción (promosentry).
 * - Sirve APP AGUILA en HTTP local (127.0.0.1/?qa=1) con fallback local de Firebase compat SDK.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const QA_PROJECT = 'demo-aguila-qa';
const QA_NS = 'demo-aguila-qa-default-rtdb';
const QA_DET = '99922';
const QA_EMAIL = 'qa.aguila.20260822@example.com';
const QA_PASS = 'QaAguilaTest2026!';
const AUTH_HOST = '127.0.0.1:9099';
const RTDB_HOST = '127.0.0.1:9000';
const CHROME_EXE = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

function isPortOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const s = net.createConnection({ port, host });
    s.setTimeout(500);
    s.on('connect', () => { s.destroy(); resolve(true); });
    s.on('error', () => { s.destroy(); resolve(false); });
    s.on('timeout', () => { s.destroy(); resolve(false); });
  });
}

async function waitForPort(port, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await isPortOpen(port)) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timeout esperando puerto 127.0.0.1:${port}`);
}

function findFirebaseBin() {
  const candidates = [
    path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx', '7750544ccf494d8b', 'node_modules', 'firebase-tools', 'lib', 'bin', 'firebase.js'),
    path.join(ROOT_DIR, 'node_modules', 'firebase-tools', 'lib', 'bin', 'firebase.js')
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

function startLocalHttpServer() {
  return new Promise((resolve, reject) => {
    const compatDir = path.join(ROOT_DIR, 'node_modules', 'firebase');
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
      let pathname = decodeURIComponent(u.pathname);
      if (pathname === '/') pathname = '/index.html';

      if (pathname.startsWith('/_qa_vendor/')) {
        const fileName = path.basename(pathname);
        const vendorFile = path.join(compatDir, fileName);
        if (!vendorFile.startsWith(compatDir) || !fs.existsSync(vendorFile)) {
          res.writeHead(404);
          return res.end('Not found');
        }
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
        return fs.createReadStream(vendorFile).pipe(res);
      }

      if (pathname === '/service-worker.js') {
        // Solo en este servidor de prueba: sin SW para que 'controllerchange' (index.html:968-973) no recargue las pestañas a mitad de la prueba
        res.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
        return res.end('SW disabled for CDP QA harness');
      }

      const safePath = path.normalize(path.join(ROOT_DIR, pathname));
      if (!safePath.startsWith(ROOT_DIR) || !fs.existsSync(safePath) || !fs.statSync(safePath).isFile()) {
        res.writeHead(404);
        return res.end('Not Found');
      }

      const ext = path.extname(safePath).toLowerCase();
      if (pathname === '/index.html') {
        let html = fs.readFileSync(safePath, 'utf8');
        html = html.replace(/https:\/\/www\.gstatic\.com\/firebasejs\/9\.22\.0\/(firebase-[a-z-]+-compat\.js)/g, '/_qa_vendor/$1');
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
        return res.end(html);
      }

      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(safePath).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, port, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function ensureEmulatorsStarted() {
  const authUp = await isPortOpen(9099);
  const rtdbUp = await isPortOpen(9000);
  if (authUp && rtdbUp) {
    console.log('ℹ️ Reusing active Firebase Emulators (9099 / 9000)');
    return { proc: null, tempDir: null };
  }

  const fbBin = findFirebaseBin();
  if (!fbBin) {
    throw new Error('firebase-tools bin not found; start Auth(9099) & RTDB(9000) emulators first');
  }
  const origCfg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'firebase.json'), 'utf8'));
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aguila-emu-'));
  const cfgPath = path.join(tempDir, 'firebase.json');
  const rulesCopy = path.join(tempDir, 'database.rules.json');
  fs.copyFileSync(path.join(ROOT_DIR, 'database.rules.json'), rulesCopy);
  const emuCfg = {
    ...origCfg,
    database: { rules: rulesCopy },
    emulators: {
      ...(origCfg.emulators || {}),
      ui: { enabled: false },
      auth: { host: '127.0.0.1', port: 9099 },
      database: { host: '127.0.0.1', port: 9000 }
    }
  };
  fs.writeFileSync(cfgPath, JSON.stringify(emuCfg, null, 2));

  console.log('🚀 Starting offline Auth(9099) + RTDB(9000) Emulators for demo-aguila-qa...');
  const proc = spawn(process.execPath, [fbBin, 'emulators:start', '--only', 'auth,database', '--project', QA_PROJECT, '--config', cfgPath], {
    cwd: tempDir,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  proc.stdout.on('data', (d) => process.env.DEBUG_TESTS && process.stdout.write(d));
  proc.stderr.on('data', (d) => process.env.DEBUG_TESTS && process.stderr.write(d));

  await Promise.all([waitForPort(9099, 60000), waitForPort(9000, 60000)]);
  console.log('✅ Emulators listening on 127.0.0.1:9099 & 127.0.0.1:9000');
  return { proc, tempDir };
}

async function rtdbRest(method, nodePath, body = undefined, authQuery = 'auth=owner') {
  const clean = String(nodePath || '').replace(/^\/+|\/+$/g, '');
  const isOwner = authQuery === 'auth=owner';
  const url = isOwner
    ? `http://${RTDB_HOST}/${clean}.json?ns=${QA_NS}`
    : `http://${RTDB_HOST}/${clean}.json?ns=${QA_NS}&${authQuery}`;
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  // El emulador RTDB acepta credenciales de administrador con el token especial "owner" en el header
  if (isOwner) headers.Authorization = 'Bearer owner';
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, ok: res.ok, body: json, raw: text };
}

async function createOrSignInQaUser() {
  // Try sign-up; if exists, sign-in
  const signUpRes = await fetch(`http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-aguila-qa-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: QA_EMAIL, password: QA_PASS, returnSecureToken: true })
  });
  let data = await signUpRes.json();
  if (!signUpRes.ok) {
    const signInRes = await fetch(`http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-aguila-qa-api-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: QA_EMAIL, password: QA_PASS, returnSecureToken: true })
    });
    data = await signInRes.json();
    if (!signInRes.ok) throw new Error(`Auth Emulator signIn failed: ${JSON.stringify(data)}`);
  }
  return { uid: data.localId, idToken: data.idToken };
}

// Lightweight CDP WebSocket client using Node 24 built-in globalThis.WebSocket
class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++;
    const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }
  close() {
    try { this.ws?.close(); } catch {}
  }
}

async function launchChromeCdp() {
  if (!fs.existsSync(CHROME_EXE)) throw new Error(`Chrome not found at ${CHROME_EXE}`);
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aguila-chrome-'));
  const proc = spawn(CHROME_EXE, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    'about:blank'
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  const wsUrl = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Chrome CDP wsUrl timeout')), 20000);
    const onData = (chunk) => {
      const s = chunk.toString();
      const m = s.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timeout);
        resolve(m[1]);
      }
    };
    proc.stderr.on('data', onData);
    proc.stdout.on('data', onData);
    proc.on('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Chrome exited early with code ${code}`));
    });
  });

  const cdp = new CdpClient(wsUrl);
  await cdp.connect();
  return { proc, cdp, profileDir };
}

async function evalInSession(cdp, sessionId, expression, { retries = 6 } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await cdp.send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true
      }, sessionId);
      if (res.exceptionDetails) {
        const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text || JSON.stringify(res.exceptionDetails);
        throw new Error(`Browser eval exception: ${desc}`);
      }
      return res.result?.value;
    } catch (err) {
      const msg = String(err?.message || err);
      const transient = /Execution context was destroyed|Cannot find context|Inspected target navigated/i.test(msg);
      if (!transient || attempt >= retries) throw err;
      await new Promise((r) => setTimeout(r, 700));
    }
  }
}

async function run() {
  let emu = { proc: null, tempDir: null };
  let httpSrv = null;
  let chrome = null;

  try {
    emu = await ensureEmulatorsStarted();
    httpSrv = await startLocalHttpServer();
    console.log(`🌐 Local QA HTTP Server: ${httpSrv.baseUrl}/?qa=1`);

    const user = await createOrSignInQaUser();

    // Seed clean QA database (det 99922) via admin owner auth
    const now = Date.now();
    const startOfToday = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), new Date(now).getDate(), 11, 0, 0).getTime();

    const seedMovs = {};
    for (let i = 0; i < 312; i++) {
      seedMovs[`hist-${String(i).padStart(3, '0')}`] = {
        operationId: `hist-${String(i).padStart(3, '0')}`,
        tipo: 'salida',
        estadoOperacion: 'confirmed',
        fecha: startOfToday - ((i % 20) + 1) * 86400000,
        cajasMovidas: 1,
        piezasMovidas: 12,
        productoCodigo: `750910000${String(i % 14).padStart(3, '0')}`,
        productoNombre: `Hist ${i % 14}`
      };
    }
    seedMovs['refill-mxktmi98-mheil964'] = {
      operationId: 'refill-mxktmi98-mheil964',
      tipo: 'fallido',
      estadoOperacion: 'stock_confirmado_movimiento_pendiente',
      requiereReconciliacion: true,
      fecha: startOfToday + 1000,
      cajasMovidas: 1,
      piezasMovidas: 24,
      productoCodigo: '7500478005512',
      productoNombre: 'Crackets 135g'
    };
    seedMovs['confirmed-crackets-later'] = {
      operationId: 'confirmed-crackets-later',
      tipo: 'salida',
      estadoOperacion: 'confirmed',
      fecha: startOfToday + 5000,
      cajasMovidas: 1,
      piezasMovidas: 24,
      productoCodigo: '7500478005512',
      productoNombre: 'Crackets 135g'
    };

    const seedRes = await rtdbRest('PUT', '', {
      usuarios: {
        [user.uid]: {
          email: QA_EMAIL,
          nombre: 'QA Auditor',
          role: 'promotor',
          determinante: QA_DET,
          determinantes: { [QA_DET]: true }
        }
      },
      productos: {
        [QA_DET]: {
          '7501000111222': {
            nombre: 'Marias 432g',
            marca: 'Gamesa',
            codigoBarras: '7501000111222',
            piezasPorCaja: 12,
            stockTotal: 10,
            totalCajas: 10,
            totalPiezas: 120,
            stock: 10,
            fechaActualizacion: now - 10000,
            lotes: {
              lot1: { bodega: '📥 Recepción', fechaCaducidad: 'sin-fecha', stock: 10, actualizado: now - 10000 }
            }
          },
          '7500478005512': {
            nombre: 'Crackets 135g',
            marca: 'Gamesa',
            codigoBarras: '7500478005512',
            piezasPorCaja: 24,
            stockTotal: 4,
            totalCajas: 4,
            totalPiezas: 96,
            stock: 4,
            fechaActualizacion: now - 10000,
            lotes: {
              lot1: { bodega: 'Galleta 1', fechaCaducidad: '2027-01-01', stock: 4, actualizado: now - 10000 }
            }
          }
        }
      },
      movimientos: { [QA_DET]: seedMovs }
    });
    assert.strictEqual(seedRes.ok, true, `RTDB seed failed: ${seedRes.raw}`);

    // -----------------------------------------------------------------------
    // 12A: Direct Emulator database.rules.json verification
    // -----------------------------------------------------------------------
    console.log('  ▶ [TIER 12A] Verifying live database.rules.json (operacionesAplicadas allowed, closed fallido immutable, cross-det denied)...');
    const ruleAllowed = await rtdbRest('PATCH', `productos/${QA_DET}/7501000111222/operacionesAplicadas`, {
      'qa-rule-op-1': { ts: now, tipo: 'recepcion', deltaCajas: 0 }
    }, `auth=${user.idToken}`);
    assert.strictEqual(ruleAllowed.ok, true, `database.rules.json debe permitir operacionesAplicadas: ${ruleAllowed.raw}`);
    await rtdbRest('DELETE', `productos/${QA_DET}/7501000111222/operacionesAplicadas/qa-rule-op-1`);

    const ruleClosedFallido = await rtdbRest('PATCH', `movimientos/${QA_DET}/refill-mxktmi98-mheil964`, {
      tipo: 'cancelado'
    }, `auth=${user.idToken}`);
    assert.strictEqual(ruleClosedFallido.ok, false, 'database.rules.json:105 debe bloquear mutacion de fallido');
    assert.ok(ruleClosedFallido.status === 401 || ruleClosedFallido.status === 403);

    const ruleCrossDet = await rtdbRest('PUT', `movimientos/5232/hack-op`, {
      tipo: 'salida', cajasMovidas: 1, fecha: now
    }, `auth=${user.idToken}`);
    assert.strictEqual(ruleCrossDet.ok, false, 'Escritura cross-determinante debe rechazarse');
    console.log('✅ [PASS] Tier 12A');

    // -----------------------------------------------------------------------
    // 12B: Real Headless Chrome Multi-Tab Race + Crackets UX + >300 Parity
    // -----------------------------------------------------------------------
    console.log('  ▶ [TIER 12B] Booting Headless Chrome (2 real tabs at 127.0.0.1/?qa=1)...');
    chrome = await launchChromeCdp();
    const { cdp } = chrome;

    const appUrl = `${httpSrv.baseUrl}/?qa=1`;
    const t1 = await cdp.send('Target.createTarget', { url: appUrl });
    const t2 = await cdp.send('Target.createTarget', { url: appUrl });
    const s1 = (await cdp.send('Target.attachToTarget', { targetId: t1.targetId, flatten: true })).sessionId;
    const s2 = (await cdp.send('Target.attachToTarget', { targetId: t2.targetId, flatten: true })).sessionId;

    await cdp.send('Runtime.enable', {}, s1);
    await cdp.send('Runtime.enable', {}, s2);

    const waitReadyExpr = `(async () => {
      const deadline = Date.now() + 25000;
      while (Date.now() < deadline) {
        if (window.firebaseAuth && window.firebaseDB && window.QA_RUNTIME_READY && typeof window.loadAguilaAppModules === 'function') {
          await window.QA_RUNTIME_READY;
          if (!window.firebaseAuth.currentUser) {
            await window.firebaseAuth.signInWithEmailAndPassword(${JSON.stringify(QA_EMAIL)}, ${JSON.stringify(QA_PASS)});
          }
          await window.loadAguilaAppModules();
          const modDeadline = Date.now() + 15000;
          while (Date.now() < modDeadline) {
            if (window.handleRefillSubmitSafe && window.loadRefillsToday && window.loadStats && window.buildAnalyticsProductRefillList) return true;
            await new Promise(r => setTimeout(r, 100));
          }
          return { modulesMissing: {
            handleRefillSubmitSafe: typeof window.handleRefillSubmitSafe,
            loadRefillsToday: typeof window.loadRefillsToday,
            loadStats: typeof window.loadStats,
            buildAnalyticsProductRefillList: typeof window.buildAnalyticsProductRefillList
          } };
        }
        await new Promise(r => setTimeout(r, 100));
      }
      return { bootMissing: {
        firebaseAuth: Boolean(window.firebaseAuth), firebaseDB: Boolean(window.firebaseDB),
        qaReady: Boolean(window.QA_RUNTIME_READY), loader: typeof window.loadAguilaAppModules,
        qaStatus: window.QA_RUNTIME?.state?.status || window.QA_RUNTIME?.status || null,
        href: location.href
      } };
    })()`;

    const [ready1, ready2] = await Promise.all([
      evalInSession(cdp, s1, waitReadyExpr),
      evalInSession(cdp, s2, waitReadyExpr)
    ]);
    assert.strictEqual(ready1, true, `Tab 1 no completó boot QA: ${JSON.stringify(ready1)}`);
    assert.strictEqual(ready2, true, `Tab 2 no completó boot QA: ${JSON.stringify(ready2)}`);

    // Authenticate Tab 1 & initialize state cleanly across both tabs
    const signInExpr = `(async () => {
      await window.firebaseAuth.signInWithEmailAndPassword(${JSON.stringify(QA_EMAIL)}, ${JSON.stringify(QA_PASS)});
      window.PROFILE_STATE = Object.assign(window.PROFILE_STATE || {}, { determinante: ${JSON.stringify(QA_DET)}, nombre: 'QA Auditor', role: 'promotor' });
      window.INVENTORY_CORE.determinante = ${JSON.stringify(QA_DET)};
      window.INVENTORY_STATE.determinante = ${JSON.stringify(QA_DET)};
      if (window.ANALYTICS_STATE) window.ANALYTICS_STATE.determinante = ${JSON.stringify(QA_DET)};
      await window.cargarInventario?.();
      return window.firebaseAuth.currentUser?.uid || null;
    })()`;

    const uid1 = await evalInSession(cdp, s1, signInExpr);
    assert.strictEqual(uid1, user.uid);
    // Sync Tab 2 auth/profile context
    await evalInSession(cdp, s2, `(async () => {
      if (!window.firebaseAuth.currentUser) {
        await window.firebaseAuth.signInWithEmailAndPassword(${JSON.stringify(QA_EMAIL)}, ${JSON.stringify(QA_PASS)});
      }
      window.PROFILE_STATE = Object.assign(window.PROFILE_STATE || {}, { determinante: ${JSON.stringify(QA_DET)}, nombre: 'QA Auditor', role: 'promotor' });
      window.INVENTORY_CORE.determinante = ${JSON.stringify(QA_DET)};
      window.INVENTORY_STATE.determinante = ${JSON.stringify(QA_DET)};
      if (window.ANALYTICS_STATE) window.ANALYTICS_STATE.determinante = ${JSON.stringify(QA_DET)};
      window.APP_STATE = window.APP_STATE || {};
      if (typeof window.switchTab === 'function') window.switchTab('refills-today');
      window.APP_STATE.activeTab = 'refills-today';
      document.getElementById('tab-refills-today')?.classList.remove('hidden');
      await window.loadRefillsToday(true);
      await new Promise(r => setTimeout(r, 400));
      return true;
    })()`);

    // Trigger concurrent submit on Tab 1 + retryPendingRefillOperations on Tab 2
    const prepTab1 = await evalInSession(cdp, s1, `(async () => {
      window.setRefillModeSafe('reception');
      document.getElementById('refill-barcode').value = '7501000111222';
      await window.searchProductForRefillSafe('7501000111222');
      document.getElementById('refill-boxes').value = '3';
      document.getElementById('refill-pieces').value = '0';
      return true;
    })()`);
    assert.strictEqual(prepTab1, true);

    const pTab1Submit = evalInSession(cdp, s1, `window.handleRefillSubmitSafe()`);
    await new Promise((r) => setTimeout(r, 20));
    const pTab2Retry = evalInSession(cdp, s2, `window.retryPendingRefillOperations({ source: 'online', auto: true, silent: true })`);

    const [tab1Out] = await Promise.all([pTab1Submit, pTab2Retry]);
    assert.strictEqual(tab1Out.success, true, `Tab 1 submit failed in Chrome: ${JSON.stringify(tab1Out)}`);
    await new Promise((r) => setTimeout(r, 300));

    // Read real RTDB Emulator state directly
    const prodAfterRace = await rtdbRest('GET', `productos/${QA_DET}/7501000111222`);
    const movsAfterRace = await rtdbRest('GET', `movimientos/${QA_DET}`);
    assert.strictEqual(prodAfterRace.body.stockTotal, 13, `Chrome Multi-Tab RTDB stockTotal=${prodAfterRace.body.stockTotal}, esperado 13`);
    assert.ok(prodAfterRace.body.operacionesAplicadas && Object.keys(prodAfterRace.body.operacionesAplicadas).length === 1);
    const createdRecepDocs = Object.values(movsAfterRace.body).filter((m) => m.tipo === 'recepcion');
    assert.strictEqual(createdRecepDocs.length, 1, 'Solo 1 doc recepcion debe crearse');

    // Crackets Por verificar UI & ACK persistence in real Chromium DOM
    const cracketsBeforeAck = await evalInSession(cdp, s2, `(async () => {
      await new Promise(r => setTimeout(r, 300));
      const c = document.getElementById('refills-today-container');
      return {
        hasRetryBtn: Boolean(c?.querySelector('#btn-retry-pending-refills')),
        hasAckBtn: Boolean(c?.querySelector('[data-ack-recon-id="refill-mxktmi98-mheil964"]')),
        activeTab: window.APP_STATE?.activeTab,
        pendientes: (window.REFILLS_TODAY_STATE?.lastReport?.hechos?.pendientes || []).map(p => ({ id: p.operationId, estado: p.estado, reintentable: p.reintentable })),
        htmlLen: (c?.innerHTML || '').length
      };
    })()`);
    assert.strictEqual(cracketsBeforeAck.hasRetryBtn, false, `Chrome DOM: sin boton reintentar cuando solo Crackets fallido: ${JSON.stringify(cracketsBeforeAck)}`);
    assert.strictEqual(cracketsBeforeAck.hasAckBtn, true, `Chrome DOM: debe renderizar boton ack para Crackets: ${JSON.stringify(cracketsBeforeAck)}`);

    await evalInSession(cdp, s2, `(() => {
      document.querySelector('[data-ack-recon-id="refill-mxktmi98-mheil964"]')?.click();
      return true;
    })()`);
    await new Promise((r) => setTimeout(r, 150));

    const cracketsAfterAck = await evalInSession(cdp, s2, `(() => {
      const c = document.getElementById('refills-today-container');
      return Boolean(c?.querySelector('[data-ack-recon-id="refill-mxktmi98-mheil964"]'));
    })()`);
    assert.strictEqual(cracketsAfterAck, false, 'Banner Por verificar debe ocultarse localmente al hacer click');

    // Reload Tab 2 in real Chromium and confirm localStorage ACK persists across full page reload
    await cdp.send('Page.reload', { ignoreCache: true }, s2);
    await new Promise((r) => setTimeout(r, 400));
    await cdp.send('Runtime.enable', {}, s2);
    const ready2AfterReload = await evalInSession(cdp, s2, waitReadyExpr);
    assert.strictEqual(ready2AfterReload, true, `Tab 2 no re-inició tras Page.reload: ${JSON.stringify(ready2AfterReload)}`);
    const cracketsAfterReload = await evalInSession(cdp, s2, `(async () => {
      if (!window.firebaseAuth.currentUser) {
        await window.firebaseAuth.signInWithEmailAndPassword(${JSON.stringify(QA_EMAIL)}, ${JSON.stringify(QA_PASS)});
      }
      window.PROFILE_STATE = Object.assign(window.PROFILE_STATE || {}, { determinante: ${JSON.stringify(QA_DET)}, nombre: 'QA Auditor', role: 'promotor' });
      window.INVENTORY_CORE.determinante = ${JSON.stringify(QA_DET)};
      window.INVENTORY_STATE.determinante = ${JSON.stringify(QA_DET)};
      if (window.ANALYTICS_STATE) window.ANALYTICS_STATE.determinante = ${JSON.stringify(QA_DET)};
      window.APP_STATE = window.APP_STATE || {};
      if (typeof window.switchTab === 'function') window.switchTab('refills-today');
      window.APP_STATE.activeTab = 'refills-today';
      document.getElementById('tab-refills-today')?.classList.remove('hidden');
      await window.loadRefillsToday(true);
      await new Promise(r => setTimeout(r, 400));
      const c = document.getElementById('refills-today-container');
      return {
        hasRetryBtn: Boolean(c?.querySelector('#btn-retry-pending-refills')),
        hasAckBtn: Boolean(c?.querySelector('[data-ack-recon-id="refill-mxktmi98-mheil964"]'))
      };
    })()`);
    assert.strictEqual(cracketsAfterReload.hasRetryBtn, false, 'Post-reload: sin botón reintentar para Crackets');
    assert.strictEqual(cracketsAfterReload.hasAckBtn, false, 'Post-reload: ack local de Por verificar debe persistir');

    // >300 movements Datos KPI / Dropdown / Hoy parity in real Chromium
    const parity = await evalInSession(cdp, s2, `(async () => {
      await window.loadRefillsToday();
      await window.loadStats(true);
      const hoySummary = window.summarizeTodayRefills(window.REFILLS_TODAY_STATE.movimientos);
      const dropdown = window.buildAnalyticsProductRefillList({});
      return {
        kpiCajas: window.ANALYTICS_STATE.resumen.cajasMovidasHoy,
        kpiProd: window.ANALYTICS_STATE.resumen.productosDistintos,
        hoyCajas: hoySummary.totalCajas,
        hoyProd: hoySummary.productosUnicos,
        dropCajas: dropdown.totalCajas,
        dropProd: dropdown.items.length
      };
    })()`);

    assert.strictEqual(parity.kpiCajas, parity.hoyCajas, `Chrome KPI vs Hoy cajas: ${JSON.stringify(parity)}`);
    assert.strictEqual(parity.dropCajas, parity.hoyCajas, `Chrome Dropdown vs Hoy cajas: ${JSON.stringify(parity)}`);
    assert.strictEqual(parity.kpiProd, parity.hoyProd, `Chrome KPI vs Hoy prods: ${JSON.stringify(parity)}`);
    assert.strictEqual(parity.dropProd, parity.hoyProd, `Chrome Dropdown vs Hoy prods: ${JSON.stringify(parity)}`);
    console.log('✅ [PASS] Tier 12B', parity);

    console.log('\n🎉 TIER 12 (EMULATOR + MULTI-TAB CHROME CDP) PASSED 100%');
  } catch (mainErr) {
    console.error('❌ [TIER 12 FAIL - causa original]', mainErr?.stack || mainErr?.message || mainErr);
    process.exitCode = 1;
  } finally {
    try { chrome?.cdp?.close(); } catch {}
    try { chrome?.proc?.kill(); } catch {}
    try { httpSrv?.server?.close(); } catch {}
    try { emu?.proc?.kill(); } catch {}
    // Chrome en Windows tarda en soltar archivos del perfil; la limpieza nunca debe tapar el resultado real
    await new Promise((r) => setTimeout(r, 1500));
    for (const dir of [chrome?.profileDir, emu?.tempDir]) {
      if (!dir) continue;
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (cleanupErr) {
        console.warn(`⚠️ No se pudo borrar carpeta temporal ${dir}: ${cleanupErr.code || cleanupErr.message}`);
      }
    }
  }
}

run().then(() => process.exit(process.exitCode || 0)).catch((err) => {
  console.error('❌ [TIER 12 FAIL]', err?.stack || err?.message || err);
  process.exit(1);
});
