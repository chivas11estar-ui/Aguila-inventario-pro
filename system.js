/// ============================================================
// Águila Inventario Pro - Módulo: system.js
// Copyright © 2026 José A. G. Betancourt
// Diagnóstico, Salud del Sistema y Sensor de Conexión Realtime
// ============================================================

// ============================================================
// DIAGNÓSTICO DEL SISTEMA
// ============================================================
function diagnosticoFirebase() {
  console.log('🔍 Iniciando diagnóstico de Firebase...');

  const getDeviceType = () => {
    const ua = navigator.userAgent.toLowerCase();
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;

    if (isStandalone) {
      if (ua.includes('android')) return 'App Instalada (Android)';
      if (ua.includes('iphone') || ua.includes('ipad')) return 'App Instalada (iOS)';
      return 'App Instalada (Escritorio)';
    }

    if (ua.includes('android')) return 'Navegador Móvil (Android)';
    if (ua.includes('iphone') || ua.includes('ipad')) return 'Navegador Móvil (iOS)';

    if (ua.includes('chrome')) return 'Chrome (Escritorio)';
    if (ua.includes('firefox')) return 'Firefox (Escritorio)';
    if (ua.includes('safari')) return 'Safari (Escritorio)';
    if (ua.includes('edge')) return 'Edge (Escritorio)';

    return 'Navegador Web';
  };

  const getConnectionType = () => {
    if (!navigator.onLine) return 'Sin Conexión';

    const connection = navigator.connection ||
      navigator.mozConnection ||
      navigator.webkitConnection;

    if (!connection) return 'Wi-Fi o Datos';

    const type = connection.type || connection.effectiveType;
    if (type === 'wifi') return 'Wi-Fi';
    if (type === 'cellular' || type === '4g' || type === '3g' || type === '2g') return 'Datos Móviles';
    if (type === 'ethernet') return 'Ethernet';

    return 'Conectado';
  };

  const diagnostico = {
    timestamp: new Date().toISOString(),
    firebase: {
      cargado: typeof firebase !== 'undefined',
      apps: firebase?.apps?.length || 0,
      auth: typeof firebase?.auth === 'function',
      database: typeof firebase?.database === 'function'
    },
    usuario: {
      autenticado: !!firebase?.auth()?.currentUser,
      uid: firebase?.auth()?.currentUser?.uid || null,
      email: firebase?.auth()?.currentUser?.email || null
    },
    conexion: {
      online: navigator.onLine,
      tipo: getConnectionType()
    },
    dispositivo: {
      tipo: getDeviceType(),
      idioma: navigator.language
    }
  };

  console.log('📋 Diagnóstico completo:', diagnostico);

  const mensaje = `
🔥 Firebase: ${diagnostico.firebase.cargado ? '✅' : '❌'}
📱 Apps: ${diagnostico.firebase.apps}
🔐 Auth: ${diagnostico.firebase.auth ? '✅' : '❌'}
💾 Database: ${diagnostico.firebase.database ? '✅' : '❌'}

👤 Usuario: ${diagnostico.usuario.autenticado ? '✅ Autenticado' : '❌ No autenticado'}
📧 Email: ${diagnostico.usuario.email || 'N/A'}

🌐 Conexión: ${diagnostico.conexion.online ? '✅ Online' : '❌ Offline'}
📶 Tipo: ${diagnostico.conexion.tipo}

💻 Plataforma: ${diagnostico.dispositivo.tipo}
  `;

  alert(mensaje);
  if (typeof showToast === 'function') {
    showToast('Diagnóstico completado.', 'info');
  }
}

// ============================================================
// ESTADÍSTICAS DEL SISTEMA
// ============================================================
async function showSystemStats() {
  const userId = firebase.auth().currentUser?.uid;
  if (!userId) {
    if (typeof showToast === 'function') showToast('No hay usuario autenticado', 'error');
    return;
  }

  try {
    const userSnapshot = await firebase.database().ref('usuarios/' + userId).once('value');
    const userData = userSnapshot.val();
    const determinante = userData?.determinante;

    if (!determinante) {
      if (typeof showToast === 'function') showToast('No se encontró tienda asociada', 'error');
      return;
    }

    const snapshot = await firebase.database().ref('productos/' + determinante).once('value');
    const data = snapshot.val();

    if (!data) {
      alert('📦 ESTADÍSTICAS DEL INVENTARIO\n\n⚠️ El inventario está vacío.');
      return;
    }

    const productos = Object.values(data);
    const getStock = (p) => parseFloat(p.stockTotal) || parseFloat(p.cajas) || 0;
    
    const stats = {
      totalProductos: productos.length,
      totalCajas: productos.reduce((sum, p) => sum + getStock(p), 0),
      totalPiezas: productos.reduce((sum, p) => sum + (getStock(p) * (parseInt(p.piezasPorCaja) || 0)), 0),
      marcas: [...new Set(productos.map(p => p.marca))].length,
      sinStock: productos.filter(p => getStock(p) === 0).length,
      stockBajo: productos.filter(p => getStock(p) > 0 && getStock(p) < 5).length
    };

    alert(`
📦 ESTADÍSTICAS DEL INVENTARIO

Productos registrados: ${stats.totalProductos}
Total de cajas: ${stats.totalCajas.toFixed(2)}
Total estimado de piezas: ${stats.totalPiezas}
Marcas en tienda: ${stats.marcas}

⚠️ Sin stock: ${stats.sinStock}
🟡 Stock bajo (< 5 cajas): ${stats.stockBajo}
    `);
  } catch (error) {
    console.error('❌ Error al obtener estadísticas:', error);
    if (typeof showToast === 'function') showToast('Error al cargar estadísticas', 'error');
  }
}

