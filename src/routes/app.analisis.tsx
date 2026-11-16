import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { exportInventoryExcel, type MovementRow } from "@/lib/excel-report";
import { fetchInventory, fmt, promedioDiario } from "@/lib/inventory";

export const Route = createFileRoute("/app/analisis")({ component: Analisis });

const TIPO: Record<string, string> = { entrada: "Entrada", recepcion: "Recepción", salida: "Relleno", traslado: "Traslado", ajuste: "Ajuste" };

function Analisis() {
  const { det, profile } = useAuth();
  const [exporting, setExporting] = useState(false);

  const { data: products = [] } = useQuery({
    queryKey: ["inv", det],
    queryFn: () => fetchInventory(det!),
  });

  const { data: movs = [] } = useQuery({
    queryKey: ["movs", det],
    queryFn: async () => {
      const desde = new Date(Date.now() - 30 * 86400000).toISOString();
      return (await supabase.from("movements").select("*").eq("determinante", det!).gte("created_at", desde).order("created_at", { ascending: false }).limit(1000)).data ?? [];
    },
  });

  const salidas = movs.filter((m) => m.tipo === "salida");
  const porProducto = Object.values(salidas.reduce<Record<string, { nombre: string; movs: typeof salidas }>>((acc, m) => {
    const k = m.producto_codigo ?? "?";
    (acc[k] ??= { nombre: m.producto_nombre ?? k, movs: [] }).movs.push(m);
    return acc;
  }, {})).map((x) => ({ nombre: x.nombre, prom: promedioDiario(x.movs), total: x.movs.reduce((s, m) => s + m.piezas, 0) }))
    .sort((a, b) => b.prom - a.prom).slice(0, 10);

  async function handleExport() {
    if (!det) return;
    setExporting(true);
    try {
      const res = await exportInventoryExcel({
        products,
        movements: movs as MovementRow[],
        det,
        promotor: profile?.nombre_promotor || profile?.email || "",
      });
      toast.success(`Reporte ${res.formato.toUpperCase()} descargado (${res.total} productos)`);
    } catch {
      toast.error("No se pudo exportar el reporte");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-card p-4 shadow-card"><p className="text-2xl font-extrabold text-primary">{promedioDiario(salidas)}</p><p className="text-xs text-muted-foreground font-semibold">pzs/día rellenadas (30 días)</p></div>
        <div className="rounded-2xl bg-card p-4 shadow-card"><p className="text-2xl font-extrabold text-primary">{movs.length}</p><p className="text-xs text-muted-foreground font-semibold">movimientos (30 días)</p></div>
      </div>
      <div className="flex justify-end">
        <Button type="button" variant="secondary" onClick={handleExport} disabled={exporting || products.length === 0}>
          {exporting ? "Generando reporte…" : "📊 Exportar Excel (4 hojas)"}
        </Button>
      </div>
      <section className="rounded-2xl bg-card p-4 shadow-card">
        <h3 className="font-extrabold mb-2">Mayor rotación</h3>
        {porProducto.length === 0 ? <p className="text-sm text-muted-foreground">Aún no hay rellenos.</p> :
          porProducto.map((x) => (<div key={x.nombre} className="flex justify-between py-1.5 text-sm border-b last:border-0"><span>{x.nombre}</span><b>{x.prom} pzs/día</b></div>))}
      </section>
      <section className="rounded-2xl bg-card p-4 shadow-card">
        <h3 className="font-extrabold mb-2">Historial</h3>
        {movs.slice(0, 50).map((m) => (
          <div key={m.id} className="flex justify-between py-1.5 text-sm border-b last:border-0">
            <div><p className="font-semibold">{TIPO[m.tipo] ?? m.tipo} · {m.producto_nombre}</p>
              <p className="text-xs text-muted-foreground">{m.bodega}{m.bodega_destino ? ` → ${m.bodega_destino}` : ""} · {m.usuario} · {new Date(m.created_at).toLocaleString("es-MX")}</p></div>
            <b>{fmt(Number(m.cajas))}</b>
          </div>
        ))}
      </section>
    </div>
  );
}
