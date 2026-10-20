// ============================================================
// Aguila Inventario Pro - Modulo: login.js
// Responsabilidad: autenticacion y sesion local
// Copyright © 2026 José A. G. Betancourt
// ============================================================

'use strict';

const AGUILA_SESSION_KEY = 'aguila_auth_session';
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DETERMINANTE_REGEX = /^[A-Z0-9]{3,20}$/i;

function getFirebaseAuth() {
  if (typeof firebase === 'undefined' || !firebase.auth) {
    throw new Error('FIREBASE_AUTH_UNAVAILABLE');
  }

  return firebase.auth();
}

function getFirebaseDatabase() {
  if (typeof firebase === 'undefined' || !firebase.database) {
    throw new Error('FIREBASE_DATABASE_UNAVAILABLE');
  }

  return firebase.database();
}

/**
 * Limita el tiempo de espera de una operación de red.
 * @param {Promise} promise Operación a esperar.
 * @param {number} ms Milisegundos máximos.
 * @param {string} codigo Mensaje del Error si se agota el tiempo.
 */
function loginConLimite(promise, ms, codigo) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(codigo)), ms);
    promise.then(
      (valor) => { clearTimeout(timer); resolve(valor); },
      (error) => { clearTimeout(timer); reject(error); }
    );
  });
}

/**
 * Lee el perfil; si la conexión en tiempo real está trabada, la reinicia y reintenta una vez.
 */
async function leerPerfilConReintento(database, profileRef) {
  try {
    return await loginConLimite(profileRef.once('value'), 20000, 'NETWORK_TIMEOUT');
  } catch (error) {
    if (error.message !== 'NETWORK_TIMEOUT') throw error;
    console.warn('⚠️ Realtime Database sin respuesta: reiniciando conexión y reintentando...');
    try {
      if (typeof database.goOffline === 'function') database.goOffline();
      await new Promise((r) => setTimeout(r, 400));
      if (typeof database.goOnline === 'function') database.goOnline();
    } catch (_) { /* sin efecto */ }
    return await loginConLimite(profileRef.once('value'), 25000, 'NETWORK_TIMEOUT');
  }
}

