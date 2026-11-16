import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BarcodeScannerButton } from "@/components/BarcodeScanner";
import { useAuth } from "@/lib/auth";
import { exportInventoryExcel, type MovementRow } from "@/lib/excel-report";
import { fetchInventory, totalCajas, diasParaCaducar, DIAS_ALERTA, fmt, bodegasPara, type Lot, type Product } from "@/lib/inventory";

export const Route = createFileRoute("/app/")({ component: Inventario });

type Filtro = "todos" | "existencia" | "agotados" | "caducidad";

function Inventario() {
  const { det, profile } = useAuth();
  const { data = [], isLoading } = useQuery({ queryKey: ["inv", det], queryFn: () => fetchInventory(det!) });
  const [q, setQ] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [bodega, setBodega] = useState("");
  const [exporting, setExporting] = useState(false);

  const bodegas = useMemo(() => [...new Set(data.flatMap((p) => p.lots.filter((l) => l.cajas > 0).map((l) => l.bodega)))].sort(), [data]);
  const kpi = {
    cajas: data.reduce((s, p) => s + totalCajas(p), 0),
    existencia: data.filter((p) => totalCajas(p) > 0).length,
    agotados: data.filter((p) => totalCajas(p) <= 0).length,
    caducidad: data.filter((p) => { const d = diasParaCaducar(p); return d !== null && d <= DIAS_ALERTA; }).length,
  };
  const t = q.trim().toLowerCase();
  const list = data.filter((p) => {
    if (t && !p.nombre.toLowerCase().includes(t) && !p.codigo_barras.includes(t) && !p.marca.toLowerCase().includes(t)) return false;
    if (bodega && !p.lots.some((l) => l.bodega === bodega && l.cajas > 0)) return false;
    const tot = totalCajas(p);
    if (filtro === "existencia") return tot > 0;
    if (filtro === "agotados") return tot <= 0;
    if (filtro === "caducidad") { const d = diasParaCaducar(p); return d !== null && d <= DIAS_ALERTA; }
    return true;
  });

  async function handleExportExcel() {
    if (!det) return;
    setExporting(true);
    try {
      const desde = new Date(Date.now() - 30 * 86400000).toISOString();
      const { data: movsData } = await supabase
        .from("movements")
        .select("*")
        .eq("determinante", det)
        .gte("created_at", desde)
        .order("created_at", { ascending: false })
        .limit(1000);
      const res = await exportInventoryExcel({
        products: data,
        movements: (movsData ?? []) as MovementRow[],
        det,
        promotor: profile?.nombre_promotor || profile?.email || "",
      });
      toast.success(`Reporte ${res.formato.toUpperCase()} descargado (${res.total} productos)`);
    } catch {
      toast.error("No se pudo generar el reporte");
    } finally {
      setExporting(false);
    }
  }

  const cards: { k: Filtro; label: string; v: string; tone: string }[] = [
    { k: "todos", label: "Total cajas", v: fmt(kpi.cajas), tone: "text-primary" },
    { k: "existencia", label: "Con existencia", v: String(kpi.existencia), tone: "text-success" },
    { k: "agotados", label: "Agotados", v: String(kpi.agotados), tone: "text-destructive" },
    { k: "caducidad", label: "Por caducar", v: String(kpi.caducidad), tone: "text-warning" },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {cards.map((c) => (
          <button key={c.k} onClick={() => setFiltro(c.k)}
            className={`rounded-2xl bg-card p-3 text-left shadow-card border-2 ${filtro === c.k ? "border-primary" : "border-transparent"}`}>
            <p className={`text-2xl font-extrabold ${c.tone}`}>{c.v}</p>
            <p className="text-xs font-semibold text-muted-foreground">{c.label}</p>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="flex flex-1 min-w-[200px] gap-2">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar producto, marca o código" />
          <BarcodeScannerButton onScan={(code) => setQ(code)} />
        </div>
        <select value={bodega} onChange={(e) => setBodega(e.target.value)} className="rounded-md border bg-card px-2 py-2 text-sm">
          <option value="">Todas las bodegas</option>
          {bodegas.map((b) => <option key={b}>{b}</option>)}
        </select>
        <Button type="button" variant="secondary" onClick={handleExportExcel} disabled={exporting || data.length === 0}>
          {exporting ? "Exportando…" : "📊 Exportar Excel"}
        </Button>
      </div>
      {isLoading ? <p className="text-muted-foreground">Cargando inventario…</p> :
        list.length === 0 ? <p className="text-center text-muted-foreground py-10">Sin productos. Registra una entrada para empezar.</p> :
        <div className="space-y-3">{list.map((p) => <ProductCard key={p.codigo_barras} p={p} />)}</div>}
    </div>
  );
}

function ProductCard({ p }: { p: Product }) {
  const { det } = useAuth();
  const qc = useQueryClient();
  const [editingLot, setEditingLot] = useState<Lot | null>(null);
  const [bodega, setBodega] = useState("");
  const [fecha, setFecha] = useState("");
  const [cajas, setCajas] = useState("");
  const [saving, setSaving] = useState(false);

  const tot = totalCajas(p);
  const dias = diasParaCaducar(p);

  function startEdit(l: Lot) {
    setEditingLot(l);
    setBodega(l.bodega);
    setFecha(l.fecha_caducidad ?? "");
    setCajas(String(l.cajas));
  }

  async function saveLot(e: React.FormEvent) {
    e.preventDefault();
    if (!editingLot || !det) return;
    const nuevasCajas = Math.round(Number(cajas) * 100) / 100;
    if (Number.isNaN(nuevasCajas) || nuevasCajas < 0) return void toast.error("Cantidad inválida");

    const nuevaBodega = bodega.trim() || editingLot.bodega;
    const nuevaFecha = fecha.trim() || null;
    const metaChanged = nuevaBodega !== editingLot.bodega || nuevaFecha !== (editingLot.fecha_caducidad ?? null);
    const delta = Math.round((nuevasCajas - editingLot.cajas) * 100) / 100;

    setSaving(true);
    try {
      if (nuevasCajas <= 0) {
        if (editingLot.cajas > 0) {
          const { error } = await supabase.rpc("registrar_salida", { _lot: editingLot.id, _cajas: editingLot.cajas, _piezas: 0 });
          if (error) throw error;
        }
      } else if (delta > 0) {
        if (metaChanged) {
          const { error: updErr } = await supabase
            .from("lots")
            .update({ bodega: nuevaBodega, fecha_caducidad: nuevaFecha, updated_at: new Date().toISOString() })
            .eq("id", editingLot.id);
          if (updErr) throw updErr;
        }
        const { error } = await supabase.rpc("registrar_entrada", {
          _det: det,
          _codigo: p.codigo_barras,
          _nombre: p.nombre,
          _marca: p.marca,
          _ppc: p.piezas_por_caja,
          _bodega: nuevaBodega,
          _fecha: nuevaFecha as unknown as string,
          _cajas: delta,
        });
        if (error) throw error;
      } else if (delta < 0) {
        const { error } = await supabase.rpc("registrar_salida", { _lot: editingLot.id, _cajas: Math.abs(delta), _piezas: 0 });
        if (error) throw error;
        if (metaChanged) {
          const { error: updErr } = await supabase
            .from("lots")
            .update({ bodega: nuevaBodega, fecha_caducidad: nuevaFecha, updated_at: new Date().toISOString() })
            .eq("id", editingLot.id);
          if (updErr) throw updErr;
        }
      } else if (metaChanged) {
        const { error: updErr } = await supabase
          .from("lots")
          .update({ bodega: nuevaBodega, fecha_caducidad: nuevaFecha, updated_at: new Date().toISOString() })
          .eq("id", editingLot.id);
        if (updErr) throw updErr;
      }

      toast.success("Lote actualizado");
      setEditingLot(null);
      qc.invalidateQueries({ queryKey: ["inv", det] });
      qc.invalidateQueries({ queryKey: ["movs", det] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error actualizando lote");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-2xl bg-card p-4 shadow-card">
      <div className="flex justify-between gap-3">
        <div className="min-w-0">
          <p className="font-extrabold truncate">{p.nombre}</p>
          <p className="text-xs text-muted-foreground">{p.marca} · {p.codigo_barras} · {p.piezas_por_caja} pzs/caja</p>
        </div>
        <div className="text-right shrink-0">
          <p className={`text-xl font-extrabold ${tot > 0 ? "text-primary" : "text-destructive"}`}>{fmt(tot)}</p>
          <p className="text-[11px] text-muted-foreground">cajas · {fmt(Math.round(tot * p.piezas_por_caja))} pzs</p>
        </div>
      </div>
      {dias !== null && dias <= DIAS_ALERTA && (
        <Badge variant={dias < 0 ? "destructive" : "secondary"} className="mt-2">
          {dias < 0 ? `Caducado hace ${-dias} días` : dias === 0 ? "Caduca hoy" : `Caduca en ${dias} días`}
        </Badge>
      )}
      {p.lots.length > 0 && (
        <div className="mt-3 space-y-1">
          {p.lots.map((l) => (
            <div key={l.id} className="flex items-center justify-between gap-2 text-sm rounded-lg bg-muted px-2.5 py-1.5">
              <span className="font-semibold truncate">{l.bodega}</span>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-muted-foreground">{l.fecha_caducidad ?? "sin fecha"} · <b className="text-foreground">{fmt(l.cajas)}</b></span>
                <button type="button" onClick={() => startEdit(l)} className="text-xs font-bold text-primary hover:underline">
                  Editar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {editingLot && (
        <form onSubmit={saveLot} className="mt-3 rounded-xl border bg-background p-3 space-y-2.5 text-sm">
          <p className="font-bold text-primary">Editar lote</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="text-xs text-muted-foreground">Bodega</label>
              <Input list={`edit-bod-${p.codigo_barras}`} value={bodega} onChange={(e) => setBodega(e.target.value)} required />
              <datalist id={`edit-bod-${p.codigo_barras}`}>
                {bodegasPara(p.marca).map((b) => <option key={b} value={b} />)}
              </datalist>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Caducidad</label>
              <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Cajas</label>
              <Input type="number" step="0.01" min="0" value={cajas} onChange={(e) => setCajas(e.target.value)} required />
            </div>
          </div>
          <div className="flex gap-2 justify-end">
            <Button type="button" size="sm" variant="secondary" onClick={() => setEditingLot(null)}>Cancelar</Button>
            <Button type="submit" size="sm" disabled={saving}>{saving ? "Guardando…" : "Guardar"}</Button>
          </div>
        </form>
      )}
    </div>
  );
}
