// ============================================================
// Águila Inventario Pro - Módulo: phrases.js
// Gestión de Frases Motivacionales
// Copyright © 2025 José A. G. Betancourt
// ============================================================

let userMotivationalPhrases = [];
let userPhrasesRef = null;
let currentUserName = 'Campeón'; // Valor por defecto

// Escape HTML para evitar XSS al renderizar frases guardadas por el usuario.
function escapePhraseHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ============================================================
// INICIALIZACIÓN DEL MÓDULO
// ============================================================
function initMotivationalPhrases(userId) {
  try {
    console.log('💬 Inicializando módulo de frases motivacionales...');
    if (!userId) {
      console.error('❌ ID de usuario no proporcionado para frases.');
      return;
    }

    // 1. Obtener el nombre del usuario
    firebase.database().ref(`usuarios/${userId}/nombrePromotor`).once('value')
      .then(snap => {
        const name = snap.val();
        if (name) {
          currentUserName = name.split(' ')[0];
        }
        console.log('👤 Nombre para frases:', currentUserName);

        // Lanzar IA después de tener el nombre
        if (window.displayDailyAIPhrase) {
          window.displayDailyAIPhrase().catch(err => {
            console.warn('⚠️ Falló frase IA:', err);
            displayRandomPhrase();
          });
        } else {
          console.warn('⚠️ displayDailyAIPhrase no disponible');
          displayRandomPhrase();
        }
      })
      .catch(err => {
        console.error('❌ Error obteniendo nombre:', err);
        displayRandomPhrase();
      });

    userPhrasesRef = firebase.database().ref(`usuarios/${userId}/frasesMotivacionales`);

    // Listener para cambios en tiempo real
    userPhrasesRef.on('value', (snapshot) => {
      try {
        if (snapshot.exists()) {
          userMotivationalPhrases = Object.entries(snapshot.val()).map(([id, value]) => ({ id, text: value.text }));
        } else {
          userMotivationalPhrases = [{ id: 'default', text: '¡A darlo todo hoy, {nombre}! 🦅' }];
        }
        console.log('📚 Frases cargadas:', userMotivationalPhrases.length);

        if (document.getElementById('phrases-list') || document.getElementById('custom-phrases-list')) {
          renderPhrasesList();
        }

        // Solo mostrar si no hay frase de la IA cargando o puesta
        const container = document.getElementById('motivational-phrase');
        if (container && (!container.textContent || container.dataset.isManual === 'true')) {
          displayRandomPhrase();
        }
      } catch (innerErr) {
        console.error('❌ Error en listener de frases:', innerErr);
      }
    });

    setupPhrasesEventListeners();
  } catch (err) {
    console.error('❌ Error crítico inicializando frases:', err);
  }
}

// ============================================================
// MOSTRAR FRASE ALEATORIA EN EL HEADER
// ============================================================
function displayRandomPhrase() {
  const phraseContainer = document.getElementById('motivational-phrase');
  if (!phraseContainer || userMotivationalPhrases.length === 0) {
    return;
  }

  // No sobrescribir si ya hay una frase de la IA (las de la IA vienen entre comillas)
  // O si estamos en estado "Generando..."
  if (phraseContainer.textContent &&
      (phraseContainer.textContent.startsWith('"') || phraseContainer.textContent.includes('...')) &&
      !phraseContainer.dataset.isManual) {
    console.log('✨ Manteniendo frase de la IA / Estado de carga');
    return;
  }

  const randomIndex = Math.floor(Math.random() * userMotivationalPhrases.length);
  const randomPhrase = userMotivationalPhrases[randomIndex];

  // Reemplazar el placeholder {nombre} por el nombre real
  const finalText = randomPhrase.text.replace(/{nombre}/g, currentUserName);

  phraseContainer.textContent = `"${finalText}"`;
  phraseContainer.dataset.isManual = 'true';
}

