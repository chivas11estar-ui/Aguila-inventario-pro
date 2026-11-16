import { useState } from "react";
import { Input } from "@/components/ui/input";
import { BarcodeScannerButton } from "@/components/BarcodeScanner";
import type { Product } from "@/lib/inventory";
import { totalCajas, fmt } from "@/lib/inventory";

export function ProductPicker({ products, onPick, placeholder = "Buscar por nombre o código" }: {
  products: Product[]; onPick: (p: Product) => void; placeholder?: string;
}) {
  const [q, setQ] = useState("");
  const t = q.trim().toLowerCase();
  const res = t ? products.filter((p) => p.nombre.toLowerCase().includes(t) || p.codigo_barras.includes(t)).slice(0, 8) : [];

  function handleScan(code: string) {
    const clean = code.trim();
    const exact = products.find((p) => p.codigo_barras === clean);
    if (exact) {
      setQ("");
      onPick(exact);
      return;
    }
    setQ(clean);
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} inputMode="search" />
        <BarcodeScannerButton onScan={handleScan} />
      </div>
      {res.map((p) => (
        <button key={p.codigo_barras} type="button" onClick={() => { onPick(p); setQ(""); }}
          className="w-full text-left rounded-xl border bg-card px-3 py-2 hover:bg-accent">
          <p className="font-bold">{p.nombre}</p>
          <p className="text-xs text-muted-foreground">{p.marca} · {p.codigo_barras} · {fmt(totalCajas(p))} cajas</p>
        </button>
      ))}
    </div>
  );
}
