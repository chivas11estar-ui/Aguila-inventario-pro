// ============================================================
// Águila Inventario Pro - listener-manager.js
// FASE 2.1: Gestión centralizada de listeners Firebase
// Previene memory leaks acumulando listeners sin desuscribirse
// Copyright © 2026 José A. G. Betancourt
// ============================================================

'use strict';

function createListenersStore() {
  const store = {};
  Object.defineProperty(store, 'clear', {
    value: function() {
      for (const k of Object.keys(store)) {
        delete store[k];
      }
    },
    enumerable: false,
    configurable: true,
    writable: true
  });
  return store;
}

// ============================================================
// SISTEMA CENTRALIZADO DE LISTENERS
// ============================================================
class ListenersManager {
  constructor() {
    this._listeners = createListenersStore();
    this._domains = new Map();
    this._isDestroyed = false;
  }

  // Registrar un nuevo listener
  register(name, unsubscribeFn, domain = 'global') {
    if (this._isDestroyed) {
      this._isDestroyed = false;
    }

    if (this._listeners[name]) {
      console.warn(`⚠️ [LISTENERS] Ya existe listener "${name}". Desuscribiendo anterior...`);
      this.unsubscribe(name);
    }

    this._listeners[name] = {
      unsubscribe: unsubscribeFn,
      createdAt: new Date().toISOString(),
      active: true,
      domain: domain
    };

    if (!this._domains.has(domain)) {
      this._domains.set(domain, new Set());
    }
    this._domains.get(domain).add(name);

    console.log(`✅ [LISTENERS] Registrado: ${name}`);
    return this;
  }

  // Desuscribir un listener específico
  unsubscribe(name) {
    if (!this._listeners[name]) {
      console.debug(`[LISTENERS] Listener no activo, se omite: ${name}`);
      return false;
    }

    try {
      const listener = this._listeners[name];
      if (typeof listener.unsubscribe === 'function') {
        listener.unsubscribe();
        listener.active = false;
      }
      if (listener.domain && this._domains.has(listener.domain)) {
        this._domains.get(listener.domain).delete(name);
      }
      delete this._listeners[name];
      console.log(`✅ [LISTENERS] Desuscrito: ${name}`);
      return true;
    } catch (error) {
      console.error(`❌ [LISTENERS] Error desuscribiendo ${name}:`, error);
      return false;
    }
  }

  // Desuscribir listeners por dominio
  unsubscribeDomain(domain) {
    if (!this._domains.has(domain)) return 0;
    const names = Array.from(this._domains.get(domain));
    let count = 0;
    names.forEach(name => {
      if (this.unsubscribe(name)) count++;
    });
    this._domains.delete(domain);
    return count;
  }

  // Desuscribir TODOS los listeners
  unsubscribeAll() {
    console.log(`🧹 [LISTENERS] Limpiando ${Object.keys(this._listeners).length} listeners...`);

    Object.keys(this._listeners).forEach(name => {
      try {
        const listener = this._listeners[name];
        if (typeof listener.unsubscribe === 'function') {
          listener.unsubscribe();
        }
      } catch (error) {
        console.error(`⚠️ [LISTENERS] Error limpiando ${name}:`, error);
      }
    });

    this._listeners.clear();
    this._domains.clear();
    console.log(`✅ [LISTENERS] Todos los listeners limpiados`);
    return this;
  }

  // Obtener estado de listeners (para debugging)
  getStatus() {
    const activeListeners = Object.keys(this._listeners).filter(
      name => this._listeners[name].active
    );

    return {
      total: Object.keys(this._listeners).length,
      active: activeListeners.length,
      names: activeListeners,
      details: { ...this._listeners }
    };
  }

  // Destroy: para usar al cerrar sesión
  destroy() {
    this._isDestroyed = true;
    this.unsubscribeAll();
    console.log(`✅ [LISTENERS] Gestor destruido - sesión cerrada`);
    return this;
  }

  // Reset: para re-habilitar el gestor en logins posteriores sin recargar la página
  reset() {
    this._isDestroyed = false;
    this._listeners.clear();
    this._domains.clear();
    console.log(`✅ [LISTENERS] Gestor reinicializado`);
    return this;
  }
}

window.ListenersManager = ListenersManager;
window.LISTENERS_MANAGER = new ListenersManager();

// ============================================================
// AUTOLIMPIEZA AL DESCONECTARSE
// ============================================================
window.addEventListener('beforeunload', () => {
  if (window.LISTENERS_MANAGER && !window.LISTENERS_MANAGER._isDestroyed) {
    window.LISTENERS_MANAGER.unsubscribeAll();
  }
});

// Al hacer logout, también limpiar
window.addEventListener('logout', () => {
  if (window.LISTENERS_MANAGER) {
    window.LISTENERS_MANAGER.destroy();
  }
});

console.log('✅ listener-manager.js cargado correctamente');
