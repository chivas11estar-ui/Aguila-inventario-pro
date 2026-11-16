import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/app/sistema")({ component: Sistema });

function Sistema() {
  const { session, profile, stores, det, setDet, refresh } = useAuth();
  const nav = useNavigate();
  const [nuevo, setNuevo] = useState("");

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const d = nuevo.trim().toUpperCase();
    if (!/^[A-Z0-9]{3,8}$/.test(d)) return void toast.error("La determinante debe tener entre 3 y 8 caracteres alfanuméricos.");
    const { error } = await supabase.from("user_stores").insert({ user_id: session!.user.id, determinante: d });
    if (error) return void toast.error(error.code === "23505" ? "Ya tienes esa tienda" : error.message);
    setNuevo(""); await refresh(); await setDet(d);
    toast.success(`Tienda ${d} agregada`);
  }

  return (
    <div className="space-y-4">
      <section className="rounded-2xl bg-card p-5 shadow-card">
        <h2 className="font-extrabold text-primary">Mi perfil</h2>
        <p className="mt-1">{profile?.nombre_promotor}</p>
        <p className="text-sm text-muted-foreground">{profile?.email}</p>
      </section>
      <section className="rounded-2xl bg-card p-5 shadow-card space-y-3">
        <h2 className="font-extrabold text-primary">Mis tiendas</h2>
        <div className="flex flex-wrap gap-2">
          {stores.map((s) => (
            <Button key={s} size="sm" variant={s === det ? "default" : "secondary"} onClick={() => setDet(s)}>{s}</Button>
          ))}
        </div>
        <form onSubmit={add} className="flex gap-2">
          <Input value={nuevo} onChange={(e) => setNuevo(e.target.value)} placeholder="Nueva determinante" className="uppercase" />
          <Button type="submit">Agregar</Button>
        </form>
      </section>
      <Button variant="destructive" className="w-full" onClick={async () => { await supabase.auth.signOut(); nav({ to: "/" }); }}>Cerrar sesión</Button>
    </div>
  );
}
