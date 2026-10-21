/* ============================================================
   Águila Inventario Pro - auth.js
   CORREGIDO: Recarga al salir + Limpieza de espacios
   Copyright © 2026 José A. G. Betancourt
   ============================================================ */

console.log('🔐 auth.js iniciando...');

if (typeof window.showToast !== 'function') {
  window.showToast = function (message, type = 'info') {
    console.log('[TOAST]', type.toUpperCase(), message);
    const container = document.querySelector('.toast-container');
    if (container) {
      const el = document.createElement('div');
      el.className = `toast ${type}`;
      el.textContent = message;
      container.appendChild(el);
      setTimeout(() => el.remove(), 3500);
    }
  };
}

let currentUser = null;

function normalizeLoginDeterminante(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '');
}

function getProfileLoginDeterminantes(profile) {
  const fromMap = profile?.determinantes && typeof profile.determinantes === 'object'
    ? Object.keys(profile.determinantes).filter((key) => profile.determinantes[key])
    : [];

  return [
    profile?.determinante,
    profile?.determinanteTienda,
    profile?.tienda,
    profile?.storeId,
    profile?.store_id,
    ...fromMap
  ]
    .map(normalizeLoginDeterminante)
    .filter(Boolean);
}

async function fallbackLoginWithDeterminante(email, password, determinante = '') {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const normalizedDeterminante = normalizeLoginDeterminante(determinante);

  if (!normalizedEmail || !password) {
    return { success: false, error: 'Completa todos los campos' };
  }

  if (normalizedDeterminante && !/^[A-Z0-9]{3,20}$/i.test(normalizedDeterminante)) {
    return { success: false, error: 'Revisa el determinante. Usa solo letras o numeros.' };
  }

  const credential = await firebase.auth().signInWithEmailAndPassword(normalizedEmail, password);
  const user = credential.user;
  const idTokenResult = await user.getIdTokenResult(true);
  const tokenStore = idTokenResult?.claims?.store ? normalizeLoginDeterminante(idTokenResult.claims.store) : null;

  const snapshot = await firebase.database().ref('usuarios/' + user.uid).once('value');
  const profile = snapshot.val() || {};
  const validDeterminantes = getProfileLoginDeterminantes(profile);
  if (tokenStore && !validDeterminantes.includes(tokenStore)) {
    validDeterminantes.push(tokenStore);
  }

  const defaultDet = window.QA_RUNTIME?.enabled
    ? (window.QA_RUNTIME.state?.determinanteAllowed || '99922')
    : '';
  const effectiveStore = normalizedDeterminante || tokenStore || validDeterminantes[0] || defaultDet;

  if (!effectiveStore) {
    await firebase.auth().signOut();
    return { success: false, error: 'Tu cuenta no tiene una determinante de tienda asignada. Contacta al administrador.' };
  }

  if (normalizedDeterminante && (!validDeterminantes.includes(normalizedDeterminante) || (tokenStore && tokenStore !== normalizedDeterminante))) {
    await firebase.auth().signOut();
    return { success: false, error: 'El determinante no coincide o tu cuenta aún no tiene tienda asignada por el administrador.' };
  }

  window.PROFILE_STATE = window.PROFILE_STATE || {};
  window.PROFILE_STATE.determinante = effectiveStore;
  window.PROFILE_STATE.nombrePromotor = profile.nombrePromotor || '';
  window.PROFILE_STATE.userData = {
    uid: user.uid,
    email: user.email,
    determinante: effectiveStore,
    nombrePromotor: profile.nombrePromotor || '',
    nombreTienda: profile.nombreTienda || ''
  };

  window.INVENTORY_CORE = window.INVENTORY_CORE || {};
  window.INVENTORY_CORE.determinante = effectiveStore;

  window.inventoryStore = window.inventoryStore || {};
  window.inventoryStore.determinante = effectiveStore;
  window.INVENTORY_STATE = window.INVENTORY_STATE || {};
  window.INVENTORY_STATE.determinante = effectiveStore;

  saveUserSession(user, profile, effectiveStore);

  return { success: true, user };
}

