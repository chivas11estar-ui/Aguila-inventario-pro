// ============================================================
// Águila Inventario Pro - Módulo: ui.js
// Copyright © 2026 José A. G. Betancourt
// ============================================================

// ============================================================
// DEFINICIÓN GLOBAL Y SEGURA DE showToast
// ============================================================
function normalizeToastText(value) {
  const repairedValue = typeof window.cleanAppText === 'function' ? window.cleanAppText(value) : value;

  return String(repairedValue ?? '')
    .replace(/\u00c3\u0081/g, 'Á')
    .replace(/\u00c3\u00a1/g, 'á')
    .replace(/\u00c3\u0089/g, 'É')
    .replace(/\u00c3\u00a9/g, 'é')
    .replace(/\u00c3\u008d/g, 'Í')
    .replace(/\u00c3\u00ad/g, 'í')
    .replace(/\u00c3\u0093/g, 'Ó')
    .replace(/\u00c3\u00b3/g, 'ó')
    .replace(/\u00c3\u009a/g, 'Ú')
    .replace(/\u00c3\u00ba/g, 'ú')
    .replace(/\u00c3\u0091/g, 'Ñ')
    .replace(/\u00c3\u00b1/g, 'ñ')
    .replace(/\u00c2\u00a1/g, '¡')
    .replace(/\u00c2\u00bf/g, '¿')
    .replace(/\s+/g, ' ')
    .trim();
}

window.showToast = function(message, type = 'info') {
  const cleanMessage = normalizeToastText(message);
  console.log('[TOAST]', type.toUpperCase(), '->', cleanMessage);
  
  const containerId = 'app-toast-container';
  let container = document.getElementById(containerId);
  
  if (!container) {
    container = document.createElement('div');
    container.id = containerId;
    container.style.cssText = 'position:fixed;top:20px;right:20px;z-index:99998;display:flex;flex-direction:column;gap:10px;max-width:400px;';
    document.body.appendChild(container);
  }
  
  const toast = document.createElement('div');
  toast.className = 'toast toast-' + type;
  toast.textContent = cleanMessage;
  toast.style.cssText = `
    background: var(--card-bg, #1e293b);
    color: var(--text, #ffffff);
    padding: 16px 20px;
    border-radius: 12px;
    box-shadow: var(--shadow-lg, 0 10px 15px -3px rgba(0,0,0,0.3));
    border-left: 4px solid ${getToastColor(type)};
    font-size: 14px;
    animation: slideIn 0.3s ease-out;
    cursor: pointer;
    border: 1px solid var(--border, #334155);
  `;
  
  container.appendChild(toast);
  
  const dismiss = () => {
    toast.style.cssText += 'opacity:0;transform:translateX(100%);transition:all 0.3s ease-out;';
    setTimeout(() => toast.remove(), 300);
  };

  setTimeout(dismiss, 3500);
  toast.addEventListener('click', dismiss);
};

function getToastColor(type) {
  const colors = {
    'success': '#10b981',
    'error': '#ef4444',
    'warning': '#f59e0b',
    'info': '#004aad'
  };
  return colors[type] || colors['info'];
}

// ============================================================
// MANEJO DE TABS
// ============================================================
function setupTabs() {
  const navItems = document.querySelectorAll('[data-tab]');
  
  navItems.forEach(item => {
    item.addEventListener('click', (e) => {
      e.preventDefault();
      const tabName = item.getAttribute('data-tab');

      if (typeof window.switchTab === 'function') {
        window.switchTab(tabName);
        refreshCameraOnTabChange(tabName);
        return;
      }
      
      document.querySelectorAll('.tab-content').forEach(tab => {
        tab.classList.remove('active');
        tab.classList.add('hidden');
      });
      
      document.querySelectorAll('[data-tab]').forEach(nav => {
        nav.classList.remove('active');
      });
      
      const tabElement = document.getElementById('tab-' + tabName);
      if (tabElement) {
        tabElement.classList.remove('hidden');
        tabElement.classList.add('active');
        refreshCameraOnTabChange(tabName);
      }
      
      item.classList.add('active');
      
      const sidebar = document.getElementById('sidebar');
      if (sidebar) {
        sidebar.classList.remove('active');
      }
    });
  });
}

function refreshCameraOnTabChange(tabName) {
  if (!window.ScannerService || !window.ScannerService.persistentStream) return;

  const activeTab = document.getElementById('tab-' + tabName);
  const video = activeTab?.querySelector('video');

  if (video) {
    window.ScannerService.attachToElement(video);
  }
}

