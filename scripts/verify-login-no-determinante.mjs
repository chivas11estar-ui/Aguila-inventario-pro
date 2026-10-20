// ============================================================
// Automated Verification Script for R1: Login without Determinante
// Verifies HTML structure, JS syntax, and runtime login/state flow
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const appDir = path.resolve(__dirname, '..');

console.log('🔍 [1/4] Verificando que index.html no solicite ni exija "determinante" en el login...');
const indexHtml = fs.readFileSync(path.join(appDir, 'index.html'), 'utf8');
assert.equal(
  indexHtml.includes('id="login-determinante"'),
  false,
  'El input #login-determinante no debe existir en index.html'
);
console.log('  ✅ index.html libre del campo #login-determinante');

console.log('🔍 [2/4] Verificando sintaxis de todos los módulos JS de la aplicación...');
const jsFiles = fs
  .readdirSync(appDir)
  .filter((f) => f.endsWith('.js'));

for (const file of jsFiles) {
  execFileSync(process.execPath, ['--check', path.join(appDir, file)], { stdio: 'pipe' });
}
console.log(`  ✅ ${jsFiles.length} archivos JS verificados sin errores de sintaxis`);

console.log('🔍 [3/4] Ejecutando pruebas de flujo de login sin "determinante" (login.js + qa-runtime.js)...');

function createTestEnvironment(mockProfile = {}) {
  const storage = new Map();
  const elements = new Map();

  const makeEl = (id, initial = {}) => ({
    id,
    value: initial.value ?? '',
    disabled: false,
    textContent: initial.textContent ?? '',
    innerText: initial.innerText ?? '',
    dataset: {},
    style: { display: initial.display ?? 'block' },
    classList: {
      _set: new Set(initial.classes || []),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      contains(c) { return this._set.has(c); }
    },
    addEventListener() {},
    appendChild() {},
    reset() {}
  });

  elements.set('login-email', makeEl('login-email', { value: 'promotor@aguila.com' }));
  elements.set('login-password', makeEl('login-password', { value: 'Secret123!' }));
  elements.set('btn-login', makeEl('btn-login', { textContent: 'Acceder al Sistema' }));
  elements.set('auth-setup', makeEl('auth-setup', { display: 'block' }));
  elements.set('app-container', makeEl('app-container', { display: 'none' }));
  elements.set('user-info', makeEl('user-info'));
  elements.set('login-form', makeEl('login-form'));
  elements.set('register-form', makeEl('register-form', { classes: ['hidden'] }));
  elements.set('forgot-password-form', makeEl('forgot-password-form', { classes: ['hidden'] }));

  const dbWrites = [];
  let currentProfile = structuredClone(mockProfile);

  const firebaseMock = {
    auth() {
      return {
        currentUser: { uid: 'uid-test-123', email: 'promotor@aguila.com' },
        async signInWithEmailAndPassword(email, password) {
          return {
            user: {
              uid: 'uid-test-123',
              email,
              async getIdTokenResult() {
                return { claims: {} };
              }
            }
          };
        },
        async signOut() {},
        onAuthStateChanged() {}
      };
    },
    database() {
      return {
        ref(refPath = '') {
          return {
            async once() {
              if (refPath === 'usuarios/uid-test-123') {
                return { val: () => currentProfile };
              }
              return { val: () => null };
            },
            async set(val) {
              dbWrites.push({ path: refPath, val });
            },
            off() {}
          };
        }
      };
    }
  };

  const sandbox = {
    console,
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    Date,
    Promise,
    JSON,
    Number,
    String,
    Boolean,
    Object,
    Array,
    RegExp,
    Error,
    Math,
    URLSearchParams,
    CustomEvent: class CustomEvent { constructor(type) { this.type = type; } },
    Event: class Event { constructor(type) { this.type = type; } },
    navigator: { onLine: true },
    location: { hostname: 'example.com', search: '' },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k)
    },
    document: {
      readyState: 'complete',
      documentElement: { classList: { add() {}, remove() {} } },
      getElementById: (id) => elements.get(id) || null,
      querySelector: () => null,
      addEventListener: () => {}
    },
    firebase: firebaseMock,
    confirm: () => true,
    dispatchEvent: () => {},
    addEventListener: () => {},
    loadInventory: () => { sandbox.__inventoryLoaded = true; },
    loadStats: () => { sandbox.__statsLoaded = true; }
  };
  sandbox.window = sandbox;
  sandbox.global = sandbox;

  vm.createContext(sandbox);

  const qaCode = fs.readFileSync(path.join(appDir, 'qa-runtime.js'), 'utf8');
  const loginCode = fs.readFileSync(path.join(appDir, 'login.js'), 'utf8');
  const authCode = fs.readFileSync(path.join(appDir, 'auth.js'), 'utf8');

  vm.runInContext(qaCode, sandbox, { filename: 'qa-runtime.js' });
  vm.runInContext(loginCode, sandbox, { filename: 'login.js' });
  vm.runInContext(authCode, sandbox, { filename: 'auth.js' });

  return { sandbox, elements, storage, dbWrites };
}

