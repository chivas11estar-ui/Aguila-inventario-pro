import { describe, expect, it } from "vitest";
import { diasParaCaducar, promedioDiario, type Product } from "../inventory";

const base: Product = { codigo_barras: "12345678", nombre: "x", marca: "Gamesa", piezas_por_caja: 24, updated_at: "", lots: [] };
describe("inventory rules", () => {
  it("averages refills over days with activity, 1 decimal", () => {
    expect(promedioDiario([
      { created_at: "2026-11-01T10:00:00Z", piezas: 4 },
      { created_at: "2026-11-01T12:00:00Z", piezas: 1 },
      { created_at: "2026-11-05T10:00:00Z", piezas: 4 },
    ])).toBe(4.5);
  });
  it("does not alert expiry on out-of-stock products", () => {
    expect(diasParaCaducar({ ...base, lots: [{ id: "a", bodega: "G", fecha_caducidad: "2020-01-01", cajas: 0 }] })).toBeNull();
  });
  it("uses earliest dated lot with stock", () => {
    expect(diasParaCaducar({ ...base, lots: [
      { id: "a", bodega: "G", fecha_caducidad: "2026-11-20", cajas: 1 },
      { id: "b", bodega: "G", fecha_caducidad: "2026-11-11", cajas: 0 },
    ] }, new Date(2026, 10, 16))).toBe(4);
  });
});
