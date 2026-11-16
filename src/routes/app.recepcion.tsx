import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BarcodeScannerButton } from "@/components/BarcodeScanner";
import { fetchInventory, MARCAS, bodegasPara, RECEPCION } from "@/lib/inventory";

export const Route = createFileRoute("/app/recepcion")({ component: Recepcion });

const empty = { codigo: "", nombre: "", marca: "Gamesa", ppc: "24", bodega: RECEPCION, fecha: "", cajas: "" };

function Recepcion() {
  const { det } = useAuth();
  const qc = useQueryClient();
  const { data = [] } = useQuery({ queryKey: ["inv", det], queryFn: () => fetchInventory(det!) });
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function lookupCode(rawCode: string) {
    const code = rawCode.trim();
    if (code.length < 8) return;
    const local = data.find((p) => p.codigo_barras === code);
    if (local) {
      setF((s) => ({ ...s, codigo: code, nombre: local.nombre, marca: local.marca, ppc: String(local.piezas_por_caja) }));
      return;
    }
    const { data: c } = await supabase.from("catalog").select("*").eq("codigo_barras", code).maybeSingle();
    if (c) {
      setF((s) => ({ ...s, codigo: code, nombre: c.nombre, marca: c.marca, ppc: String(c.piezas_por_caja) }));
    } else {
      setF((s) => ({ ...s, codigo: code }));
    }
  }

  async function lookup() {
    await lookupCode(f.codigo);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const code = f.codigo.trim();
    if (code.length < 8) return void toast.error("El código debe tener al menos 8 dígitos");
    setBusy(true);
    const { error } = await supabase.rpc("registrar_entrada", {
      _det: det!, _codigo: code, _nombre: f.nombre.trim(), _marca: f.marca, _ppc: parseInt(f.ppc) || 1,
      _bodega: f.bodega.trim() || RECEPCION, _fecha: f.fecha || (null as unknown as string), _cajas: Number(f.cajas),
    });
    setBusy(false);
    if (error) return void toast.error(error.message);
    toast.success(`${f.nombre} guardado en ${f.bodega}`);
    setF({ ...empty, marca: f.marca, bodega: f.bodega });
    qc.invalidateQueries({ queryKey: ["inv", det] });
    qc.invalidateQueries({ queryKey: ["movs", det] });
  }

  return (
    <form onSubmit={submit} className="rounded-2xl bg-card p-5 shadow-card space-y-4">
      <h2 className="text-lg font-extrabold text-primary">📥 Entrada de mercancía</h2>
      <div className="space-y-1.5">
        <Label>Código de barras</Label>
        <div className="flex gap-2">
          <Input value={f.codigo} onChange={set("codigo")} onBlur={lookup} inputMode="numeric" required autoFocus />
          <BarcodeScannerButton onScan={(code) => void lookupCode(code)} />
        </div>
      </div>
      <div className="space-y-1.5"><Label>Nombre</Label><Input value={f.nombre} onChange={set("nombre")} placeholder="Ej: Galletas 180g" required /></div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5"><Label>Marca</Label>
          <select value={f.marca} onChange={set("marca")} className="w-full h-9 rounded-md border bg-card px-2 text-sm">
            {MARCAS.map((m) => <option key={m}>{m}</option>)}</select></div>
        <div className="space-y-1.5"><Label>Piezas por caja</Label><Input type="number" min={1} value={f.ppc} onChange={set("ppc")} required /></div>
      </div>
      <div className="space-y-1.5"><Label>Bodega</Label>
        <Input list="bodegas" value={f.bodega} onChange={set("bodega")} required />
        <datalist id="bodegas">{bodegasPara(f.marca).map((b) => <option key={b} value={b} />)}</datalist></div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5"><Label>Caducidad (opcional)</Label><Input type="date" value={f.fecha} onChange={set("fecha")} /></div>
        <div className="space-y-1.5"><Label>Cajas</Label><Input type="number" step="0.01" min="0.01" value={f.cajas} onChange={set("cajas")} required /></div>
      </div>
      <Button type="submit" className="w-full h-11 font-bold" disabled={busy}>{busy ? "Guardando…" : "Guardar entrada"}</Button>
    </form>
  );
}
