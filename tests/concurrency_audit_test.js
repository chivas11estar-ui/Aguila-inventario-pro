/**
 * PRUEBA DE CONCURRENCIA REAL - FASE 4C (STRICT MODE)
 * Valida los 5 casos críticos requeridos por el contrato de STRICT MODE.
 */

const RECEPTION = "📥 Recepción";
const btoa = (str) => Buffer.from(str).toString('base64');
function generarLoteId(bodega, fechaCaducidad) {
  const b = (bodega || 'General').trim();
  const f = (fechaCaducidad || 'sin-fecha').trim();
  const raw = b + '_' + f;
  return btoa(raw).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_').substring(0, 30);
}

// --- MOCK DATABASE ENGINE ---
class MockDB {
    constructor(initialData) {
        this.data = JSON.parse(JSON.stringify(initialData));
        this.version = 0;
        this.stats = { transactions: 0, retries: 0, failures: 0 };
    }

    async transaction(path, updateFn) {
        const maxAttempts = 15;
        let attempts = 0;

        while (attempts < maxAttempts) {
            attempts++;
            this.stats.transactions++;

            const currentVersion = this.version;
            const currentData = JSON.parse(JSON.stringify(this.data));

            // Simular delay aleatorio de red/procesamiento para forzar carreras
            await new Promise(r => setTimeout(r, Math.floor(Math.random() * 25) + 5));

            const newData = updateFn(currentData);

            if (newData === undefined) return { committed: false, snapshot: currentData };

            if (this.version === currentVersion) {
                this.data = JSON.parse(JSON.stringify(newData));
                this.version++;
                return { committed: true, snapshot: this.data };
            } else {
                this.stats.retries++;
            }
        }
        this.stats.failures++;
        return { committed: false, snapshot: this.data, error: 'MAX_RETRIES_EXCEEDED' };
    }
}

// --- LOGICA STRICT MODE ---
async function asignarStockDesdeRecepcion(db, codigo, bodegaDest, loteDestId, cantidad) {
    let moved = 0;
    const res = await db.transaction(`productos/${codigo}`, (currentProduct) => {
        const prod = currentProduct[codigo];
        if (!prod || !prod.lotes) return undefined;

        const lotes = prod.lotes;
        const loteDest = lotes[loteDestId];
        if (!loteDest) return undefined;

        const loteOrigId = generarLoteId(RECEPTION, loteDest.fechaCaducidad);
        const loteOrig = lotes[loteOrigId];

        if (!loteOrig) {
            moved = 0;
            return undefined;
        }

        const stockDisponible = parseFloat(loteOrig.stock) || 0;
        const solicitado = parseFloat(cantidad) || 0;

        if (solicitado <= 0.001) {
            moved = 0;
            return undefined;
        }

        // STRICT MODE: Si no hay suficiente stock para cubrir la totalidad, rechazar completamente
        if (stockDisponible + 0.001 < solicitado) {
            moved = 0;
            return undefined;
        }

        moved = solicitado;

        // 1. Restar exactamente lo solicitado
        loteOrig.stock = parseFloat((stockDisponible - solicitado).toFixed(2));
        if (loteOrig.stock <= 0.001) delete lotes[loteOrigId];

        // 2. Sumar exactamente lo solicitado
        loteDest.stock = parseFloat((loteDest.stock + solicitado).toFixed(2));

        return currentProduct;
    });

    if (!res.committed) {
        return {
            committed: false,
            moved: 0,
            code: 'STOCK_RECEPCION_INSUFICIENTE_O_CONFLICTO'
        };
    }

    return {
        committed: true,
        moved,
        code: null,
        snapshot: res.snapshot
    };
}

async function modificarStock(db, codigo, qty, operacion, loteId) {
    return db.transaction(`productos/${codigo}`, (currentProduct) => {
        const prod = currentProduct[codigo];
        if (!prod || !prod.lotes || !prod.lotes[loteId]) return undefined;

        if (operacion === 'establecer') {
            prod.lotes[loteId].stock = qty;
        } else if (operacion === 'sumar') {
            prod.lotes[loteId].stock = parseFloat((prod.lotes[loteId].stock + qty).toFixed(2));
        }

        return currentProduct;
    });
}

const ERROR_MSG = 'No se pudo completar el movimiento desde Recepción. El inventario cambió mientras realizabas la auditoría. Vuelve a intentar.';