// ============================================================
// LIMPIEZA DE DATOS LOCALES
// ============================================================
function clearAllData() {
  const confirmacion = confirm(
    '⚠️ ADVERTENCIA\n\n' +
    'Esta acción limpiará la memoria temporal (caché) de este celular.\n' +
    'Tus productos e inventario en Firebase NO se borrarán.\n\n' +
    '¿Deseas continuar?'
  );

  if (!confirmacion) return;

  try {
    localStorage.clear();
    sessionStorage.clear();
    showToast('Memoria local restablecida', 'success');
    setTimeout(() => location.reload(), 800);
  } catch (error) {
    console.error('❌ Error al limpiar datos:', error);
  }
}

// ============================================================
// ACTUALIZAR ESTADO VISUAL DE CONEXIÓN
// ============================================================
function updateSystemConnectionStatus(isOnline) {
  const statusElement = document.getElementById('system-connection-status');
  const headerStatusElement = document.querySelector('.status-indicator');
  const headerStatusText = document.getElementById('connection-status-text');

  if (statusElement) {
    statusElement.textContent = isOnline ? 'Conectado ✅' : 'Sin conexión ❌';
    statusElement.style.color = isOnline ? 'var(--success, #10b981)' : 'var(--error, #ef4444)';
  }

  if (headerStatusElement) {
    headerStatusElement.className = isOnline
      ? 'status-indicator status-online'
      : 'status-indicator status-error';
  }

  if (headerStatusText) {
    headerStatusText.textContent = isOnline ? 'Conectado' : 'Sin conexión';
  }
}

// ============================================================
// SENSOR DE CONEXIÓN REALTIME (.info/connected)
// ============================================================
let wasConnectedPreviously = null;

function setupConnectionMonitoring() {
  // Sensor nativo de Firebase Realtime Database
  if (typeof firebase !== 'undefined' && typeof firebase.database === 'function') {
    const connectedRef = firebase.database().ref('.info/connected');

    connectedRef.on('value', (snap) => {
      const isConnected = snap.val() === true;
      updateSystemConnectionStatus(isConnected);

      // Notificar transiciones de red
      if (wasConnectedPreviously !== null && wasConnectedPreviously !== isConnected) {
        if (isConnected) {
          if (typeof showToast === 'function') showToast('Conexión con servidor restaurada', 'success');
        } else {
          if (typeof showToast === 'function') showToast('Sin señal. Modo offline activo.', 'warning');
        }
      }
      wasConnectedPreviously = isConnected;
    });
  } else {
    // Respaldo de navegador si Firebase aún no inicia
    window.addEventListener('online', () => updateSystemConnectionStatus(true));
    window.addEventListener('offline', () => updateSystemConnectionStatus(false));
    updateSystemConnectionStatus(navigator.onLine);
  }
}

function updateServiceWorkerStatus() {
  const statusElement = document.getElementById('system-sw-status');
  if (!statusElement) return;

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistration()
      .then((reg) => {
        statusElement.textContent = reg ? 'Activo ✅' : 'No instalado';
        statusElement.style.color = reg ? 'var(--success, #10b981)' : 'var(--muted, #94a3b8)';
      })
      .catch(() => {
        statusElement.textContent = 'No soportado';
        statusElement.style.color = 'var(--error, #ef4444)';
      });
  }
}

function updatePendingOperations() {
  const statusElement = document.getElementById('system-pending-ops');
  if (statusElement) {
    statusElement.textContent = '0';
    statusElement.style.color = 'var(--success, #10b981)';
  }
}

function initSystemModule() {
  setupConnectionMonitoring();
  updateServiceWorkerStatus();
  updatePendingOperations();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initSystemModule);
} else {
  initSystemModule();
}

window.diagnosticoFirebase = diagnosticoFirebase;
window.showSystemStats = showSystemStats;
window.clearAllData = clearAllData;

console.log('✅ system.js cargado correctamente');
