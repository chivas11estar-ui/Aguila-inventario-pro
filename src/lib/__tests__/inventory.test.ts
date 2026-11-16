import { describe, expect, it } from "vitest";
import { diasParaCaducar, promedioDiario, type Product } from "../inventory";
import { buildExcelRows } from "../excel-report";
import { buildMotivationalPhrase, getSantoDelDia } from "../weather-phrases";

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
  it("builds santo del dia and motivational phrase", () => {
    const santo = getSantoDelDia(new Date(2026, 10, 16));
    expect(santo).toBe("Santa Margarita de Escocia");
    const phrase = buildMotivationalPhrase({
      userName: "José Betancourt",
      weatherLabel: "Despejado",
      tempC: 24,
      saint: santo,
      stockCount: 12,
      outOfStockCount: 0,
    });
    expect(phrase).toContain("José");
    expect(phrase).toContain("24°C");
    expect(phrase).toContain("Santa Margarita de Escocia");
  });
  it("computes Excel rows with stock pieces and 30-day average", () => {
    const prod: Product = {
      codigo_barras: "7501234567890",
      nombre: "Marías 720g",
      marca: "Gamesa",
      piezas_por_caja: 10,
      updated_at: "2026-11-16T10:00:00Z",
      lots: [{ id: "l1", bodega: "Galleta 1", fecha_caducidad: "2027-02-01", cajas: 3 }],
    };
    const rows = buildExcelRows(
      [prod],
      [{ tipo: "salida", producto_codigo: prod.codigo_barras, producto_nombre: prod.nombre, bodega: "Galleta 1", cajas: 3, piezas: 30, created_at: "2026-11-16T09:00:00Z" }],
      "5232",
      "José",
      new Date(2026, 10, 16, 12, 0, 0)
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.stockPiezas).toBe(30);
    expect(rows[0]?.ventaDiaria).toBe(1);
    expect(rows[0]?.rellenoHoyPiezas).toBe(30);
    expect(rows[0]?.estado).toBe("OK");
  });
});
