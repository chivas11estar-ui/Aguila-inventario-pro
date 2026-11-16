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
import { fetchInventory, totalCajas, fmt } from "@/lib/inventory";

export const Route = createFileRoute("/app/auditoria")({ component: Auditoria });

function Auditoria() {
  const { det } = useAuth();
  const qc = useQueryClient();
  const { data = [] } = useQuery({ queryKey: ["inv", det], queryFn: () => fetchInventory(det!) });
  const { data: hist = [] } = useQuery({
    queryKey: ["audits", det],
    queryFn: async () => (await supabase.from("audits").select("*").eq("determinante", det!).order("created_at", { ascending: false }).limit(50)).data ?? [],
  });
  const [code, setCode] = useState<string | null>(null);
  const [fis, setFis] = useState("");
  const [notas, setNotas] = useState("");
  const p = data.find((x) => x.codigo_barras === code);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!p) return;
    const { error } = await supabase.from("audits").insert({
      determinante: det!, producto_codigo: p.codigo_barras, producto_nombre: p.nombre,
      cajas_sistema: totalCajas(p), cajas_fisicas: Number(fis), notas: notas || null,
    });
    if (error) return void toast.error(error.message);
    toast.success("Auditoría guardada");
    setCode(null); setFis(""); setNotas("");
    qc.invalidateQueries({ queryKey: ["audits", det] });
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-card p-5 shadow-card space-y-4">
        <h2 className="text-lg font-extrabold text-primary">📋 Auditoría de conteo</h2>
        {!p ? <ProductPicker products={data} onPick={(x) => setCode(x.codigo_barras)} /> : (
          <form onSubmit={save} className="space-y-3">
            <div className="rounded-xl bg-muted p-3"><p className="font-bold">{p.nombre}</p>
              <p className="text-sm text-muted-foreground">Sistema: {fmt(totalCajas(p))} cajas</p></div>
            <div className="space-y-1.5"><Label>Cajas contadas físicamente</Label><Input type="number" step="0.01" min="0" value={fis} onChange={(e) => setFis(e.target.value)} required /></div>
            <div className="space-y-1.5"><Label>Notas</Label><Input value={notas} onChange={(e) => setNotas(e.target.value)} /></div>
            <div className="flex gap-2"><Button type="submit" className="flex-1">Guardar</Button><Button type="button" variant="secondary" onClick={() => setCode(null)}>Cancelar</Button></div>
          </form>
        )}
      </div>
      <div className="space-y-2">
        {hist.map((a) => (
          <div key={a.id} className="rounded-xl bg-card p-3 shadow-card flex justify-between text-sm">
            <div><p className="font-bold">{a.producto_nombre}</p><p className="text-xs text-muted-foreground">{new Date(a.created_at).toLocaleString("es-MX")}</p></div>
            <p className={`font-extrabold ${Number(a.diferencia) === 0 ? "text-success" : "text-destructive"}`}>{Number(a.diferencia) > 0 ? "+" : ""}{fmt(Number(a.diferencia))}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