// ============================================================
// STEPPERS DE CANTIDAD
// ============================================================
function enhanceQuantityInputs() {
  ['refill-boxes', 'refill-pieces', 'audit-boxes', 'audit-loose-pieces'].forEach((id) => {
    const input = document.getElementById(id);
    if (!input || input.dataset.aguilaStepper === 'true') return;

    const wrapper = document.createElement('div');
    wrapper.className = 'aguila-stepper';

    const minus = document.createElement('button');
    minus.type = 'button';
    minus.className = 'aguila-stepper-btn';
    minus.setAttribute('aria-label', 'Disminuir');
    minus.innerHTML = '<span class="material-icons-round">remove</span>';

    const plus = document.createElement('button');
    plus.type = 'button';
    plus.className = 'aguila-stepper-btn';
    plus.setAttribute('aria-label', 'Aumentar');
    plus.innerHTML = '<span class="material-icons-round">add</span>';

    input.parentNode.insertBefore(wrapper, input);
    wrapper.appendChild(minus);
    wrapper.appendChild(input);
    wrapper.appendChild(plus);
    input.dataset.aguilaStepper = 'true';

    // AG-AUDIT-DECIMAL: en auditoría se cuentan medias cajas (1.5), así que
    // el stepper avanza de 0.5 en 0.5. Relleno y piezas siguen en enteros.
    const step = id === 'audit-boxes' ? 0.5 : 1;

    const stepBy = (delta) => {
      const current = parseFloat(input.value) || 0;
      const min = input.min !== '' ? parseFloat(input.min) : 0;
      const next = Math.max(min, Math.round((current + delta * step) * 100) / 100);
      input.value = String(next);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };

    minus.addEventListener('click', () => stepBy(-1));
    plus.addEventListener('click', () => stepBy(1));
  });
}

window.enhanceQuantityInputs = enhanceQuantityInputs;

// ============================================================
// ENRUTADOR DE CÓDIGO DE BARRAS
// ============================================================
function routeBarcodeScanned(event) {
  const code = String(event?.detail?.code || '').trim();
  if (!code) return;

  const activeTab = window.APP_STATE?.activeTab
    || document.querySelector('.tab-content.active:not(.hidden)')?.id?.replace(/^tab-/, '')
    || '';

  const inputEvents = (input) => {
    input.value = code;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.focus();
  };

  if (activeTab === 'add') {
    const input = document.getElementById('add-barcode');
    if (!input) return;
    inputEvents(input);
    if (typeof window.buscarProductoParaAgregar === 'function') {
      window.buscarProductoParaAgregar(code);
    } else if (typeof window.buscarProductoPorCodigo === 'function') {
      window.buscarProductoPorCodigo(code).then((product) => {
        if (!product || (!product._exists && !product._catalogExists)) return;
        showToast(product._exists
          ? `Producto existente: ${product.nombre}`
          : `Producto encontrado en el catálogo: ${product.nombre}`, 'info');
        const name = document.getElementById('add-product-name');
        const brand = document.getElementById('add-brand');
        const pieces = document.getElementById('add-pieces-per-box');
        if (name) name.value = product.nombre || '';
        if (brand) brand.value = product.marca || '';
        if (pieces) pieces.value = product.piezasPorCaja || '';
      }).catch((error) => console.error('BARCODE_ADD_LOOKUP_FAILED', error));
    }
    return;
  }

  if (activeTab === 'refill') {
    const input = document.getElementById('refill-barcode');
    if (!input) return;
    inputEvents(input);
    const search = window.searchProductForRefillSafe || window.searchProductForRefill;
    if (typeof search === 'function') search(code);
    return;
  }

  if (activeTab === 'audit') {
    const input = document.getElementById('audit-barcode');
    if (!input) return;
    inputEvents(input);
    if (typeof window.buscarProductoAudit === 'function') window.buscarProductoAudit();
  }
}

function installBarcodeEventRouter() {
  if (window.__aguilaBarcodeRouterInstalled) return;
  window.addEventListener('barcodeScanned', routeBarcodeScanned);
  window.__aguilaBarcodeRouterInstalled = true;
}

function connectGlobalScanButtons() {
  ['btn-scan-add', 'btn-scan-refill', 'btn-scan-audit'].forEach((buttonId) => {
    document.getElementById(buttonId)?.addEventListener('click', (event) => {
      event.preventDefault();
      window.openScanner(() => {});
    });
  });

  document.getElementById('btn-trigger-scan')?.addEventListener('click', (e) => {
    e.preventDefault();
    window.openScanner((code) => {
      if (window.bridgeScanToSearch) {
        window.bridgeScanToSearch(code);
      } else {
        const input = document.getElementById('global-search-input');
        if (input) {
          input.value = code;
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
    });
  });

  document.getElementById('close-scanner')?.addEventListener('click', (e) => {
    e.preventDefault();
    if (window.ScannerService && typeof window.ScannerService.hardStop === 'function') {
      window.ScannerService.hardStop();
    } else if (window.ScannerService) {
      window.ScannerService.stop();
    }

    const modal = document.getElementById('scanner-modal');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('active');
    }
  });
}

// ============================================================
// INICIALIZACIÓN
// ============================================================
function initUI() {
  setupTabs();
  installBarcodeEventRouter();
  connectGlobalScanButtons();
  enhanceQuantityInputs();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initUI);
} else {
  initUI();
}

console.log('✅ ui.js cargado correctamente');
