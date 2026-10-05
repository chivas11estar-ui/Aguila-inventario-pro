/**
 * ============================================================
 * Águila Inventario Pro — Cloud Functions
 * Módulo: index.js
 * Propósito: Actualiza contadores agregados (totalVentas,
 *            totalEntradas, ultimaSalida) cuando un movimiento
 *            pasa de "operacion_pendiente" a "confirmed".
 * Copyright © 2026 José A. G. Betancourt
 * ============================================================
 *
 * [FIX v2.0] Homologación de vocabulario con el cliente:
 *   - El cliente (refill-safe.js) escribe `estadoOperacion: 'confirmed'`
 *     (en inglés, campo separado de `tipo`).
 *   - La versión anterior buscaba `estado === 'confirmada'` (campo
 *     inexistente + valor en español) → la función NUNCA ejecutaba.
 *
 * [FIX v2.0] Idempotencia:
 *   - Uso de un nodo lock `movimientosProcesados/{tiendaId}/{movId}`
 *     para evitar doble conteo si onWrite se dispara 2 veces.
 *
 * [FIX v2.0] Separación entrada/salida:
 *   - totalVentas solo se incrementa en `salida`.
 *   - totalEntradas se incrementa en `entrada`, `recepcion` y
 *     `entrada_directa_anaquel`.
 */

const functions = require('firebase-functions');
const admin = require('firebase-admin');
admin.initializeApp();

const db = admin.database();

// Tipos de movimiento que afectan contadores del producto
const TIPOS_SALIDA = new Set(['salida']);
const TIPOS_ENTRADA = new Set(['entrada', 'recepcion', 'entrada_directa_anaquel']);
const TIPOS_VALIDOS = new Set([...TIPOS_SALIDA, ...TIPOS_ENTRADA]);

exports.procesarMovimiento = functions.database
  .ref('/movimientos/{tiendaId}/{movimientoId}')
  .onWrite(async (change, context) => {
    const { tiendaId, movimientoId } = context.params;

    // 1) Si el movimiento fue eliminado, no hay nada que procesar
    if (!change.after.exists()) return null;

    const dataBefore = change.before.val();
    const dataAfter = change.after.val();

    // 2) Detección de transición: pendiente (o nuevo) → confirmado
    const estabaPendiente =
      !dataBefore ||
      dataBefore.estadoOperacion === 'pending' ||
      dataBefore.tipo === 'operacion_pendiente';

    const estaConfirmado = dataAfter.estadoOperacion === 'confirmed';

    if (!(estabaPendiente && estaConfirmado)) {
      return null;
    }

    // 3) Validar tipo de movimiento
    if (!TIPOS_VALIDOS.has(dataAfter.tipo)) {
      return null;
    }

    // 4) Validar código de producto
    const productoCodigo = dataAfter.productoCodigo
      ? String(dataAfter.productoCodigo).trim()
      : null;

    if (!productoCodigo) {
      console.warn(`⚠️ [procesarMovimiento] ${movimientoId} sin productoCodigo. Omitido.`);
      return null;
    }

    // 5) LOCK DE IDEMPOTENCIA
    //    Evita doble conteo si onWrite se dispara dos veces.
    const lockRef = db.ref(`movimientosProcesados/${tiendaId}/${movimientoId}`);

    let lockResult;
    try {
      lockResult = await lockRef.transaction((current) => {
        if (current === true) return undefined; // ya procesado → abortar
        return true;
      });
    } catch (lockError) {
      console.error(`❌ [procesarMovimiento] Error creando lock ${movimientoId}:`, lockError);
      return null;
    }

    if (!lockResult.committed) {
      console.log(`ℹ️ [procesarMovimiento] ${movimientoId} ya estaba procesado. Omitido.`);
      return null;
    }

    // 6) Actualizar contadores del producto
    const piezas = parseInt(dataAfter.piezasMovidas, 10) || 0;
    const esSalida = TIPOS_SALIDA.has(dataAfter.tipo);
    const esEntrada = TIPOS_ENTRADA.has(dataAfter.tipo);
    const productRef = db.ref(`/productos/${tiendaId}/${productoCodigo}`);

    try {
      await productRef.transaction((producto) => {
        // No crear producto si no existe (evita crear huérfanos)
        if (!producto) return producto;

        // Marcar última actividad
        producto.ultimaSalida = dataAfter.fecha || admin.database.ServerValue.TIMESTAMP;

        // Actualizar contadores según tipo
        if (esSalida) {
          producto.totalVentas = (producto.totalVentas || 0) + piezas;
        } else if (esEntrada) {
          producto.totalEntradas = (producto.totalEntradas || 0) + piezas;
        }

        return producto;
      });

      console.log(
        `✅ [procesarMovimiento] ${movimientoId} → ${productoCodigo} ` +
        `(${dataAfter.tipo}, ${piezas} pzs) en tienda ${tiendaId}`
      );

      return true;
    } catch (error) {
      console.error(
        `❌ [procesarMovimiento] Error actualizando ${productoCodigo}:`,
        error
      );

      // Revertir el lock para permitir reintento en la próxima escritura
      await lockRef.remove().catch((e) => {
        console.error(`❌ [procesarMovimiento] No se pudo revertir lock ${movimientoId}:`, e);
      });

      return null;
    }
  });

/**
 * ============================================================
 * NOTA DE MANTENIMIENTO
 * ============================================================
 * Esta función es OPCIONAL para el funcionamiento actual de la app.
 *
 * El módulo `analytics.js` calcula todas las estadísticas del cliente
 * leyendo directamente desde `movimientos/{det}` — no depende de los
 * contadores agregados que escribe esta función.
 *
 * Se mantiene activa por si en el futuro se implementa:
 *   - Analytics server-side (sin descargar 2000 movimientos al celular)
 *   - Reportes agregados rápidos (dashboard de supervisor)
 *   - Auditoría forense de movimientos por producto
 *
 * Si se desactiva, no rompe nada del flujo actual.
 */