function saveUserSession(authUser, profile, determinante) {
  try {
    if (typeof window.AuthLoginModule?.saveSession === 'function' && typeof window.AuthLoginModule?.buildSafeUser === 'function') {
      const safeUser = window.AuthLoginModule.buildSafeUser(authUser, profile, determinante);
      window.AuthLoginModule.saveSession(safeUser);
      return;
    }
    const safeUser = {
      uid: authUser.uid,
      email: authUser.email,
      determinante: determinante || '',
      nombrePromotor: profile?.nombrePromotor || '',
      nombreTienda: profile?.nombreTienda || '',
      fechaRegistro: profile?.fechaRegistro || null
    };
    const session = {
      user: safeUser,
      createdAt: Date.now(),
      expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000
    };
    localStorage.setItem('aguila_auth_session', JSON.stringify(session));
  } catch (err) {
    console.warn('⚠️ Error guardando sesión local:', err);
  }
}

async function fallbackLogout() {
  if (window.LISTENERS_MANAGER && typeof window.LISTENERS_MANAGER.destroy === 'function') {
    window.LISTENERS_MANAGER.destroy();
  }

  if (typeof firebase !== 'undefined' && firebase.database) {
    firebase.database().ref().off();
  }

  window.INVENTORY_STATE = window.INVENTORY_STATE || {};
  window.INVENTORY_STATE.productos = [];
  window.INVENTORY_CORE = window.INVENTORY_CORE || {};
  window.INVENTORY_CORE.determinante = null;
  window.inventoryStore = window.inventoryStore || {};
  window.inventoryStore.determinante = null;
  window.PROFILE_STATE = {};
  window.ANALYTICS_STATE = window.ANALYTICS_STATE || {};
  window.ANALYTICS_STATE.determinante = null;

  try {
    localStorage.removeItem('aguila_auth_session');
  } catch (_) {}

  await firebase.auth().signOut();
  return { success: true };
}

function showLoginScreen() {
  const authSetup = document.getElementById('auth-setup');
  const appContainer = document.getElementById('app-container');
  if (authSetup) authSetup.style.display = 'block';
  if (appContainer) appContainer.style.display = 'none';
  if (typeof showLoginForm === 'function') {
    showLoginForm();
  }
}

function showApp() {
  console.log('📱 Cambiando a vista de Aplicación...');
  const authSetup = document.getElementById('auth-setup');
  const appContainer = document.getElementById('app-container');

  if (authSetup) authSetup.style.display = 'none';
  if (appContainer) appContainer.style.display = 'flex';

  // Forzar redibujado de mapas/gráficos si es necesario
  window.dispatchEvent(new Event('resize'));
}

async function ensureAuthenticatedAppModules() {
  if (typeof window.loadAguilaAppModules !== 'function') return;

  try {
    await window.loadAguilaAppModules();
    window.markAguilaBoot?.('T8_APP_MODULES');
  } catch (error) {
    console.error('❌ No se pudieron cargar módulos de la app:', error);
    showToast('No se pudo cargar la app completa. Revisa tu conexión.', 'error');
    throw error;
  }
}

let isLoggingIn = false;

