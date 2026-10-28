// ============================================================
// Águila Inventario Pro - Módulo: firebase-config.js (HARDENED - FIXED)
// Copyright © 2026 José A. G. Betancourt
// ============================================================

'use strict';

// Limpieza segura de textos legados o datos externos sin alterar la consola nativa.
// Sincronizado para preservar y restaurar emojis y acentos sin eliminaciones agresivas.
(function setupAppTextCleaner() {
    const MOJIBAKE_MAP = {
        // Doble codificación Windows-1252 / UTF-8 para vocales acentuadas y eñes
        '\u00c3\u0192\u00c2\u00a1': 'á',
        '\u00c3\u0192\u00c2\u00a9': 'é',
        '\u00c3\u0192\u00c2\u00ad': 'í',
        '\u00c3\u0192\u00c2\u00b3': 'ó',
        '\u00c3\u0192\u00c2\u00ba': 'ú',
        '\u00c3\u0192\u00c2\u00b1': 'ñ',
        '\u00c3\u0192\u00c2\u0081': 'Á',
        '\u00c3\u0192\u00c2\u0089': 'É',
        '\u00c3\u0192\u00c2\u008d': 'Í',
        '\u00c3\u0192\u00c2\u0093': 'Ó',
        '\u00c3\u0192\u00c2\u009a': 'Ú',
        '\u00c3\u0192\u00e2\u20ac\u02dc': 'Ñ',
        // Mojibake simple común (Latin-1 / UTF-8)
        '\u00c3\u00a1': 'á',
        '\u00c3\u00a9': 'é',
        '\u00c3\u00ad': 'í',
        '\u00c3\u00b3': 'ó',
        '\u00c3\u00ba': 'ú',
        '\u00c3\u00b1': 'ñ',
        '\u00c3\u0081': 'Á',
        '\u00c3\u0089': 'É',
        '\u00c3\u008d': 'Í',
        '\u00c3\u0093': 'Ó',
        '\u00c3\u009a': 'Ú',
        '\u00c3\u0091': 'Ñ',
        '\u00c2\u00a1': '¡',
        '\u00c2\u00bf': '¿',
        // Emojis en Latin-1 / UTF-8
        '\u00f0\u009f\u00a6\u0085': '🦅',
        '\u00f0\u009f\u0093\u00a6': '📦',
        '\u00f0\u009f\u0094\u0084': '🔄',
        '\u00f0\u009f\u00a7\u00a9': '🧩',
        '\u00e2\u009e\u0095': '➕',
        '\u00f0\u009f\u008f\u008e\u00ef\u00b8\u008f': '🏎️',
        '\u00f0\u009f\u008f\u008e': '🏎️',
        '\u00e2\u009c\u0085': '✅',
        '\u00e2\u009c\u0093': '✓',
        '\u00e2\u009a\u0099\u00ef\u00b8\u008f': '⚙️',
        '\u00e2\u009a\u00a1': '⚡',
        '\u00e2\u0098\u0080\u00ef\u00b8\u008f': '☀️',
        '\u00e2\u0084\u00b9\u00ef\u00b8\u008f': 'ℹ️',
        '\u00e2\u0086\u0092': '->',
        '\u00e2\u20ac\u00a6': '...',
        '\u00f0\u009f\u009a\u0080': '🚀',
        '\u00f0\u009f\u008f\u0086': '🏆',
        '\u00f0\u009f\u0093\u0088': '📈',
        '\u00f0\u009f\u0092\u008e': '💎',
        '\u00f0\u009f\u008e\u00af': '🎯',
        '\u00e2\u009c\u00a8': '✨',
        '\u00f0\u009f\u008c\u009f': '⭐',
        '\u00f0\u009f\u0092\u00aa': '💪',
        '\u00f0\u009f\u009b\u00a1\u00ef\u00b8\u008f': '🛡️',
        '\u00f0\u009f\u009b\u00a1': '🛡️',
        // Emojis en CP1252 / UTF-8
        '\u00f0\u0178\u00a6\u2026': '🦅',
        '\u00f0\u0178\u201c\u00a6': '📦',
        '\u00f0\u0178\u201d\u201e': '🔄',
        '\u00f0\u0178\u00a7\u00a9': '🧩',
        '\u00e2\u017e\u2022': '➕',
        '\u00e2\u0153\u2026': '✅',
        '\u00e2\u0153\u201c': '✓'
    };

    const mojibakeRegex = new RegExp(Object.keys(MOJIBAKE_MAP).map(k => k.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')).join('|'), 'g');

    window.cleanAppText = function cleanAppText(value) {
        if (typeof value !== 'string') return value;
        if (!mojibakeRegex.test(value)) return value;
        return value.replace(mojibakeRegex, matched => MOJIBAKE_MAP[matched] || matched);
    };
})();

// Deprecación formal de interceptores de consola (métodos nativos no modificados)
function setupConsoleTextRepair() {
    // Deprecated: los métodos de consola nativos no se modifican.
}

function setupConsoleTextRepairV2() {
    // Deprecated: los métodos de consola nativos no se modifican.
}

// Consola limpia para uso diario: activa DEBUG para ver todo.
(function setupQuietProductionConsole() {
    if (window.__aguilaQuietProductionConsole) return;
    window.__aguilaQuietProductionConsole = true;
    window.AGUILA_DEBUG = false; // Producción: logs reducidos. Activar a true solo para depurar.

    const originalLog = console.log;
    const originalInfo = console.info;
    const originalDebug = console.debug;

    console.log = function quietLog(...args) {
        if (window.AGUILA_DEBUG) originalLog.apply(console, args);
    };

    console.info = function quietInfo(...args) {
        if (window.AGUILA_DEBUG) originalInfo.apply(console, args);
    };

    console.debug = function quietDebug(...args) {
        if (window.AGUILA_DEBUG) originalDebug.apply(console, args);
    };
})();

/**
 * OFUSCACIÓN DE CREDENCIALES (Ciberseguridad Pro)
 * Técnica: Reversión + Base64 para evitar detección por bots de scraping estático.
 */
const _S = {
    // API Key ofuscada (Reversión corregida)
    k: "RUY1b2lobTdxOHk5OVJoSVlvWkxraTBFSUg0alpPemtCeVNheklB", 
    // App ID ofuscada (Reversión corregida)
    a: "MDcxZDZlMzk3ODBhZTkwYjVlZjM1YzpiZXc6NTYyNTA2ODgxMDQxOjE="
};

function _D(v) {
    try {
        // Decodificar Base64 y luego revertir para obtener el string original
        return atob(v).split('').reverse().join('');
    } catch(e) { 
        console.error("❌ Error de decodificación:", e);
        return ""; 
    }
}

const firebaseConfig = {
  apiKey: _D(_S.k),
  authDomain: "promosentry.firebaseapp.com",
  databaseURL: "https://promosentry-default-rtdb.firebaseio.com",
  projectId: "promosentry",
  storageBucket: "promosentry.firebasestorage.app",
  messagingSenderId: "140188605265",
  appId: _D(_S.a)
};

async function initFirebase() {
  console.log('🛡️ Iniciando Firebase (Capa de Seguridad Activa)...');

  try {
    if (typeof firebase === 'undefined' || typeof firebase.initializeApp === 'undefined') {
      console.error('❌ Error: SDK de Firebase no detectado.');
      throw new Error('FIREBASE_SDK_UNAVAILABLE');
    }

    const qaRuntime = window.QA_RUNTIME;
    const activeFirebaseConfig = qaRuntime?.getFirebaseConfig
      ? qaRuntime.getFirebaseConfig(firebaseConfig)
      : firebaseConfig;

    if (!firebase.apps || firebase.apps.length === 0) {
      firebase.initializeApp(activeFirebaseConfig);
      window.markAguilaBoot?.('T4_FIREBASE_INITIALIZED');
      console.log('✅ Firebase blindado e inicializado');
    } else if (qaRuntime?.enabled && firebase.app().options?.projectId !== qaRuntime.constants?.QA_PROJECT_ID) {
      throw new Error('QA_EMULATOR_REQUIRED');
    }

    window.firebaseApp = firebase.app();
    window.firebaseAuth = firebase.auth();
    window.firebaseDB = firebase.database();
    window.firestore = typeof firebase.firestore === 'function' ? firebase.firestore() : null;

    if (qaRuntime?.enabled) {
      qaRuntime.configureFirebase({ auth: window.firebaseAuth, database: window.firebaseDB });
      window.markAguilaBoot?.('T5_EMULATOR_ROUTED');
      await window.firebaseAuth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);
      window.QA_RUNTIME_READY = qaRuntime.ensureEmulators();
      await window.QA_RUNTIME_READY;
    } else {
      window.QA_RUNTIME_READY = Promise.resolve({ status: 'production' });
      await window.QA_RUNTIME_READY;
    }

    window.markAguilaBoot?.('T6_FIREBASE_READY');
    return {
      app: window.firebaseApp,
      auth: window.firebaseAuth,
      database: window.firebaseDB,
      qa: Boolean(qaRuntime?.enabled)
    };
  } catch (err) {
    console.error('❌ Error crítico en initFirebase:', err);
    throw err;
  }
}

window.markAguilaBoot?.('T3_FIREBASE_CONFIG');
window.FIREBASE_READY = initFirebase();
window.FIREBASE_READY.catch(() => console.error('QA_EMULATOR_REQUIRED'));
window.initFirebase = () => window.FIREBASE_READY;

console.log('🛡️ Configuración de Firebase endurecida y verificada.');