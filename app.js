/* ============================================================
   Aguila Inventario Pro - app.js
   Logica principal y navegacion eficiente
   ============================================================ */

let isOnline = navigator.onLine;
let lastAnalyticsLoad = 0;
window.APP_STATE = window.APP_STATE || { activeTab: 'inventory' };

function triggerPendingRefillsRetry(trigger = 'online') {
  const retryFn = window.retryPendingRefillsToday
    || window.retryPendingRefills
    || window.reintentarRellenosPendientes
    || window.reintentarPendientesHoy
    || window.retryPendingRefillOperations;
  if (typeof retryFn !== 'function') return null;

  try {
    return Promise.resolve(retryFn({ trigger, auto: true })).catch((err) => {
      console.warn('⚠️ [app] Reintento automático de pendientes:', err?.message || err);
    });
  } catch (err) {
    console.warn('⚠️ [app] Reintento automático de pendientes:', err?.message || err);
    return null;
  }
}

window.triggerPendingRefillsRetry = triggerPendingRefillsRetry;

window.addEventListener('online', () => {
  isOnline = true;
  updateOfflineStatus();
  showToast('Conexión establecida', 'success');
  if (typeof window.checkRefillsTodayRollover === 'function') {
    window.checkRefillsTodayRollover();
  }
  triggerPendingRefillsRetry('online');
});

window.addEventListener('offline', () => {
  isOnline = false;
  updateOfflineStatus();
  showToast('Modo offline activado', 'warning');
});

function updateOfflineStatus() {
  const btn = document.getElementById('btn-offline-status');
  if (!btn) return;

  const icon = btn.querySelector('.material-icons-round');
  if (icon) {
    icon.textContent = isOnline ? 'sensors' : 'sensors_off';
  } else {
    btn.textContent = isOnline ? 'En línea' : 'Offline';
  }
  btn.title = isOnline ? 'En línea' : 'Sin conexión (Modo Offline)';
}

function switchTab(tabName, updateHash = true, isEdit = false) {
  if (!tabName) return;

  const selectedTab = document.getElementById(`tab-${tabName}`);
  if (!selectedTab) return;

  if (tabName === 'add' && !isEdit) {
    window.EDITING_PRODUCT_ID = null;
    const addForm = document.getElementById('add-product-form');
    if (addForm) addForm.reset();
    const submitBtn = document.querySelector('#add-product-form button[type="submit"]');
    if (submitBtn) {
      submitBtn.textContent = '✅ Guardar Producto';
      submitBtn.style.background = '';
    }
    const formTitle = document.querySelector('#tab-add h2');
    if (formTitle) {
      formTitle.textContent = '➕ Agregar Producto';
    }
  } else if (tabName !== 'add') {
    window.EDITING_PRODUCT_ID = null;
  }

  window.APP_STATE = window.APP_STATE || {};
  window.APP_STATE.activeTab = tabName;

  const currentTab = document.querySelector('.tab-content.active');
  if (currentTab?.id === selectedTab.id && !selectedTab.classList.contains('hidden')) return;

  // Si updateHash es true, actualizamos la URL para que el botón "Atrás" de Android funcione
  if (updateHash) {
    window.location.hash = tabName;
  }

  document.querySelectorAll('.tab-content').forEach((tab) => {
    tab.classList.remove('active');
    tab.classList.add('hidden');
  });

  selectedTab.classList.remove('hidden');
  selectedTab.classList.add('active');
  selectedTab.scrollTop = 0;
  window.scrollTo(0, 0);

  const navTarget = tabName === 'refills-today' ? 'refill' : tabName;
  document.querySelectorAll('.bottom-nav [data-tab], #sidebar [data-tab]').forEach((item) => {
    item.classList.toggle('active', item.getAttribute('data-tab') === navTarget);
  });

  runTabLoader(tabName);

  const sidebar = document.getElementById('sidebar');
  if (sidebar) sidebar.classList.remove('active');
}

// Escuchar cambios en el hash (Botón atrás de Android)
window.addEventListener('hashchange', () => {
  const hash = window.location.hash.replace('#', '');
  if (hash) switchTab(hash, false);
});

