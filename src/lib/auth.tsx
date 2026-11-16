import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

type Profile = { id: string; email: string; nombre_promotor: string; determinante_activa: string | null };
type Ctx = {
  session: Session | null;
  loading: boolean;
  profile: Profile | null;
  stores: string[];
  det: string | null;
  setDet: (d: string) => Promise<void>;
  refresh: () => Promise<void>;
};
const AuthCtx = createContext<Ctx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [stores, setStores] = useState<string[]>([]);

  async function load(uid: string | undefined) {
    if (!uid) { setProfile(null); setStores([]); return; }
    const [p, s] = await Promise.all([
      supabase.from("profiles").select("id,email,nombre_promotor,determinante_activa").eq("id", uid).maybeSingle(),
      supabase.from("user_stores").select("determinante").order("created_at"),
    ]);
    setProfile(p.data ?? null);
    setStores((s.data ?? []).map((r) => r.determinante));
  }

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      setTimeout(() => load(s?.user.id), 0);
    });
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      await load(data.session?.user.id);
      setLoading(false);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const det = profile?.determinante_activa && stores.includes(profile.determinante_activa)
    ? profile.determinante_activa : stores[0] ?? null;

  async function setDet(d: string) {
    if (!session) return;
    await supabase.from("profiles").update({ determinante_activa: d }).eq("id", session.user.id);
    await load(session.user.id);
  }

  return (
    <AuthCtx.Provider value={{ session, loading, profile, stores, det, setDet, refresh: () => load(session?.user.id) }}>
      {children}
    </AuthCtx.Provider>
  );
}

export function useAuth() {
  const c = useContext(AuthCtx);
  if (!c) throw new Error("useAuth outside AuthProvider");
  return c;
}
