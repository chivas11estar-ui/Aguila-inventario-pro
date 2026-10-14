// ============================================================
// Águila Inventario Pro - Módulo: profile-ui.js
// Fase 2.2 - Perfil del Promotor
// RENDER UI - Con nuevo diseño Tailwind
// Copyright © 2026 José A. G. Betancourt
// ============================================================

// ============================================================
// RENDERIZAR PERFIL COMPLETO
// ============================================================
function renderProfileUI() {
  const container = document.getElementById('profile-container');
  if (!container) {
    console.warn('⚠️ Elemento profile-container no encontrado en el DOM para renderizar el perfil.');
    return;
  }

  const { userData, weather, isLoading } = window.PROFILE_STATE || {};
  const preferences = (window.PROFILE_STATE && window.PROFILE_STATE.preferences) || {};

  if (isLoading) {
    container.innerHTML = `
      <div class="text-center p-10 text-slate-500 dark:text-slate-400">
        <div class="material-icons-round text-6xl mb-4 animate-pulse">hourglass_empty</div>
        <p class="text-lg">Cargando perfil...</p>
      </div>
    `;
    return;
  }

  if (!userData) {
    container.innerHTML = `
      <div class="text-center p-10 text-red-500">
        <div class="material-icons-round text-6xl mb-4">error_outline</div>
        <p class="text-lg">No se pudo cargar el perfil del usuario.</p>
        <button onclick="window.loadUserProfile()" class="bg-primary hover:bg-blue-600 text-white font-bold py-3 px-6 rounded-full mt-6 transition-all active:scale-95 shadow-lg shadow-primary/20">
          <span class="material-icons-round mr-2">refresh</span>Reintentar
        </button>
      </div>
    `;
    return;
  }

  console.log('🎨 Renderizando perfil de:', userData.nombrePromotor);

  // [v8.4] Tarjeta "Mis Frases Motivacionales" eliminada: reemplazada por IA en header + input de Preferencias
  const html = `
    <main class="p-5 space-y-6 max-w-md mx-auto">
      ${renderProfileHeader(userData, preferences)}
      ${preferences.mostrarClima ? renderWeatherCard(weather) : ''}
      ${renderPreferencesCard(preferences)}
      ${renderProfileFooter()}
    </main>
  `;

  container.innerHTML = html;

  setupProfileEvents();
  console.log('✅ Perfil renderizado con nuevo diseño.');
}

// ============================================================
// RENDERIZAR SECCIÓN SUPERIOR DEL PERFIL
// ============================================================
function renderProfileHeader(userData = {}, preferences = {}) {
  userData = userData || {};
  const avatarVal = String((preferences && preferences.avatar) || 'avatar-aguila.png');
  let userAvatar;

  if (avatarVal.endsWith('.png') || avatarVal.endsWith('.jpg') || avatarVal.endsWith('.webp') || avatarVal.startsWith('data:image')) {
    userAvatar = `<img src="${window.escapeHtml(avatarVal)}" alt="Avatar Águila" class="w-full h-full object-cover rounded-full shadow-inner" onerror="this.onerror=null; this.parentElement.innerHTML='<span class=\\'material-icons-round text-6xl\\'>person</span>';"/>`;
  } else if (avatarVal) {
    userAvatar = `<span class="text-6xl">${window.escapeHtml(avatarVal)}</span>`;
  } else {
    userAvatar = `<img src="avatar-aguila.png" alt="Avatar Águila" class="w-full h-full object-cover rounded-full shadow-inner"/>`;
  }

  return `
    <section class="profile-gradient rounded-3xl p-8 text-center text-white ios-shadow relative overflow-hidden">
      <div class="absolute top-0 right-0 w-32 h-32 bg-white/5 rounded-full -mr-16 -mt-16"></div>
      <div class="relative z-10">
        <div class="w-24 h-24 bg-white/20 backdrop-blur-sm rounded-full mx-auto mb-4 flex items-center justify-center border-2 border-white/30 overflow-hidden shadow-lg p-0.5">
          ${userAvatar}
        </div>
        <h2 class="text-2xl font-bold mb-1">${window.escapeHtml(userData.nombrePromotor || 'Promotor')}</h2>
        <div class="space-y-2 opacity-90 text-sm font-light">
          <div class="flex items-center justify-center gap-2">
            <span class="material-icons-round text-sm">alternate_email</span>
            <span>${window.escapeHtml(userData.email || 'N/A')}</span>
          </div>
          <div class="flex items-center justify-center gap-2">
            <span class="material-icons-round text-sm">store</span>
            <span>${window.escapeHtml(userData.nombreTienda || 'Sin tienda asignada')}</span>
          </div>
        </div>
        <div class="mt-6 inline-flex items-center gap-2 bg-black/20 px-4 py-2 rounded-full text-xs font-medium border border-white/10">
          <span class="material-icons-round text-sm text-yellow-400">vpn_key</span>
          <span>Determinante: <span class="font-bold">${window.escapeHtml(userData.determinante || 'N/A')}</span></span>
        </div>
      </div>
    </section>
  `;
}