// ============================================================
// RENDERIZAR LA LISTA DE FRASES EN EL PERFIL
// ============================================================
function renderPhrasesList() {
  const listContainer = document.getElementById('phrases-list');
  if (!listContainer) return;

  if (userMotivationalPhrases.length === 0 || (userMotivationalPhrases.length === 1 && userMotivationalPhrases[0].id === 'default')) {
    listContainer.innerHTML = '<p style="text-align:center; color: #9ca3af;">Aún no has añadido frases personalizadas.</p>';
    return;
  }

  listContainer.innerHTML = userMotivationalPhrases.map(phrase => `
    <div style="display: flex; justify-content: space-between; align-items: center; padding: 12px; border-bottom: 1px solid #f3f4f6;">
      <span style="color: #1f2937; font-style: italic;">“${window.escapeHtml(phrase.text)}”</span>
      ${phrase.id !== 'default' ? `
      <button
        data-delete-phrase="${window.escapeHtml(phrase.id)}"
        class="btn-icon error" 
        style="font-size: 16px; color: white; border-radius: 50%; width: 30px; height: 30px; display: flex; align-items: center; justify-content: center;"
        title="Eliminar frase"
      >
        ❌
      </button>
      ` : ''}
    </div>
  `).join('');

  listContainer.querySelectorAll('button[data-delete-phrase]').forEach((btn) => {
    btn.addEventListener('click', () => {
      window.deleteMotivationalPhrase(btn.dataset.deletePhrase);
    });
  });
}


// ============================================================
// AÑADIR UNA NUEVA FRASE (CON SANITIZACIÓN)
// ============================================================
async function addMotivationalPhrase(event) {
  event.preventDefault();
  const input = document.getElementById('new-phrase-input');
  
  // SANITIZACIÓN: Eliminar etiquetas HTML y caracteres de control (Anti-Injection/XSS)
  const rawText = input.value.trim();
  const phraseText = rawText
    .replace(/<[^>]*>/g, "") // Eliminar HTML
    .replace(/[{}()[\]]/g, "") // Eliminar llaves que puedan confundir placeholders
    .substring(0, 100); // Límite razonable

  if (!phraseText || phraseText.length < 3) {
    showToast('⚠️ La frase es muy corta o contiene caracteres prohibidos.', 'warning');
    return;
  }

  if (!userPhrasesRef) {
    showToast('❌ Error de conexión. No se pudo guardar la frase.', 'error');
    return;
  }

  // Si la única frase es la por defecto, eliminarla antes de añadir la nueva.
  if (userMotivationalPhrases.length === 1 && userMotivationalPhrases[0].id === 'default') {
    await userPhrasesRef.set(null);
  }

  try {
    await userPhrasesRef.push({ text: phraseText });
    showToast('✅ ¡Frase añadida con éxito!', 'success');
    input.value = '';
  } catch (error) {
    console.error('❌ Error añadiendo frase:', error);
    showToast('❌ No se pudo guardar la frase. Error: ' + error.message, 'error');
  }
}

// ============================================================
// ELIMINAR UNA FRASE
// ============================================================
async function deleteMotivationalPhrase(phraseId) {
  if (!confirm('¿Estás seguro de que quieres eliminar esta frase?')) {
    return;
  }

  if (!userPhrasesRef) {
    showToast('❌ Error de conexión. No se pudo eliminar la frase.', 'error');
    return;
  }

  try {
    await userPhrasesRef.child(phraseId).remove();
    showToast('🗑️ Frase eliminada.', 'info');
  } catch (error) {
    console.error('❌ Error eliminando frase:', error);
    showToast('❌ No se pudo eliminar la frase. Error: ' + error.message, 'error');
  }
}


// ============================================================
// CONFIGURAR EVENT LISTENERS
// ============================================================
function setupPhrasesEventListeners() {
  const form = document.getElementById('add-phrase-form');
  if (form) {
    // Asegurarse de no añadir el listener múltiples veces
    if (!form.dataset.listenerAttached) {
      form.addEventListener('submit', addMotivationalPhrase);
      form.dataset.listenerAttached = 'true';
    }
  }
}

// Exponer la función de eliminación al scope global para el onclick
window.deleteMotivationalPhrase = deleteMotivationalPhrase;

