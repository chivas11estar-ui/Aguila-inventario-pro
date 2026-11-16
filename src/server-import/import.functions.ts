import { createServerFn } from "@tanstack/react-start";
// TEMPORARY one-off import of the Firebase export. Deleted after use.
export const runImport = createServerFn({ method: "POST" }).handler(async () => {
  const stmts: string[] = (await import("./data.json")).default as string[];
  const { default: pg } = await import("postgres").catch(() => ({ default: null as never }));
  return { n: stmts.length, pg: !!pg };
});