async function handleLogin(e) {
  if (e && typeof e.preventDefault === 'function') {
    e.preventDefault();
  }

  if (isLoggingIn) {
    console.warn('⚠️ Login ya en curso, ignorando solicitud concurrente.');
    return;
  }
  isLoggingIn = true;

  const email = document.getElementById('login-email')?.value.trim();
  const password = document.getElementById('login-password')?.value;
  const determinante = document.getElementById('login-determinante')?.value?.trim() || '';
  const loginButton = document.getElementById('btn-login');

  if (loginButton) {
    loginButton.disabled = true;
    loginButton.dataset.originalText = loginButton.textContent;
    loginButton.textContent = 'Validando...';
  }

  if (!email || !password) {
    showToast('❌ Completa todos los campos', 'error');
    if (loginButton) {
      loginButton.disabled = false;
      loginButton.textContent = loginButton.dataset.originalText || 'Acceder al Sistema';
    }
    isLoggingIn = false;
    return;
  }

  try {
    console.log('🔐 Intentando login...');
    await requireQaRuntimeReady();
    window.QA_RUNTIME?.assertQaIdentity?.(email, determinante);

    // Activar bandera para que startAuthStateObserver no cargue la app prematuramente
    window.__AGUILA_MANUAL_LOGIN = true;

    const loginFn = window.AuthLoginModule?.loginWithDeterminante || fallbackLoginWithDeterminante;
    const result = await loginFn(email, password, determinante);

    if (!result.success) {
      window.__AGUILA_MANUAL_LOGIN = false; // Resetear bandera en fallo
      showToast('❌ ' + result.error, 'error');
      return;
    }

    console.log('✅ Login exitoso:', result.user.email);

    // Ahora cargamos los datos explícitamente tras autenticar
    await loadUserData(result.user.uid);

    window.__AGUILA_MANUAL_LOGIN = false; // Limpiar bandera tras éxito
    showToast('✅ Acceso concedido', 'success');
  } catch (error) {
    window.__AGUILA_MANUAL_LOGIN = false; // Asegurar reset de bandera en excepción
    console.error('❌ Error login:', {
      code: error.code || error.message || 'unknown',
      timestamp: new Date().toISOString()
    });
    showToast('❌ No se pudo iniciar sesión. Intenta de nuevo.', 'error');
  } finally {
    isLoggingIn = false;
    if (loginButton) {
      loginButton.disabled = false;
      loginButton.textContent = loginButton.dataset.originalText || 'Acceder al Sistema';
    }
  }
}

let isRegistering = false;