// ============================================================
// INTEGRACIÓN CON EL PERFIL (profile-ui.js)
// El botón "Añadir" del perfil usa #new-custom-phrase-input y
// #custom-phrases-list. Esta capa une phrases.js con esa UI
// sin romper el form legacy (#add-phrase-form -> addMotivationalPhrase).
// ============================================================
window.addMotivationalPhrase = async function (text) {
  // Acepta texto directo (botón del perfil) o un evento (form legacy).
  const rawValue = (text && typeof text === 'string') ? text : document.getElementById('new-phrase-input')?.value;
  const phraseText = String(rawValue || '')
    .replace(/<[^>]*>/g, "") // Eliminar HTML (anti-XSS)
    .replace(/[{}()[\]]/g, "") // Eliminar llaves que confunden placeholders
    .substring(0, 100);

  if (!phraseText || phraseText.length < 3) {
    if (typeof showToast === 'function') showToast('⚠️ La frase es muy corta o contiene caracteres prohibidos.', 'warning');
    return;
  }

  if (!userPhrasesRef) {
    if (typeof showToast === 'function') showToast('❌ Error de conexión. No se pudo guardar la frase.', 'error');
    return;
  }

  // Si la única frase es la por defecto, eliminarla antes de añadir la nueva.
  if (userMotivationalPhrases.length === 1 && userMotivationalPhrases[0].id === 'default') {
    await userPhrasesRef.set(null);
  }

  try {
    await userPhrasesRef.push({ text: phraseText });
    if (typeof showToast === 'function') showToast('✅ ¡Frase añadida con éxito!', 'success');
  } catch (error) {
    console.error('❌ Error añadiendo frase:', error);
    if (typeof showToast === 'function') showToast('❌ No se pudo guardar la frase. Error: ' + error.message, 'error');
  }
};

window.renderMotivationalPhrasesList = function () {
  // Render en el contenedor real del perfil si existe; si no, en el legacy.
  const container = document.getElementById('custom-phrases-list') || document.getElementById('phrases-list');
  if (!container) return;

  if (userMotivationalPhrases.length === 0 || (userMotivationalPhrases.length === 1 && userMotivationalPhrases[0].id === 'default')) {
    container.innerHTML = '<p style="text-align:center; color:#9ca3af; padding:16px;">Aún no has añadido frases personalizadas.</p>';
    return;
  }

  container.innerHTML = userMotivationalPhrases.map(phrase => `
    <div style="display:flex; justify-content:space-between; align-items:center; padding:12px; border-bottom:1px solid #f3f4f6;">
      <span style="color:#1f2937; font-style:italic;">“${window.escapeHtml(phrase.text)}”</span>
      ${phrase.id !== 'default' ? `
      <button data-delete-phrase="${window.escapeHtml(phrase.id)}" class="btn-icon error"
        style="font-size:16px; color:white; border-radius:50%; width:30px; height:30px; display:flex; align-items:center; justify-content:center;"
        title="Eliminar frase">❌</button>
      ` : ''}
    </div>
  `).join('');

  container.querySelectorAll('button[data-delete-phrase]').forEach((btn) => {
    btn.addEventListener('click', () => {
      window.deleteMotivationalPhrase(btn.dataset.deletePhrase);
    });
  });
};

// Al cargar las frases, además del header, refrescar la lista del perfil
// si el contenedor #custom-phrases-list ya está en el DOM.
const _origRenderPhrasesList = renderPhrasesList;
renderPhrasesList = function () {
  _origRenderPhrasesList();
  if (document.getElementById('custom-phrases-list')) {
    window.renderMotivationalPhrasesList();
  }
};

// Inicialización robusta del módulo
function initPhrasesModule() {
  console.log('🔄 Verificando estado de autenticación para frases...');
  firebase.auth().onAuthStateChanged(user => {
    if (user) {
      console.log('✅ Usuario autenticado en frases.js, inicializando...');
      initMotivationalPhrases(user.uid);
    } else {
      console.log('ℹ️ Esperando autenticación para cargar frases.');
    }
  });
}

// Ejecutar de inmediato o esperar al DOM
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initPhrasesModule);
} else {
  initPhrasesModule();
}

console.log('✅ phrases.js cargado correctamente');
