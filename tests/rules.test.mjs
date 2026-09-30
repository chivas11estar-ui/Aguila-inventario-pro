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
const ADMIN_UID = "PEGA_AQUI_MI_UID";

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