async function handleRegister(e) {
  if (e && typeof e.preventDefault === 'function') {
    e.preventDefault();
  }

  if (isRegistering) {
    console.warn('⚠️ Registro ya en curso, ignorando solicitud concurrente.');
    return;
  }
  isRegistering = true;

  const email = document.getElementById('register-email')?.value.trim();
  const password = document.getElementById('register-password')?.value;
  const inviteCode = document.getElementById('register-invite-code')?.value.trim();
  const promoterName = document.getElementById('register-promoter-name')?.value.trim();
  const rawDeterminante = document.getElementById('register-determinante')?.value;

  if (!email || !password || !inviteCode || !promoterName) {
    isRegistering = false;
    showToast('❌ Completa todos los campos', 'error');
    return;
  }

  if (!rawDeterminante || !rawDeterminante.trim()) {
    isRegistering = false;
    showToast('❌ Ingresa la determinante de tienda', 'error');
    return;
  }

  const determinante = normalizeLoginDeterminante(rawDeterminante);

  if (!/^[A-Z0-9]{3,8}$/.test(determinante)) {
    isRegistering = false;
    showToast('❌ La determinante debe tener entre 3 y 8 caracteres alfanuméricos', 'error');
    return;
  }

  if (password.length < 6) {
    isRegistering = false;
    showToast('❌ La contraseña debe tener al menos 6 caracteres', 'error');
    return;
  }

  const registerBtn = document.querySelector('#register-form button[type="submit"]') || document.getElementById('btn-register');
  if (registerBtn) {
    registerBtn.disabled = true;
    registerBtn.dataset.originalText = registerBtn.textContent;
    registerBtn.textContent = 'Registrando...';
  }

  let userCreated = null;
  try {
    await requireQaRuntimeReady();
    window.QA_RUNTIME?.assertQaIdentity?.(email, determinante);

    window.__AGUILA_MANUAL_LOGIN = true;
    console.log('📝 Registrando usuario:', email);

    let authUser = null;
    if (typeof window.AuthLoginModule?.registerWithDeterminante === 'function') {
      const regResult = await window.AuthLoginModule.registerWithDeterminante(
        email,
        password,
        inviteCode,
        promoterName,
        determinante
      );
      if (!regResult.success) {
        window.__AGUILA_MANUAL_LOGIN = false;
        showToast('❌ ' + (regResult.error || 'Error al registrar usuario'), 'error');
        return;
      }
      authUser = regResult.user;
    } else {
      const userCredential = await firebase.auth().createUserWithEmailAndPassword(email.toLowerCase(), password);
      userCreated = userCredential.user;
      authUser = userCreated;

      const fechaRegistro = typeof window.getLocalISOString === 'function'
        ? window.getLocalISOString()
        : (typeof getLocalISOString === 'function' ? getLocalISOString() : new Date().toISOString());

      const profileData = {
        email: email.toLowerCase(),
        nombrePromotor: promoterName,
        codigoInvitacion: inviteCode,
        determinante: determinante,
        determinantes: {
          [determinante]: true
        },
        fechaRegistro: fechaRegistro
      };

      await firebase.database().ref('usuarios/' + userCreated.uid).set(profileData);

      saveUserSession(userCreated, profileData, determinante);

      window.PROFILE_STATE = window.PROFILE_STATE || {};
      window.PROFILE_STATE.determinante = determinante;
      window.PROFILE_STATE.nombrePromotor = promoterName;
      window.PROFILE_STATE.userData = {
        uid: userCreated.uid,
        email: userCreated.email,
        determinante: determinante,
        nombrePromotor: promoterName,
        fechaRegistro: profileData.fechaRegistro
      };

      window.INVENTORY_CORE = window.INVENTORY_CORE || {};
      window.INVENTORY_CORE.determinante = determinante;

      window.inventoryStore = window.inventoryStore || {};
      window.inventoryStore.determinante = determinante;
      window.INVENTORY_STATE = window.INVENTORY_STATE || {};
      window.INVENTORY_STATE.determinante = determinante;
    }

    console.log('✅ Registro exitoso');
    showToast('✅ Registro exitoso. ¡Bienvenido!', 'success');

    document.getElementById('register-form')?.reset();

    await loadUserData(authUser.uid);
    window.__AGUILA_MANUAL_LOGIN = false;
  } catch (error) {
    window.__AGUILA_MANUAL_LOGIN = false;
    console.error('❌ Error registro:', error.message || error.code);
    if (userCreated) {
      await userCreated.delete().catch(() => {});
      try {
        await firebase.auth().signOut();
      } catch (_) {}
      if ((error.message && error.message.includes('PERMISSION_DENIED')) || error.code === 'PERMISSION_DENIED') {
        showToast('❌ Código de acceso inválido', 'error');
      } else {
        showToast('❌ Error al guardar perfil en base de datos', 'error');
      }
    } else {
      showToast(getErrorMessage(error.code) || error.message || 'Error al registrar usuario', 'error');
    }
  } finally {
    isRegistering = false;
    if (registerBtn) {
      registerBtn.disabled = false;
      registerBtn.textContent = registerBtn.dataset.originalText || 'Registrar y Entrar';
    }
  }
}

async function handleForgotPassword() {
  const email = document.getElementById('forgot-email')?.value.trim();
  const submitBtn = document.querySelector('#forgot-password-form button[type="submit"]');

  if (!email) {
    showToast('❌ Ingresa tu email', 'error');
    return;
  }

  try {
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerText = 'Enviando enlace...';
    }
    await requireQaRuntimeReady();
    if (window.QA_RUNTIME?.enabled) throw new Error('QA_WRITE_BLOCKED');
    console.log('📧 Enviando enlace de recuperación a:', email);
    await firebase.auth().sendPasswordResetEmail(email);
    showToast('✅ Enlace enviado. Revisa tu correo (incluyendo Spam)', 'success');

    setTimeout(() => {
      const emailInput = document.getElementById('forgot-email');
      if (emailInput) emailInput.value = '';
      showLoginForm();
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerText = 'Enviar Enlace';
      }
    }, 2500);

  } catch (error) {
    console.error('❌ Error recovery:', error.code);
    showToast(getErrorMessage(error.code), 'error');
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerText = 'Enviar Enlace';
    }
  }
}