// Simulación de registrarConteo (Auditoría Normal)
async function simulateRegistrarConteo(db, item, warehouse) {
    const safeCode = item.codigoBarras;
    const snapshot = JSON.parse(JSON.stringify(db.data[safeCode]));
    const lotes = snapshot.lotes || {};
    const stockActualBodega = item.loteId ? (lotes[item.loteId]?.stock || 0) : 0;
    const loteRecId = generarLoteId(RECEPTION, item.fechaCaducidad);
    const stockRecepcion = lotes[loteRecId]?.stock || 0;

    const diferencia = item.cajasContadas - stockActualBodega;

    if (diferencia > 0 && stockRecepcion > 0) {
        const cantidadAMover = Math.min(diferencia, stockRecepcion);
        const res = await asignarStockDesdeRecepcion(db, safeCode, warehouse, item.loteId, cantidadAMover);

        if (!res || res.committed !== true || res.moved !== cantidadAMover) {
            return { status: 'FAIL', code: res?.code || 'STOCK_RECEPCION_INSUFICIENTE_O_CONFLICTO', message: ERROR_MSG };
        }

        const diferenciaRestante = item.cajasContadas - (stockActualBodega + res.moved);
        if (Math.abs(diferenciaRestante) > 0.001) {
            await modificarStock(db, safeCode, item.cajasContadas, 'establecer', item.loteId);
        }
        return { status: 'PASS', moved: res.moved };
    } else {
        await modificarStock(db, safeCode, item.cajasContadas, 'establecer', item.loteId);
        return { status: 'PASS', moved: 0 };
    }
}

// Simulación de saveQuickAuditItem (Auditoría Rápida)
async function saveQuickAuditItem(db, item, warehouse) {
    const safeCode = item.codigoBarras;
    const snapshot = JSON.parse(JSON.stringify(db.data[safeCode]));
    const lotes = snapshot.lotes || {};
    const stockActualBodega = item.loteId ? (lotes[item.loteId]?.stock || 0) : 0;
    const loteRecId = generarLoteId(RECEPTION, item.fechaCaducidad);
    const stockRecepcion = lotes[loteRecId]?.stock || 0;

    const diferencia = item.quantity - stockActualBodega;

    if (diferencia > 0 && stockRecepcion > 0) {
        const cantidadAMover = Math.min(diferencia, stockRecepcion);
        const res = await asignarStockDesdeRecepcion(db, safeCode, warehouse, item.loteId, cantidadAMover);

        if (!res || res.committed !== true || res.moved !== cantidadAMover) {
            return { status: 'FAIL', code: res?.code || 'STOCK_RECEPCION_INSUFICIENTE_O_CONFLICTO', message: ERROR_MSG };
        }

        const finalExpected = stockActualBodega + res.moved;
        if (Math.abs(item.quantity - finalExpected) > 0.001) {
            await modificarStock(db, safeCode, item.quantity, 'establecer', item.loteId);
        }
        return { status: 'PASS', moved: res.moved };
    } else {
        await modificarStock(db, safeCode, item.quantity, 'establecer', item.loteId);
        return { status: 'PASS', moved: 0 };
    }
}

