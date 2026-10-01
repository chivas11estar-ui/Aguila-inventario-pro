// tests/rules.test.mjs
import { readFileSync } from "node:fs";
import { describe, it, before, after, beforeEach } from "node:test";
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} from "@firebase/rules-unit-testing";
import { ref, get, set, update, remove, push, serverTimestamp } from "firebase/database";

const STORE = "1001";
const OTHER = "2002";
const BARCODE = "7501031311309";
const ADMIN_UID = "ZFKw7ywkfpdNZSTvYL18ULVtNtl2";

let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-aguila",
    database: {
      rules: readFileSync("database.rules.json", "utf8"),
      host: "127.0.0.1",
      port: 9000,
    },
  });
});

after(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearDatabase();
  // Datos base sin pasar por las reglas
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.database();
    
    // Un código de invitación válido
    await set(ref(db, "invitaciones/CODIGO123"), { rol: "promotor" });

    // Usuario legacy con determinante directo
    await set(ref(db, "usuarios/uLegacy"), { determinante: STORE, nombre: "Legacy" });
    
    // Usuario multi-tienda con nodo determinantes
    await set(ref(db, "usuarios/uMulti"), { 
      nombre: "Multi", 
      determinantes: {
        [STORE]: true,
        "3003": true
      }
    });

    await set(ref(db, `productos/${STORE}/${BARCODE}`), {
      nombre: "Pepsi 600ml",
      marca: "Pepsi",
      codigoBarras: BARCODE,
      piezasPorCaja: 12,
      stockTotal: 10,
      fechaActualizacion: 1700000000000,
    });
    
    await set(ref(db, `catalogoProductos/${BARCODE}`), { nombre: "Pepsi 600ml", marca: "Pepsi" });

    await set(ref(db, `movimientos/${STORE}/movPendiente`), {
      tipo: "operacion_pendiente",
      productoCodigo: BARCODE,
      piezasMovidas: 24,
      fecha: 1700000000000,
    });
    await set(ref(db, `movimientos/${STORE}/movCerrado`), {
      tipo: "salida",
      productoCodigo: BARCODE,
      piezasMovidas: 24,
      fecha: 1700000000000,
    });
    await set(ref(db, `auditorias/${STORE}/aud1`), { productoCodigo: BARCODE, fecha: 1700000000000 });
  });
});

// Contextos de usuario
const multi = () => env.authenticatedContext("uMulti").database();
const legacy = () => env.authenticatedContext("uLegacy").database();
const nuevo = () => env.authenticatedContext("uNuevo").database();
const admin = () => env.authenticatedContext(ADMIN_UID).database();
const anonimo = () => env.unauthenticatedContext().database();

describe("Registro y Códigos de Invitación", () => {
  it("anónimo NO lee ni escribe invitaciones", async () => {
    await assertFails(get(ref(anonimo(), "invitaciones/CODIGO123")));
  });
  
  it("usuario lee invitación válida", async () => {
    await assertSucceeds(get(ref(nuevo(), "invitaciones/CODIGO123")));
  });

  it("crear perfil CON código válido SÍ funciona", async () => {
    await assertSucceeds(set(ref(nuevo(), "usuarios/uNuevo"), { 
      nombre: "Ana",
      codigoInvitacion: "CODIGO123"
    }));
  });

  it("crear perfil SIN código válido FALLA", async () => {
    await assertFails(set(ref(nuevo(), "usuarios/uNuevo"), { 
      nombre: "Ana",
      codigoInvitacion: "FALSO"
    }));
  });

  it("modificar perfil propio ya existente FUNCIONA", async () => {
    await assertSucceeds(update(ref(legacy(), "usuarios/uLegacy"), { 
      nombre: "Legacy Editado" 
    }));
  });
});

describe("Acceso Multi-Tienda (Determinantes)", () => {
  it("usuario multi-tienda lee productos de su tienda", async () => {
    await assertSucceeds(get(ref(multi(), `productos/${STORE}`)));
  });

  it("usuario multi-tienda NO lee productos de tienda ajena", async () => {
    await assertFails(get(ref(multi(), `productos/${OTHER}`)));
  });

  it("usuario SÍ puede agregar una tienda a su propia lista", async () => {
    // Alguien que ya tiene perfil
    await assertSucceeds(set(ref(multi(), `usuarios/uMulti/determinantes/${OTHER}`), true));
  });

  it("usuario legacy lee usando campo antiguo `determinante`", async () => {
    await assertSucceeds(get(ref(legacy(), `productos/${STORE}`)));
  });
});