async function runTabLoader(tabName) {
  if (tabName === 'alerts') {
    const hasMovs = Array.isArray(window.ANALYTICS_STATE?.movimientos)
      && window.ANALYTICS_STATE.movimientos.length > 0;
    const hasLastLoaded = Boolean(
      window.ANALYTICS_STATE?._lastLoadedAt || window.ANALYTICS_STATE?.lastLoadedAt
    );
    if ((!window.ANALYTICS_STATE?.movimientos || !hasLastLoaded || (!hasMovs && window.ANALYTICS_STATE?._dirty))
      && typeof window.loadStats === 'function') {
      try {
        await window.loadStats();
      } catch (err) {
        console.warn('⚠️ [app] Error al cargar estadísticas para Alertas:', err?.message || err);
      }
    }
    if (typeof window.loadRefillsToday === 'function'
      && !window.REFILLS_TODAY_STATE?._subscribedDet
      && !window.REFILLS_TODAY_STATE?._isSubscribing) {
      Promise.resolve(window.loadRefillsToday())
        .then(() => {
          if (window.APP_STATE?.activeTab === 'alerts') window.renderAlertsTab?.();
          window.updateAlertsBadge?.();
        })
        .catch(() => {});
    }
    window.renderAlertsTab?.();
    window.updateAlertsBadge?.();
    return;
  }

  if (tabName === 'refills-today') {
    if (typeof window.loadRefillsToday === 'function') {
      window.loadRefillsToday();
    } else if (typeof window.renderRefillsTodayUI === 'function') {
      window.renderRefillsTodayUI();
    }
    return;
  }

  if (tabName === 'refill') {
    if (typeof window.refreshRefillsTodaySummary === 'function') {
      window.refreshRefillsTodaySummary();
    }
    return;
  }

  if (tabName === 'analytics') {
    if (typeof window.loadStats === 'function') {
      const maybePromise = (typeof window.recargarEstadisticasSiViejas === 'function')
        ? window.recargarEstadisticasSiViejas()
        : window.loadStats(Boolean(window.ANALYTICS_STATE && window.ANALYTICS_STATE._dirty));
      if (maybePromise && typeof maybePromise.finally === 'function') {
        maybePromise.finally(() => {
          if (typeof window.refreshAnalyticsRefillDropdown === 'function') {
            window.refreshAnalyticsRefillDropdown();
          }
        });
      }
    } else if (typeof window.renderAnalyticsUI === 'function') {
      window.renderAnalyticsUI();
    }
    // Cargar listener diario una sola vez desde el loader de la pestaña (nunca desde refreshAnalyticsRefillDropdown)
    if (typeof window.loadRefillsToday === 'function'
      && !window.REFILLS_TODAY_STATE?._subscribedDet
      && !window.REFILLS_TODAY_STATE?._isSubscribing) {
      Promise.resolve(window.loadRefillsToday()).catch(() => {});
    }
    if (typeof window.refreshAnalyticsRefillDropdown === 'function') {
      window.refreshAnalyticsRefillDropdown();
    }
    return;
  }

  if (tabName === 'inventory' || tabName === 'out-of-stock') {
    // Las tarjetas de Stock muestran promedios: refrescar estadísticas
    // en segundo plano si están sucias o viejas (>30 s).
    if (typeof window.recargarEstadisticasSiViejas === 'function') {
      window.recargarEstadisticasSiViejas();
    }
    if (window.INVENTORY_CORE && typeof window.INVENTORY_CORE._unsubscribeInventario === 'function') {
      if (typeof window.applyFiltersAndRender === 'function') {
        window.applyFiltersAndRender();
      }
      return;
    }
    if (typeof window.loadInventory === 'function') {
      window.loadInventory();
    }
    return;
  }

  if (tabName === 'audit' && typeof window.loadAuditUI === 'function') {
    window.loadAuditUI();
    return;
  }

  if (tabName === 'system') {
    if (typeof window.loadUserProfile === 'function') {
      window.loadUserProfile();
      return;
    }

    setTimeout(() => {
      if (typeof window.loadUserProfile === 'function') window.loadUserProfile();
    }, 500);
  }
}