// --- SUITE DE PRUEBAS ---
async function runTests() {
    console.log('🧪 Iniciando Batería de Pruebas STRICT MODE (5 Casos Obligatorios)...\n');

    const FECHA = '2027-01-10';
    const LOTE_B1_ID = generarLoteId('Bodega 1', FECHA);
    const LOTE_B2_ID = generarLoteId('Bodega 2', FECHA);
    const LOTE_REC_ID = generarLoteId(RECEPTION, FECHA);

    // ========================================================
    // CASO 1 — CONCURRENCIA MAYOR QUE STOCK (100 vs 60+60)
    // ========================================================
    console.log('--- CASO 1: CONCURRENCIA MAYOR QUE STOCK ---');
    const db1 = new MockDB({
        "PEPSI": {
            lotes: {
                [LOTE_B1_ID]: { bodega: "Bodega 1", fechaCaducidad: FECHA, stock: 0 },
                [LOTE_B2_ID]: { bodega: "Bodega 2", fechaCaducidad: FECHA, stock: 0 },
                [LOTE_REC_ID]: { bodega: RECEPTION, fechaCaducidad: FECHA, stock: 100 }
            }
        }
    });

    const [resA, resB] = await Promise.all([
        saveQuickAuditItem(db1, { codigoBarras: "PEPSI", loteId: LOTE_B1_ID, quantity: 60, fechaCaducidad: FECHA }, "Bodega 1"),
        saveQuickAuditItem(db1, { codigoBarras: "PEPSI", loteId: LOTE_B2_ID, quantity: 60, fechaCaducidad: FECHA }, "Bodega 2")
    ]);

    const passes = [resA, resB].filter(r => r.status === 'PASS');
    const fails = [resA, resB].filter(r => r.status === 'FAIL');
    const recStock1 = db1.data["PEPSI"].lotes[LOTE_REC_ID]?.stock || 0;
    const b1Stock = db1.data["PEPSI"].lotes[LOTE_B1_ID]?.stock || 0;
    const b2Stock = db1.data["PEPSI"].lotes[LOTE_B2_ID]?.stock || 0;

    console.log(`Resultados: A=${resA.status} (moved=${resA.moved||0}), B=${resB.status} (moved=${resB.moved||0})`);
    console.log(`Stocks finales: B1=${b1Stock}, B2=${b2Stock}, Recepción=${recStock1}`);

    if (passes.length === 1 && passes[0].moved === 60 &&
        fails.length === 1 && fails[0].code === 'STOCK_RECEPCION_INSUFICIENTE_O_CONFLICTO' &&
        recStock1 === 40 && (b1Stock + b2Stock) === 60) {
        console.log('✅ PASS CASO 1: Exactamente uno pasó con 60, el otro falló limpiamente con STOCK_RECEPCION_INSUFICIENTE_O_CONFLICTO. Recepción quedó en 40 (sin consumo parcial).\n');
    } else {
        console.error('❌ FAIL CASO 1: Inconsistencia en concurrencia estricta\n');
        process.exit(1);
    }

    // ========================================================
    // CASO 2 — SUMA EXACTA (100 vs 40+60)
    // ========================================================
    console.log('--- CASO 2: SUMA EXACTA ---');
    const db2 = new MockDB({
        "PEPSI": {
            lotes: {
                [LOTE_B1_ID]: { bodega: "Bodega 1", fechaCaducidad: FECHA, stock: 0 },
                [LOTE_B2_ID]: { bodega: "Bodega 2", fechaCaducidad: FECHA, stock: 0 },
                [LOTE_REC_ID]: { bodega: RECEPTION, fechaCaducidad: FECHA, stock: 100 }
            }
        }
    });

    const [resC, resD] = await Promise.all([
        saveQuickAuditItem(db2, { codigoBarras: "PEPSI", loteId: LOTE_B1_ID, quantity: 40, fechaCaducidad: FECHA }, "Bodega 1"),
        saveQuickAuditItem(db2, { codigoBarras: "PEPSI", loteId: LOTE_B2_ID, quantity: 60, fechaCaducidad: FECHA }, "Bodega 2")
    ]);

    const recStock2 = db2.data["PEPSI"].lotes[LOTE_REC_ID]?.stock || 0;
    const b1Stock2 = db2.data["PEPSI"].lotes[LOTE_B1_ID]?.stock || 0;
    const b2Stock2 = db2.data["PEPSI"].lotes[LOTE_B2_ID]?.stock || 0;
    const totalMoved2 = (resC.moved || 0) + (resD.moved || 0);

    console.log(`Resultados: C=${resC.status} (moved=${resC.moved}), D=${resD.status} (moved=${resD.moved})`);
    console.log(`Stocks finales: B1=${b1Stock2}, B2=${b2Stock2}, Recepción=${recStock2}`);

    if (resC.status === 'PASS' && resD.status === 'PASS' && totalMoved2 === 100 && recStock2 === 0 && (b1Stock2 + b2Stock2) === 100) {
        console.log('✅ PASS CASO 2: Ambos pasaron con éxito. Recepción final = 0, moved total = 100.\n');
    } else {
        console.error('❌ FAIL CASO 2: Suma exacta falló\n');
        process.exit(1);
    }

    // ========================================================
    // CASO 3 — MISMA BODEGA / MISMO LOTE (Conteos casi simultáneos)
    // ========================================================
    console.log('--- CASO 3: MISMA BODEGA / MISMO LOTE ---');
    const db3 = new MockDB({
        "PEPSI": {
            lotes: {
                [LOTE_B1_ID]: { bodega: "Bodega 1", fechaCaducidad: FECHA, stock: 10 }
            }
        }
    });

    // Dos promotores cuentan 15 y 25 casi al mismo tiempo en el mismo lote
    await Promise.all([
        modificarStock(db3, "PEPSI", 15, 'establecer', LOTE_B1_ID),
        modificarStock(db3, "PEPSI", 25, 'establecer', LOTE_B1_ID)
    ]);

    const finalLoteB1 = db3.data["PEPSI"].lotes[LOTE_B1_ID].stock;
    console.log(`Stock final en B1 tras conteos concurrentes: ${finalLoteB1}`);
    if (finalLoteB1 === 15 || finalLoteB1 === 25) {
        console.log('✅ PASS CASO 3: La transacción protegió la integridad estructural (sin corrupción de datos ni NaN).');
        console.log(`   Documentación: La escritura final reflejó ${finalLoteB1} (Last-Write-Wins).`);
        console.log('   La divergencia de conteo es un evento humano/de proceso, pero el motor transaccional no corrompió el stock.\n');
    } else {
        console.error('❌ FAIL CASO 3: Corrupción en escritura concurrente\n');
        process.exit(1);
    }

    // ========================================================
    // CASO 4 — ERROR DE RED / TRANSACCIÓN FALLIDA
    // ========================================================
    console.log('--- CASO 4: ERROR DE RED / TRANSACCIÓN ---');
    const db4 = new MockDB({
        "PEPSI": {
            lotes: {
                [LOTE_B1_ID]: { bodega: "Bodega 1", fechaCaducidad: FECHA, stock: 5 },
                [LOTE_REC_ID]: { bodega: RECEPTION, fechaCaducidad: FECHA, stock: 50 }
            }
        }
    });

    // Forzar falla de transacción simulando desconexión
    db4.transaction = async () => ({ committed: false });

    const auditFallidaNormal = await simulateRegistrarConteo(db4, { codigoBarras: "PEPSI", loteId: LOTE_B1_ID, cajasContadas: 20, fechaCaducidad: FECHA }, "Bodega 1");
    const auditFallidaRapida = await saveQuickAuditItem(db4, { codigoBarras: "PEPSI", loteId: LOTE_B1_ID, quantity: 20, fechaCaducidad: FECHA }, "Bodega 1");

    const b1Stock4 = db4.data["PEPSI"].lotes[LOTE_B1_ID].stock;
    const recStock4 = db4.data["PEPSI"].lotes[LOTE_REC_ID].stock;

    console.log(`Normal: status=${auditFallidaNormal.status}, code=${auditFallidaNormal.code}`);
    console.log(`Rápida: status=${auditFallidaRapida.status}, code=${auditFallidaRapida.code}`);
    console.log(`Stocks conservados: B1=${b1Stock4}, Recepción=${recStock4}`);

    if (auditFallidaNormal.status === 'FAIL' && auditFallidaRapida.status === 'FAIL' &&
        b1Stock4 === 5 && recStock4 === 50) {
        console.log('✅ PASS CASO 4: Ante error de red/transacción no confirmada:');
        console.log('   - No se ejecutó establecer.');
        console.log('   - No se duplicó ni perdió stock.');
        console.log('   - Los ítems quedaron claramente marcados como FAIL.\n');
    } else {
        console.error('❌ FAIL CASO 4: Se modificó stock ante error de transacción\n');
        process.exit(1);
    }

    // ========================================================
    // CASO 5 — CONSISTENCIA DE UX (Mensajes y criterios de fallo)
    // ========================================================
    console.log('--- CASO 5: CONSISTENCIA DE UX ---');
    const db5 = new MockDB({
        "PEPSI": {
            lotes: {
                [LOTE_B1_ID]: { bodega: "Bodega 1", fechaCaducidad: FECHA, stock: 0 },
                [LOTE_REC_ID]: { bodega: RECEPTION, fechaCaducidad: FECHA, stock: 10 }
            }
        }
    });

    // Forzar committed = false para validar la respuesta uniforme de UX ante rechazo
    db5.transaction = async () => ({ committed: false });

    const resUxNormal = await simulateRegistrarConteo(db5, { codigoBarras: "PEPSI", loteId: LOTE_B1_ID, cajasContadas: 50, fechaCaducidad: FECHA }, "Bodega 1");
    const resUxRapida = await saveQuickAuditItem(db5, { codigoBarras: "PEPSI", loteId: LOTE_B1_ID, quantity: 50, fechaCaducidad: FECHA }, "Bodega 1");

    console.log(`Mensaje Normal: "${resUxNormal.message}"`);
    console.log(`Mensaje Rápida: "${resUxRapida.message}"`);

    if (resUxNormal.status === 'FAIL' && resUxRapida.status === 'FAIL' &&
        resUxNormal.message === resUxRapida.message &&
        resUxNormal.message === ERROR_MSG) {
        console.log('✅ PASS CASO 5: Mismo criterio de fallo y mensaje consistente en ambos flujos.');
        console.log('   Ningún flujo reportó éxito falso ni aplicó compensaciones automáticas.\n');
    } else {
        console.error('❌ FAIL CASO 5: Inconsistencia en mensajes de UX\n');
        process.exit(1);
    }

    console.log('🏁 TODOS LOS 5 CASOS OBLIGATORIOS COMPLETADOS CON ÉXITO 🏁');
}

runTests();
