import { supabase } from "@/integrations/supabase/client";

export const MARCAS = ["Gamesa", "Sabritas", "Quaker", "Sonric's", "Cacahuates", "Otra"];
export const BODEGAS_POR_MARCA: Record<string, string[]> = {
  Gamesa: ["Galleta 1", "Galleta 2", "Galleta 3", "Galleta 4"],
  Sabritas: ["Botana 1", "Botana 2", "Botana 3", "Botana 4"],
  Quaker: ["Avena", "Cereal"],
  "Sonric's": ["Dulces 1", "Dulces 2"],
  Cacahuates: ["Botana 1", "Botana 2", "Botana 3", "Botana 4"],
};
export const RECEPCION = "📥 Recepción";
export function bodegasPara(marca: string) {
  return [RECEPCION, ...(BODEGAS_POR_MARCA[marca] ?? []), "General"];
}

export type Lot = { id: string; bodega: string; fecha_caducidad: string | null; cajas: number };
export type Product = {
  codigo_barras: string; nombre: string; marca: string; piezas_por_caja: number;
  updated_at: string; lots: Lot[];
};

const INV_CACHE_PREFIX = "aguila_inv_cache_";

export function readCachedInventory(det: string): Product[] | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(`${INV_CACHE_PREFIX}${det}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Product[]) : null;
  } catch {
    return null;
  }
}

function writeCachedInventory(det: string, products: Product[]) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(`${INV_CACHE_PREFIX}${det}`, JSON.stringify(products));
  } catch {
    // Almacenamiento lleno o bloqueado
  }
}

export async function fetchInventory(det: string): Promise<Product[]> {
  try {
    const [p, l] = await Promise.all([
      supabase.from("products").select("*").eq("determinante", det).order("nombre"),
      supabase.from("lots").select("*").eq("determinante", det),
    ]);
    if (p.error) throw p.error;
    if (l.error) throw l.error;
    const products: Product[] = (p.data ?? []).map((x) => ({
      ...x,
      lots: (l.data ?? [])
        .filter((y) => y.codigo_barras === x.codigo_barras)
        .map((y) => ({ id: y.id, bodega: y.bodega, fecha_caducidad: y.fecha_caducidad, cajas: Number(y.cajas) }))
        .sort((a, b) => (a.fecha_caducidad ?? "9999").localeCompare(b.fecha_caducidad ?? "9999")),
    }));
    writeCachedInventory(det, products);
    return products;
  } catch (err) {
    const cached = readCachedInventory(det);
    if (cached) return cached;
    throw err;
  }
}

export function totalCajas(p: Product) {
  return Math.round(p.lots.reduce((s, l) => s + l.cajas, 0) * 100) / 100;
}

/** Days until expiry for the earliest dated lot with stock; null when no dated stock. Out-of-stock products never alert. */
export function diasParaCaducar(p: Product, hoy = new Date()): number | null {
  const fechas = p.lots.filter((l) => l.cajas > 0 && l.fecha_caducidad).map((l) => l.fecha_caducidad!);
  if (!fechas.length) return null;
  const min = fechas.sort()[0]!;
  const d0 = Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const [y = 0, m = 1, d = 1] = min.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - d0) / 86400000);
}

export const DIAS_ALERTA = 30;

export function fmt(n: number) {
  return n.toLocaleString("es-MX", { maximumFractionDigits: 2 });
}

/** Average daily refill (pieces/day, 1 decimal) dividing by distinct days with activity. */
export function promedioDiario(movs: { created_at: string; piezas: number }[]) {
  if (!movs.length) return 0;
  const dias = new Set(movs.map((m) => m.created_at.slice(0, 10))).size;
  const total = movs.reduce((s, m) => s + m.piezas, 0);
  return Math.round((total / dias) * 10) / 10;
}
