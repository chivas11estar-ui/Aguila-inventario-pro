// ============================================================
// Águila Inventario Pro - Módulo: app-loader.js
// Cargador dinámico de scripts con orden estricto de ejecución
// Copyright © 2025 José A. G. Betancourt
// ============================================================

// Registry de scripts ya inyectados (evita duplicados en el DOM)
const loadedScripts = new Map(); // src -> Promise

/**
 * Carga un script externo UNA sola vez y garantiza que la Promise
 * se resuelva hasta que el script se ha ejecutado por completo.
 *
 * CORRECCIÓN DE CARRERA (RACE CONDITION):
 * Antes se usaba `script.defer = true;`. En navegadores móviles, los
 * scripts inyectados dinámicamente IGNORAN la atribución `defer` y se
 * ejecutan en desorden según su latencia de red, provocando que
 * profile-ui.js intentara renderizar antes de que sus dependencias
 * (profile.js, phrases.js, etc.) existieran en el ámbito global.
 *
 * Con `script.async = false` el navegador coloca el recurso en la
 * "lista de scripts en espera" (pending parsing list) y respeta el
 * orden estricto de inyección, igual que los <script defer> estáticos.
 *
 * @param {string} src - Ruta o URL del script a cargar.
 * @returns {Promise<HTMLScriptElement>} Resuelve al ejecutarse el script.
 */
function loadScriptOnce(src) {
  // 1. Reutilizar la carga si este src ya fue solicitado (anti-duplicados)
  if (loadedScripts.has(src)) {
    return loadedScripts.get(src);
  }

  const loadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    // ⛔ Corrección de carrera: antes se usaba defer (los scripts dinámicos
    //    lo ignoran en móviles y se ejecutaban en desorden).
    // ✅ async = false fuerza la ejecución en el orden estricto del array.
    script.async = false;

    script.onload = () => resolve(script);
    script.onerror = (err) => {
      // Permitir reintento futuro eliminando del registry
      loadedScripts.delete(src);
      reject(new Error(`❌ Fallo al cargar script: ${src}`));
    };

    // La inyección en <head> mantiene el orden relativo de todos los
    // elementos con async=false creados secuencialmente.
    (document.head || document.documentElement).appendChild(script);
  });

  loadedScripts.set(src, loadPromise);
  return loadPromise;
}

/**
 * Carga una lista de scripts de forma SECUENCIAL garantizando que las
 * dependencias globales del anterior existen antes de ejecutar el siguiente.
 *
 * @param {string[]} srcList - Rutas en estricto orden de dependencia.
 * @returns {Promise<void>}
 */
async function loadScriptsInOrder(srcList) {
  if (!Array.isArray(srcList)) return;
  for (const src of srcList) {
    await loadScriptOnce(src);
  }
}

// ============================================================
// BOOTSTRAP: carga diferida del módulo Perfil
// ============================================================
const PROFILE_TAB_SCRIPTS = [
  'phrases.js?v=1.2',
  'ai-phrases.js?v=1.5',
  'ai-phrases-enhanced.js?v=1.0',
  'profile.js?v=1.5',
  'profile-ui.js?v=1.8'
];

/**
 * Loader por pestaña invocado desde switchTab() (app.js).
 * El perfil se carga bajo demanda para no congelar la UI al iniciar.
 */
function runTabLoader(tabName) {
  if (tabName === 'perfil') {
    loadScriptsInOrder(PROFILE_TAB_SCRIPTS)
      .then(() => {
        console.log('🧩 Scripts del Perfil cargados en orden.');
        // Notificar a la UI para que renderice cuando ya existan las dependencias
        document.dispatchEvent(new CustomEvent('profile-scripts-ready'));
      })
      .catch(err => console.error('⚠️ Error en el loader del Perfil:', err));
  }
}

// Exponer API mínima al scope global (convención del proyecto: sin módulos ES)
window.loadScriptOnce = loadScriptOnce;
window.loadScriptsInOrder = loadScriptsInOrder;
window.runTabLoader = runTabLoader;

console.log('✅ app-loader.js cargado correctamente');
