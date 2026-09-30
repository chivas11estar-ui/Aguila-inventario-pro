// tests/rules.test.mjs
// Pruebas de database.rules.json con el emulador de Realtime Database.
//
// Instalación (una vez, en la raíz del repo):
//   npm i -D @firebase/rules-unit-testing firebase
//
// Ejecución (desde la raíz del repo; arranca y apaga el emulador solo):
//   firebase emulators:exec --only database --project demo-aguila "node --test tests/rules.test.mjs"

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
  // Datos base sin pasar por las reglas.
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.database();
    await set(ref(db, "usuarios/uLegacy"), { determinante: STORE, nombre: "Legacy" });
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

const promotor = () => env.authenticatedContext("uA", { store: STORE }).database();
const otraTienda = () => env.authenticatedContext("uB", { store: OTHER }).database();
const admin = () => env.authenticatedContext("uAdmin", { admin: true }).database();
const legacy = () => env.authenticatedContext("uLegacy", {}).database();
const nuevo = () => env.authenticatedContext("uNuevo", {}).database();
const anonimo = () => env.unauthenticatedContext().database();

describe("Acceso por tienda", () => {
  it("promotor lee productos de su tienda", async () => {
    await assertSucceeds(get(ref(promotor(), `productos/${STORE}`)));
  });
  it("promotor NO lee productos de otra tienda", async () => {
    await assertFails(get(ref(otraTienda(), `productos/${STORE}`)));
  });
  it("anónimo NO lee nada", async () => {
    await assertFails(get(ref(anonimo(), `productos/${STORE}`)));
    await assertFails(get(ref(anonimo(), "catalogoProductos")));
  });
  it("usuario antiguo (sin claim, con perfil) conserva acceso por la regla de respaldo", async () => {
    await assertSucceeds(get(ref(legacy(), `productos/${STORE}`)));
  });
  it("usuario nuevo sin determinante NO tiene acceso", async () => {
    await assertFails(get(ref(nuevo(), `productos/${STORE}`)));
  });
});

describe("Perfil de usuario", () => {
  it("usuario nuevo puede crear su perfil sin determinante", async () => {
    await assertSucceeds(set(ref(nuevo(), "usuarios/uNuevo"), { nombre: "Ana" }));
  });
  it("usuario nuevo NO puede autoasignarse un determinante", async () => {
    await assertFails(set(ref(nuevo(), "usuarios/uNuevo"), { nombre: "Ana", determinante: STORE }));
  });
  it("usuario antiguo NO puede cambiar su determinante", async () => {
    await assertFails(update(ref(legacy(), "usuarios/uLegacy"), { determinante: OTHER }));
  });
  it("usuario antiguo NO puede quitarse el determinante", async () => {
    await assertFails(set(ref(legacy(), "usuarios/uLegacy"), { nombre: "Legacy" }));
  });
  it("usuario antiguo SÍ puede editar otros campos", async () => {
    await assertSucceeds(update(ref(legacy(), "usuarios/uLegacy"), { nombre: "Nuevo nombre" }));
  });
  it("nadie lee el perfil de otro usuario", async () => {
    await assertFails(get(ref(promotor(), "usuarios/uLegacy")));
  });
});

describe("Movimientos (append-only con cierre de pendientes)", () => {
  it("crea un movimiento pendiente", async () => {
    await assertSucceeds(
      push(ref(promotor(), `movimientos/${STORE}`), {
        tipo: "operacion_pendiente",
        productoCodigo: BARCODE,
        piezasMovidas: 12,
        fecha: serverTimestamp(),
      })
    );
  });
  it("cierra un pendiente a 'salida'", async () => {
    await assertSucceeds(update(ref(promotor(), `movimientos/${STORE}/movPendiente`), { tipo: "salida" }));
  });
  it("cancela un pendiente con update (tipo 'cancelado')", async () => {
    await assertSucceeds(update(ref(promotor(), `movimientos/${STORE}/movPendiente`), { tipo: "cancelado" }));
  });
  it("marca un pendiente como 'fallido'", async () => {
    await assertSucceeds(update(ref(promotor(), `movimientos/${STORE}/movPendiente`), { tipo: "fallido" }));
  });
  it("NO borra un pendiente con remove()", async () => {
    await assertFails(remove(ref(promotor(), `movimientos/${STORE}/movPendiente`)));
  });
  it("NO deja un pendiente como pendiente (sin cambiar tipo)", async () => {
    await assertFails(update(ref(promotor(), `movimientos/${STORE}/movPendiente`), { requiereReconciliacion: true }));
  });
  it("NO edita un movimiento ya cerrado", async () => {
    await assertFails(update(ref(promotor(), `movimientos/${STORE}/movCerrado`), { piezasMovidas: 1 }));
    await assertFails(update(ref(promotor(), `movimientos/${STORE}/movCerrado`), { tipo: "entrada" }));
  });
  it("NO borra un movimiento cerrado", async () => {
    await assertFails(remove(ref(promotor(), `movimientos/${STORE}/movCerrado`)));
  });
  it("NO borra todo el historial de la tienda", async () => {
    await assertFails(remove(ref(promotor(), `movimientos/${STORE}`)));
  });
  it("otra tienda NO escribe ni lee movimientos ajenos", async () => {
    await assertFails(update(ref(otraTienda(), `movimientos/${STORE}/movPendiente`), { tipo: "salida" }));
    await assertFails(get(ref(otraTienda(), `movimientos/${STORE}`)));
  });
});

describe("Auditorías (solo agregar)", () => {
  it("crea una auditoría", async () => {
    await assertSucceeds(push(ref(promotor(), `auditorias/${STORE}`), { productoCodigo: BARCODE, fecha: serverTimestamp() }));
  });
  it("NO edita ni borra una auditoría existente", async () => {
    await assertFails(update(ref(promotor(), `auditorias/${STORE}/aud1`), { productoCodigo: "x" }));
    await assertFails(remove(ref(promotor(), `auditorias/${STORE}/aud1`)));
  });
  it("otra tienda NO crea auditorías en esta tienda", async () => {
    await assertFails(push(ref(otraTienda(), `auditorias/${STORE}`), { productoCodigo: BARCODE }));
  });
});

describe("Catálogo global", () => {
  it("usuario con sesión lo lee", async () => {
    await assertSucceeds(get(ref(nuevo(), "catalogoProductos")));
  });
  it("usuario con sesión crea un producto NUEVO", async () => {
    await assertSucceeds(set(ref(promotor(), "catalogoProductos/7501000000001"), { nombre: "Gatorade", marca: "Gatorade" }));
  });
  it("usuario con sesión NO edita un producto existente", async () => {
    await assertFails(update(ref(promotor(), `catalogoProductos/${BARCODE}`), { nombre: "Otro" }));
  });
  it("usuario con sesión NO borra ni purga el catálogo", async () => {
    await assertFails(remove(ref(promotor(), `catalogoProductos/${BARCODE}`)));
    await assertFails(remove(ref(promotor(), "catalogoProductos")));
  });
  it("admin sí edita y borra", async () => {
    await assertSucceeds(update(ref(admin(), `catalogoProductos/${BARCODE}`), { nombre: "Pepsi 600 ml" }));
    await assertSucceeds(remove(ref(admin(), `catalogoProductos/${BARCODE}`)));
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
  const guardar = (f) => set(ref(promotor(), `productos/${STORE}/${BARCODE}`), lote(f));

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
    await assertFails(set(ref(promotor(), `productos/${STORE}/${BARCODE}`), p));
  });
});