function getWeatherSceneMeta(weather) {
  const now = new Date();
  const hour = now.getHours();
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const condition = String(weather?.condition || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  let phase = 'day';
  let phaseLabel = 'Día';
  if (hour >= 5 && hour < 8) {
    phase = 'dawn';
    phaseLabel = 'Amanecer';
  } else if (hour >= 18 && hour < 20) {
    phase = 'sunset';
    phaseLabel = 'Atardecer';
  } else if (hour >= 20 || hour < 5) {
    phase = 'night';
    phaseLabel = 'Noche';
  }

  let motion = 'clear';
  if (condition.includes('torment')) {
    motion = 'storm';
  } else if (condition.includes('lluv') || condition.includes('lloviz')) {
    motion = 'rain';
  } else if (condition.includes('niebla') || condition.includes('neblina') || condition.includes('bruma')) {
    motion = 'mist';
  } else if (condition.includes('nubl')) {
    motion = 'cloudy';
  }

  return {
    sceneClass: `weather-scene weather-scene--${phase} weather-scene--${motion}`,
    phaseLabel,
    timeLabel: `${String(hour).padStart(2, '0')}:${minutes}`
  };
}

function renderWeatherSceneLayer() {
  return `
    <div class="weather-scene-bg" aria-hidden="true">
      <span class="weather-sky-haze"></span>
      <span class="weather-starfield weather-starfield-far"></span>
      <span class="weather-starfield weather-starfield-near"></span>
      <span class="weather-shooting-star"></span>
      <span class="weather-orb weather-orb-main"></span>
      <span class="weather-light-rays"></span>
      <span class="weather-cloud weather-cloud-a"></span>
      <span class="weather-cloud weather-cloud-b"></span>
      <span class="weather-cloud weather-cloud-c"></span>
      <span class="weather-rain weather-rain-a"></span>
      <span class="weather-rain weather-rain-b"></span>
      <span class="weather-horizon"></span>
      <span class="weather-stars"></span>
    </div>
  `;
}

// ============================================================
// RENDERIZAR TARJETA DE CLIMA
// ============================================================
function renderWeatherCard(weather) {
  const weatherCity = window.escapeHtml(weather?.city || 'Ubicación actual');
  const weatherNotice = weather?.locationNotice ? `<p class="text-xs text-amber-500 mt-1">${window.escapeHtml(weather.locationNotice)}</p>` : '';
  const scene = getWeatherSceneMeta(weather);

  if (!weather || weather.error) {
    const statusIcon = weather?.error ? 'cloud_sync' : 'sync';
    const statusTitle = weather?.error ? 'Clima en pausa' : 'Actualizando clima';
    const statusText = weather?.error
      ? (weather.message || 'Toca actualizar o permite ubicación para mejorar el dato.')
      : 'Tomando tu ubicación y preparando el clima actual.';
    return `
      <section class="weather-card weather-card-dynamic bg-white dark:bg-slate-800 rounded-3xl p-6 ios-shadow border border-slate-100 dark:border-slate-700/50 ${scene.sceneClass}">
        <div class="flex justify-between items-center mb-6">
          <div class="flex items-center gap-2">
            <span class="material-icons-round text-primary">cloud</span>
            <h3 class="font-bold text-slate-800 dark:text-white">Clima Actual</h3>
          </div>
          <button id="refresh-weather-btn" class="bg-primary/10 dark:bg-primary/20 p-2 rounded-xl text-primary transition-transform active:scale-95">
            <span class="material-icons-round text-sm">refresh</span>
          </button>
        </div>
        ${renderWeatherSceneLayer()}
        <div class="weather-scene-panel weather-scene-placeholder text-center py-6 text-slate-500 dark:text-slate-400">
          <span class="material-icons-round weather-icon-animated text-6xl text-blue-400 mb-2">${statusIcon}</span>
          <p class="weather-placeholder-title">${statusTitle}</p>
          <p class="weather-placeholder-copy">${window.escapeHtml(statusText)}</p>
          ${weatherNotice}
          <p class="weather-source-line">${window.escapeHtml(weather?.source || 'Open-Meteo')}${weather?.usedFallbackLocation ? ' · ubicación aprox.' : ''}</p>
          <p class="weather-time-chip">${scene.phaseLabel} · ${scene.timeLabel}</p>
        </div>
      </section>
    `;
  }

  return `
    <section class="weather-card weather-card-dynamic bg-white dark:bg-slate-800 rounded-3xl p-6 ios-shadow border border-slate-100 dark:border-slate-700/50 ${scene.sceneClass}">
      <div class="flex justify-between items-center mb-6">
        <div class="flex items-center gap-2">
          <span class="material-icons-round text-primary">cloud</span>
          <h3 class="font-bold text-slate-800 dark:text-white">Clima Actual</h3>
        </div>
        <button id="refresh-weather-btn" class="bg-primary/10 dark:bg-primary/20 p-2 rounded-xl text-primary transition-transform active:scale-95">
          <span class="material-icons-round text-sm">refresh</span>
        </button>
      </div>
      ${renderWeatherSceneLayer()}
      <div class="weather-panel-animated weather-scene-panel bg-slate-50 dark:bg-slate-900/50 rounded-2xl p-6 flex flex-col items-center text-center">
        <span class="material-icons-round weather-icon-animated text-6xl text-yellow-500 mb-2">${weather.icon || 'wb_sunny'}</span>
        <div class="text-5xl font-extrabold text-primary dark:text-blue-400 mb-1">${weather.temperature}°C</div>
        <p class="text-sm text-slate-500 dark:text-slate-400 font-medium">${window.escapeHtml(weather.condition || 'Desconocido')}</p>
        <p class="weather-source-line">${window.escapeHtml(weather.source || 'Clima')}${weather.updatedAt ? ` · ${window.escapeHtml(weather.updatedAt)}` : ''}${weather.usedFallbackLocation ? ' · ubicación aprox.' : ''}</p>
        <p class="text-xs text-slate-400 dark:text-slate-500 mt-1 flex items-center gap-1">
          <span class="material-icons-round text-[14px]">location_on</span>
          <span>${weatherCity}</span>
        </p>
        ${weatherNotice}
        <p class="weather-time-chip">${scene.phaseLabel} · ${scene.timeLabel}</p>
      </div>
      <div class="grid grid-cols-2 gap-4 mt-6">
        <div class="flex items-center gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/30">
          <div class="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center text-blue-500 dark:text-blue-400">
            <span class="material-icons-round text-xl">opacity</span>
          </div>
          <div>
            <p class="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Humedad</p>
            <p class="text-sm font-bold text-slate-700 dark:text-slate-200">${weather.humidity || 'N/A'}%</p>
          </div>
        </div>
        <div class="flex items-center gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/30">
          <div class="w-10 h-10 rounded-xl bg-cyan-100 dark:bg-cyan-900/30 flex items-center justify-center text-cyan-500">
            <span class="material-icons-round text-xl">air</span>
          </div>
          <div>
            <p class="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Viento</p>
            <p class="text-sm font-bold text-slate-700 dark:text-slate-200">${weather.windSpeed || 'N/A'} km/h</p>
          </div>
        </div>
      </div>
    </section>
  `;
}

// ============================================================
// RENDERIZAR TARJETA DE PREFERENCIAS
// ============================================================
function renderPreferencesCard(preferences) {
  return `
    <section class="preferences-card bg-white dark:bg-slate-800 rounded-3xl p-6 ios-shadow border border-slate-100 dark:border-slate-700/50">
      <div class="flex items-center gap-2 mb-6">
        <span class="material-icons-round text-primary">settings</span>
        <h3 class="font-bold text-slate-800 dark:text-white">Preferencias</h3>
      </div>
      <div class="space-y-4">
        <div>
          <label for="profile-frase" class="block text-sm font-semibold text-slate-600 dark:text-slate-400 mb-2 ml-1">Frase Motivacional</label>
          <div class="relative">
            <input id="profile-frase" class="w-full bg-slate-50 dark:bg-slate-900 border-none rounded-2xl py-4 px-4 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-primary/20 transition-all" placeholder="Escribe tu frase aquí..." type="text" value="${window.escapeHtml(preferences.fraseMotivacional || '')}"/>
          </div>
          <p class="text-[11px] text-slate-400 mt-2 ml-1 italic flex items-center gap-1">
            <span class="material-icons-round text-[14px]">info</span>
            Aparecerá en tu perfil y dashboard principal
          </p>
        </div>
        <div class="flex items-center justify-between">
          <label for="dark-mode-toggle" class="text-sm font-semibold text-slate-600 dark:text-slate-400">Modo Oscuro</label>
          <input type="checkbox" id="dark-mode-toggle" class="toggle toggle-primary" ${preferences.darkMode ? 'checked' : ''}>
        </div>
        <button id="save-phrase-btn" class="w-full bg-secondary hover:bg-emerald-600 text-white font-bold py-4 rounded-2xl flex items-center justify-center gap-2 transition-all active:scale-[0.98] shadow-lg shadow-secondary/20">
          <span class="material-icons-round">check_circle</span>
          Guardar Frase
        </button>
      </div>
    </section>
  `;
}

// ============================================================
// RENDERIZAR FOOTER DEL PERFIL
// ============================================================
function renderProfileFooter() {
  return `
    <footer class="text-center py-4">
      <p class="text-slate-400 dark:text-slate-600 text-[10px] font-bold uppercase tracking-widest">Águila Inventario Pro v8.5</p>
    </footer>
  `;
}

// ============================================================
// CONFIGURAR EVENTOS DEL PERFIL
// ============================================================
function setupProfileEvents() {
  console.log('🎯 Configurando eventos del perfil para el nuevo diseño...');

  const refreshWeatherBtn = document.getElementById('refresh-weather-btn');
  if (refreshWeatherBtn) {
    refreshWeatherBtn.addEventListener('click', () => {
      console.log('🔄 Refrescando clima...');
      if (typeof window.refreshWeather === 'function') {
        window.refreshWeather();
      }
    });
  }

  const savePhraseBtn = document.getElementById('save-phrase-btn');
  if (savePhraseBtn) {
    savePhraseBtn.addEventListener('click', async () => {
      const phraseInput = document.getElementById('profile-frase');
      if (phraseInput && typeof window.saveUserPreferences === 'function') {
        const newPhrase = phraseInput.value.trim();
        console.log('💾 Guardando frase:', newPhrase);
        await window.saveUserPreferences({ fraseMotivacional: newPhrase });
      }
    });
  }

  const darkModeToggle = document.getElementById('dark-mode-toggle');
  if (darkModeToggle) {
    darkModeToggle.addEventListener('change', async (e) => {
      const isDarkMode = e.target.checked;
      console.log('🌓 Cambiando modo oscuro a:', isDarkMode);

      document.documentElement.classList.toggle('dark', isDarkMode);
      if (typeof window.applyTheme === 'function') {
        window.applyTheme(isDarkMode);
      }

      if (typeof window.saveUserPreferences === 'function') {
        await window.saveUserPreferences({ darkMode: isDarkMode });
      } else {
        console.warn('⚠️ saveUserPreferences no disponible, pero el color ya cambió.');
      }
    });
  }

  console.log('✅ Eventos del perfil configurados para el nuevo diseño.');
}

// ============================================================
// ACTUALIZAR SOLO EL CLIMA
// ============================================================
function updateWeatherUI() {
  const weatherContainer = document.querySelector('.weather-scene-panel') || document.querySelector('section.bg-white > div.bg-slate-50.dark\\:bg-slate-900\\/50');
  if (!weatherContainer) {
    console.warn('⚠️ Contenedor de clima no encontrado para actualizar la UI.');
    return;
  }

  const { weather } = window.PROFILE_STATE;
  const weatherCity = weather?.city || 'Ubicación actual';
  const scene = getWeatherSceneMeta(weather);

  if (!weather || weather.error) {
    weatherContainer.innerHTML = `
      <span class="material-icons-round weather-icon-animated text-6xl text-blue-400 mb-2">${weather?.error ? 'cloud_sync' : 'sync'}</span>
      <p class="weather-placeholder-title">${weather?.error ? 'Clima en pausa' : 'Actualizando clima'}</p>
      <p class="weather-placeholder-copy">${weather?.error ? 'Toca actualizar o permite ubicación para mejorar el dato.' : 'Tomando tu ubicación y preparando el clima actual.'}</p>
      <p class="weather-source-line">${weather?.source || 'Open-Meteo'}${weather?.usedFallbackLocation ? ' · ubicación aprox.' : ''}</p>
      <p class="weather-time-chip">${scene.phaseLabel} · ${scene.timeLabel}</p>
    `;
    return;
  }

  weatherContainer.innerHTML = `
    <span class="material-icons-round weather-icon-animated text-6xl text-yellow-500 mb-2">${weather.icon || 'wb_sunny'}</span>
    <div class="text-5xl font-extrabold text-primary dark:text-blue-400 mb-1">${weather.temperature}°C</div>
    <p class="text-sm text-slate-500 dark:text-slate-400 font-medium">${weather.condition || 'Desconocido'}</p>
        <p class="weather-source-line">${weather.source || 'Clima'}${weather.updatedAt ? ` · ${weather.updatedAt}` : ''}${weather.usedFallbackLocation ? ' · ubicación aprox.' : ''}</p>
    <p class="text-xs text-slate-400 dark:text-slate-500 mt-1 flex items-center gap-1">
      <span class="material-icons-round text-[14px]">location_on</span>
      <span>${weatherCity}</span>
    </p>
  `;

  const humidityElement = weatherContainer.closest('section')?.querySelector('p.text-sm.font-bold.text-slate-700.dark\\:text-slate-200');
  if (humidityElement) humidityElement.textContent = `${weather.humidity || 'N/A'}%`;

  if (humidityElement) {
    const windElement = humidityElement.closest('.grid')?.querySelectorAll('p.text-sm.font-bold.text-slate-700.dark\\:text-slate-200')[1];
    if (windElement) windElement.textContent = `${weather.windSpeed || 'N/A'} km/h`;
  }
}

// ============================================================
// ACTUALIZAR SOLO LA ACTIVIDAD
// ============================================================
function updateActivityUI() {
  return;
}

// ============================================================
// EXPONER FUNCIONES PÚBLICAS
// ============================================================
window.renderProfileUI = renderProfileUI;
window.updateWeatherUI = updateWeatherUI;
window.updateActivityUI = updateActivityUI;

// ============================================================
// [FIX v8.1] loadUserProfile
// ============================================================

const PROFILE_LOAD_TIMEOUT_MS = 8000;

function _normalizeProfileDet(value) {
  return String(value || '').trim().toUpperCase().replace(/[\s-]+/g, '');
}

function _extractProfileDeterminantes(profile) {
  const raw = [
    profile?.determinante,
    profile?.determinanteTienda,
    profile?.tienda,
    profile?.storeId,
    profile?.store_id
  ];
  const list = raw.map(_normalizeProfileDet).filter(Boolean);

  if (profile?.determinantes && typeof profile.determinantes === 'object') {
    Object.entries(profile.determinantes).forEach(([key, val]) => {
      if (val === true || val === 'true') {
        const norm = _normalizeProfileDet(key);
        if (norm && !list.includes(norm)) list.push(norm);
      }
    });
  }
  return list;
}

function _renderProfileError(message) {
  const container = document.getElementById('profile-container');
  if (!container) return;

  const safeMsg = (typeof window.escapeHtml === 'function')
    ? window.escapeHtml(message)
    : String(message || '').replace(/[<>&"']/g, '');

  container.innerHTML = `
    <div class="text-center p-10 text-red-500">
      <div class="material-icons-round text-6xl mb-4">error_outline</div>
      <p class="text-lg font-semibold">No se pudo cargar el perfil</p>
      <p class="text-sm text-slate-500 dark:text-slate-400 mt-2">${safeMsg}</p>
      <button
        id="profile-retry-btn"
        class="bg-primary hover:bg-blue-600 text-white font-bold py-3 px-6 rounded-full mt-6 transition-all active:scale-95 shadow-lg shadow-primary/20"
        type="button"
      >
        <span class="material-icons-round mr-2 align-middle">refresh</span>Reintentar
      </button>
    </div>
  `;

  const btn = document.getElementById('profile-retry-btn');
  if (btn) {
    btn.addEventListener('click', () => {
      window.PROFILE_STATE = window.PROFILE_STATE || {};
      window.PROFILE_STATE.userData = null;
      window.PROFILE_STATE.isLoading = true;
      if (typeof window.renderProfileUI === 'function') {
        window.renderProfileUI();
      }
      window.loadUserProfile();
    }, { once: true });
  }
}

window.loadUserProfile = async function loadUserProfile() {
  if (typeof firebase === 'undefined' || typeof firebase.auth !== 'function') {
    _renderProfileError('Servicio de autenticación no disponible.');
    return;
  }

  const user = firebase.auth().currentUser;
  if (!user || !user.uid) {
    _renderProfileError('No hay sesión activa. Inicia sesión de nuevo.');
    return;
  }

  try {
    if (window.QA_RUNTIME?.requireReady) {
      await window.QA_RUNTIME.requireReady();
    }
  } catch (_) {}

  window.PROFILE_STATE = window.PROFILE_STATE || {
    userData: null,
    preferences: {
      darkMode: false,
      mostrarClima: true,
      fraseMotivacional: '',
      avatar: 'avatar-aguila.png'
    },
    weather: null,
    isLoading: true
  };
  window.PROFILE_STATE.isLoading = true;

  if (window.PROFILE_STATE.userData && window.PROFILE_STATE.userData.uid === user.uid) {
    window.PROFILE_STATE.isLoading = false;
    if (typeof window.renderProfileUI === 'function') {
      window.renderProfileUI();
    }
    _refrescarPerfilEnBackground(user.uid);
    return;
  }

  const perfilRef = firebase.database().ref('usuarios/' + user.uid);

  let snapshot;
  try {
    const promesa = perfilRef.once('value');
    snapshot = (typeof window.withTimeout === 'function')
      ? await window.withTimeout(promesa, PROFILE_LOAD_TIMEOUT_MS, 'PerfilLoad')
      : await promesa;
  } catch (err) {
    console.warn('[loadUserProfile] Error o timeout leyendo perfil:', err?.message || err);
    window.PROFILE_STATE.isLoading = false;
    _renderProfileError(
      err?.message?.includes('TIMEOUT')
        ? 'Sin conexión estable. Revisa tu internet e intenta de nuevo.'
        : 'No se pudo leer tu perfil. Verifica tu conexión.'
    );
    return;
  }

  const profile = snapshot?.val();
  if (!profile) {
    window.PROFILE_STATE.isLoading = false;
    _renderProfileError('Tu perfil no existe en el sistema. Contacta al administrador.');
    return;
  }

  const determinantes = _extractProfileDeterminantes(profile);
  const detActivo = _normalizeProfileDet(
    window.PROFILE_STATE.determinante
    || window.INVENTORY_CORE?.determinante
    || determinantes[0]
    || ''
  );

  if (!detActivo) {
    window.PROFILE_STATE.isLoading = false;
    _renderProfileError('Tu cuenta no tiene una tienda asignada. Contacta al administrador.');
    return;
  }

  if (!determinantes.includes(detActivo)) {
    window.PROFILE_STATE.isLoading = false;
    _renderProfileError('El determinante activo no pertenece a tu cuenta.');
    return;
  }

  if (window.QA_RUNTIME?.enabled && !window.QA_RUNTIME.isQaDeterminanteAllowed(detActivo)) {
    window.PROFILE_STATE.isLoading = false;
    _renderProfileError('Modo QA: determinante no permitido.');
    return;
  }

  const userData = {
    uid: user.uid,
    email: user.email || profile.email || '',
    determinante: detActivo,
    nombrePromotor: profile.nombrePromotor || profile.nombre || 'Promotor',
    nombreTienda: profile.nombreTienda || profile.tiendaNombre || '',
    fechaRegistro: profile.fechaRegistro || null
  };

  const prefs = profile.preferencias && typeof profile.preferencias === 'object'
    ? profile.preferencias
    : {};
  const preferences = {
    darkMode: prefs.darkMode === true || prefs.darkMode === 'true',
    mostrarClima: prefs.mostrarClima !== false,
    fraseMotivacional: prefs.fraseMotivacional || profile.fraseMotivacional || '',
    avatar: prefs.avatar || profile.avatar || 'avatar-aguila.png',
    ...prefs
  };

  window.PROFILE_STATE.userData = userData;
  window.PROFILE_STATE.preferences = preferences;
  window.PROFILE_STATE.determinante = detActivo;
  window.PROFILE_STATE.nombrePromotor = userData.nombrePromotor;
  window.PROFILE_STATE.isLoading = false;

  window.INVENTORY_STATE = window.INVENTORY_STATE || {};
  window.INVENTORY_STATE.determinante = detActivo;
  window.INVENTORY_CORE = window.INVENTORY_CORE || {};
  window.INVENTORY_CORE.determinante = detActivo;
  window.ANALYTICS_STATE = window.ANALYTICS_STATE || {};
  window.ANALYTICS_STATE.determinante = detActivo;

  // [FIX v8.1] Forzar modo oscuro en el DOM al iniciar
  document.documentElement.classList.toggle('dark', preferences.darkMode);
  if (typeof window.applyTheme === 'function') {
    window.applyTheme(preferences.darkMode);
  }

  if (typeof window.renderProfileUI === 'function') {
    try {
      window.renderProfileUI();
    } catch (err) {
      console.error('[loadUserProfile] renderProfileUI falló:', err);
      _renderProfileError('Error al pintar la interfaz del perfil.');
      return;
    }
  } else {
    _renderProfileError('Módulo de perfil no disponible.');
    return;
  }

  _refrescarPerfilEnBackground(user.uid);
};

// Espera el clima (máx. 5 s) para que la frase IA pueda usarlo; nunca bloquea más.
function _esperarClima(maxMs = 5000) {
  if (typeof window.fetchWeatherData !== 'function') return Promise.resolve(null);
  let p;
  try { p = Promise.resolve(window.fetchWeatherData()); } catch (e) { p = Promise.resolve(null); }
  return Promise.race([p.catch(() => null), new Promise(r => setTimeout(() => r(null), maxMs))]);
}

async function _refrescarPerfilEnBackground(uid) {
  window.PROFILE_STATE = window.PROFILE_STATE || {};
  window.PROFILE_STATE.weather = window.PROFILE_STATE.weather || null;
  if (window.PROFILE_STATE.preferences?.mostrarClima && !window.PROFILE_STATE.weather) {
    try {
      await _esperarClima(5000);
    } catch (e) {
      console.warn('[loadUserProfile] fetchWeatherData falló:', e.message);
    }
  }

  if (typeof window.displayDailyAIPhrase === 'function') {
    try {
      window.displayDailyAIPhrase();
    } catch (e) {
      console.warn('[loadUserProfile] displayDailyAIPhrase falló:', e.message);
    }
  }

  // [v8.4] initMotivationalPhrases ya no aplica: la fuente de frases personalizadas
  // ahora es preferencias.fraseMotivacional (leída por ai-phrases.js getFallbackPhrase)
}

// ============================================================
// [FIX v8.2] applyTheme + saveUserPreferences
// ============================================================

window.applyTheme = function applyTheme(isDarkMode) {
  const html = document.documentElement;
  if (isDarkMode) {
    html.classList.add('dark');
    localStorage.setItem('theme', 'dark');
    localStorage.setItem('darkMode', 'true');
  } else {
    html.classList.remove('dark');
    localStorage.setItem('theme', 'light');
    localStorage.setItem('darkMode', 'false');
  }

  const themeColor = isDarkMode ? '#070b1d' : '#0021e4';
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  meta.content = themeColor;
};

window.saveUserPreferences = async function saveUserPreferences(prefs) {
  if (!prefs || typeof prefs !== 'object') return;

  try {
    Object.entries(prefs).forEach(([key, value]) => {
      localStorage.setItem('aguila_pref_' + key, JSON.stringify(value));
    });
  } catch (e) {
    console.warn('[saveUserPreferences] localStorage falló:', e.message);
  }

  try {
    const user = typeof firebase !== 'undefined' && firebase.auth
      ? firebase.auth().currentUser
      : null;
    if (!user || !user.uid) return;

    const updates = {};
    Object.entries(prefs).forEach(([key, value]) => {
      updates['usuarios/' + user.uid + '/preferencias/' + key] = value;
    });
    await firebase.database().ref().update(updates);

    if (typeof showToast === 'function') {
      showToast('✅ Preferencia guardada', 'success');
    }
  } catch (e) {
    console.warn('[saveUserPreferences] Firebase falló:', e.message);
    if (typeof showToast === 'function') {
      showToast('⚠️ No se pudo sincronizar con la nube', 'warning');
    }
  }
};

// ============================================================
// [FIX v8.3] Auto-aplicar tema al boot
// ============================================================
(function autoApplyThemeOnBoot() {
  try {
    const savedTheme = localStorage.getItem('theme');
    const isDark = savedTheme === 'dark' || localStorage.getItem('darkMode') === 'true';
    if (isDark) {
      document.documentElement.classList.add('dark');
    }
  } catch (_) {}
})();

// ============================================================
// [FIX v8.5] AUTO-START GLOBAL
// Al jubilar phrases.js (v8.4) se perdió el "motor de arranque"
// que disparaba el perfil, clima y frase IA al loguearse.
// Sin esto, el header queda vacío hasta entrar a la pestaña Ajustes.
//
// Estrategia:
//   1) Escuchar onAuthStateChanged cuando el usuario se autentica.
//   2) Esperar 800ms para que auth.js complete su loadUserData.
//   3) Si el perfil ya tiene datos → cache hit (rápido).
//   4) Si no → carga Firebase (segundo intento).
// ============================================================
if (typeof firebase !== 'undefined' && firebase.auth) {
  firebase.auth().onAuthStateChanged(user => {
    if (!user) return;
    if (typeof window.loadUserProfile !== 'function') return;

    setTimeout(() => {
      // Verificar si auth.js ya terminó su propia carga
      const authYaCargoPerfil = window.PROFILE_STATE?.userData?.uid === user.uid;
      if (authYaCargoPerfil) {
        // auth.js ya llenó PROFILE_STATE.userData → render rápido
        if (typeof window.renderProfileUI === 'function') {
          window.renderProfileUI();
        }
        // Refrescar clima/frase IA sin volver a leer Firebase
        _refrescarPerfilEnBackground(user.uid);
      } else {
        // auth.js aún no terminó (o perfil incompleto) → carga completa
        window.loadUserProfile();
      }
    }, 800);
  });
}
console.log('✅ profile-ui.js (Fase 2.2 - Render UI) cargado. FIX v8.1 + v8.2 + v8.3 + v8.4 + v8.5');