async function requireQaRuntimeReady() {
  if (window.FIREBASE_READY) await window.FIREBASE_READY;
  if (window.QA_RUNTIME?.requireReady) await window.QA_RUNTIME.requireReady();
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function normalizeDeterminante(determinante) {
  return String(determinante || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '');
}

function getProfileDeterminantes(profile) {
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
    .map(normalizeDeterminante)
    .filter(Boolean);
}

function buildSafeUser(authUser, profile, determinante = '') {
  return {
    uid: authUser.uid,
    email: authUser.email,
    determinante: determinante || '',
    nombrePromotor: profile?.nombrePromotor || '',
    nombreTienda: profile?.nombreTienda || '',
    fechaRegistro: profile?.fechaRegistro || null
  };
}

function saveSession(user) {
  try {
    const now = Date.now();
    const session = {
      user,
      createdAt: now,
      expiresAt: now + SESSION_DURATION_MS
    };

    localStorage.setItem(AGUILA_SESSION_KEY, JSON.stringify(session));
  } catch (err) {
    console.warn('⚠️ No se pudo guardar la sesión en localStorage:', err);
  }
}

function clearSession() {
  try {
    localStorage.removeItem(AGUILA_SESSION_KEY);
  } catch (_) {}
}

function getFriendlyAuthError(error) {
  const code = error?.code || error?.message || 'unknown';

  const messages = {
    'auth/invalid-email': 'El correo no tiene un formato valido.',
    'auth/user-disabled': 'Esta cuenta esta deshabilitada.',
    'auth/user-not-found': 'No encontramos una cuenta con ese correo.',
    'auth/wrong-password': 'Correo o contrasena incorrectos.',
    'auth/invalid-credential': 'Correo o contrasena incorrectos.',
    'auth/email-already-in-use': 'Este correo ya esta registrado. Inicia sesion o recupera tu contrasena.',
    'auth/weak-password': 'La contrasena debe tener al menos 6 caracteres.',
    'auth/operation-not-allowed': 'El registro no esta habilitado en Firebase.',
    'auth/too-many-requests': 'Demasiados intentos fallidos. Espera unos minutos e intenta de nuevo.',
    'auth/network-request-failed': 'No se pudo conectar. Revisa tu internet e intenta de nuevo.',
    PERMISSION_DENIED: 'Codigo de acceso invalido.',
    FIREBASE_AUTH_UNAVAILABLE: 'El servicio de autenticacion no esta disponible.',
    FIREBASE_DATABASE_UNAVAILABLE: 'La base de datos no esta disponible.'
  };

  return messages[code] || 'Error en la autenticacion. Intenta de nuevo.';
}

function logAuthError(context, error) {
  console.error('[AUTH_LOGIN]', {
    context,
    code: error?.code || error?.message || 'unknown',
    timestamp: new Date().toISOString()
  });
}

function offIfFirebaseRef(refName) {
  const ref = window[refName];

  if (ref && typeof ref.off === 'function') {
    ref.off();
    window[refName] = null;
  }
}

function removeFirebaseListeners() {
  const knownRefs = [
    'inventoryRef',
    'auditRef',
    'movimientosRef',
    'movRef',
    'productosRef',
    'userPhrasesRef'
  ];

  knownRefs.forEach(offIfFirebaseRef);

  if (window.LISTENERS_MANAGER && typeof window.LISTENERS_MANAGER.destroy === 'function') {
    window.LISTENERS_MANAGER.destroy();
  }

  try {
    if (typeof firebase !== 'undefined' && firebase.database) {
      firebase.database().ref().off();
    }
  } catch (err) {
    console.warn('⚠️ No se pudieron apagar todos los listeners globales de RTDB:', err);
  }
}

/**
 * Inicia sesion con correo y contrasena (determinante opcional con fallback seguro).
 *
 * @param {string} email - Correo electronico del usuario.
 * @param {string} password - Contrasena del usuario, minimo 6 caracteres.
 * @param {string} [determinante=''] - Clave de tienda opcional.
 * @returns {Promise<{success: boolean, user?: object, error?: string}>} Resultado seguro para UI.
 */
let activeLoginPromise = null;

async function loginWithDeterminante(email, password, determinante = '') {
  if (activeLoginPromise) {
    console.warn('⚠️ loginWithDeterminante concurrente detectado, reutilizando promesa en curso.');
    return activeLoginPromise;
  }

  activeLoginPromise = (async () => {
    const normalizedEmail = normalizeEmail(email);
    const normalizedDeterminante = normalizeDeterminante(determinante);

    if (!EMAIL_REGEX.test(normalizedEmail)) {
      return { success: false, error: 'Ingresa un correo valido.' };
    }

    if (typeof password !== 'string' || password.length < 6) {
      return { success: false, error: 'La contrasena debe tener al menos 6 caracteres.' };
    }

    if (normalizedDeterminante && !DETERMINANTE_REGEX.test(normalizedDeterminante)) {
      return { success: false, error: 'Revisa el determinante. Usa solo letras o numeros.' };
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { success: false, error: 'No tienes conexión a internet. Conéctate para iniciar sesión.' };
    }

    try {
      await requireQaRuntimeReady();
      window.QA_RUNTIME?.assertQaIdentity?.(normalizedEmail, normalizedDeterminante);
      const auth = getFirebaseAuth();
      const database = getFirebaseDatabase();

      const credential = await loginConLimite(
        auth.signInWithEmailAndPassword(normalizedEmail, password), 25000, 'AUTH_TIMEOUT'
      );
      const authUser = credential.user;

      if (!authUser?.uid) {
        await auth.signOut();
        clearSession();
        return { success: false, error: 'No se pudo validar la cuenta. Intenta de nuevo.' };
      }

      const profileRef = database.ref(`usuarios/${authUser.uid}`);

      // Evita cuelgues si la conexión en tiempo real está trabada (reintenta una vez)
      const snapshot = await leerPerfilConReintento(database, profileRef);

      const profile = snapshot.val();

      if (!profile) {
        console.error('❌ Error: Usuario autenticado pero sin nodo en Database:', authUser.uid);
        await auth.signOut();
        clearSession();
        return { success: false, error: 'Perfil de base de datos no encontrado. Regístrate de nuevo.' };
      }

      const profileDeterminantes = getProfileDeterminantes(profile);
      const defaultDeterminante = window.QA_RUNTIME?.enabled
        ? (window.QA_RUNTIME.state?.determinanteAllowed || '99922')
        : '';

      if (normalizedDeterminante && !profileDeterminantes.includes(normalizedDeterminante)) {
        if (!/^\d+$/.test(normalizedDeterminante)) {
          await auth.signOut();
          clearSession();
          return { success: false, error: 'El código de una tienda nueva debe contener solo números.' };
        }
        if (!confirm(`¿Confirmas que deseas agregar e ingresar a la tienda ${normalizedDeterminante}?`)) {
          await auth.signOut();
          clearSession();
          return { success: false, error: 'Ingreso cancelado.' };
        }
        console.log(`ℹ️ Agregando nueva tienda ${normalizedDeterminante} al perfil...`);
        await loginConLimite(
          database.ref(`usuarios/${authUser.uid}/determinantes/${normalizedDeterminante}`).set(true),
          20000, 'NETWORK_TIMEOUT'
        );
        profileDeterminantes.push(normalizedDeterminante);
      }

      const effectiveDeterminante = normalizedDeterminante || profileDeterminantes[0] || defaultDeterminante;

      if (!effectiveDeterminante) {
        await auth.signOut();
        clearSession();
        return { success: false, error: 'Tu cuenta no tiene una determinante de tienda asignada. Contacta al administrador.' };
      }

      const user = buildSafeUser(authUser, profile, effectiveDeterminante);
      saveSession(user);

      window.PROFILE_STATE = window.PROFILE_STATE || {};
      window.PROFILE_STATE.determinante = effectiveDeterminante;
      window.PROFILE_STATE.nombrePromotor = user.nombrePromotor;
      window.PROFILE_STATE.userData = user;

      window.INVENTORY_CORE = window.INVENTORY_CORE || {};
      window.INVENTORY_CORE.determinante = effectiveDeterminante;

      window.inventoryStore = window.inventoryStore || {};
      window.inventoryStore.determinante = effectiveDeterminante;
      window.INVENTORY_STATE = window.INVENTORY_STATE || {};
      window.INVENTORY_STATE.determinante = effectiveDeterminante;

      return { success: true, user };
    } catch (error) {
      clearSession();
      logAuthError('loginWithDeterminante', error);

      if (error.message === 'NETWORK_TIMEOUT') {
        return { success: false, error: 'No hay conexión estable con el servidor. Prueba con datos móviles u otro Wi-Fi y vuelve a tocar Entrar. Si sigue igual, abre /reset.html' };
      }
      if (error.message === 'AUTH_TIMEOUT') {
        return { success: false, error: 'El inicio de sesión tardó demasiado. Revisa tu conexión e inténtalo de nuevo.' };
      }

      return {
        success: false,
        error: getFriendlyAuthError(error)
      };
    }
  })();

  try {
    return await activeLoginPromise;
  } finally {
    activeLoginPromise = null;
  }
}

/**
 * Registra un nuevo promotor exigiendo determinante valida (3-8 caracteres alfanumericos).
 * Guarda la determinante en el perfil (propiedad escalar y mapa) e inicializa la sesion.
 *
 * @param {string} email - Correo electronico.
 * @param {string} password - Contrasena, minimo 6 caracteres.
 * @param {string} inviteCode - Codigo de acceso provisto por admin.
 * @param {string} promoterName - Nombre del promotor.
 * @param {string} determinante - Determinante de tienda (3 a 8 caracteres alfanumericos).
 * @returns {Promise<{success: boolean, user?: object, error?: string}>} Resultado seguro para UI.
 */
let activeRegisterPromise = null;

async function registerWithDeterminante(email, password, inviteCode, promoterName, determinante) {
  if (activeRegisterPromise) {
    console.warn('⚠️ registerWithDeterminante concurrente detectado, reutilizando promesa en curso.');
    return activeRegisterPromise;
  }

  activeRegisterPromise = (async () => {
    const normalizedEmail = normalizeEmail(email);
    const rawDet = String(determinante ?? '').trim();
    const normalizedDeterminante = normalizeDeterminante(rawDet);

    if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
      return { success: false, error: 'Ingresa un correo valido.' };
    }

    if (typeof password !== 'string' || password.length < 6) {
      return { success: false, error: 'La contrasena debe tener al menos 6 caracteres.' };
    }

    if (!inviteCode || typeof inviteCode !== 'string' || !inviteCode.trim()) {
      return { success: false, error: 'Ingresa un codigo de acceso valido.' };
    }

    if (!promoterName || typeof promoterName !== 'string' || !promoterName.trim()) {
      return { success: false, error: 'Ingresa el nombre del promotor.' };
    }

    if (!rawDet) {
      return { success: false, error: 'Ingresa la determinante de tienda.' };
    }

    if (!/^[A-Z0-9]{3,8}$/.test(normalizedDeterminante)) {
      return { success: false, error: 'La determinante debe tener entre 3 y 8 caracteres alfanumericos.' };
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { success: false, error: 'No tienes conexión a internet. Conéctate para registrarte.' };
    }

    let userCreated = null;
    const wasManualLogin = Boolean(window.__AGUILA_MANUAL_LOGIN);
    try {
      await requireQaRuntimeReady();
      window.QA_RUNTIME?.assertQaIdentity?.(normalizedEmail, normalizedDeterminante);
      const auth = getFirebaseAuth();
      const database = getFirebaseDatabase();

      if (!wasManualLogin) {
        window.__AGUILA_MANUAL_LOGIN = true;
      }
      const credential = await auth.createUserWithEmailAndPassword(normalizedEmail, password);
      userCreated = credential.user;

      const fechaRegistro = typeof window.getLocalISOString === 'function'
        ? window.getLocalISOString()
        : new Date().toISOString();

      const profileData = {
        email: normalizedEmail,
        nombrePromotor: promoterName.trim(),
        codigoInvitacion: inviteCode.trim(),
        determinante: normalizedDeterminante,
        determinantes: {
          [normalizedDeterminante]: true
        },
        fechaRegistro: fechaRegistro
      };

      await database.ref(`usuarios/${userCreated.uid}`).set(profileData);
      if (!wasManualLogin) {
        window.__AGUILA_MANUAL_LOGIN = false;
      }

      const user = buildSafeUser(userCreated, profileData, normalizedDeterminante);
      saveSession(user);

      window.PROFILE_STATE = window.PROFILE_STATE || {};
      window.PROFILE_STATE.determinante = normalizedDeterminante;
      window.PROFILE_STATE.nombrePromotor = user.nombrePromotor;
      window.PROFILE_STATE.userData = user;

      window.INVENTORY_CORE = window.INVENTORY_CORE || {};
      window.INVENTORY_CORE.determinante = normalizedDeterminante;

      window.inventoryStore = window.inventoryStore || {};
      window.inventoryStore.determinante = normalizedDeterminante;
      window.INVENTORY_STATE = window.INVENTORY_STATE || {};
      window.INVENTORY_STATE.determinante = normalizedDeterminante;
      window.ANALYTICS_STATE = window.ANALYTICS_STATE || {};
      window.ANALYTICS_STATE.determinante = normalizedDeterminante;

      return { success: true, user };
    } catch (error) {
      if (!wasManualLogin) {
        window.__AGUILA_MANUAL_LOGIN = false;
      }
      if (userCreated) {
        await userCreated.delete().catch(() => {});
        try {
          const auth = getFirebaseAuth();
          await auth.signOut();
        } catch (_) {}
      }
      clearSession();
      logAuthError('registerWithDeterminante', error);
      if ((error.message && error.message.includes('PERMISSION_DENIED')) || error.code === 'PERMISSION_DENIED') {
        return { success: false, error: 'Codigo de acceso invalido.' };
      }
      return {
        success: false,
        error: getFriendlyAuthError(error)
      };
    }
  })();

  try {
    return await activeRegisterPromise;
  } finally {
    activeRegisterPromise = null;
  }
}

