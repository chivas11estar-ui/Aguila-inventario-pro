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
import { fetchInventory, totalCajas, fmt, RECEPCION } from "@/lib/inventory";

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
  const [selectedLotId, setSelectedLotId] = useState<string>("__all__");
  const [fis, setFis] = useState("");
  const [notas, setNotas] = useState("");
  const [ajustarStock, setAjustarStock] = useState(true);
  const [busy, setBusy] = useState(false);

  const p = data.find((x) => x.codigo_barras === code);
  const selectedLot = p && selectedLotId !== "__all__" ? p.lots.find((l) => l.id === selectedLotId) : undefined;
  const cajasReferencia = selectedLot ? selectedLot.cajas : p ? totalCajas(p) : 0;
  const bodegaAuditada = selectedLot?.bodega ?? p?.lots[0]?.bodega ?? RECEPCION;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!p || !det) return;
    const fisNum = Math.round(Number(fis) * 100) / 100;
    if (Number.isNaN(fisNum) || fisNum < 0) return void toast.error("Cantidad física inválida");

    setBusy(true);
    try {
      const { error } = await supabase.from("audits").insert({
        determinante: det,
        producto_codigo: p.codigo_barras,
        producto_nombre: p.nombre,
        bodega: selectedLot ? selectedLot.bodega : "Todas",
        cajas_sistema: cajasReferencia,
        cajas_fisicas: fisNum,
        notas: notas || null,
      });
      if (error) throw error;

      const diff = Math.round((fisNum - cajasReferencia) * 100) / 100;
      if (ajustarStock && diff !== 0) {
        if (diff > 0) {
          const { error: entErr } = await supabase.rpc("registrar_entrada", {
            _det: det,
            _codigo: p.codigo_barras,
            _nombre: p.nombre,
            _marca: p.marca,
            _ppc: p.piezas_por_caja,
            _bodega: bodegaAuditada,
            _fecha: (selectedLot?.fecha_caducidad ?? null) as unknown as string,
            _cajas: diff,
          });
          if (entErr) throw entErr;
        } else {
          let restante = Math.abs(diff);
          const lotesOrdenados = selectedLot
            ? [selectedLot]
            : [...p.lots].filter((l) => l.cajas > 0);
          for (const l of lotesOrdenados) {
            if (restante <= 0) break;
            const descuento = Math.min(l.cajas, restante);
            if (descuento > 0) {
              const { error: salErr } = await supabase.rpc("registrar_salida", {
                _lot: l.id,
                _cajas: Math.round(descuento * 100) / 100,
                _piezas: 0,
              });
              if (salErr) throw salErr;
              restante = Math.round((restante - descuento) * 100) / 100;
            }
          }
        }
      }

      toast.success(ajustarStock && diff !== 0 ? "Auditoría guardada e inventario ajustado" : "Auditoría guardada");
      setCode(null);
      setSelectedLotId("__all__");
      setFis("");
      setNotas("");
      qc.invalidateQueries({ queryKey: ["audits", det] });
      qc.invalidateQueries({ queryKey: ["inv", det] });
      qc.invalidateQueries({ queryKey: ["movs", det] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error guardando auditoría");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-card p-5 shadow-card space-y-4">
        <h2 className="text-lg font-extrabold text-primary">📋 Auditoría de conteo</h2>
        {!p ? (
          <ProductPicker products={data} onPick={(x) => { setCode(x.codigo_barras); setSelectedLotId("__all__"); }} />
        ) : (
          <form onSubmit={save} className="space-y-3">
            <div className="rounded-xl bg-muted p-3">
              <p className="font-bold">{p.nombre}</p>
              <p className="text-sm text-muted-foreground">Sistema: {fmt(cajasReferencia)} cajas</p>
            </div>
            {p.lots.length > 0 && (
              <div className="space-y-1.5">
                <Label>Bodega / lote a auditar</Label>
                <select
                  value={selectedLotId}
                  onChange={(e) => setSelectedLotId(e.target.value)}
                  className="w-full h-9 rounded-md border bg-card px-2 text-sm"
                >
                  <option value="__all__">Todas las bodegas ({fmt(totalCajas(p))} cajas)</option>
                  {p.lots.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.bodega} · {l.fecha_caducidad ?? "sin fecha"} ({fmt(l.cajas)} cajas)
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Cajas contadas físicamente</Label>
              <Input type="number" step="0.01" min="0" value={fis} onChange={(e) => setFis(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label>Notas</Label>
              <Input value={notas} onChange={(e) => setNotas(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={ajustarStock}
                onChange={(e) => setAjustarStock(e.target.checked)}
                className="h-4 w-4 rounded border"
              />
              Ajustar existencias automáticamente en inventario
            </label>
            <div className="flex gap-2">
              <Button type="submit" className="flex-1" disabled={busy}>{busy ? "Guardando…" : "Guardar"}</Button>
              <Button type="button" variant="secondary" onClick={() => setCode(null)}>Cancelar</Button>
            </div>
          </form>
        )}
      </div>
      <div className="space-y-2">
        {hist.map((a) => (
          <div key={a.id} className="rounded-xl bg-card p-3 shadow-card flex justify-between text-sm">
            <div>
              <p className="font-bold">{a.producto_nombre}</p>
              <p className="text-xs text-muted-foreground">
                {a.bodega ? `${a.bodega} · ` : ""}{new Date(a.created_at).toLocaleString("es-MX")}
              </p>
            </div>
            <p className={`font-extrabold ${Number(a.diferencia) === 0 ? "text-success" : "text-destructive"}`}>
              {Number(a.diferencia) > 0 ? "+" : ""}{fmt(Number(a.diferencia))}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
