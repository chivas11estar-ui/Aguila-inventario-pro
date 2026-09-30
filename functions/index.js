/**
 * functions/index.js
 * Auditoría: Corregida lógica de promedios e inconsistencia de DB (A1).
 * - Usa solo Firebase Realtime Database.
 * - Valida el código de producto de forma segura.
 * - Solo calcula ventas cuando el movimiento pasa a estado 'confirmada' y 'salida'.
 */

const functions = require('firebase-functions');
const admin = require('firebase-admin');
admin.initializeApp();
const db = admin.database();

exports.procesarMovimiento = functions.database.ref('/movimientos/{tiendaId}/{movimientoId}')
  .onWrite(async (change, context) => {
    const { tiendaId, movimientoId } = context.params;

    if (!change.after.exists()) return null;

    const dataBefore = change.before.val();
    const dataAfter = change.after.val();

    // Validar transición: de 'operacion_pendiente' (o nuevo) a 'salida confirmada'
    const eraPendiente = !dataBefore || dataBefore.estado === 'operacion_pendiente';
    const esSalidaConfirmada = dataAfter.tipo === 'salida' && dataAfter.estado === 'confirmada';

    if (!(eraPendiente && esSalidaConfirmada)) {
        return null; 
    }

    // Validación segura
    const productoCodigo = dataAfter.productoCodigo ? String(dataAfter.productoCodigo).trim() : null;
    if (!productoCodigo) {
        console.warn(`Movimiento ${movimientoId}: Sin código de producto.`);
        return null;
    }

    try {
        const productoRef = db.ref(`/productos/${tiendaId}/${productoCodigo}`);

        await productoRef.transaction((producto) => {
            if (producto) {
                producto.ultimaSalida = dataAfter.fecha || admin.database.ServerValue.TIMESTAMP;
                producto.totalVentas = (producto.totalVentas || 0) + (dataAfter.cantidad || 0);
            }
            return producto;
        });

        console.log(`Stats actualizados para ${productoCodigo} en ${tiendaId}`);
        return true;
    } catch (error) {
        console.error(`Error en stats para ${productoCodigo}:`, error);
        return null;
    }
  });
