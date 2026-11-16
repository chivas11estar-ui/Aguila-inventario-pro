import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/reset-password")({
  head: () => ({ meta: [
    { title: "Nueva contraseña — Águila Inventario Pro" },
    { name: "description", content: "Crea una nueva contraseña para tu cuenta de Águila Inventario Pro." },
    { property: "og:title", content: "Nueva contraseña — Águila Inventario Pro" },
    { property: "og:description", content: "Crea una nueva contraseña para tu cuenta." },
  ] }),
  component: Reset,
});

function Reset() {
  const [pw, setPw] = useState("");
  const nav = useNavigate();
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) return void toast.error(error.message);
    toast.success("Contraseña guardada");
    nav({ to: "/app" });
  }
  return (
    <main className="min-h-screen bg-hero flex items-center justify-center p-4">
      <form onSubmit={save} className="w-full max-w-sm space-y-4 rounded-3xl bg-card p-8 shadow-card">
        <h1 className="text-xl font-extrabold text-primary">Elige tu nueva contraseña</h1>
        <Input type="password" minLength={6} value={pw} onChange={(e) => setPw(e.target.value)} required />
        <Button className="w-full" type="submit">Guardar</Button>
      </form>
    </main>
  );
}
