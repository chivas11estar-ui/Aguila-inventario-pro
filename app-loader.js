// ============================================================
// Águila Inventario Pro - app-loader.js
// Carga diferida de la app autenticada
// Mantiene ligera la pantalla pública de login para móviles.
// Copyright © 2026 José A. G. Betancourt
// ============================================================

'use strict';

(function setupAguilaAppLoader() {
  if (window.loadAguilaAppModules) return;

  const XLSX_SRC = 'https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js';
  const EXCELJS_SRC = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
  const EXCEL_REPORT_SRC = 'excel-report.js?v=1.0';
  const DEFAULT_ENHANCEMENT_TIMEOUT_MS = 4000;

  // Fase 1: módulos base (mismo origin)
  const CORE_MODULES = [
    'security-utils.js?v=1.3',
    'ui.js?v=1.9',
    'listener-manager.js?v=1.0',
    'inventory-core.js?v=6.6',
    'scanner-mlkit.js?v=7.3',
    'refill-safe.js?v=7.0',
    'inventory.js?v=3.3',
    'search-controller.js?v=1.1',
    'lote-mover.js?v=1.1',
    'app.js?v=2.5',
    'audit.js?v=3.3',
    'system.js?v=1.3',
    'weather.js?v=1.8',
    'profile-ui.js?v=2.6',
    'analytics.js?v=2.0',
    'alerts.js?v=1.0',
    'ai-phrases.js?v=1.8'
  ];

  // Fase 2: módulos que dependen de la fase 1
  const DEPENDENT_MODULES = [
    'inventory-ui.js?v=3.4',
    'analytics-ui.js?v=2.0'
  ];

  // Fase 3: módulos opcionales que amplían vistas sin poder bloquear el arranque
  const ENHANCEMENT_MODULES = [
    'refills-today.js?v=1.0',
    'analytics-refill-dropdown.js?v=1.0'
  ];

  let appModulesPromise = null;

  function loadScriptOnce(src) {
    const existing = document.querySelector(`script[data-aguila-src="${src}"]`);
    if (existing) {
      if (existing.dataset.aguilaLoaded === 'true') return Promise.resolve();
      if (existing.dataset.aguilaFailed === 'true') {
        existing.remove();
      } else {
        return new Promise((resolve, reject) => {
          existing.addEventListener('load', () => resolve(), { once: true });
          existing.addEventListener('error', () => reject(new Error(`No se pudo cargar ${src}`)), { once: true });
        });
      }
    }

    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.async = false;
      script.dataset.aguilaSrc = src;
      script.onload = () => {
        script.dataset.aguilaLoaded = 'true';
        resolve();
      };
      script.onerror = () => {
        script.dataset.aguilaFailed = 'true';
        reject(new Error(`No se pudo cargar ${src}`));
      };
      document.head.appendChild(script);
    });
  }

  function loadOptionalScriptWithTimeout(src, timeoutMs) {
    return new Promise((resolve) => {
      let settled = false;
      let timerId = null;

      const finish = (warningMessage) => {
        if (settled) return;
        settled = true;
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        if (warningMessage) console.warn(warningMessage);
        resolve();
      };

      if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
        timerId = setTimeout(() => {
          finish(`⚠️ [app-loader] Timeout cargando módulo opcional (${src}, ${timeoutMs}ms). Se continúa el arranque.`);
        }, timeoutMs);
      }

      loadScriptOnce(src)
        .then(() => finish(null))
        .catch((err) => {
          finish(`⚠️ [app-loader] Módulo opcional no disponible (${src}): ${err?.message || err}`);
        });
    });
  }

  window.ensureAguilaXLSX = async function ensureAguilaXLSX() {
    if (window.XLSX) return;
    await loadScriptOnce(XLSX_SRC);
  };

  window.ensureAguilaExcelReport = async function ensureAguilaExcelReport() {
    if (!window.ExcelJS) {
      try { await loadScriptOnce(EXCELJS_SRC); }
      catch (e) { console.warn('ExcelJS no disponible, se usará CSV:', e.message); }
    }
    if (!window.AguilaExcel) await loadScriptOnce(EXCEL_REPORT_SRC);
  };

  window.loadAguilaAppModules = function loadAguilaAppModules() {
    if (appModulesPromise) return appModulesPromise;

    appModulesPromise = (async () => {
      try {
        await Promise.all(CORE_MODULES.map(loadScriptOnce));
        await Promise.all(DEPENDENT_MODULES.map(loadScriptOnce));
      } catch (coreError) {
        // Liberar la promesa fallida para permitir reintentos si vuelve la red
        appModulesPromise = null;
        throw coreError;
      }

      // Aislamiento estricto + timeout: un módulo opcional lento o fallido nunca bloquea el arranque
      const configuredTimeout = Number(window.AGUILA_ENHANCEMENT_TIMEOUT_MS);
      const enhancementTimeoutMs = Number.isFinite(configuredTimeout) && configuredTimeout > 0
        ? configuredTimeout
        : DEFAULT_ENHANCEMENT_TIMEOUT_MS;

      await Promise.allSettled(
        ENHANCEMENT_MODULES.map((src) => loadOptionalScriptWithTimeout(src, enhancementTimeoutMs))
      );
    })();

    return appModulesPromise;
  };
})();

console.log('✅ app-loader.js cargado (phrases.js jubilado en v8.4)');