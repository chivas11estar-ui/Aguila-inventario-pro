/**
 * PRUEBA DE VALIDACIÓN - FASE 4C saveQuickAudit Refactor (STRICT MODE)
 * Ejecuta concurrencia REAL con Promise.all() y valida el contrato estricto.
 */

const RECEPTION = "📥 Recepción";

// Mocks de soporte
const btoa = (str) => Buffer.from(str).toString('base64');
function generarLoteId(bodega, fechaCaducidad) {
  const b = (bodega || 'General').trim();
  const f = (fechaCaducidad || 'sin-fecha').trim();
  const raw = b + '_' + f;
  return btoa(raw).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_').substring(0, 30);
}

// Mock de base de datos transaccional con control de versiones (OCC)
class TransactionalMockDB {
    constructor(initialData) {
        this.data = JSON.parse(JSON.stringify(initialData));
        this.version = 0;
    }

    async transaction(path, updateFn) {
        const maxAttempts = 15;
        let attempts = 0;

        while (attempts < maxAttempts) {
            attempts++;
            const currentVersion = this.version;
            const currentData = JSON.parse(JSON.stringify(this.data));

            // Simular delay aleatorio para concurrencia real
            await new Promise(r => setTimeout(r, Math.floor(Math.random() * 20) + 5));

            const newData = updateFn(currentData);
            if (newData === undefined) return { committed: false, snapshot: currentData };

            if (this.version === currentVersion) {
                this.data = JSON.parse(JSON.stringify(newData));
                this.version++;
                return { committed: true, snapshot: this.data };
            }
        }
        return { committed: false, snapshot: this.data };
    }
}

/**
 * Asignación desde recepción en STRICT MODE
 */
async function strictAsignarStock(db, codigo, bodegaDestino, loteDestId, cantidad) {
    let moved = 0;
    const res = await db.transaction(`productos/${codigo}`, (currentData) => {
        const prod = currentData[codigo];
        if (!prod || !prod.lotes) return undefined;

        const lotes = prod.lotes;
        const loteDest = lotes[loteDestId];
        if (!loteDest) return undefined;

        const loteOrigId = generarLoteId(RECEPTION, loteDest.fechaCaducidad);
        const loteOrig = lotes[loteOrigId];
        if (!loteOrig) return undefined;

        const stockDisponible = parseFloat(loteOrig.stock) || 0;
        const solicitado = parseFloat(cantidad) || 0;

        // STRICT MODE: Si no alcanza la totalidad, rechazar completamente (0 movimiento)
        if (stockDisponible + 0.001 < solicitado) {
            return undefined;
        }

        moved = solicitado;
        loteOrig.stock = parseFloat((stockDisponible - solicitado).toFixed(2));
        if (loteOrig.stock <= 0.001) delete lotes[loteOrigId];

        loteDest.stock = parseFloat(((loteDest.stock || 0) + solicitado).toFixed(2));
        return currentData;
    });

    if (!res.committed) {
        return { committed: false, moved: 0, code: 'STOCK_RECEPCION_INSUFICIENTE_O_CONFLICTO' };
    }
    return { committed: true, moved, code: null };
}

/**
 * Modificar stock directo
 */
async function strictModificarStock(db, codigo, loteId, qty) {
    return db.transaction(`productos/${codigo}`, (currentData) => {
        const prod = currentData[codigo];
        if (!prod || !prod.lotes || !prod.lotes[loteId]) return undefined;
        prod.lotes[loteId].stock = qty;
        return currentData;
    });
}

/**
 * Simulación de saveQuickAudit según audit.js
 */
async function simulateSaveQuickAudit(db, items, warehouse) {
    let success = 0;
    let fail = 0;
    const errors = [];

    for (const item of items) {
        try {
            const product = db.data[item.codigoBarras];
            if (!product) throw new Error('PRODUCT_NOT_FOUND');

            const stockActualBodega = item.loteId ? (product.lotes[item.loteId]?.stock || 0) : 0;
            const loteRecepcionId = generarLoteId(RECEPTION, item.fechaCaducidad);
            const stockRecepcion = product.lotes[loteRecepcionId]?.stock || 0;
            const diferencia = item.quantity - stockActualBodega;

            if (diferencia > 0 && stockRecepcion > 0) {
                const aMover = Math.min(diferencia, stockRecepcion);
                const res = await strictAsignarStock(db, item.codigoBarras, warehouse, item.loteId, aMover);

                // STRICT MODE: Sin bypass a modificarStock si falla recepción
                if (!res || res.committed !== true || res.moved !== aMover) {
                    throw new Error('No se pudo completar el movimiento desde Recepción. El inventario cambió mientras realizabas la auditoría. Vuelve a intentar.');
                }

                const finalExpected = stockActualBodega + res.moved;
                if (Math.abs(item.quantity - finalExpected) > 0.001) {
                    const modRes = await strictModificarStock(db, item.codigoBarras, item.loteId, item.quantity);
                    if (!modRes || !modRes.committed) throw new Error('MODIFICAR_STOCK_FAILED');
                }
            } else {
                const modRes = await strictModificarStock(db, item.codigoBarras, item.loteId, item.quantity);
                if (!modRes || !modRes.committed) throw new Error('MODIFICAR_STOCK_FAILED');
            }
            success++;
        } catch (e) {
            fail++;
            errors.push(e.message);
        }
    }
    return { success, fail, errors };
}