// Case A: User profile has NO determinante at all -> uses safe empty default ''
{
  const { sandbox, elements } = createTestEnvironment({
    email: 'promotor@aguila.com',
    nombrePromotor: 'Juan Pérez'
  });

  const res = await sandbox.loginWithDeterminante('promotor@aguila.com', 'Secret123!');
  assert.equal(res.success, true, 'Login sin determinante debe ser exitoso');
  assert.equal(res.user.determinante, '', 'Determinante debe tener valor seguro vacío por defecto');
  assert.equal(sandbox.isSessionValid(), true, 'La sesión debe ser válida incluso con determinante vacío');

  await sandbox.handleLogin({ preventDefault() {} });
  assert.equal(sandbox.PROFILE_STATE.determinante, '', 'PROFILE_STATE.determinante debe ser ""');
  assert.equal(sandbox.INVENTORY_STATE.determinante, '', 'INVENTORY_STATE.determinante debe ser ""');
  assert.equal(sandbox.INVENTORY_CORE.determinante, '', 'INVENTORY_CORE.determinante debe ser ""');
  assert.equal(sandbox.ANALYTICS_STATE.determinante, '', 'ANALYTICS_STATE.determinante debe ser ""');
  assert.equal(sandbox.inventoryStore.determinante, '', 'inventoryStore.determinante debe ser ""');
  assert.equal(elements.get('app-container').style.display, 'flex', 'La aplicación debe mostrarse tras iniciar sesión');
  console.log('  ✅ Caso A superado: Perfil sin determinante usa "" como fallback seguro y abre la app sin errores');
}

// Case B: User profile has determinante in database -> resolves automatically without asking at login
{
  const { sandbox, elements } = createTestEnvironment({
    email: 'promotor@aguila.com',
    nombrePromotor: 'María López',
    determinantes: { '5232': true }
  });

  await sandbox.handleLogin({ preventDefault() {} });
  assert.equal(sandbox.PROFILE_STATE.determinante, '5232', 'Debe recuperar determinante del perfil en RTDB');
  assert.equal(sandbox.INVENTORY_CORE.determinante, '5232', 'INVENTORY_CORE.determinante debe sincronizarse');
  assert.equal(sandbox.isSessionValid(), true, 'Sesión local válida');
  assert.equal(elements.get('app-container').style.display, 'flex', 'Vista principal activada');
  assert.equal(sandbox.__inventoryLoaded, true, 'Debe disparar carga de inventario automáticamente');
  console.log('  ✅ Caso B superado: Perfil con determinante en RTDB se resuelve automáticamente sin pedirlo en login');
}

console.log('🔍 [4/4] Todas las verificaciones automatizadas pasaron exitosamente.');