/**
 * Cierra la sesion actual, limpia storage local y remueve listeners activos de Firebase.
 *
 * @returns {Promise<{success: boolean, error?: string}>} Resultado del cierre de sesion.
 */
async function logout() {
  try {
    clearSession();
    removeFirebaseListeners();

    window.INVENTORY_STATE = {};
    window.INVENTORY_CORE = window.INVENTORY_CORE || {};
    window.INVENTORY_CORE.determinante = null;
    window.inventoryStore = window.inventoryStore || {};
    window.inventoryStore.determinante = null;
    window.PROFILE_STATE = {};
    window.ANALYTICS_STATE = window.ANALYTICS_STATE || {};
    window.ANALYTICS_STATE.determinante = null;

    await getFirebaseAuth().signOut();
    window.dispatchEvent(new CustomEvent('aguila:logout'));

    return { success: true };
  } catch (error) {
    logAuthError('logout', error);

    return {
      success: false,
      error: 'No se pudo cerrar sesion por completo. Intenta de nuevo.'
    };
  }
}

/**
 * Verifica si existe una sesion local vigente y limpia sesiones expiradas o corruptas.
 *
 * @returns {boolean} True cuando la sesion existe y no ha expirado.
 */
function isSessionValid() {
  try {
    const rawSession = localStorage.getItem(AGUILA_SESSION_KEY);

    if (!rawSession) {
      return false;
    }

    const session = JSON.parse(rawSession);
    const expiresAt = Number(session?.expiresAt);

    if (!expiresAt || Date.now() >= expiresAt) {
      clearSession();
      return false;
    }

    const hasUser = Boolean(session?.user?.uid && session?.user?.determinante);
    if (!hasUser) {
      clearSession();
      return false;
    }

    return true;
  } catch (error) {
    clearSession();
    logAuthError('isSessionValid', error);
    return false;
  }
}

window.loginWithDeterminante = loginWithDeterminante;
window.registerWithDeterminante = registerWithDeterminante;
window.logout = logout;
window.isSessionValid = isSessionValid;
window.saveSession = saveSession;
window.buildSafeUser = buildSafeUser;
window.normalizeDeterminante = normalizeDeterminante;
window.AuthLoginModule = {
  loginWithDeterminante,
  registerWithDeterminante,
  logout,
  isSessionValid,
  saveSession,
  buildSafeUser,
  normalizeDeterminante
};