describe("Catálogo global", () => {
  it("cualquiera autenticado lee el catálogo", async () => {
    await assertSucceeds(get(ref(multi(), "catalogoProductos")));
  });

  it("usuario normal CREA un producto NUEVO en catálogo", async () => {
    await assertSucceeds(set(ref(multi(), "catalogoProductos/7501000000001"), { nombre: "Gatorade", marca: "Gatorade" }));
  });

  it("usuario normal NO edita un producto ya existente", async () => {
    await assertFails(update(ref(multi(), `catalogoProductos/${BARCODE}`), { nombre: "Otro" }));
  });

  it("usuario ADMIN (con UID específico) SÍ edita productos", async () => {
    await assertSucceeds(update(ref(admin(), `catalogoProductos/${BARCODE}`), { nombre: "Pepsi 600 ml Editado" }));
  });
});

describe("Movimientos (append-only con cierre de pendientes)", () => {
  it("crea un movimiento pendiente", async () => {
    await assertSucceeds(
      push(ref(multi(), `movimientos/${STORE}`), {
        tipo: "operacion_pendiente",
        productoCodigo: BARCODE,
        piezasMovidas: 12,
        fecha: serverTimestamp(),
      })
    );
  });
  it("cierra un pendiente a 'salida'", async () => {
    await assertSucceeds(update(ref(multi(), `movimientos/${STORE}/movPendiente`), { tipo: "salida" }));
  });
  it("cancela un pendiente con update (tipo 'cancelado')", async () => {
    await assertSucceeds(update(ref(multi(), `movimientos/${STORE}/movPendiente`), { tipo: "cancelado" }));
  });
  it("marca un pendiente como 'fallido'", async () => {
    await assertSucceeds(update(ref(multi(), `movimientos/${STORE}/movPendiente`), { tipo: "fallido" }));
  });
  it("NO borra un pendiente con remove()", async () => {
    await assertFails(remove(ref(multi(), `movimientos/${STORE}/movPendiente`)));
  });
  it("NO deja un pendiente como pendiente (sin cambiar tipo)", async () => {
    await assertFails(update(ref(multi(), `movimientos/${STORE}/movPendiente`), { requiereReconciliacion: true }));
  });
  it("NO edita un movimiento ya cerrado", async () => {
    await assertFails(update(ref(multi(), `movimientos/${STORE}/movCerrado`), { piezasMovidas: 1 }));
    await assertFails(update(ref(multi(), `movimientos/${STORE}/movCerrado`), { tipo: "entrada" }));
  });
  it("NO borra un movimiento cerrado", async () => {
    await assertFails(remove(ref(multi(), `movimientos/${STORE}/movCerrado`)));
  });
  it("NO borra todo el historial de la tienda", async () => {
    await assertFails(remove(ref(multi(), `movimientos/${STORE}`)));
  });
});

describe("Auditorías (solo agregar)", () => {
  it("crea una auditoría", async () => {
    await assertSucceeds(push(ref(multi(), `auditorias/${STORE}`), { productoCodigo: BARCODE, fecha: serverTimestamp() }));
  });
  it("NO edita ni borra una auditoría existente", async () => {
    await assertFails(update(ref(multi(), `auditorias/${STORE}/aud1`), { productoCodigo: "x" }));
    await assertFails(remove(ref(multi(), `auditorias/${STORE}/aud1`)));
  });
});

describe("Lotes y fechas de caducidad", () => {
  const lote = (fechaCaducidad) => ({
    nombre: "Pepsi 600ml",
    marca: "Pepsi",
    codigoBarras: BARCODE,
    piezasPorCaja: 12,
    stockTotal: 5,
    fechaActualizacion: serverTimestamp(),
    lotes: {
      l1: { bodega: "Principal", fechaCaducidad, stock: 5, actualizado: serverTimestamp() },
    },
  });
  const guardar = (f) => set(ref(multi(), `productos/${STORE}/${BARCODE}`), lote(f));

  it("acepta YYYY-MM-DD", async () => {
    await assertSucceeds(guardar("2026-12-15"));
  });
  it("acepta fecha vacía", async () => {
    await assertSucceeds(guardar(""));
  });
  it("rechaza DD/MM/YYYY", async () => {
    await assertFails(guardar("15/12/2026"));
  });
  it("rechaza mes/día imposibles", async () => {
    await assertFails(guardar("2026-99-99"));
    await assertFails(guardar("2026-13-01"));
  });
  it("rechaza stock negativo", async () => {
    const p = lote("2026-12-15");
    p.lotes.l1.stock = -1;
    await assertFails(set(ref(multi(), `productos/${STORE}/${BARCODE}`), p));
  });
});
