import { ChromeSession } from './cdp-runner.mjs';

async function runLoginTest() {
  const session = new ChromeSession();
  await session.connect();
  console.log('🔗 Conectado a Chrome DevTools Protocol');

  console.log('🌐 Navegando a http://127.0.0.1:4173/?qa=1 ...');
  await session.goto('http://127.0.0.1:4173/?qa=1');

  const ready = await session.eval(`({
    href: window.location.href,
    qaEnabled: window.QA_RUNTIME?.enabled,
    qaStatus: window.QA_RUNTIME?.state?.status,
    authSetup: document.getElementById('auth-setup')?.style?.display,
    appContainer: document.getElementById('app-container')?.style?.display
  })`);
  console.log('QA Runtime Status:', ready);

  // Llenar formulario de login (sin requerir determinante)
  const loginState = await session.eval(`(() => {
    const emailInput = document.getElementById('login-email');
    const passInput = document.getElementById('login-password');
    const detInput = document.getElementById('login-determinante');
    const btn = document.getElementById('btn-login');

    if (!emailInput || !passInput || !btn) {
      return { ok: false, reason: 'Inputs no encontrados' };
    }

    emailInput.value = 'qa.aguila.20260822@example.com';
    passInput.value = 'QaPassword123!';

    emailInput.dispatchEvent(new Event('input', { bubbles: true }));
    passInput.dispatchEvent(new Event('input', { bubbles: true }));

    if (detInput) {
      detInput.value = '';
      detInput.dispatchEvent(new Event('input', { bubbles: true }));
    }

    btn.click();
    return { ok: true, clicked: true, hasDeterminanteInput: Boolean(detInput) };
  })()`);

  console.log('Login intent disparado:', loginState);

  // Esperar a que la app cargue
  try {
    await session.waitFor(`(() => {
      const app = document.getElementById('app-container');
      const auth = document.getElementById('auth-setup');
      return app && app.style.display === 'flex' && auth.style.display === 'none';
    })()`, 12000, 300);

    console.log('✅ LOGIN EXITOSO: app-container visible');
  } catch (err) {
    console.error('❌ Login timeout:', err.message);
    const diag = await session.eval(`({
      toast: document.querySelector('.toast')?.textContent,
      btnText: document.getElementById('btn-login')?.textContent,
      currentUser: firebase.auth()?.currentUser?.email
    })`);
    console.log('Diagnóstico fallo login:', diag);
  }

  // Comprobar estado de la sesión y productos en memoria
  const profileState = await session.eval(`(() => {
    return {
      currentUser: firebase.auth()?.currentUser?.email,
      uid: firebase.auth()?.currentUser?.uid,
      determinante: window.PROFILE_STATE?.determinante,
      productosCargados: window.INVENTORY_STATE?.productos?.length,
      isSessionValid: window.isSessionValid ? window.isSessionValid() : null
    };
  })()`);

  console.log('Estado tras login:', profileState);

  session.close();
}

runLoginTest().catch(console.error);
