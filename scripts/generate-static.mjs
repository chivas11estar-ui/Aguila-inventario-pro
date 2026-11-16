import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const serverEntryPath = path.join(rootDir, ".output", "server", "index.mjs");
const publicDir = path.join(rootDir, ".output", "public");
const distDir = path.join(rootDir, "dist");

if (!fs.existsSync(serverEntryPath)) {
  throw new Error(`No se encontró el servidor compilado en: ${serverEntryPath}`);
}

const serverModule = await import(pathToFileURL(serverEntryPath).href);
const server = serverModule.default ?? serverModule;

const ROUTES = [
  { route: "/", outFile: "index.html" },
  { route: "/landing", outFile: path.join("landing", "index.html") },
  { route: "/privacy", outFile: path.join("privacy", "index.html") },
  { route: "/reset-password", outFile: path.join("reset-password", "index.html") },
];

for (const { route, outFile } of ROUTES) {
  const req = new Request(`https://aguilainventario.netlify.app${route}`);
  const res = await server.fetch(req, {}, { waitUntil: () => {} });
  if (!res.ok) {
    throw new Error(`Error pre-renderizando ${route}: HTTP ${res.status}`);
  }
  const html = await res.text();
  const targetPath = path.join(publicDir, outFile);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, html, "utf8");
  console.log(`✅ Generado ${outFile} (${html.length} bytes)`);
}

fs.rmSync(distDir, { recursive: true, force: true });
fs.cpSync(publicDir, distDir, { recursive: true, force: true });
console.log(`✅ Copiado bundle estático completo a dist/`);
