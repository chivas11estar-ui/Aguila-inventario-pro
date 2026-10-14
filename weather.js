// ============================================================
// Aguila Inventario Pro - Modulo: weather.js
// Clima por coordenadas con Open-Meteo (sin API key)
// ============================================================

function normalizeWeatherText(text) {
    return String(text || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
}

function getWeatherPresentation(conditionText) {
    const condition = normalizeWeatherText(conditionText);

    if (condition.includes('thunder') || condition.includes('storm') || condition.includes('torment')) {
        return { label: 'Tormenta', icon: 'thunderstorm' };
    }
    if (condition.includes('rain') || condition.includes('drizzle') || condition.includes('shower') || condition.includes('lluv') || condition.includes('lloviz')) {
        return { label: 'Lluvia', icon: 'rainy' };
    }
    if (condition.includes('snow') || condition.includes('sleet') || condition.includes('nieve')) {
        return { label: 'Nieve', icon: 'ac_unit' };
    }
    if (condition.includes('fog') || condition.includes('mist') || condition.includes('haze') || condition.includes('niebla') || condition.includes('bruma')) {
        return { label: 'Neblina', icon: 'foggy' };
    }
    if (condition.includes('overcast')) {
        return { label: 'Nublado', icon: 'cloud' };
    }
    if (condition.includes('partly') || condition.includes('partial') || condition.includes('parcial')) {
        return { label: 'Parcialmente nublado', icon: 'partly_cloudy_day' };
    }
    if (condition.includes('cloud') || condition.includes('nubl')) {
        return { label: 'Nublado', icon: 'cloud' };
    }
    if (condition.includes('clear') || condition.includes('sunny') || condition.includes('despej') || condition.includes('solead')) {
        return { label: 'Soleado', icon: 'wb_sunny' };
    }

    return { label: 'Clima estable', icon: 'wb_sunny' };
}

function getOpenMeteoPresentation(weatherCode, isDay) {
    const code = Number(weatherCode);
    const dayIcon = isDay ? 'wb_sunny' : 'dark_mode';

    if (code === 0) return { label: 'Despejado', icon: dayIcon };
    if ([1, 2].includes(code)) return { label: 'Parcialmente nublado', icon: isDay ? 'partly_cloudy_day' : 'partly_cloudy_night' };
    if (code === 3) return { label: 'Nublado', icon: 'cloud' };
    if ([45, 48].includes(code)) return { label: 'Neblina', icon: 'foggy' };
    if ([51, 53, 55, 56, 57].includes(code)) return { label: 'Llovizna', icon: 'rainy' };
    if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return { label: 'Lluvia', icon: 'rainy' };
    if ([71, 73, 75, 77, 85, 86].includes(code)) return { label: 'Nieve', icon: 'ac_unit' };
    if ([95, 96, 99].includes(code)) return { label: 'Tormenta', icon: 'thunderstorm' };

    return { label: 'Clima estable', icon: dayIcon };
}

function formatWeatherUpdateTime(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
}

const WEATHER_CACHE_KEY = 'aguila_weather_cache_v1';
const WEATHER_CACHE_TTL_MS = 30 * 60 * 1000;
const WEATHER_FETCH_TIMEOUT_MS = 6000;
const WEATHER_GPS_TIMEOUT_MS = 10000;
const WEATHER_HARD_TIMEOUT_MS = 20000;
const WEATHER_FALLBACK = { lat: 19.4326, lon: -99.1332, city: 'CDMX (aprox.)' };

function weatherFetch(url) {
    const opts = {};
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
        opts.signal = AbortSignal.timeout(WEATHER_FETCH_TIMEOUT_MS);
    }
    return fetch(url, opts);
}

function readWeatherCache() {
    try {
        const raw = localStorage.getItem(WEATHER_CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !parsed.data || typeof parsed.ts !== 'number') return null;
        return parsed;
    } catch (e) {
        return null;
    }
}

function writeWeatherCache(data) {
    try {
        localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify({ data, ts: Date.now() }));
    } catch (e) { /* almacenamiento lleno o bloqueado */ }
}

function getWeatherPosition() {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error('Geolocalización no disponible'));
            return;
        }
        // Algunos navegadores nunca llaman al callback (permiso pendiente): timeout propio
        const timer = setTimeout(() => reject(new Error('GPS sin respuesta')), WEATHER_GPS_TIMEOUT_MS + 1000);
        navigator.geolocation.getCurrentPosition(
            pos => { clearTimeout(timer); resolve(pos); },
            err => { clearTimeout(timer); reject(err); },
            { timeout: WEATHER_GPS_TIMEOUT_MS, maximumAge: 300000, enableHighAccuracy: true }
        );
    });
}

function renderWeatherState() {
    if (typeof window.renderProfileUI === 'function') {
        try { window.renderProfileUI(); } catch (e) { console.warn('renderProfileUI falló tras clima:', e); }
    }
}

