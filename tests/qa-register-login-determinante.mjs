/**
 * ÁGUILA INVENTARIO PRO — SUITE DE PRUEBAS DE REGISTRO E INICIO DE SESIÓN
 * Verifica:
 * 1. Campo de determinante en #register-form y ausencia en #login-form.
 * 2. Validación obligatoria de determinante (3-8 caracteres alfanuméricos normalizados).
 * 3. Rechazo de registros sin determinante o con formato inválido (sin crear usuario).
 * 4. Persistencia en usuarios/{uid} de determinante y determinantes/{codigo}: true.
 * 5. Acceso directo a la app tras registro (#app-container visible, PROFILE_STATE e INVENTORY_CORE inicializados).
 * 6. Inicio de sesión posterior con solo email y contraseña, recuperando la determinante del perfil.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

console.log('🧪 Iniciando Suite de Pruebas: Registro con Determinante & Inicio de Sesión...\n');

// -----------------------------------------------------------------------------
// PRUEBA 1: Validación Estructural de Formularios en index.html
// -----------------------------------------------------------------------------
function testHtmlStructure() {
  console.log('▶ Prueba 1: Estructura HTML de #register-form y #login-form en index.html');
  const htmlPath = path.join(rootDir, 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');

  // 1. Extraer #register-form
  const registerFormMatch = html.match(/<form[^>]*id=["']register-form["'][^>]*>([\s\S]*?)<\/form>/i);
  assert.ok(registerFormMatch, '#register-form debe existir en index.html');
  const registerFormHtml = registerFormMatch[1];

  // 2. Verificar campo de determinante en #register-form
  assert.ok(
    /id=["']register-determinante["']/i.test(registerFormHtml),
    '#register-form debe incluir un campo con id="register-determinante"'
  );
  assert.ok(
    /<input[^>]*id=["']register-determinante["'][^>]*required/i.test(registerFormHtml) ||
    /<input[^>]*required[^>]*id=["']register-determinante["']/i.test(registerFormHtml),
    'El campo #register-determinante debe ser obligatorio (required)'
  );
  assert.ok(
    /minlength=["']3["']/i.test(registerFormHtml),
    'El campo #register-determinante debe tener minlength="3"'
  );
  assert.ok(
    /maxlength=["']8["']/i.test(registerFormHtml),
    'El campo #register-determinante debe tener maxlength="8"'
  );

  // 3. Extraer #login-form
  const loginFormMatch = html.match(/<form[^>]*id=["']login-form["'][^>]*>([\s\S]*?)<\/form>/i);
  assert.ok(loginFormMatch, '#login-form debe existir en index.html');
  const loginFormHtml = loginFormMatch[1];

  // 4. Verificar que #login-form NO solicita la determinante
  assert.ok(
    !/id=["'](?:login-)?determinante["']/i.test(loginFormHtml),
    '#login-form NO debe contener campo para la determinante'
  );
  assert.ok(
    /id=["']login-email["']/i.test(loginFormHtml),
    '#login-form debe contener el campo login-email'
  );
  assert.ok(
    /id=["']login-password["']/i.test(loginFormHtml),
    '#login-form debe contener el campo login-password'
  );

  console.log('  ✅ [PASS] #register-form incluye determinante obligatoria (3-8 caracteres) y #login-form no la pide.\n');
}

// -----------------------------------------------------------------------------
// Helper para crear el entorno simulado (DOM, LocalStorage y Firebase Mock)
// -----------------------------------------------------------------------------
function createTestHarness() {
  const harnessHooks = { mockDatabaseWriteError: null };
  const store = {};
  const authUsers = new Map();
  const toasts = [];
  const events = {};

  // Mock Storage
  const localStorageMock = (() => {
    let memory = {};
    return {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(memory, k) ? memory[k] : null),
      setItem: (k, v) => { memory[k] = String(v); },
      removeItem: (k) => { delete memory[k]; },
      clear: () => { memory = {}; },
      _getMemory: () => memory
    };
  })();

  // Mock DOM Elements
  class MockElement {
    constructor(id, tagName = 'div') {
      this.id = id;
      this.tagName = tagName.toUpperCase();
      this.value = '';
      this.textContent = '';
      this.innerText = '';
      const classes = new Set();
      this.classList = {
        add: (...tokens) => tokens.forEach((t) => classes.add(t)),
        remove: (...tokens) => tokens.forEach((t) => classes.delete(t)),
        contains: (token) => classes.has(token),
        toggle: (token) => {
          if (classes.has(token)) {
            classes.delete(token);
            return false;
          }
          classes.add(token);
          return true;
        }
      };
      this.style = {};
      this.disabled = false;
      this.dataset = {};
      this.listeners = {};
      this.children = [];
    }
    addEventListener(evt, fn) {
      this.listeners[evt] = this.listeners[evt] || [];
      this.listeners[evt].push(fn);
    }
    async dispatchEvent(evt) {
      const type = typeof evt === 'string' ? evt : evt.type;
      const fns = this.listeners[type] || [];
      for (const fn of fns) {
        await fn(evt);
      }
    }
    reset() {
      this.value = '';
      for (const child of this.children) {
        child.value = '';
      }
    }
    appendChild(child) {
      this.children.push(child);
    }
    remove() {}
  }

  // Pre-crear elementos estándar de la app
  const elements = {
    'auth-setup': new MockElement('auth-setup', 'section'),
    'app-container': new MockElement('app-container', 'section'),
    'login-form': new MockElement('login-form', 'form'),
    'login-email': new MockElement('login-email', 'input'),
    'login-password': new MockElement('login-password', 'input'),
    'btn-login': new MockElement('btn-login', 'button'),
    'register-form': new MockElement('register-form', 'form'),
    'register-email': new MockElement('register-email', 'input'),
    'register-password': new MockElement('register-password', 'input'),
    'register-invite-code': new MockElement('register-invite-code', 'input'),
    'register-promoter-name': new MockElement('register-promoter-name', 'input'),
    'register-determinante': new MockElement('register-determinante', 'input'),
    'btn-register': new MockElement('btn-register', 'button'),
    'forgot-password-form': new MockElement('forgot-password-form', 'form'),
    'forgot-email': new MockElement('forgot-email', 'input'),
    'user-info': new MockElement('user-info', 'div'),
    'show-register': new MockElement('show-register', 'a'),
    'show-login': new MockElement('show-login', 'a'),
    'show-forgot-password': new MockElement('show-forgot-password', 'a'),
    'show-login-from-forgot': new MockElement('show-login-from-forgot', 'a'),
    'btn-logout': new MockElement('btn-logout', 'button')
  };

  elements['register-form'].classList.add('hidden');
  elements['forgot-password-form'].classList.add('hidden');

  elements['register-form'].appendChild(elements['register-email']);
  elements['register-form'].appendChild(elements['register-password']);
  elements['register-form'].appendChild(elements['register-invite-code']);
  elements['register-form'].appendChild(elements['register-promoter-name']);
  elements['register-form'].appendChild(elements['register-determinante']);
  elements['register-form'].appendChild(elements['btn-register']);

  elements['login-form'].appendChild(elements['login-email']);
  elements['login-form'].appendChild(elements['login-password']);
  elements['login-form'].appendChild(elements['btn-login']);

  elements['auth-setup'].style.display = 'block';
  elements['app-container'].style.display = 'none';

  const documentMock = {
    getElementById: (id) => elements[id] || null,
    querySelector: (sel) => {
      if (sel === '#register-form button[type="submit"]') return elements['btn-register'];
      if (sel === '#login-form button[type="submit"]') return elements['btn-login'];
      if (sel === '.toast-container') return elements['toast-container'] || null;
      return null;
    },
    createElement: (tag) => new MockElement('', tag),
    documentElement: {
      classList: {
        add: () => {},
        remove: () => {}
      }
    },
    addEventListener: (evt, fn) => {
      events[evt] = events[evt] || [];
      events[evt].push(fn);
    }
  };

  // Mock Firebase
  let currentAuthUser = null;
  const authStateListeners = [];

  const firebaseAuthMock = {
    get currentUser() {
      return currentAuthUser;
    },
    createUserWithEmailAndPassword: async (email, password) => {
      if (authUsers.has(email)) {
        const err = new Error('The email address is already in use by another account.');
        err.code = 'auth/email-already-in-use';
        throw err;
      }
      const uid = 'uid_' + Buffer.from(email).toString('hex').slice(0, 10);
      const user = {
        uid,
        email,
        getIdTokenResult: async () => ({ claims: {} }),
        delete: async () => {
          authUsers.delete(email);
          if (currentAuthUser?.uid === uid) currentAuthUser = null;
        }
      };
      authUsers.set(email, { user, password });
      currentAuthUser = user;
      authStateListeners.forEach((fn) => fn(user));
      return { user };
    },
    signInWithEmailAndPassword: async (email, password) => {
      const record = authUsers.get(email);
      if (!record || record.password !== password) {
        const err = new Error('Invalid credentials');
        err.code = 'auth/invalid-credential';
        throw err;
      }
      currentAuthUser = record.user;
      authStateListeners.forEach((fn) => fn(record.user));
      return { user: record.user };
    },
    signOut: async () => {
      currentAuthUser = null;
      authStateListeners.forEach((fn) => fn(null));
    },
    onAuthStateChanged: (cb) => {
      authStateListeners.push(cb);
    }
  };

  function getRef(pathStr) {
    const cleanPath = (pathStr || '').replace(/^\/+|\/+$/g, '');
    return {
      once: async () => {
        let val = null;
        if (store[cleanPath] !== undefined) {
          val = JSON.parse(JSON.stringify(store[cleanPath]));
        } else {
          // Check if nested path exists
          const parts = cleanPath.split('/');
          let curr = store;
          let found = true;
          for (const p of parts) {
            if (curr && curr[p] !== undefined) {
              curr = curr[p];
            } else {
              found = false;
              break;
            }
          }
          if (found) val = JSON.parse(JSON.stringify(curr));
        }
        return {
          exists: () => val !== null && val !== undefined,
          val: () => val
        };
      },
      set: async (val) => {
        if (harnessHooks.mockDatabaseWriteError) {
          throw harnessHooks.mockDatabaseWriteError;
        }
        const copy = JSON.parse(JSON.stringify(val));
        store[cleanPath] = copy;
        const parts = cleanPath.split('/');
        let curr = store;
        for (let i = 0; i < parts.length - 1; i++) {
          curr[parts[i]] = curr[parts[i]] || {};
          curr = curr[parts[i]];
        }
        curr[parts[parts.length - 1]] = copy;
      },
      update: async (updates) => {
        store[cleanPath] = Object.assign(store[cleanPath] || {}, JSON.parse(JSON.stringify(updates)));
      },
      off: () => {}
    };
  }

  const firebaseDatabaseMock = {
    ref: (p) => getRef(p)
  };

  const firebaseMock = {
    auth: () => firebaseAuthMock,
    database: () => firebaseDatabaseMock
  };

  const fakeWindow = {
    console,
    setTimeout,
    clearTimeout,
    Date,
    Buffer,
    RegExp,
    Array,
    Object,
    String,
    Number,
    Boolean,
    JSON,
    Promise,
    document: documentMock,
    localStorage: localStorageMock,
    firebase: firebaseMock,
    navigator: { onLine: true },
    CustomEvent: class CustomEvent { constructor(type) { this.type = type; } },
    Event: class Event { constructor(type) { this.type = type; } },
    dispatchEvent: () => {},
    showToast: (msg, type) => {
      toasts.push({ msg, type });
      console.log(`    [TOAST ${type}] ${msg}`);
    },
    getLocalISOString: () => '2026-10-20T03:30:00.000Z'
  };
  fakeWindow.window = fakeWindow;

  // Cargar módulos en VM
  const loginCode = fs.readFileSync(path.join(rootDir, 'login.js'), 'utf8');
  const authCode = fs.readFileSync(path.join(rootDir, 'auth.js'), 'utf8');

  vm.runInNewContext(loginCode, fakeWindow);
  vm.runInNewContext(authCode, fakeWindow);

  // Ejecutar DOMContentLoaded si está registrado
  const dclFns = events['DOMContentLoaded'] || [];
  for (const fn of dclFns) {
    fn();
  }

  return {
    window: fakeWindow,
    elements,
    store,
    authUsers,
    toasts,
    localStorageMock,
    hooks: harnessHooks
  };
}

// -----------------------------------------------------------------------------
// PRUEBA 2: Validación y Rechazo de Registros Inválidos
// -----------------------------------------------------------------------------
async function testRegistrationValidation() {
  console.log('▶ Prueba 2: Validación estricta de determinante en el registro');

  // Caso 2.1: Determinante vacía
  {
    const harness = createTestHarness();
    const { elements, window, authUsers, toasts } = harness;

    elements['register-email'].value = 'promotor@aguila.com';
    elements['register-password'].value = 'clave123';
    elements['register-invite-code'].value = 'INVITE2026';
    elements['register-promoter-name'].value = 'Carlos Promotor';
    elements['register-determinante'].value = '';

    await window.handleRegister();

    assert.equal(authUsers.size, 0, 'No debe crearse usuario en Auth si determinante está vacía');
    assert.ok(
      toasts.some((t) => t.type === 'error' && /determinante/i.test(t.msg)),
      'Debe mostrar mensaje de error solicitando la determinante'
    );
    console.log('  ✅ [PASS] Registro rechazado por determinante vacía sin crear usuario.');
  }

  // Caso 2.2: Determinante con solo espacios
  {
    const harness = createTestHarness();
    const { elements, window, authUsers, toasts } = harness;

    elements['register-email'].value = 'promotor@aguila.com';
    elements['register-password'].value = 'clave123';
    elements['register-invite-code'].value = 'INVITE2026';
    elements['register-promoter-name'].value = 'Carlos Promotor';
    elements['register-determinante'].value = '     ';

    await window.handleRegister();

    assert.equal(authUsers.size, 0, 'No debe crearse usuario si determinante tiene solo espacios');
    assert.ok(
      toasts.some((t) => t.type === 'error' && /determinante/i.test(t.msg)),
      'Debe mostrar mensaje de error para determinante vacía con espacios'
    );
    console.log('  ✅ [PASS] Registro rechazado por determinante con espacios sin crear usuario.');
  }

  // Caso 2.3: Determinante menor a 3 caracteres (ej: "12")
  {
    const harness = createTestHarness();
    const { elements, window, authUsers, toasts } = harness;

    elements['register-email'].value = 'promotor@aguila.com';
    elements['register-password'].value = 'clave123';
    elements['register-invite-code'].value = 'INVITE2026';
    elements['register-promoter-name'].value = 'Carlos Promotor';
    elements['register-determinante'].value = '12';

    await window.handleRegister();

    assert.equal(authUsers.size, 0, 'No debe crearse usuario si determinante tiene menos de 3 caracteres');
    assert.ok(
      toasts.some((t) => t.type === 'error' && /3 y 8 caracteres/i.test(t.msg)),
      'Debe mostrar mensaje de error indicando límite entre 3 y 8 caracteres'
    );
    console.log('  ✅ [PASS] Registro rechazado por longitud < 3 ("12").');
  }

  // Caso 2.4: Determinante mayor a 8 caracteres (ej: "123456789")
  {
    const harness = createTestHarness();
    const { elements, window, authUsers, toasts } = harness;

    elements['register-email'].value = 'promotor@aguila.com';
    elements['register-password'].value = 'clave123';
    elements['register-invite-code'].value = 'INVITE2026';
    elements['register-promoter-name'].value = 'Carlos Promotor';
    elements['register-determinante'].value = '123456789';

    await window.handleRegister();

    assert.equal(authUsers.size, 0, 'No debe crearse usuario si determinante tiene más de 8 caracteres');
    assert.ok(
      toasts.some((t) => t.type === 'error' && /3 y 8 caracteres/i.test(t.msg)),
      'Debe mostrar mensaje de error indicando límite entre 3 y 8 caracteres'
    );
    console.log('  ✅ [PASS] Registro rechazado por longitud > 8 ("123456789").');
  }

  // Caso 2.5: Determinante con caracteres no alfanuméricos (ej: "TIENDA@1")
  {
    const harness = createTestHarness();
    const { elements, window, authUsers, toasts } = harness;

    elements['register-email'].value = 'promotor@aguila.com';
    elements['register-password'].value = 'clave123';
    elements['register-invite-code'].value = 'INVITE2026';
    elements['register-promoter-name'].value = 'Carlos Promotor';
    elements['register-determinante'].value = 'TIENDA@1';

    await window.handleRegister();

    assert.equal(authUsers.size, 0, 'No debe crearse usuario con caracteres especiales en determinante');
    assert.ok(
      toasts.some((t) => t.type === 'error' && /3 y 8 caracteres alfanuméricos/i.test(t.msg)),
      'Debe indicar que solo se permiten caracteres alfanuméricos'
    );
    console.log('  ✅ [PASS] Registro rechazado por caracteres especiales ("TIENDA@1").');
  }

  // Caso 2.6: Determinante con solo guiones o espacios y guiones (ej: "- - -")
  {
    const harness = createTestHarness();
    const { elements, window, authUsers, toasts } = harness;

    elements['register-email'].value = 'promotor@aguila.com';
    elements['register-password'].value = 'clave123';
    elements['register-invite-code'].value = 'INVITE2026';
    elements['register-promoter-name'].value = 'Carlos Promotor';
    elements['register-determinante'].value = '- - -';

    await window.handleRegister();

    assert.equal(authUsers.size, 0, 'No debe crearse usuario si determinante tiene solo guiones y espacios');
    assert.ok(
      toasts.some((t) => t.type === 'error' && /3 y 8 caracteres alfanuméricos/i.test(t.msg)),
      'Debe rechazar determinante vacía tras remover guiones'
    );
    console.log('  ✅ [PASS] Registro rechazado por determinante con solo guiones ("- - -").');
  }

  // Caso 2.7: Determinante que tras normalizar resulta < 3 caracteres (ej: " - 12 - ")
  {
    const harness = createTestHarness();
    const { elements, window, authUsers, toasts } = harness;

    elements['register-email'].value = 'promotor@aguila.com';
    elements['register-password'].value = 'clave123';
    elements['register-invite-code'].value = 'INVITE2026';
    elements['register-promoter-name'].value = 'Carlos Promotor';
    elements['register-determinante'].value = ' - 12 - ';

    await window.handleRegister();

    assert.equal(authUsers.size, 0, 'No debe crearse usuario con longitud efectiva < 3');
    assert.ok(
      toasts.some((t) => t.type === 'error' && /3 y 8 caracteres/i.test(t.msg)),
      'Debe indicar error de longitud entre 3 y 8 caracteres'
    );
    console.log('  ✅ [PASS] Registro rechazado por longitud normalizada < 3 (" - 12 - ").');
  }

  // Caso 2.8: Determinante con caracteres especiales combinados (ej: "99-92$")
  {
    const harness = createTestHarness();
    const { elements, window, authUsers, toasts } = harness;

    elements['register-email'].value = 'promotor@aguila.com';
    elements['register-password'].value = 'clave123';
    elements['register-invite-code'].value = 'INVITE2026';
    elements['register-promoter-name'].value = 'Carlos Promotor';
    elements['register-determinante'].value = '99-92$';

    await window.handleRegister();

    assert.equal(authUsers.size, 0, 'No debe crearse usuario con símbolo "$"');
    assert.ok(
      toasts.some((t) => t.type === 'error' && /3 y 8 caracteres alfanuméricos/i.test(t.msg)),
      'Debe rechazar símbolo no alfanumérico'
    );
    console.log('  ✅ [PASS] Registro rechazado por carácter "$" ("99-92$").');
  }

  // Caso 2.9: Invocación directa a registerWithDeterminante con determinante inválida
  {
    const harness = createTestHarness();
    const { window, authUsers } = harness;

    const resEmpty = await window.AuthLoginModule.registerWithDeterminante(
      'directo@aguila.com',
      'secreto123',
      'INVITE',
      'Nombre',
      ''
    );
    assert.equal(resEmpty.success, false, 'API directa debe rechazar determinante vacía');
    assert.equal(authUsers.size, 0, 'No debe crearse usuario en Auth');

    const resShort = await window.AuthLoginModule.registerWithDeterminante(
      'directo@aguila.com',
      'secreto123',
      'INVITE',
      'Nombre',
      'AB'
    );
    assert.equal(resShort.success, false, 'API directa debe rechazar determinante < 3');
    assert.equal(authUsers.size, 0, 'No debe crearse usuario en Auth');
    console.log('  ✅ [PASS] Invocación API directa registerWithDeterminante rechaza sin crear cuentas.');
  }

  // Caso 2.10: isSessionValid rechaza y limpia sesiones sin determinante o corruptas
  {
    const harness = createTestHarness();
    const { window, localStorageMock } = harness;

    // Sesión corrupta con uid pero sin determinante
    localStorageMock.setItem(
      'aguila_auth_session',
      JSON.stringify({
        user: { uid: 'uid_test', email: 'test@aguila.com', determinante: '' },
        createdAt: Date.now(),
        expiresAt: Date.now() + 100000
      })
    );
    assert.equal(window.isSessionValid(), false, 'isSessionValid debe rechazar sesiones sin determinante');
    assert.equal(localStorageMock.getItem('aguila_auth_session'), null, 'Sesión corrupta debe eliminarse de localStorage');

    // Sesión válida con determinante
    localStorageMock.setItem(
      'aguila_auth_session',
      JSON.stringify({
        user: { uid: 'uid_test', email: 'test@aguila.com', determinante: '99922' },
        createdAt: Date.now(),
        expiresAt: Date.now() + 100000
      })
    );
    assert.equal(window.isSessionValid(), true, 'isSessionValid debe aceptar sesiones con determinante');
    console.log('  ✅ [PASS] isSessionValid() valida y limpia estrictamente la presencia de determinante en sesión.');
  }

  // Caso 2.11: Correo ya registrado (auth/email-already-in-use) devuelve mensaje claro
  {
    const harness = createTestHarness();
    const { window } = harness;

    // Registrar primer usuario
    const firstReg = await window.AuthLoginModule.registerWithDeterminante(
      'repetido@aguila.com',
      'password123',
      'INVITE',
      'Original',
      '99922'
    );
    assert.equal(firstReg.success, true);

    // Intentar registrar el mismo correo
    const secondReg = await window.AuthLoginModule.registerWithDeterminante(
      'repetido@aguila.com',
      'password123',
      'INVITE',
      'Duplicado',
      '99922'
    );
    assert.equal(secondReg.success, false, 'No debe permitir registrar un email duplicado');
    assert.ok(
      /ya esta registrado/i.test(secondReg.error) || /ya registrado/i.test(secondReg.error),
      'Debe devolver mensaje indicando que el correo ya está registrado'
    );
    console.log('  ✅ [PASS] Rechazo de email duplicado con mensaje informativo claro.');
  }

  // Caso 2.12: Fallo de escritura en RTDB (PERMISSION_DENIED por código inválido) revierte usuario en Auth
  {
    const harness = createTestHarness();
    const { window, authUsers, hooks } = harness;

    const permError = new Error('PERMISSION_DENIED: Client lacks permissions');
    permError.code = 'PERMISSION_DENIED';
    hooks.mockDatabaseWriteError = permError;

    const res = await window.AuthLoginModule.registerWithDeterminante(
      'invalido@aguila.com',
      'password123',
      'CODIGO_MALO',
      'Promotor Fallido',
      '99922'
    );

    assert.equal(res.success, false, 'Debe fallar si base de datos rechaza la escritura');
    assert.equal(authUsers.size, 0, 'El usuario en Auth debe ser eliminado si falló la persistencia en RTDB');
    assert.ok(
      /invalido/i.test(res.error) || /codigo/i.test(res.error),
      'Debe mostrar mensaje indicando código de acceso inválido'
    );
    console.log('  ✅ [PASS] Reversión atómica y mensaje claro ante error PERMISSION_DENIED en RTDB.');
  }

  // Caso 2.13: Concurrencia en registerWithDeterminante (reutiliza promesa en curso)
  {
    const harness = createTestHarness();
    const { window, authUsers } = harness;

    const [res1, res2] = await Promise.all([
      window.AuthLoginModule.registerWithDeterminante(
        'concurrente@aguila.com',
        'password123',
        'INVITE',
        'Promotor Concurrente',
        '99922'
      ),
      window.AuthLoginModule.registerWithDeterminante(
        'concurrente@aguila.com',
        'password123',
        'INVITE',
        'Promotor Concurrente',
        '99922'
      )
    ]);

    assert.equal(res1.success, true);
    assert.equal(res2.success, true);
    assert.equal(authUsers.size, 1, 'Solo debe haberse creado un único registro en Auth');
    console.log('  ✅ [PASS] Control de concurrencia en registerWithDeterminante reutiliza promesa activa.\n');
  }
}

// -----------------------------------------------------------------------------
// PRUEBA 3: Persistencia en usuarios/{uid} y Acceso Directo tras Registro
// -----------------------------------------------------------------------------
async function testRegistrationSuccessAndDirectAccess() {
  console.log('▶ Prueba 3: Registro exitoso, normalización, persistencia en BD y acceso directo');

  const harness = createTestHarness();
  const { elements, window, authUsers, store, localStorageMock } = harness;

  elements['register-email'].value = 'promotor1@aguila.com';
  elements['register-password'].value = 'secreto123';
  elements['register-invite-code'].value = 'INVITE_AGUILA';
  elements['register-promoter-name'].value = 'Roberto Gómez';
  // Probar normalización con espacios y minúsculas: "  99-922 "
  elements['register-determinante'].value = '  99-922 ';

  await window.handleRegister();

  // 1. Verificar creación en Auth
  assert.equal(authUsers.size, 1, 'Usuario debe estar creado en Auth');
  const user = authUsers.get('promotor1@aguila.com').user;
  assert.ok(user, 'Usuario debe existir en map');

  // 2. Verificar persistencia en base de datos en usuarios/{uid}
  const userProfile = store[`usuarios/${user.uid}`];
  assert.ok(userProfile, 'Nodo del perfil usuarios/{uid} debe existir en base de datos');
  assert.equal(userProfile.determinante, '99922', 'La propiedad escalar determinante debe ser "99922"');
  assert.ok(userProfile.determinantes, 'El mapa determinantes debe existir en el perfil');
  assert.equal(userProfile.determinantes['99922'], true, 'El mapa determinantes["99922"] debe ser true');
  assert.equal(userProfile.email, 'promotor1@aguila.com', 'Email debe coincidir');
  assert.equal(userProfile.nombrePromotor, 'Roberto Gómez', 'Nombre del promotor debe coincidir');

  // 3. Verificar sesión local guardada
  const rawSession = localStorageMock.getItem('aguila_auth_session');
  assert.ok(rawSession, 'Debe guardarse aguila_auth_session en localStorage tras registro');
  const session = JSON.parse(rawSession);
  assert.equal(session.user.determinante, '99922', 'Sesión debe contener determinante normalizada "99922"');
  assert.equal(session.user.uid, user.uid, 'Sesión debe contener el uid del usuario');
  assert.equal(window.isSessionValid(), true, 'isSessionValid() debe retornar true');

  // 4. Verificar entrada directa a la app
  assert.equal(elements['auth-setup'].style.display, 'none', '#auth-setup debe ocultarse');
  assert.equal(elements['app-container'].style.display, 'flex', '#app-container debe mostrarse visible con display:flex');
  assert.equal(window.PROFILE_STATE.determinante, '99922', 'window.PROFILE_STATE.determinante debe ser "99922"');
  assert.equal(window.INVENTORY_CORE.determinante, '99922', 'window.INVENTORY_CORE.determinante debe ser "99922"');
  assert.equal(window.inventoryStore.determinante, '99922', 'window.inventoryStore.determinante debe ser "99922"');

  // 5. Casos de límites válidos (longitud 3 y longitud 8)
  {
    // Límite mínimo: longitud 3 con guiones y minúsculas: " a-b1 " -> "AB1"
    const boundary3 = await window.AuthLoginModule.registerWithDeterminante(
      'min3@aguila.com',
      'password123',
      'INVITE',
      'Promotor Min',
      ' a-b1 '
    );
    assert.equal(boundary3.success, true, 'Debe aceptar determinante de 3 caracteres ("AB1")');
    assert.equal(boundary3.user.determinante, 'AB1');
    assert.equal(store[`usuarios/${boundary3.user.uid}`].determinante, 'AB1');
    assert.equal(store[`usuarios/${boundary3.user.uid}`].determinantes['AB1'], true);

    // Límite máximo: longitud 8 con guión: "sucur-01" -> "SUCUR01" (7 chars) y "1234-5678" -> "12345678" (8 chars)
    const boundary8 = await window.AuthLoginModule.registerWithDeterminante(
      'max8@aguila.com',
      'password123',
      'INVITE',
      'Promotor Max',
      '1234-5678'
    );
    assert.equal(boundary8.success, true, 'Debe aceptar determinante de 8 caracteres ("12345678")');
    assert.equal(boundary8.user.determinante, '12345678');
    assert.equal(store[`usuarios/${boundary8.user.uid}`].determinante, '12345678');
    assert.equal(store[`usuarios/${boundary8.user.uid}`].determinantes['12345678'], true);

    // Normalización de caracteres con acentos/diacríticos (ej: "tié-01" -> "TIE01")
    const diacriticsReg = await window.AuthLoginModule.registerWithDeterminante(
      'acento@aguila.com',
      'password123',
      'INVITE',
      'Promotor Con Acento',
      'tié-01'
    );
    assert.equal(diacriticsReg.success, true, 'Debe aceptar determinante con caracteres acentuados normalizándolos');
    assert.equal(diacriticsReg.user.determinante, 'TIE01');
    assert.equal(store[`usuarios/${diacriticsReg.user.uid}`].determinante, 'TIE01');
    assert.equal(store[`usuarios/${diacriticsReg.user.uid}`].determinantes['TIE01'], true);
    assert.equal(window.ANALYTICS_STATE.determinante, 'TIE01', 'ANALYTICS_STATE.determinante debe estar sincronizado');
  }

  console.log('  ✅ [PASS] Registro escribe determinante escalar y mapa, guarda sesión y entra directo a la app.\n');
  return harness;
}

// -----------------------------------------------------------------------------
// PRUEBA 4: Inicio de Sesión Posterior sin Pedir Determinante
// -----------------------------------------------------------------------------
async function testSubsequentLoginWithoutDeterminante(harness) {
  console.log('▶ Prueba 4: Cierre de sesión e inicio posterior con solo correo y contraseña');

  const { elements, window, store } = harness;

  // 1. Cerrar sesión
  await window.logout();

  assert.equal(elements['auth-setup'].style.display, 'block', 'Tras logout, #auth-setup debe ser visible');
  assert.equal(elements['app-container'].style.display, 'none', 'Tras logout, #app-container debe estar oculto');
  assert.equal(elements['login-form'].classList.contains('hidden'), false, '#login-form debe estar visible tras logout');
  assert.equal(elements['register-form'].classList.contains('hidden'), true, '#register-form debe estar oculto tras logout');
  assert.equal(window.PROFILE_STATE.determinante, undefined, 'PROFILE_STATE debe limpiarse al salir');
  assert.equal(window.INVENTORY_CORE.determinante, null, 'INVENTORY_CORE.determinante debe ser null');
  assert.equal(window.inventoryStore.determinante, null, 'inventoryStore.determinante debe ser null');

  // 2. Iniciar sesión proporcionando ÚNICAMENTE email y contraseña (el login no tiene campo determinante)
  elements['login-email'].value = 'promotor1@aguila.com';
  elements['login-password'].value = 'secreto123';

  // Simular evento de login
  await window.handleLogin();

  // 3. Verificar que ingresa automáticamente recuperando la determinante de su perfil
  assert.equal(elements['auth-setup'].style.display, 'none', 'Tras login, #auth-setup debe ocultarse');
  assert.equal(elements['app-container'].style.display, 'flex', 'Tras login, #app-container debe estar visible');
  assert.equal(
    window.PROFILE_STATE.determinante,
    '99922',
    'Login debe recuperar automáticamente la determinante "99922" desde el perfil de BD'
  );
  assert.equal(
    window.INVENTORY_CORE.determinante,
    '99922',
    'INVENTORY_CORE.determinante debe ser "99922"'
  );
  assert.equal(
    window.inventoryStore.determinante,
    '99922',
    'inventoryStore.determinante debe ser "99922"'
  );

  // 4. Robustez: intento de login de un usuario sin determinante en BD debe ser rechazado
  {
    await window.logout();
    // Crear un usuario sin nodo determinante en base de datos
    const orphanHarness = createTestHarness();
    const cred = await orphanHarness.window.firebase.auth().createUserWithEmailAndPassword('huerfano@aguila.com', 'clave123');
    orphanHarness.store[`usuarios/${cred.user.uid}`] = {
      email: 'huerfano@aguila.com',
      nombrePromotor: 'Sin Tienda'
    };

    const loginRes = await orphanHarness.window.AuthLoginModule.loginWithDeterminante('huerfano@aguila.com', 'clave123', '');
    assert.equal(loginRes.success, false, 'Login de usuario sin determinante debe fallar');
    assert.ok(/determinante/i.test(loginRes.error), 'Debe indicar que no tiene determinante asignada');
  }

  // 5. Robustez: invocación de loadUserData para usuario sin determinante desautentica y bloquea acceso
  {
    const orphanHarness2 = createTestHarness();
    const cred2 = await orphanHarness2.window.firebase.auth().createUserWithEmailAndPassword('huerfano2@aguila.com', 'clave123');
    orphanHarness2.store[`usuarios/${cred2.user.uid}`] = {
      email: 'huerfano2@aguila.com',
      nombrePromotor: 'Sin Tienda 2'
    };

    await orphanHarness2.window.loadUserData(cred2.user.uid);
    assert.equal(orphanHarness2.elements['app-container'].style.display, 'none', '#app-container no debe mostrarse a usuario sin tienda');
    assert.equal(orphanHarness2.elements['auth-setup'].style.display, 'block', '#auth-setup debe mostrarse');
    assert.equal(orphanHarness2.window.firebase.auth().currentUser, null, 'Usuario huérfano debe ser desautenticado');
  }

  console.log('  ✅ [PASS] Login posterior con solo email/password recupera automáticamente la determinante.\n');
}

// -----------------------------------------------------------------------------
// Ejecución Principal
// -----------------------------------------------------------------------------
async function runAll() {
  try {
    testHtmlStructure();
    await testRegistrationValidation();
    const harness = await testRegistrationSuccessAndDirectAccess();
    await testSubsequentLoginWithoutDeterminante(harness);

    console.log('🎉 TODAS LAS PRUEBAS PASARON EXITOSAMENTE (4/4)');
    process.exit(0);
  } catch (err) {
    console.error('❌ FALLÓ LA PRUEBA:', err);
    process.exit(1);
  }
}

runAll();
