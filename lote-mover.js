/**
 * Águila Inventario Pro - Módulo: lote-mover.js
 * Permite al promotor mover/consolidar lotes entre bodegas desde la app
 * sin necesidad de tocar Firebase manualmente.
 *
 * Funciones expuestas:
 *   - window.moverLote(codigoBarras, loteOrigenId)
 *       Abre un modal para elegir bodega destino y mueve el stock.
 *       Si la bodega destino tiene un lote con la MISMA caducidad,
 *       fusiona automáticamente los stocks.
 *
 * Copyright © 2026 José A. G. Betancourt
 */
'use strict';

(function () {
  // ---------- Helpers ----------
  function safeBarcode(code) {
    const c = String(code || '').trim();
    return c.replace(/[.#$\[\]/]/g, '_');
  }

  function generarLoteId(bodega, fechaCaducidad) {
    if (typeof window.generarLoteId === 'function') {
      return window.generarLoteId(bodega, fechaCaducidad);
    }
    const normFn = window.normalizarNombreBodega || (b => String(b || 'General').trim());
    const b = normFn(bodega || 'General');
    const f = (fechaCaducidad && String(fechaCaducidad).trim()) ? String(fechaCaducidad).trim() : 'sin-fecha';
    const raw = b + '_' + f;
    return btoa(unescape(encodeURIComponent(raw)))
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  }

  async function getDeterminante() {
    if (typeof window.getUserDeterminante === 'function') {
      try {
        const d = await window.getUserDeterminante();
        if (d) return d;
      } catch (e) {}
    }
    if (typeof window.getCachedDeterminante === 'function') {
      try {
        const d = await window.getCachedDeterminante();
        if (d) return d;
      } catch (e) {}
    }
    if (window.INVENTORY_CORE && window.INVENTORY_CORE.determinante) {
      return window.INVENTORY_CORE.determinante;
    }
    return window.INVENTORY_STATE && window.INVENTORY_STATE.determinante;
  }

  function showMsg(text, type) {
    if (typeof window.showToast === 'function') {
      window.showToast(text, type || 'info');
    } else {
      console.log('[lote-mover]', text);
    }
  }

  // ---------- UI: modal de mover ----------
  function buildModal(producto, loteOrigen, bodegasUsadas) {
    // Eliminar modal previo si existe
    const prev = document.getElementById('lote-mover-modal');
    if (prev) prev.remove();

    const modal = document.createElement('div');
    modal.id = 'lote-mover-modal';
    modal.style.cssText =
      'position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:10000;' +
      'display:flex;align-items:center;justify-content:center;padding:20px;';

    const normFn = window.normalizarNombreBodega || (b => String(b || '').trim());
    const origenNorm = normFn(loteOrigen.bodega);
    const marca = producto.marca || '';
    const stdFn = window.getBodegasEstandarParaMarca || (() => ['Galleta 1', 'Galleta 2', 'Galleta 3', 'Galleta 4']);
    const bodegasEstandar = stdFn(marca).filter(b => b.toLowerCase() !== origenNorm.toLowerCase());

    const destinosOcasionales = Array.from(new Set(
      bodegasUsadas
        .map(b => normFn(b))
        .filter(Boolean)
    ))
      .filter(b => b.toLowerCase() !== origenNorm.toLowerCase() && !bodegasEstandar.some(s => s.toLowerCase() === b.toLowerCase()))
      .sort((a, b) => a.localeCompare(b, 'es-MX'));

    let optionsHtml = '';
    if (bodegasEstandar.length > 0) {
      optionsHtml += '<optgroup label="📍 Bodegas Estándar (' + window.escapeHtml(marca || 'Oficiales') + ')">';
      optionsHtml += bodegasEstandar.map(b => '<option value="' + window.escapeHtml(b) + '">' + window.escapeHtml(b) + '</option>').join('');
      optionsHtml += '</optgroup>';
    }
    if (destinosOcasionales.length > 0) {
      optionsHtml += '<optgroup label="⚠️ Bodegas Ocasionales / Desborde">';
      optionsHtml += destinosOcasionales.map(b => '<option value="' + window.escapeHtml(b) + '">' + window.escapeHtml(b) + '</option>').join('');
      optionsHtml += '</optgroup>';
    }
    const destinosActivos = [...bodegasEstandar, ...destinosOcasionales];

      modal.innerHTML =
      '<div style="background:#fff;border-radius:12px;max-width:420px;width:100%;' +
      'padding:24px;box-shadow:0 10px 40px rgba(0,0,0,0.3);color:#111;">' +
      '<h3 style="margin:0 0 8px 0;color:var(--primary);font-size:18px;">🔀 Mover lote</h3>' +
      '<div style="font-size:13px;color:#374151;margin-bottom:16px;">' +
      '<b>' + window.escapeHtml(producto.nombre || producto.codigoBarras) + '</b><br>' +
      'Origen: <b>' + window.escapeHtml(loteOrigen.bodega) + '</b> · Stock: ' + window.escapeHtml(loteOrigen.stock) + ' caja(s)' +
      (loteOrigen.fechaCaducidad ? ' · Cad: ' + window.escapeHtml(loteOrigen.fechaCaducidad) : '') +
      '</div>' +
      '<label style="font-size:13px;font-weight:600;color:var(--text);display:block;margin-bottom:6px;">' +
      'Bodega destino</label>' +
      '<select id="lote-mover-destino" style="width:100%;padding:10px;border:1px solid #d1d5db;' +
      'border-radius:8px;font-size:14px;color:#111;background:#fff;margin-bottom:12px;">' +
      optionsHtml +
      '<option value="__custom__">✏️ Otra bodega (escribir)…</option>' +
      '</select>' +
      '<input id="lote-mover-destino-custom" placeholder="Nombre de bodega" ' +
      'style="display:' + (destinosActivos.length ? 'none' : 'block') + ';width:100%;padding:10px;border:1px solid #d1d5db;border-radius:8px;' +
      'font-size:14px;color:#111;background:#fff;margin-bottom:12px;">' +
      '<label style="font-size:13px;font-weight:600;color:var(--text);display:block;margin-bottom:6px;">' +
      'Cantidad a mover (cajas)</label>' +
      '<input id="lote-mover-cantidad" type="number" min="0.01" step="0.01" ' +
      'value="' + loteOrigen.stock + '" max="' + loteOrigen.stock + '" ' +
      'style="width:100%;padding:10px;border:1px solid #d1d5db;border-radius:8px;font-size:14px;' +
      'color:#111;background:#fff;margin-bottom:16px;">' +
      '<div style="font-size:11px;color:#6b7280;margin-bottom:16px;">' +
      '💡 Si la bodega destino ya tiene este producto con la misma caducidad, ' +
      'los stocks se fusionarán.</div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;">' +
      '<button id="lote-mover-cancel" style="padding:10px 16px;background:#f3f4f6;color:#374151;' +
      'border:1px solid #d1d5db;border-radius:8px;cursor:pointer;font-weight:600;">Cancelar</button>' +
      '<button id="lote-mover-ok" style="padding:10px 16px;background:var(--primary);color:#fff;' +
      'border:none;border-radius:8px;cursor:pointer;font-weight:700;">Mover</button>' +
      '</div></div>';

    document.body.appendChild(modal);

    const selectEl = modal.querySelector('#lote-mover-destino');
    const customEl = modal.querySelector('#lote-mover-destino-custom');
    if (!destinosActivos.length) selectEl.value = '__custom__';
    selectEl.addEventListener('change', () => {
      customEl.style.display = selectEl.value === '__custom__' ? 'block' : 'none';
      if (selectEl.value === '__custom__') customEl.focus();
    });

    modal.querySelector('#lote-mover-cancel').onclick = () => modal.remove();
    modal.querySelector('#lote-mover-ok').onclick = async () => {
      let destino = selectEl.value;
      if (destino === '__custom__') destino = customEl.value.trim();
      if (!destino) {
        showMsg('⚠️ Elige o escribe una bodega destino', 'warning');
        return;
      }
      const cantidad = parseFloat(modal.querySelector('#lote-mover-cantidad').value);
      if (!isFinite(cantidad) || cantidad <= 0) {
        showMsg('⚠️ Cantidad inválida', 'warning');
        return;
      }
      if (cantidad > loteOrigen.stock + 0.0001) {
        showMsg('⚠️ Cantidad supera el stock origen (' + loteOrigen.stock + ')', 'warning');
        return;
      }
      modal.querySelector('#lote-mover-ok').disabled = true;
      try {
        await ejecutarMovimiento(producto, loteOrigen, destino, cantidad);
        modal.remove();
      } catch (e) {
        console.error('[lote-mover] Error al mover:', e);
        showMsg('❌ Error al mover: ' + e.message, 'error');
        modal.querySelector('#lote-mover-ok').disabled = false;
      }
    };
  }

  function parseLocalDateFallback(value) {
    if (typeof window.parseLocalDate === 'function') {
      return window.parseLocalDate(value);
    }
    if (!value || value === 'sin-fecha') return null;
    if (value instanceof Date) {
      return !Number.isNaN(value.getTime()) ? value : null;
    }
    if (typeof value === 'number') {
      return Number.isFinite(value) ? new Date(value) : null;
    }
    if (typeof value !== 'string') return null;
    const s = value.trim();
    if (!s || s === 'sin-fecha') return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (match) {
      const y = Number(match[1]);
      const m = Number(match[2]);
      const d = Number(match[3]);
      const parsed = new Date(y, m - 1, d);
      if (parsed.getFullYear() === y && parsed.getMonth() === m - 1 && parsed.getDate() === d) {
        return parsed;
      }
      return null;
    }
    const parsed = new Date(s);
    return !Number.isNaN(parsed.getTime()) ? parsed : null;
  }

  function computeEarliestActiveExpiry(lotes) {
    if (typeof window.getEarliestActiveExpiry === 'function') {
      return window.getEarliestActiveExpiry(lotes);
    }
    if (!lotes || typeof lotes !== 'object') return '';
    let earliestStr = '';
    let earliestDate = null;
    Object.values(lotes).forEach(lot => {
      if (!lot || typeof lot !== 'object') return;
      if ((parseFloat(lot.stock) || 0) <= 0) return;
      const rawCad = lot.fechaCaducidad;
      if (!rawCad || typeof rawCad !== 'string') return;
      const trimmedCad = rawCad.trim();
      if (!trimmedCad || trimmedCad === 'sin-fecha') return;
      const d = parseLocalDateFallback(trimmedCad);
      if (!d) return;
      if (!earliestDate || d.getTime() < earliestDate.getTime()) {
        earliestDate = d;
        earliestStr = trimmedCad;
      }
    });
    return earliestStr;
  }

  // ---------- Lógica: mover/fusionar lote con Transacción Atómica ----------
  async function ejecutarMovimiento(producto, loteOrigen, bodegaDestino, cantidad) {
    const cant = parseFloat(cantidad);
    if (!isFinite(cant) || cant <= 0) {
      return Promise.reject(new Error('CANTIDAD_INVALIDA'));
    }

    if (typeof bodegaDestino !== 'string' || !bodegaDestino.trim() || bodegaDestino.trim() === '__custom__') {
      throw new Error('Bodega destino inválida');
    }
    const rawDestino = bodegaDestino.trim();

    const det = await getDeterminante();
    if (!det) throw new Error('Sin determinante');

    const safeCode = safeBarcode(producto?.codigoBarras || producto?.codigo || producto?.id);
    if (!safeCode) throw new Error('Código de barras inválido');

    if (!loteOrigen || typeof loteOrigen !== 'object') {
      throw new Error('Lote origen inválido');
    }

    const orgBodega = loteOrigen.bodega || loteOrigen.ubicacion || 'General';
    const normFn = window.normalizarNombreBodega || (b => String(b || '').trim());
    const origenNorm = normFn(orgBodega);
    const destinoNorm = normFn(rawDestino);
    if (!destinoNorm) {
      throw new Error('Bodega destino inválida');
    }
    if (origenNorm.toLowerCase() === destinoNorm.toLowerCase()) {
      throw new Error('La bodega destino es igual al lote origen');
    }

    const orgCad = (loteOrigen.fechaCaducidad && String(loteOrigen.fechaCaducidad).trim()) ? String(loteOrigen.fechaCaducidad).trim() : 'sin-fecha';
    const loteDestinoId = generarLoteId(destinoNorm, orgCad);
    const productRef = firebase.database().ref('productos/' + det + '/' + safeCode);

    if (typeof productRef.once === 'function') {
      try {
        const initialReq = productRef.once('value');
        await (typeof window.withTimeout === 'function'
          ? window.withTimeout(initialReq, 10000, 'LecturaMoverLote')
          : initialReq);
      } catch (readErr) {
        throw new Error('Sin conexión estable: no se pudo leer el producto para mover. Intenta de nuevo.');
      }
    }

    console.log(`🚀 [lote-mover] Iniciando transacción atómica para mover ${cant} cajas...`);

    return new Promise((resolve, reject) => {
      productRef.transaction((currentData) => {
        try {
          if (!currentData || typeof currentData !== 'object') return undefined; // Abortar si no existe o fue eliminado
          const current = { ...currentData };

          // Copia profunda para evitar restas dobles si la transacción se reintenta
          const lotes = current.lotes ? JSON.parse(JSON.stringify(current.lotes)) : {};
          const orgKey = (loteOrigen.loteId && lotes[loteOrigen.loteId]) ? loteOrigen.loteId :
                         (loteOrigen.id && lotes[loteOrigen.id]) ? loteOrigen.id :
                         (loteOrigen.loteId || loteOrigen.id || Object.keys(lotes).find(k => {
                           const l = lotes[k];
                           if (!l || typeof l !== 'object') return false;
                           const lBodega = normFn(l.bodega || l.ubicacion);
                           const lCad = (l.fechaCaducidad && String(l.fechaCaducidad).trim()) ? String(l.fechaCaducidad).trim() : 'sin-fecha';
                           return lBodega.toLowerCase() === origenNorm.toLowerCase() && lCad === orgCad;
                         }));

          const loteOrg = orgKey ? lotes[orgKey] : null;

          if (!loteOrg) {
            console.error('[TRANSACTION] Lote origen no encontrado en DB');
            return undefined; // Abortar: el lote ya no existe
          }

          const stockOrg = parseFloat(loteOrg.stock) || 0;
          if (stockOrg < cant - 0.0001) {
            console.error(`[TRANSACTION] Stock insuficiente: ${stockOrg} < ${cant}`);
            return undefined; // Abortar: no hay suficiente stock
          }

          // 1. Restar del origen
          const nuevoStockOrg = Math.max(0, stockOrg - cant);
          if (nuevoStockOrg <= 0.0001) {
            delete lotes[orgKey];
          } else {
            lotes[orgKey].bodega = origenNorm;
            lotes[orgKey].stock = parseFloat(nuevoStockOrg.toFixed(2));
            lotes[orgKey].actualizado = firebase.database.ServerValue.TIMESTAMP;
          }

          // 2. Sumar al destino (buscar por clave o por bodega + fecha coincidentes para fusión atómica)
          const matchingDestKey = Object.keys(lotes).find(k => {
            if (k === orgKey) return false;
            const l = lotes[k];
            if (!l || typeof l !== 'object') return false;
            const lBodega = normFn(l.bodega || l.ubicacion);
            const lCad = (l.fechaCaducidad && String(l.fechaCaducidad).trim()) ? String(l.fechaCaducidad).trim() : 'sin-fecha';
            return lBodega.toLowerCase() === destinoNorm.toLowerCase() && lCad === orgCad;
          });

          const targetDestKey = matchingDestKey || loteDestinoId;
          const loteDestActual = lotes[targetDestKey];
          const nuevoStockDest = (loteDestActual ? (parseFloat(loteDestActual.stock) || 0) : 0) + cant;

          if (loteDestActual) {
            lotes[targetDestKey].bodega = destinoNorm;
            lotes[targetDestKey].stock = parseFloat(nuevoStockDest.toFixed(2));
            lotes[targetDestKey].actualizado = firebase.database.ServerValue.TIMESTAMP;
          } else {
            lotes[targetDestKey] = {
              bodega: destinoNorm,
              fechaCaducidad: orgCad,
              stock: parseFloat(nuevoStockDest.toFixed(2)),
              actualizado: firebase.database.ServerValue.TIMESTAMP
            };
          }

          // Derivar y sincronizar todos los totales usando computeProductTotals
          const ppc = current.piezasPorCaja || producto.piezasPorCaja || 1;
          const totalsFn = window.computeProductTotals || (typeof computeProductTotals === 'function' ? computeProductTotals : null);
          let totals;
          if (typeof totalsFn === 'function') {
            totals = totalsFn(lotes, ppc);
          } else {
            let sum = 0;
            Object.values(lotes).forEach(lote => {
              sum += (parseFloat(lote.stock) || 0);
            });
            sum = parseFloat(sum.toFixed(2));
            const numPpc = parseInt(ppc, 10) || 1;
            totals = {
              stockTotal: sum,
              totalCajas: sum,
              totalPiezas: Math.round(sum * numPpc),
              stock: sum
            };
          }

          const activeCaducidad = computeEarliestActiveExpiry(lotes);

          return {
            ...current,
            lotes: lotes,
            fechaCaducidad: activeCaducidad,
            stockTotal: totals.stockTotal,
            totalCajas: totals.totalCajas,
            totalPiezas: totals.totalPiezas,
            stock: totals.stock,
            fechaActualizacion: firebase.database.ServerValue.TIMESTAMP,
            actualizadoPor: (firebase.auth().currentUser && firebase.auth().currentUser.email) || 'sistema'
          };
        } catch (callbackErr) {
          console.error('[lote-mover] Error en transacción atómica, abortando sin cambios:', callbackErr);
          return undefined;
        }
      }, async (error, committed, snapshot) => {
        if (error) {
          console.error('[TRANSACTION ERROR]', error);
          reject(error);
        } else if (!committed) {
          console.warn('[TRANSACTION] No completada: conflicto o stock insuficiente');
          reject(new Error('MOVIMIENTO_FALLIDO_O_INSUFICIENTE'));
        } else {
          console.log('✅ [TRANSACTION] Éxito. Movimiento completado.');

          // Registrar en historial (fuera de la transacción pero esperado)
          try {
            await firebase.database().ref('movimientos/' + det).push({
              fecha: firebase.database.ServerValue.TIMESTAMP,
              timestamp: firebase.database.ServerValue.TIMESTAMP,
              tipo: 'movimiento_bodega',
              codigoBarras: safeCode,
              productoCodigo: safeCode,
              nombre: producto.nombre || '',
              bodegaOrigen: origenNorm,
              bodegaDestino: destinoNorm,
              cajasMovidas: cant,
              usuario: (firebase.auth().currentUser && firebase.auth().currentUser.email) || 'sistema'
            });
          } catch (e) {
            console.warn('[lote-mover] Error al registrar historial:', e);
          }

          showMsg(`✅ Movido ${cant} caja(s) a ${destinoNorm}`, 'success');

          const transferMov = {
            fecha: Date.now(),
            timestamp: Date.now(),
            tipo: 'movimiento_bodega',
            codigoBarras: safeCode,
            productoCodigo: safeCode,
            nombre: producto.nombre || '',
            bodegaOrigen: origenNorm,
            bodegaDestino: destinoNorm,
            cajasMovidas: cant,
            usuario: (firebase.auth().currentUser && firebase.auth().currentUser.email) || 'sistema'
          };
          if (typeof window.registrarMovimientoEnMemoria === 'function') {
            window.registrarMovimientoEnMemoria(transferMov);
          } else if (window.ANALYTICS_STATE) {
            window.ANALYTICS_STATE._dirty = false;
            window.ANALYTICS_STATE._lastLoadedAt = Date.now();
            if (Array.isArray(window.ANALYTICS_STATE.movimientos)) {
              window.ANALYTICS_STATE.movimientos.push(transferMov);
              if (window.ANALYTICS_STATE.movimientos.length > 300) {
                window.ANALYTICS_STATE.movimientos = window.ANALYTICS_STATE.movimientos.slice(-300);
              }
            }
          }
          const productoResult = snapshot && typeof snapshot.val === 'function' ? snapshot.val() : (snapshot || null);
          if (productoResult && typeof window.sincronizarProductoEnMemoria === 'function') {
            window.sincronizarProductoEnMemoria(safeCode, productoResult);
          } else if (window.INVENTORY_CORE && typeof window.INVENTORY_CORE._unsubscribeInventario === 'function') {
            if (typeof window.applyFiltersAndRender === 'function') {
              window.applyFiltersAndRender();
            }
          } else if (typeof window.cargarInventario === 'function') {
            await window.cargarInventario();
          }
          resolve({
            success: true,
            safeCode,
            producto: productoResult,
            cantidad: cant,
            bodegaOrigen: origenNorm,
            bodegaDestino: destinoNorm
          });
        }
      });
    });
  }

  // ---------- API pública ----------
  window.moverLote = async function (codigoBarras, loteOrigenId) {
    try {
      const det = await getDeterminante();
      if (!det) {
        showMsg('❌ Sin determinante. Vuelve a iniciar sesión.', 'error');
        return;
      }

      let producto = null;
      if (typeof window.buscarProductoPorCodigo === 'function') {
        producto = await window.buscarProductoPorCodigo(codigoBarras);
      }
      if (!producto || !producto.lotes || producto.lotes.length === 0) {
        showMsg('❌ Producto no encontrado o sin lotes', 'error');
        return;
      }

      const loteOrigen = producto.lotes.find(l => (l.loteId && l.loteId === loteOrigenId) || (l.id && l.id === loteOrigenId)) || producto.lotes[0];
      if (!loteOrigen) {
        showMsg('❌ Lote origen no encontrado', 'error');
        return;
      }

      // Mostrar sólo ubicaciones que actualmente conservan stock.
      const bodegasActivasInventario = (window.INVENTORY_STATE?.productos || [])
        .filter(p => (parseFloat(p.stockTotal ?? p.cajas) || 0) > 0)
        .map(p => p.ubicacion || p.bodega);
      const bodegasActivasProducto = producto.lotes
        .filter(l => (parseFloat(l.stock) || 0) > 0)
        .map(l => l.bodega || l.ubicacion);
      buildModal(producto, loteOrigen, [...bodegasActivasInventario, ...bodegasActivasProducto]);
    } catch (e) {
      console.error('[lote-mover] Error abriendo modal:', e);
      showMsg('❌ ' + e.message, 'error');
    }
  };

  // Alias para compatibilidad con botón "Mover" antiguo (primer lote)
  window.moverProducto = async function (productId, codigoBarras = null) {
    // productId tiene formato loteId. Buscamos el producto que lo contenga.
    try {
      const productos = (window.INVENTORY_STATE && window.INVENTORY_STATE.productos) || [];
      const safeCode = String(codigoBarras || '').trim();
      const item = safeCode
        ? productos.find(p => String(p.codigoBarras || p.codigo || p.id || '').trim() === safeCode && (p.id === productId || p.loteId === productId))
        : productos.find(p => p.id === productId || p.loteId === productId);
      if (!item) {
        showMsg('❌ Lote no encontrado en estado local', 'error');
        return;
      }
      return window.moverLote(item.codigoBarras || item.codigo || item.id, item.loteId || item.id);
    } catch (e) {
      console.error('[lote-mover] moverProducto error:', e);
      showMsg('❌ ' + e.message, 'error');
    }
  };

  window.ejecutarMovimientoLote = ejecutarMovimiento;

  console.log('✅ lote-mover.js cargado correctamente (window.moverLote / window.moverProducto / window.ejecutarMovimientoLote)');
})();
                                     