window.switchTab = switchTab;

document.addEventListener('click', (e) => {
  const navItem = e.target.closest('[data-tab]');
  if (!navItem) return;

  e.preventDefault();
  switchTab(navItem.getAttribute('data-tab'));
});

document.getElementById('btn-menu')?.addEventListener('click', () => {
  document.getElementById('sidebar')?.classList.toggle('active');
});

document.getElementById('btn-scanner')?.addEventListener('click', () => {
  const openFn = typeof window.openScanner === 'function'
    ? window.openScanner
    : (typeof openScanner === 'function' ? openScanner : null);
  if (openFn) {
    openFn((barcode) => {
      const activeTab = window.APP_STATE?.activeTab || 'inventory';
      if (activeTab === 'inventory' && typeof window.bridgeScanToSearch === 'function') {
        const bridged = window.bridgeScanToSearch(barcode);
        if (bridged === false) {
          showToast(`Código detectado: ${barcode}`, 'success');
        }
      } else if (!['add', 'refill', 'audit', 'analytics'].includes(activeTab)) {
        showToast(`Código detectado: ${barcode}`, 'success');
      }
    });
  } else {
    showToast('El escáner no está disponible', 'error');
  }
});

function handleCloseScannerRequest() {
  if (typeof window.closeScanner === 'function') {
    window.closeScanner();
  } else if (typeof closeScanner === 'function') {
    closeScanner();
  } else {
    window.ScannerService?.hardStop?.();
    const modal = document.getElementById('scanner-modal');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('active');
    }
  }
}

document.getElementById('close-scanner')?.addEventListener('click', handleCloseScannerRequest);
document.getElementById('close-scanner-top')?.addEventListener('click', handleCloseScannerRequest);

document.getElementById('btn-add-product')?.addEventListener('click', () => {
  showToast('Función de agregar producto en desarrollo', 'info');
});

document.getElementById('btn-change-password')?.addEventListener('click', () => {
  showToast('Función de cambiar contraseña en desarrollo', 'info');
});

function initAppDomState() {
  updateOfflineStatus();

  // Cargar pestaña inicial basada en el hash
  const initialHash = window.location.hash.replace('#', '');
  if (initialHash) {
    switchTab(initialHash, false);
  }

  typeof window.updateAlertsBadge === 'function' && window.updateAlertsBadge();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAppDomState);
} else {
  initAppDomState();
}

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key === 'h') {
    e.preventDefault();
    switchTab('inventory');
  }

  if (e.key === 'Escape') {
    const modal = document.getElementById('scanner-modal');
    if (modal && !modal.classList.contains('hidden')) {
      handleCloseScannerRequest();
    }
  }
});

// ============================================================
// RECONEXIÓN AL VOLVER DEL SEGUNDO PLANO + CAMBIO DE DÍA
// ============================================================
let reconexionTimer = null;
function reconectarRTDBSiHaceFalta() {
  if (typeof window.checkRefillsTodayRollover === 'function') {
    window.checkRefillsTodayRollover();
  }
  typeof window.updateAlertsBadge === 'function' && window.updateAlertsBadge();
  if (typeof firebase === 'undefined' || typeof firebase.database !== 'function') return;
  clearTimeout(reconexionTimer);
  reconexionTimer = setTimeout(() => {
    try {
      const db = firebase.database();
      db.ref('.info/connected').once('value').then((snap) => {
        if (snap.val() === true) return;
        console.warn('🔄 Realtime Database desconectado: reiniciando conexión');
        db.goOffline();
        setTimeout(() => db.goOnline(), 400);
      });
    } catch (e) {
      console.warn('Reconexión RTDB:', e.message);
    }
  }, 2500);
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') reconectarRTDBSiHaceFalta();
});
window.addEventListener('online', reconectarRTDBSiHaceFalta);
window.addEventListener('pageshow', (e) => { if (e.persisted) reconectarRTDBSiHaceFalta(); });