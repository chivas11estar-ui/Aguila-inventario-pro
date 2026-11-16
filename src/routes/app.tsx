import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Boxes, PackagePlus, PackageMinus, ClipboardCheck, BarChart3, Settings, Wifi, WifiOff } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { fetchInventory, totalCajas } from "@/lib/inventory";
import { buildMotivationalPhrase, fetchWeatherSummary, getSantoDelDia, type WeatherInfo } from "@/lib/weather-phrases";
import logo from "@/assets/avatar-aguila.png.asset.json";

export const Route = createFileRoute("/app")({
  ssr: false,
  head: () => ({ meta: [
    { title: "Mi tienda — Águila Inventario Pro" },
    { name: "description", content: "Inventario de tu tienda en tiempo real." },
    { property: "og:title", content: "Mi tienda — Águila Inventario Pro" },
    { property: "og:description", content: "Inventario de tu tienda en tiempo real." },
  ] }),
  component: AppLayout,
});

const NAV = [
  { to: "/app", label: "Inventario", icon: Boxes },
  { to: "/app/recepcion", label: "Entrada", icon: PackagePlus },
  { to: "/app/salida", label: "Relleno", icon: PackageMinus },
  { to: "/app/auditoria", label: "Auditoría", icon: ClipboardCheck },
  { to: "/app/analisis", label: "Análisis", icon: BarChart3 },
  { to: "/app/sistema", label: "Sistema", icon: Settings },
] as const;

function AppLayout() {
  const { session, loading, profile, det } = useAuth();
  const nav = useNavigate();
  const [online, setOnline] = useState(typeof navigator !== "undefined" ? navigator.onLine : true);
  const [weather, setWeather] = useState<WeatherInfo | null>(null);

  const { data: products = [] } = useQuery({
    queryKey: ["inv", det],
    queryFn: () => fetchInventory(det!),
    enabled: Boolean(session && det),
  });

  useEffect(() => { if (!loading && !session) nav({ to: "/" }); }, [loading, session, nav]);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    fetchWeatherSummary().then(setWeather).catch(() => {});
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  if (loading || !session) return <div className="min-h-screen grid place-items-center text-muted-foreground">Cargando…</div>;

  const stockCount = products.filter((p) => totalCajas(p) > 0).length;
  const outOfStockCount = products.filter((p) => totalCajas(p) <= 0).length;
  const phrase = buildMotivationalPhrase({
    userName: profile?.nombre_promotor || profile?.email || "Promotor",
    weatherLabel: weather?.label ?? null,
    tempC: weather?.temperature ?? null,
    saint: getSantoDelDia(),
    stockCount: products.length > 0 ? stockCount : null,
    outOfStockCount: products.length > 0 ? outOfStockCount : null,
  });

  return (
    <div className="min-h-screen pb-24">
      <header className="bg-hero text-primary-foreground px-4 pt-5 pb-7 rounded-b-3xl shadow-card space-y-3">
        <div className="mx-auto max-w-3xl flex items-center gap-3">
          <img src={logo.url} alt="" className="h-11 w-11 rounded-full ring-2 ring-primary-foreground/40" />
          <div className="flex-1 min-w-0">
            <p className="text-xs opacity-80">Hola, {profile?.nombre_promotor || profile?.email}</p>
            <p className="font-extrabold text-lg leading-tight">Tienda {det ?? "—"}</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {weather && (
              <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold backdrop-blur">
                {weather.emoji} {weather.temperature}°C
              </span>
            )}
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold flex items-center gap-1 ${online ? "bg-emerald-500/25" : "bg-amber-500/35"}`}>
              {online ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              {online ? "En línea" : "Offline"}
            </span>
          </div>
        </div>
        <div className="mx-auto max-w-3xl">
          <p className="rounded-full bg-white/15 px-3.5 py-1.5 text-center text-xs font-semibold italic backdrop-blur">
            "{phrase}"
          </p>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 -mt-3">
        {det ? <Outlet /> : <p className="mt-8 text-center text-muted-foreground">Agrega una determinante en Sistema.</p>}
      </main>
      <nav className="fixed bottom-0 inset-x-0 border-t bg-card/95 backdrop-blur">
        <div className="mx-auto max-w-3xl grid grid-cols-6">
          {NAV.map(({ to, label, icon: Icon }) => (
            <Link key={to} to={to} activeOptions={{ exact: true }}
              className="flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-semibold text-muted-foreground"
              activeProps={{ className: "text-primary" }}>
              <Icon className="h-5 w-5" />{label}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
