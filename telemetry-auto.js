/**
 * telemetry-auto.js - CORREGIDO
 * 1. Desactivada por defecto para proteger la privacidad (Opt-in).
 * 2. Se eliminó la sobreescritura destructiva de console.error/warn.
 * 3. Sanitización estricta del payload: no se usa JSON.stringify en objetos arbitrarios.
 */

window.AguilaTelemetry = {
  // Desactivado por defecto. Solo actívalo si el servidor externo es de tu propiedad y es estrictamente necesario.
  enabled: false, 
  endpoint: "https://136.67.102.100.sslip.io/errors",
  apiKey: "aguila-telemetry-v1",
  determinante: "desconocido",
  _handlersInstalled: false,

  init: function(userDeterminante) {
    this.determinante = userDeterminante || "desconocido";
    this.setupGlobalHandlers();
  },

  setupGlobalHandlers: function() {
    if (this._handlersInstalled) return;
    this._handlersInstalled = true;

    // Solo capturamos errores fatales no controlados a nivel de ventana
    window.addEventListener('error', (event) => {
      this.sendError('Uncaught Error', event.message, event.filename, event.lineno, event.error?.stack);
    });

    window.addEventListener('unhandledrejection', (event) => {
      this.sendError('Unhandled Promise Rejection', event.reason?.message || 'Rechazo desconocido', null, null, event.reason?.stack);
    });
  },

  sendError: function(type, message, file, line, stack) {
    if (!this.enabled) return;

    // Payload sanitizado y truncado para evitar envíos masivos
    const safePayload = {
      type: type,
      message: String(message).substring(0, 500),
      file: file || 'N/A',
      line: line || 'N/A',
      stack: stack ? String(stack).substring(0, 1000) : 'Sin stacktrace',
      determinante: this.determinante,
      userAgent: navigator.userAgent,
      url: window.location.pathname // Solo la ruta base, sin query strings
    };

    fetch(this.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`
      },
      body: JSON.stringify(safePayload)
    }).catch(() => {
      // Fallo silencioso intencional para no generar bucles infinitos de red
    });
  }
};
