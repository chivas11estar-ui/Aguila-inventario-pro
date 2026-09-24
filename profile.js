// ============================================================
// Águila Inventario Pro - Módulo: profile.js
// Lógica de Negocio y Gestión de Estado
// Modificado para integrar con profile-ui.js
// FIX: Dark mode toggle ahora funciona correctamente
// Copyright © 2025 José A. G. Betancourt
// ============================================================

// Inicializar Estado Global
const existingProfileState = window.PROFILE_STATE || {};
window.PROFILE_STATE = {
        userData: null,
        preferences: {
                    fraseMotivacional: '¡Hoy será un gran día! 🦅',
                    avatar: 'avatar-aguila.png',
                    mostrarClima: true,
                    mostrarEstadisticas: true,
                    darkMode: null // null = no cargado aún, se determina por localStorage
        },
        todayActivity: {
                    auditorias: 0,
                    productosAuditados: 0,
                    rellenos: 0,
                    cajasMovidas: 0
        },
        weather: null,
        isLoading: false,
        ...existingProfileState
};

// ============================================================
// EXPORTAR FUNCIONES (EARLY EXPOSURE)
// ============================================================
window.loadUserProfile = loadUserProfile;

// Fix: Usar un wrapper para evitar errores si weather.js no ha cargado
window.refreshWeather = function() {
    if (typeof window.fetchWeatherData === 'function') {
        return window.fetchWeatherData();
    } else {
        console.warn('⚠️ fetchWeatherData no disponible todavía.');
    }
};

window.refreshActivity = loadDailyActivity;
window.updateUserData = updateUserData;
window.saveUserPreferences = saveUserPreferences;
window.applyTheme = applyTheme;

// ============================================================
// GESTIÓN DE TEMA (CLARO/OSCURO)
// FIX: El bug era que || siempre fallaba a localStorage cuando
// darkMode era false. Ahora se usa prioridad explícita con null check.
// ============================================================
function applyTheme(forceMode = null) {
        const htmlElement = document.documentElement;
        let isDark;

        window.PROFILE_STATE = window.PROFILE_STATE || {};
        window.PROFILE_STATE.preferences = window.PROFILE_STATE.preferences || {
                fraseMotivacional: '¡Hoy será un gran día! 🦅',
                avatar: 'avatar-aguila.png',
                mostrarClima: true,
                mostrarEstadisticas: true,
                darkMode: null
        };

    if (forceMode !== null) {
                isDark = forceMode;
    } else {
                // Prioridad: 1. Estado en memoria (si fue cargado), 2. localStorage
            const stateMode = window.PROFILE_STATE.preferences.darkMode;
                if (stateMode !== null && stateMode !== undefined) {
                                // El estado ya fue cargado de Firebase o cambiado por el usuario
                    isDark = stateMode;
                } else {
                                // Primera carga: usar localStorage como fallback
                    isDark = localStorage.getItem('theme') === 'dark';
                }
    }

    if (isDark) {
                htmlElement.classList.add('dark');
                localStorage.setItem('theme', 'dark');
                localStorage.setItem('darkMode', 'true');
    } else {
                htmlElement.classList.remove('dark');
                localStorage.setItem('theme', 'light');
                localStorage.setItem('darkMode', 'false');
    }

    htmlElement.style.colorScheme = isDark ? 'dark' : 'light';

    // Asegurar sincronía con el estado
    window.PROFILE_STATE.preferences.darkMode = isDark;
}

// ============================================================
// INICIALIZACIÓN
// ============================================================
async function initProfileModule() {
        console.log('👤 Inicializando módulo de perfil (Logic)...');

    // Carga inicial ultra-rápida del tema desde localStorage
    if (localStorage.getItem('theme') === 'dark') {
                document.documentElement.classList.add('dark');
    }

    // Escuchar cambios de autenticación
    firebase.auth().onAuthStateChanged(async (user) => {
                if (user) {
                                console.log('✅ Usuario detectado, iniciando carga de perfil...');
                                await loadUserProfile();
                } else {
                                window.PROFILE_STATE.userData = null;
                }
    });
}