async function loadWeatherFromNetwork() {
    let lat = WEATHER_FALLBACK.lat;
    let lon = WEATHER_FALLBACK.lon;
    let cityName = WEATHER_FALLBACK.city;
    let usedFallbackLocation = false;
    let locationNotice = '';

    try {
        const pos = await getWeatherPosition();
        lat = pos.coords.latitude;
        lon = pos.coords.longitude;
        cityName = 'Ubicación actual';

        try {
            const geoUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=es`;
            const geoRes = await weatherFetch(geoUrl);
            if (!geoRes.ok) throw new Error(`BigDataCloud HTTP ${geoRes.status}`);
            const geoData = await geoRes.json();
            cityName = geoData.city || geoData.locality || geoData.principalSubdivision || 'Ubicación actual';
        } catch (e) {
            console.warn('Error al obtener nombre de la ciudad:', e);
        }
    } catch (e) {
        console.warn('No se pudo obtener ubicación precisa para clima:', e);
        usedFallbackLocation = true;
        cityName = WEATHER_FALLBACK.city;
        locationNotice = (e && e.code === 1)
            ? 'Permiso de ubicación denegado: mostrando clima aproximado de CDMX.'
            : 'No se pudo obtener tu ubicación: mostrando clima aproximado de CDMX.';
    }

    const params = new URLSearchParams({
        latitude: String(lat),
        longitude: String(lon),
        current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,weather_code,cloud_cover,wind_speed_10m',
        timezone: 'auto',
        forecast_days: '1'
    });
    const res = await weatherFetch(`https://api.open-meteo.com/v1/forecast?${params.toString()}`);
    if (!res.ok) throw Object.assign(new Error(`Open-Meteo HTTP ${res.status}`), { cityName, usedFallbackLocation, locationNotice });
    const data = await res.json();
    const current = data.current;
    if (!current) throw Object.assign(new Error('Open-Meteo sin datos actuales'), { cityName, usedFallbackLocation, locationNotice });

    const isDay = current.is_day === 1;
    const weatherInfo = getOpenMeteoPresentation(current.weather_code, isDay);

    return {
        temperature: Math.round(Number(current.temperature_2m)),
        apparentTemperature: Math.round(Number(current.apparent_temperature)),
        windSpeed: Math.round(Number(current.wind_speed_10m)),
        humidity: Math.round(Number(current.relative_humidity_2m)),
        precipitation: Number(current.precipitation || current.rain || current.showers || 0),
        cloudCover: Math.round(Number(current.cloud_cover || 0)),
        weatherCode: current.weather_code,
        isDay,
        condition: weatherInfo.label,
        icon: weatherInfo.icon,
        city: cityName,
        source: 'Open-Meteo',
        updatedAt: formatWeatherUpdateTime(current.time),
        usedFallbackLocation,
        locationNotice,
        error: false
    };
}

let weatherInFlight = null;

window.fetchWeatherData = function (options = {}) {
    const force = !!options.force;
    window.PROFILE_STATE = window.PROFILE_STATE || {};

    const cached = readWeatherCache();
    if (!force && cached && Date.now() - cached.ts < WEATHER_CACHE_TTL_MS) {
        window.PROFILE_STATE.weather = { ...cached.data, fromCache: true };
        renderWeatherState();
        return Promise.resolve(window.PROFILE_STATE.weather);
    }

    if (weatherInFlight) return weatherInFlight;

    const hardTimeout = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Tiempo de espera agotado')), WEATHER_HARD_TIMEOUT_MS));

    weatherInFlight = Promise.race([loadWeatherFromNetwork(), hardTimeout])
        .then(weather => {
            writeWeatherCache(weather);
            window.PROFILE_STATE.weather = weather;
            return weather;
        })
        .catch(error => {
            console.error('Error al obtener clima Open-Meteo:', error);
            const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
            if (cached && cached.data) {
                // Mostrar el último dato bueno aunque esté vencido
                window.PROFILE_STATE.weather = {
                    ...cached.data,
                    fromCache: true,
                    stale: true,
                    locationNotice: offline
                        ? `Sin conexión: último clima de las ${formatWeatherUpdateTime(cached.ts)}.`
                        : `No se pudo actualizar: último clima de las ${formatWeatherUpdateTime(cached.ts)}.`
                };
            } else {
                window.PROFILE_STATE.weather = {
                    error: true,
                    city: error?.cityName || WEATHER_FALLBACK.city,
                    source: 'Open-Meteo',
                    usedFallbackLocation: error?.usedFallbackLocation ?? true,
                    locationNotice: error?.locationNotice || '',
                    message: offline
                        ? 'Sin conexión. El clima se actualizará cuando vuelva el internet.'
                        : 'No se pudo cargar el clima actual.'
                };
            }
            return window.PROFILE_STATE.weather;
        })
        .finally(() => {
            weatherInFlight = null;
            renderWeatherState();
        });

    return weatherInFlight;
};

window.refreshWeather = function () {
    return window.fetchWeatherData({ force: true });
};

console.log('weather.js (Open-Meteo) cargado correctamente');