import { createServerFn } from "@tanstack/react-start";
// TEMPORARY one-off import of the Firebase export. Deleted after use.
export const runImport = createServerFn({ method: "POST" }).handler(async () => {
  const D = (await import("./data.json")).default as unknown as Record<string, Record<string, unknown>[]>;
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const res: Record<string, number | string> = {};
  const cnt = await db.from("products").select("*", { count: "exact", head: true });
  if ((cnt.count ?? 0) > 0) return { skipped: "already imported" };
  await db.from("invitations").delete().eq("code", "AGUILA-2026");
  for (const t of ["legacy_users", "invitations", "catalog", "products", "lots", "movements", "audits"]) {
    const rows = D[t] ?? [];
    for (let i = 0; i < rows.length; i += 500) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (db.from(t as "lots") as any).insert(rows.slice(i, i + 500));
      if (error) { res[t] = `error: ${error.message}`; return res; }
    }
    res[t] = rows.length;
  }
  return res;
});