function showLoginForm() {
  document.getElementById('login-form')?.classList.remove('hidden');
  document.getElementById('register-form')?.classList.add('hidden');
  document.getElementById('forgot-password-form')?.classList.add('hidden');
}

function showRegisterForm() {
  document.getElementById('login-form')?.classList.add('hidden');
  document.getElementById('register-form')?.classList.remove('hidden');
  document.getElementById('forgot-password-form')?.classList.add('hidden');
}

function showForgotForm() {
  document.getElementById('login-form')?.classList.add('hidden');
  document.getElementById('register-form')?.classList.add('hidden');
  document.getElementById('forgot-password-form')?.classList.remove('hidden');
}

let activeLoadUserPromise = null;

async function loadUserData(userId) {
  if (activeLoadUserPromise) {
    console.warn('⚠️ loadUserData ya en curso, reutilizando promesa.');
    return activeLoadUserPromise;
  }

  activeLoadUserPromise = (async () => {
    try {
      console.log('🔐 [ARCHITECT] Iniciando secuencia de arranque sincronizada...');

      // ✅ FIX: Inicializar window.inventoryStore ANTES de usarlo
      window.inventoryStore = window.inventoryStore || {};

      // 🌙 FIX: Aplicar preferencia de modo oscuro desde localStorage
      const savedTheme = localStorage.getItem('theme');
      const darkMode = savedTheme ? savedTheme === 'dark' : localStorage.getItem('darkMode') === 'true';
      if (typeof window.applyTheme === 'function') {
        window.applyTheme(darkMode);
      } else if (darkMode) {
        document.documentElement.classList.add('dark');
        localStorage.setItem('theme', 'dark');
        localStorage.setItem('darkMode', 'true');
        console.log('🌙 Modo oscuro activado');
      } else {
        document.documentElement.classList.remove('dark');
        localStorage.setItem('theme', 'light');
        localStorage.setItem('darkMode', 'false');
        console.log('☀️ Modo claro activado');
      }

      // 1. ESPERAR AL PERFIL (Fuente de la llave de desencriptación)
      const snapshot = await firebase.database().ref('usuarios/' + userId).once('value');
      const userData = snapshot.val() || {};
      const mapDeterminantes = userData.determinantes && typeof userData.determinantes === 'object'
        ? Object.keys(userData.determinantes).filter((key) => userData.determinantes[key])
        : [];
      const defaultDet = window.QA_RUNTIME?.enabled
        ? (window.QA_RUNTIME.state?.determinanteAllowed || '99922')
        : '';
      const rawDet = (userData.determinante && String(userData.determinante).trim())
        || (userData.determinanteTienda && String(userData.determinanteTienda).trim())
        || (userData.tienda && String(userData.tienda).trim())
        || (userData.storeId && String(userData.storeId).trim())
        || mapDeterminantes[0]
        || defaultDet;
      const currentDet = rawDet ? String(rawDet).trim().toUpperCase().replace(/[\s-]+/g, '') : '';

      if (!currentDet) {
        console.warn('⚠️ Perfil sin determinante asignada. Cerrando sesión...');
        await firebase.auth().signOut().catch(() => {});
        if (typeof window.clearSession === 'function') {
          window.clearSession();
        } else {
          localStorage.removeItem('aguila_auth_session');
        }
        showLoginScreen();
        showToast('❌ Tu cuenta no tiene una determinante de tienda asignada. Contacta al administrador.', 'error');
        return;
      }

      // AUTO-CURACIÓN: Si en RTDB estaba como número o bajo clave alterna, normalizarlo en el servidor
      if (typeof userData.determinante !== 'string' || userData.determinante !== currentDet) {
        try {
          await firebase.database().ref('usuarios/' + userId + '/determinante').set(currentDet);
          console.log('🛡️ [AUTH] Determinante auto-curado en base de datos:', currentDet);
        } catch (healErr) {
          console.warn('⚠️ [AUTH] No se pudo auto-curar determinante en RTDB:', healErr.message);
        }
      }

      if (!userData.determinantes || !userData.determinantes[currentDet]) {
        try {
          await firebase.database().ref('usuarios/' + userId + '/determinantes/' + currentDet).set(true);
        } catch (_) {}
      }

      if (window.QA_RUNTIME?.enabled && !window.QA_RUNTIME.isQaDeterminanteAllowed(currentDet)) {
        console.error('QA_WRITE_BLOCKED');
        await firebase.auth().signOut();
        showLoginScreen();
        showToast('QA solo permite el determinante 99922.', 'error');
        return;
      }

      window.PROFILE_STATE = window.PROFILE_STATE || {};
      window.PROFILE_STATE.determinante = currentDet;
      window.PROFILE_STATE.nombrePromotor = userData.nombrePromotor || '';

      window.inventoryStore = window.inventoryStore || {};
      window.inventoryStore.determinante = currentDet;
      window.INVENTORY_STATE = window.INVENTORY_STATE || {};
      window.INVENTORY_STATE.determinante = currentDet;
      window.INVENTORY_CORE = window.INVENTORY_CORE || {};
      window.INVENTORY_CORE.determinante = currentDet;
      window.ANALYTICS_STATE = window.ANALYTICS_STATE || {};
      window.ANALYTICS_STATE.determinante = currentDet;

      saveUserSession({ uid: userId, email: userData.email || currentUser?.email }, userData, currentDet);

      console.log('✅ [ARCHITECT] Determinante estandarizado:', currentDet);

      // Actualizar UI básica
      const userInfo = document.getElementById('user-info');
      if (userInfo) userInfo.textContent = `👤 ${userData.email || ''}`;

      await ensureAuthenticatedAppModules();

      showApp();

      // 🚀 [FAST BOOT] Carga optimizada en paralelo
      console.log('⚡ [ARCHITECT] Iniciando carga paralela optimizada...');

      // Lanzar carga de inventario de inmediato (no esperar)
      if (typeof window.loadInventory === 'function') {
        window.loadInventory();
      }

      // Sincronizar catálogo maestro oficial y conectar listener multi-tienda en segundo plano
      setTimeout(() => {
        if (typeof window.sincronizarCatalogoBaseEnFirebase === 'function') {
          window.sincronizarCatalogoBaseEnFirebase();
        }
        if (typeof window.iniciarSincronizacionEnTiempoRealCatalogo === 'function') {
          window.iniciarSincronizacionEnTiempoRealCatalogo();
        }
      }, 1500);

      // Optimización de ancho de banda Firebase: marcar analíticas como pendientes
      // para cargarlas bajo demanda únicamente cuando el promotor abra la pestaña "Datos"
      if (window.ANALYTICS_STATE) {
        window.ANALYTICS_STATE.determinante = currentDet;
        window.ANALYTICS_STATE._dirty = true;
      }
    } catch (error) {
      console.error('❌ [ARCHITECT] Error crítico en secuencia de arranque:', error);
      showToast('Error de sincronización. Reintenta.', 'error');
    }
  })();

  try {
    return await activeLoadUserPromise;
  } finally {
    activeLoadUserPromise = null;
  }
}