// ============================================================
// CARGAR PERFIL DE USUARIO
// ============================================================
async function loadUserProfile() {
        const userId = firebase.auth().currentUser?.uid;
        if (!userId) return;

    window.PROFILE_STATE.isLoading = true;
        if (typeof window.renderProfileUI === 'function') window.renderProfileUI();

    try {
                const snapshot = await firebase.database().ref(`usuarios/${userId}`).once('value');
                const data = snapshot.val();

            if (!data) {
                            console.warn('⚠️ No se encontró perfil de usuario');
                            if (typeof showToast === 'function') showToast('Perfil no encontrado', 'warning');
                            window.PROFILE_STATE.isLoading = false;
                            if (typeof window.renderProfileUI === 'function') window.renderProfileUI();
                            return;
            }

            // Actualizar estado
            window.PROFILE_STATE.userData = data;

            // Cargar preferencias si existen (o usar defaults)
            if (data.preferences) {
                            window.PROFILE_STATE.preferences = {
                                                ...window.PROFILE_STATE.preferences,
                                                ...data.preferences
                            };
            }

            applyTheme(); // Apply theme based on loaded preferences
            window.PROFILE_STATE.isLoading = false;
                console.log('✅ Perfil cargado en estado global');

            // Renderizar UI principal
            if (typeof window.renderProfileUI === 'function') {
                            window.renderProfileUI();
            }

            // Cargar datos secundarios
            loadDailyActivity();

            // Fix: Llamada segura al clima
            if (typeof window.fetchWeatherData === 'function') {
                window.fetchWeatherData();
            } else {
                console.log('ℹ️ Esperando a weather.js para cargar el clima...');
            }

    } catch (error) {
                console.error('❌ Error cargando perfil:', error);
                window.PROFILE_STATE.isLoading = false;
                if (typeof window.renderProfileUI === 'function') window.renderProfileUI();
    }
}

// ============================================================
// CARGAR ACTIVIDAD DIARIA
// ============================================================
async function loadDailyActivity() {
        const determinante = window.PROFILE_STATE.userData?.determinante;
        if (!determinante) return;

    const today = getLocalDateString(); // Fecha en zona horaria local

    try {
                const [auditsSnap, movsSnap] = await Promise.all([
                                firebase.database().ref(`auditorias/${determinante}`).once('value'),
                                firebase.database().ref(`movimientos/${determinante}`).once('value')
                            ]);

            const audits = Object.values(auditsSnap.val() || {})
              .filter(a => a.fecha && isoToLocalDate(a.fecha) === today);
                const movs = Object.values(movsSnap.val() || {})
              .filter(m => m.fecha && isoToLocalDate(m.fecha) === today && (m.tipo === 'salida' || m.tipo === 'entrada_directa_anaquel'));

            // Calcular totales
            let totalProductosAuditados = 0;
                audits.forEach(a => totalProductosAuditados += (a.productos ? Object.keys(a.productos).length : 0));

            let totalCajasMovidas = 0;
                movs.forEach(m => totalCajasMovidas += (parseFloat(m.cajasMovidas) || 0));

            window.PROFILE_STATE.todayActivity = {
                            auditorias: audits.length,
                            productosAuditados: totalProductosAuditados,
                            rellenos: movs.length,
                            cajasMovidas: totalCajasMovidas
            };

            if (typeof window.updateActivityUI === 'function') {
                            window.updateActivityUI();
            }
    } catch (e) {
                console.error("Error cargando actividad:", e);
    }
}

// ============================================================
// FUNCIONES PÚBLICAS PARA ACTUALIZAR DATOS
// ============================================================
async function updateUserData(newData) {
        const userId = firebase.auth().currentUser?.uid;
        if (!userId) return false;

    try {
                await firebase.database().ref(`usuarios/${userId}`).update(newData);
                // Actualizar estado local
            window.PROFILE_STATE.userData = {
                            ...window.PROFILE_STATE.userData,
                            ...newData
            };
                if (typeof showToast === 'function') showToast('✅ Datos actualizados', 'success');
                return true;
    } catch (error) {
                console.error('Error actualizando usuario:', error);
                if (typeof showToast === 'function') showToast('Error al actualizar', 'error');
                return false;
    }
}

async function saveUserPreferences(newPrefs) {
        const userId = firebase.auth().currentUser?.uid;
        if (!userId) return false;

    try {
                await firebase.database().ref(`usuarios/${userId}/preferences`).update(newPrefs);
                // Actualizar estado local
            window.PROFILE_STATE.preferences = {
                            ...window.PROFILE_STATE.preferences,
                            ...newPrefs
            };
                applyTheme(); // Apply theme immediately after saving preference
            if (typeof showToast === 'function') showToast('✅ Preferencias guardadas', 'success');
                return true;
    } catch (error) {
                console.error('Error guardando preferencias:', error);
                return false;
    }
}

// Inicializar
if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initProfileModule);
} else {
        initProfileModule();
        applyTheme(); // Apply theme immediately if DOM is already loaded
}

console.log('✅ profile.js (Logic) cargado - Integrado con profile-ui.js');
