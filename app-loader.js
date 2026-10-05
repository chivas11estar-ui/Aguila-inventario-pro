// ============================================================
// Aguila Inventario Pro - carga diferida de la app autenticada
// Mantiene ligera la pantalla publica de login para moviles.
// ============================================================

'use strict';

(function setupAguilaAppLoader() {
  if (window.loadAguilaAppModules) return;

  // Librería diferida (solo bajo demanda)
  const XLSX_SRC = 'https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js';
  const EXCELJS_SRC = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
  const EXCEL_REPORT_SRC = 'excel-report.js?v=1.0';

  // Fase 1: módulos base (mismo origin)
  const CORE_MODULES = [
    'security-utils.js?v=1.3',
    'ui.js?v=1.9',
    'listener-manager.js?v=1.0',
    'inventory-core.js?v=6.6',
    'scanner-mlkit.js?v=7.2',
    'refill-safe.js?v=6.9',
    'inventory.js?v=3.3',
    'search-controller.js?v=1.1',
    'lote-mover.js?v=1.1',
    'app.js?v=2.4',
    'audit.js?v=3.2',
    'system.js?v=1.3',
    'weather.js?v=1.7',
    'profile.js?v=1.8',
    'profile-ui.js?v=2.4',
    'analytics.js?v=2.0',
    'ai-phrases.js?v=1.6',
    'phrases.js?v=1.5'
  ];

  // Fase 2: módulos que dependen de la fase 1
  const DEPENDENT_MODULES = [
    'inventory-ui.js?v=3.3',
    'analytics-ui.js?v=2.0'
  ];

  let appModulesPromise = null;

  function loadScriptOnce(src) {
    const existing = document.querySelector(`script[data-aguila-src="${src}"]`);
    if (existing) return Promise.resolve();

    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      
      // ✅ LA REPARACIÓN: Fuerza la ejecución en orden
      script.async = false; 
      
      script.dataset.aguilaSrc = src;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(`No se pudo cargar ${src}`));
      document.head.appendChild(script);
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
      await Promise.all(CORE_MODULES.map(loadScriptOnce));
      await Promise.all(DEPENDENT_MODULES.map(loadScriptOnce));
    })();

    return appModulesPromise;
  };
})();