// CORRECCIÓN CLAVE: Recargar página al salir
async function logout() {
  try {
    const logoutFn = window.AuthLoginModule?.logout || fallbackLogout;
    const result = await logoutFn();

    if (result.success) {
      showToast('Sesión cerrada', 'success');
      showLoginScreen();
      return;
    }

    showToast(result.error || 'Error al cerrar sesión', 'error');
  } catch (error) {
    console.error('❌ Error logout:', {
      code: error.code || error.message || 'unknown',
      timestamp: new Date().toISOString()
    });
    showToast('Error al cerrar sesión', 'error');
  }
}

function getErrorMessage(errorCode) {
  const errors = {
    'auth/invalid-email': '❌ Email inválido',
    'auth/user-disabled': '❌ Usuario deshabilitado',
    'auth/user-not-found': '❌ Usuario no encontrado con este email',
    'auth/wrong-password': '❌ Contraseña incorrecta',
    'auth/invalid-credential': '❌ Credenciales inválidas',
    'auth/email-already-in-use': '❌ Email ya registrado',
    'auth/weak-password': '❌ Contraseña muy débil (mínimo 6 caracteres)',
    'auth/network-request-failed': '❌ Error de red o conexión',
    'auth/operation-not-allowed': '❌ Operación no permitida en Firebase',
    'auth/too-many-requests': '⏳ Demasiados intentos fallidos. Espera unos minutos e intenta de nuevo',
    'auth/unauthorized-domain': '❌ Dominio no autorizado en Firebase Authentication',
    'auth/missing-email': '❌ Ingresa un email válido'
  };
  return errors[errorCode] || '❌ Error de autenticación: ' + errorCode;
}

