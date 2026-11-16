import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ProductPicker } from "@/components/ProductPicker";
import { fetchInventory, fmt, bodegasPara } from "@/lib/inventory";

export const Route = createFileRoute("/app/salida")({ component: Salida });

function Salida() {
  const { det } = useAuth();
  const qc = useQueryClient();
  const { data = [] } = useQuery({ queryKey: ["inv", det], queryFn: () => fetchInventory(det!) });
  const [code, setCode] = useState<string | null>(null);
  const [lotId, setLotId] = useState("");
  const [modo, setModo] = useState<"salida" | "mover">("salida");
  const [cajas, setCajas] = useState("");
  const [piezas, setPiezas] = useState("");
  const [destino, setDestino] = useState("");
  const [busy, setBusy] = useState(false);
  const p = data.find((x) => x.codigo_barras === code);
  const lots = p?.lots.filter((l) => l.cajas > 0) ?? [];
  const lot = lots.find((l) => l.id === lotId) ?? lots[0];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!lot) return;
    setBusy(true);
    const { error } = modo === "salida"
      ? await supabase.rpc("registrar_salida", { _lot: lot.id, _cajas: Number(cajas) || 0, _piezas: parseInt(piezas) || 0 })
      : await supabase.rpc("mover_lote", { _lot: lot.id, _destino: destino, _cajas: Number(cajas) });
    setBusy(false);
    if (error) return void toast.error(error.message);
    toast.success(modo === "salida" ? "Relleno registrado" : `Movido a ${destino}`);
    setCajas(""); setPiezas(""); setLotId("");
    qc.invalidateQueries({ queryKey: ["inv", det] });
    qc.invalidateQueries({ queryKey: ["movs", det] });
  }

  return (
    <div className="rounded-2xl bg-card p-5 shadow-card space-y-4">
      <h2 className="text-lg font-extrabold text-primary">🔄 Relleno y traslados</h2>
      {!p ? <ProductPicker products={data.filter((x) => x.lots.some((l) => l.cajas > 0))} onPick={(x) => setCode(x.codigo_barras)} /> : (
        <form onSubmit={submit} className="space-y-4">
          <div className="flex justify-between items-start rounded-xl bg-muted p-3">
            <div><p className="font-bold">{p.nombre}</p><p className="text-xs text-muted-foreground">{p.piezas_por_caja} pzs/caja</p></div>
            <button type="button" className="text-sm text-primary font-semibold" onClick={() => setCode(null)}>Cambiar</button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(["salida", "mover"] as const).map((m) => (
              <Button key={m} type="button" variant={modo === m ? "default" : "secondary"} onClick={() => setModo(m)}>
                {m === "salida" ? "Salida a piso" : "Mover de bodega"}</Button>))}
          </div>
          <div className="space-y-1.5"><Label>Lote de origen</Label>
            <select value={lot?.id} onChange={(e) => setLotId(e.target.value)} className="w-full h-9 rounded-md border bg-card px-2 text-sm">
              {lots.map((l) => <option key={l.id} value={l.id}>{l.bodega} · {l.fecha_caducidad ?? "sin fecha"} · {fmt(l.cajas)} cajas</option>)}
            </select></div>
          {modo === "salida" ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Cajas</Label><Input type="number" step="0.01" min="0" value={cajas} onChange={(e) => setCajas(e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Piezas sueltas</Label><Input type="number" min="0" value={piezas} onChange={(e) => setPiezas(e.target.value)} /></div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Bodega destino</Label>
                <Input list="dest" value={destino} onChange={(e) => setDestino(e.target.value)} required />
                <datalist id="dest">{bodegasPara(p.marca).map((b) => <option key={b} value={b} />)}</datalist></div>
              <div className="space-y-1.5"><Label>Cajas</Label><Input type="number" step="0.01" min="0.01" value={cajas} onChange={(e) => setCajas(e.target.value)} required /></div>
            </div>
          )}
          <Button type="submit" className="w-full h-11 font-bold" disabled={busy}>{busy ? "Guardando…" : "Confirmar"}</Button>
        </form>
      )}
    </div>
  );
}