// --- SUITE DE VALIDACIÓN ---
async function runQuickAuditTests() {
    console.log('🧪 Iniciando Pruebas de saveQuickAudit Refactor (STRICT MODE)...');

    const FECHA = '2027-01-10';
    const LOTE_B1_ID = generarLoteId('Bodega 1', FECHA);
    const LOTE_B2_ID = generarLoteId('Bodega 2', FECHA);
    const LOTE_REC_ID = generarLoteId(RECEPTION, FECHA);

    // PRUEBA (a): Batch con éxito y fallo individual
    console.log('\nPrueba (a): Batch con éxito y fallo individual');
    const dbA = new TransactionalMockDB({
        "12345678": {
            nombre: "Pepsi",
            codigoBarras: "12345678",
            lotes: {
                [LOTE_B1_ID]: { bodega: "Bodega 1", fechaCaducidad: FECHA, stock: 0 },
                [LOTE_REC_ID]: { bodega: RECEPTION, fechaCaducidad: FECHA, stock: 100 }
            }
        },
        "87654321": {
            nombre: "Sabritas",
            codigoBarras: "87654321",
            lotes: {
                [LOTE_B1_ID]: { bodega: "Bodega 1", fechaCaducidad: FECHA, stock: 10 }
            }
        }
    });

    const itemsA = [
        { codigoBarras: "12345678", loteId: LOTE_B1_ID, quantity: 50, fechaCaducidad: FECHA }, // Pasa: 50 de rec
        { codigoBarras: "87654321", loteId: "NON_EXISTENT", quantity: 20, fechaCaducidad: FECHA } // Falla: lote inexistente
    ];

    const resA = await simulateSaveQuickAudit(dbA, itemsA, "Bodega 1");
    if (resA.success === 1 && resA.fail === 1 && dbA.data["12345678"].lotes[LOTE_B1_ID].stock === 50) {
        console.log('✅ PASS: Uno exitoso, uno fallido. Pepsi actualizada a 50.');
    } else {
        console.error('❌ FAIL Prueba (a):', resA);
        process.exit(1);
    }

    // PRUEBA (b): Concurrencia REAL con Promise.all() sobre la misma Recepción
    console.log('\nPrueba (b): Concurrencia REAL con Promise.all() (100 en recepción vs 60+60)');
    const dbB = new TransactionalMockDB({
        "12345678": {
            nombre: "Pepsi",
            codigoBarras: "12345678",
            lotes: {
                [LOTE_B1_ID]: { bodega: "Bodega 1", fechaCaducidad: FECHA, stock: 0 },
                [LOTE_B2_ID]: { bodega: "Bodega 2", fechaCaducidad: FECHA, stock: 0 },
                [LOTE_REC_ID]: { bodega: RECEPTION, fechaCaducidad: FECHA, stock: 100 }
            }
        }
    });

    const itemsB1 = [{ codigoBarras: "12345678", loteId: LOTE_B1_ID, quantity: 60, fechaCaducidad: FECHA }];
    const itemsB2 = [{ codigoBarras: "12345678", loteId: LOTE_B2_ID, quantity: 60, fechaCaducidad: FECHA }];

    // Ejecución verdaderamente paralela con Promise.all()
    const [resB1, resB2] = await Promise.all([
        simulateSaveQuickAudit(dbB, itemsB1, "Bodega 1"),
        simulateSaveQuickAudit(dbB, itemsB2, "Bodega 2")
    ]);

    const finalPepsi = dbB.data["12345678"];
    const b1Stock = finalPepsi.lotes[LOTE_B1_ID]?.stock || 0;
    const b2Stock = finalPepsi.lotes[LOTE_B2_ID]?.stock || 0;
    const recStock = finalPepsi.lotes[LOTE_REC_ID]?.stock || 0;
    const totalStock = b1Stock + b2Stock + recStock;

    console.log(`Resultados concurrentes: Audit 1 (success=${resB1.success}, fail=${resB1.fail}), Audit 2 (success=${resB2.success}, fail=${resB2.fail})`);
    console.log(`Stocks finales: B1=${b1Stock}, B2=${b2Stock}, Recepción=${recStock}, Total=${totalStock}`);

    // En STRICT MODE: exactamente una auditoría tuvo éxito (movió 60), la otra falló (0 éxito, 1 fallo)
    // El stock total DEBE mantenerse en 100 (60 asignadas + 40 en recepción)
    const onePassedOneFailed = (resB1.success === 1 && resB2.success === 0 && resB2.fail === 1) ||
                               (resB2.success === 1 && resB1.success === 0 && resB1.fail === 1);

    if (onePassedOneFailed && totalStock === 100 && recStock === 40 && (b1Stock + b2Stock) === 60) {
        console.log('✅ PASS Prueba (b): Concurrencia estricta verificada con Promise.all().');
        console.log('   Exactamente una consumió 60 de recepción y la otra falló limpiamente sin duplicación ni consumo parcial.');
    } else {
        console.error('❌ FAIL Prueba (b): Comportamiento no estricto detectado en concurrencia', { resB1, resB2, finalPepsi });
        process.exit(1);
    }

    console.log('\n🏁 TODAS LAS PRUEBAS DE QUICK AUDIT REFACTOR COMPLETADAS');
}

runQuickAuditTests();