async function requireQaRuntimeReady() {
  try {
    if (window.FIREBASE_READY) await window.FIREBASE_READY;
    if (window.QA_RUNTIME?.requireReady) await window.QA_RUNTIME.requireReady();
  } catch (error) {
    console.error('QA_EMULATOR_REQUIRED');
    showLoginScreen();
    showToast('QA requiere Firebase Emulator activo. No se conectó a producción.', 'error');
    throw error;
  }
}

async function startAuthStateObserver() {
  try {
    await requireQaRuntimeReady();
  } catch (_) {
    return;
  }

  window.markAguilaBoot?.('T7_AUTH_LISTENER');
  firebase.auth().onAuthStateChanged((user) => {
    if (user) {
      currentUser = user;
      console.log('✅ Usuario autenticado:', user.email);

      // Si el login es manual, NO cargamos datos automáticamente aquí.
      // El flujo de handleLogin se encargará de llamar a loadUserData tras autenticar.
      if (window.__AGUILA_MANUAL_LOGIN) {
        console.log('ℹ️ Login manual detectado, postergando carga de datos.');
        return;
      }

      loadUserData(user.uid);
    } else {
      currentUser = null;
      console.log('📝 Sin usuario autenticado');
      showLoginScreen();
    }
  });
}

startAuthStateObserver();

function initAuthEvents() {
  console.log('📋 Registrando eventos de autenticación');

  const loginForm = document.getElementById('login-form');
  if (loginForm) {
    loginForm.addEventListener('submit', handleLogin);
  } else {
    document.getElementById('btn-login')?.addEventListener('click', handleLogin);
  }

  document.getElementById('register-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await handleRegister(e);
  });

  document.getElementById('forgot-password-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await handleForgotPassword();
  });

  document.getElementById('show-register')?.addEventListener('click', (e) => {
    e.preventDefault();
    showRegisterForm();
  });

  document.getElementById('show-login')?.addEventListener('click', (e) => {
    e.preventDefault();
    showLoginForm();
  });

  document.getElementById('show-forgot-password')?.addEventListener('click', (e) => {
    e.preventDefault();
    showForgotForm();
  });

  document.getElementById('show-login-from-forgot')?.addEventListener('click', (e) => {
    e.preventDefault();
    showLoginForm();
  });

  document.getElementById('btn-logout')?.addEventListener('click', logout);
  document.getElementById('btn-logout-settings')?.addEventListener('click', logout);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAuthEvents);
} else {
  initAuthEvents();
}

window.handleLogin = handleLogin;
window.handleRegister = handleRegister;
window.logout = logout;
window.showLoginScreen = showLoginScreen;
window.showApp = showApp;
window.loadUserData = loadUserData;

console.log('✅ auth.js cargado correctamente');
