import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth";
import { fetchInventory, totalCajas, diasParaCaducar, DIAS_ALERTA, fmt, type Product } from "@/lib/inventory";

export const Route = createFileRoute("/app/")({ component: Inventario });

type Filtro = "todos" | "existencia" | "agotados" | "caducidad";

function Inventario() {
  const { det } = useAuth();
  const { data = [], isLoading } = useQuery({ queryKey: ["inv", det], queryFn: () => fetchInventory(det!) });
  const [q, setQ] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [bodega, setBodega] = useState("");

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
      <div className="flex gap-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar producto, marca o código" />
        <select value={bodega} onChange={(e) => setBodega(e.target.value)} className="rounded-md border bg-card px-2 text-sm">
          <option value="">Todas las bodegas</option>
          {bodegas.map((b) => <option key={b}>{b}</option>)}
        </select>
      </div>
      {isLoading ? <p className="text-muted-foreground">Cargando inventario…</p> :
        list.length === 0 ? <p className="text-center text-muted-foreground py-10">Sin productos. Registra una entrada para empezar.</p> :
        <div className="space-y-3">{list.map((p) => <ProductCard key={p.codigo_barras} p={p} />)}</div>}
    </div>
  );
}

function ProductCard({ p }: { p: Product }) {
  const tot = totalCajas(p);
  const dias = diasParaCaducar(p);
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
            <div key={l.id} className="flex justify-between text-sm rounded-lg bg-muted px-2.5 py-1.5">
              <span className="font-semibold">{l.bodega}</span>
              <span className="text-muted-foreground">{l.fecha_caducidad ?? "sin fecha"} · <b className="text-foreground">{fmt(l.cajas)}</b></span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
