/**
 * Águila Inventario Pro — Cloud Functions [FIX v2.1]
 * Copyright © 2026 José A. G. Betancourt
 */

const functions = require('firebase-functions/v1');
const admin = require('firebase-admin');
admin.initializeApp();

const db = admin.database();

const TIPOS_SALIDA = new Set(['salida']);
const TIPOS_ENTRADA = new Set(['entrada', 'recepcion', 'entrada_directa_anaquel']);
const TIPOS_VALIDOS = new Set([...TIPOS_SALIDA, ...TIPOS_ENTRADA]);

exports.procesarMovimiento = functions.database
  .ref('/movimientos/{tiendaId}/{movimientoId}')
  .onWrite(async (change, context) => {
    const { tiendaId, movimientoId } = context.params;

    if (!change.after.exists()) return null;

    const dataBefore = change.before.val();
    const dataAfter = change.after.val();

    const estabaPendiente =
      !dataBefore ||
      dataBefore.estadoOperacion === 'pending' ||
      dataBefore.tipo === 'operacion_pendiente';

    const estaConfirmado = dataAfter.estadoOperacion === 'confirmed';

    if (!(estabaPendiente && estaConfirmado)) return null;
    if (!TIPOS_VALIDOS.has(dataAfter.tipo)) return null;

    const productoCodigo = dataAfter.productoCodigo
      ? String(dataAfter.productoCodigo).trim()
      : null;

    if (!productoCodigo) return null;

    const lockRef = db.ref(`movimientosProcesados/${tiendaId}/${movimientoId}`);
    let lockResult;
    try {
      lockResult = await lockRef.transaction((current) => {
        if (current === true) return undefined;
        return true;
      });
    } catch (lockError) {
      return null;
    }

    if (!lockResult.committed) return null;

    const piezas = parseInt(dataAfter.piezasMovidas, 10) || 0;
    const esSalida = TIPOS_SALIDA.has(dataAfter.tipo);
    const esEntrada = TIPOS_ENTRADA.has(dataAfter.tipo);
    const productRef = db.ref(`/productos/${tiendaId}/${productoCodigo}`);

    try {
      await productRef.transaction((producto) => {
        if (!producto) return producto;
        const fechaMov = dataAfter.fecha || admin.database.ServerValue.TIMESTAMP;

        if (esSalida) {
          producto.ultimaSalida = fechaMov;
          producto.totalVentas = (producto.totalVentas || 0) + piezas;
        } else if (esEntrada) {
          producto.ultimaEntrada = fechaMov;
          producto.totalEntradas = (producto.totalEntradas || 0) + piezas;
        }
        if (dataAfter.tipo === 'entrada_directa_anaquel') {
          producto.ultimaSalida = fechaMov;
          producto.totalVentas = (producto.totalVentas || 0) + piezas;
        }
        return producto;
      });
      console.log(`✅ [procesarMovimiento] ${movimientoId} procesado.`);
      return true;
    } catch (error) {
      await lockRef.remove().catch(() => {});
      return null;
    }
  });
