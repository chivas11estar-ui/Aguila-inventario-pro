import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import logo from "@/assets/avatar-aguila.png.asset.json";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Águila Inventario Pro — Iniciar sesión" },
      { name: "description", content: "Entra a tu inventario de tienda: recepción, relleno, auditoría y caducidades." },
      { property: "og:title", content: "Águila Inventario Pro" },
      { property: "og:description", content: "Inventario multi-tienda y multi-lote para promotores de autoservicio." },
    ],
  }),
  component: Index,
});

type Mode = "login" | "register" | "forgot" | "legacy";

function Index() {
  const { session, loading } = useAuth();
  const nav = useNavigate();
  const [mode, setMode] = useState<Mode>("login");
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ email: "", password: "", nombre: "", codigo: "", det: "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  useEffect(() => { if (!loading && session) nav({ to: "/app" }); }, [loading, session, nav]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const email = f.email.trim().toLowerCase();
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email, password: f.password });
        if (error) throw new Error(error.message.includes("Email not confirmed") ? "Confirma tu correo antes de entrar." : "Correo o contraseña incorrectos.");
      } else if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
        if (error) throw error;
        toast.success("Te enviamos un correo para crear tu contraseña.");
        setMode("login");
      } else if (mode === "legacy") {
        const { error } = await supabase.auth.signUp({
          email, password: f.password,
          options: { emailRedirectTo: window.location.origin, data: { nombre_promotor: f.nombre.trim() } },
        });
        if (error) throw new Error(error.message.includes("Database error") ? "No encontramos ese correo en la app anterior. Crea una cuenta nueva con tu código de invitación." : error.message);
        toast.success("Listo. Abre el correo que te enviamos para confirmar; después entra con tu nueva contraseña.");
        setMode("login");
      } else {
        const det = f.det.trim().toUpperCase();
        if (!/^[A-Z0-9]{3,8}$/.test(det)) throw new Error("La determinante debe tener entre 3 y 8 caracteres alfanuméricos.");
        if (!f.nombre.trim()) throw new Error("Escribe tu nombre.");
        const { data: ok } = await supabase.rpc("invitation_exists", { _code: f.codigo });
        if (!ok) throw new Error("Código de invitación inválido.");
        const { error } = await supabase.auth.signUp({
          email, password: f.password,
          options: { emailRedirectTo: window.location.origin, data: { nombre_promotor: f.nombre.trim(), codigo_invitacion: f.codigo.trim(), determinante: det } },
        });
        if (error) throw error;
        toast.success("Cuenta creada. Revisa tu correo para confirmarla.");
        setMode("login");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Algo salió mal");
    } finally { setBusy(false); }
  }

  return (
    <main className="min-h-screen bg-hero flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl bg-card p-8 shadow-card">
        <div className="flex flex-col items-center text-center">
          <img src={logo.url} alt="Águila" className="h-20 w-20 rounded-full shadow-card" />
          <h1 className="mt-4 text-2xl font-extrabold text-primary">Águila Inventario Pro</h1>
          <p className="text-sm text-muted-foreground">
            {mode === "login" ? "Inicia sesión para ver tu tienda" : mode === "register" ? "Crea tu cuenta de promotor" : mode === "legacy" ? "Recupera tu cuenta: confirma tu correo y elige una contraseña nueva" : "Recupera tu contraseña"}
          </p>
        </div>
        <form onSubmit={submit} className="mt-6 space-y-4">
          {(mode === "register" || mode === "legacy") && (
            <div className="space-y-1.5"><Label>Nombre del promotor</Label><Input value={f.nombre} onChange={set("nombre")} required /></div>
          )}
          <div className="space-y-1.5"><Label>Correo</Label><Input type="email" value={f.email} onChange={set("email")} placeholder="ejemplo@aguila.com" required /></div>
          {mode !== "forgot" && (
            <div className="space-y-1.5"><Label>{mode === "legacy" ? "Nueva contraseña" : "Contraseña"}</Label><Input type="password" minLength={6} value={f.password} onChange={set("password")} required /></div>
          )}
          {mode === "register" && (<>
            <div className="space-y-1.5"><Label>Determinante de tienda</Label><Input value={f.det} onChange={set("det")} placeholder="Ej: 2345" className="uppercase" required /></div>
            <div className="space-y-1.5"><Label>Código de invitación</Label><Input value={f.codigo} onChange={set("codigo")} required /></div>
          </>)}
          <Button type="submit" className="w-full h-11 font-bold" disabled={busy}>
            {busy ? "Procesando…" : mode === "login" ? "Entrar" : mode === "register" ? "Crear cuenta" : mode === "legacy" ? "Recuperar mi cuenta" : "Enviar correo"}
          </Button>
        </form>
        <div className="mt-4 flex flex-col gap-1 text-center text-sm">
          {mode !== "login" && <button className="text-primary font-semibold" onClick={() => setMode("login")}>Ya tengo cuenta</button>}
          {mode === "login" && <>
            <button className="text-primary font-semibold" onClick={() => setMode("register")}>Crear cuenta nueva</button>
            <button className="text-primary font-semibold" onClick={() => setMode("legacy")}>Ya usaba la app anterior</button>
            <button className="text-muted-foreground" onClick={() => setMode("forgot")}>Olvidé mi contraseña</button>
          </>}
        </div>
        <div className="mt-5 pt-3 border-t flex justify-center gap-4 text-xs text-muted-foreground">
          <Link to="/landing" className="hover:underline">Conocer la app</Link>
          <Link to="/privacy" className="hover:underline">Aviso de privacidad</Link>
        </div>
      </div>
    </main>
  );
}
