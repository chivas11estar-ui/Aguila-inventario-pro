import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import logo from "@/assets/avatar-aguila.png.asset.json";

export const Route = createFileRoute("/landing")({
  head: () => ({
    meta: [
      { title: "Águila Inventario Pro — PWA para Promotores de Autoservicio" },
      { name: "description", content: "Control de inventario multi-tienda, lotes FEFO, escáner por cámara, reportes Excel y soporte offline." },
    ],
  }),
  component: LandingPage,
});

const FEATURES = [
  { title: "Control FEFO Multi-Lote", desc: "Ordena automáticamente los lotes por fecha de caducidad próxima para reducir mermas." },
  { title: "Escáner Óptico en Cámara", desc: "Lectura rápida de códigos EAN-13, UPC y Code 128 con control de linterna desde tu celular." },
  { title: "Auditorías con Ajuste Real", desc: "Compara existencias teóricas vs. físicas y ajusta los lotes al instante con trazabilidad." },
  { title: "Reportes Excel de 4 Hojas", desc: "Exporta un libro profesional con Resumen, Prioridades, Inventario y Guía con un toque." },
  { title: "Multi-Tienda por Determinante", desc: "Cambia entre sucursales asignadas con aislamiento estricto por tienda." },
  { title: "Listo para PWA y Móvil", desc: "Instalable en Android, iOS y escritorio con caché local de inventario para zonas sin señal." },
];

function LandingPage() {
  return (
    <div className="min-h-screen bg-background">
      <header className="bg-hero text-primary-foreground py-14 px-4 rounded-b-3xl shadow-card">
        <div className="mx-auto max-w-3xl text-center space-y-4">
          <img src={logo.url} alt="Águila Inventario Pro" className="mx-auto h-24 w-24 rounded-full shadow-card ring-4 ring-white/30" />
          <h1 className="text-3xl sm:text-4xl font-extrabold">🦅 Águila Inventario Pro</h1>
          <p className="text-sm sm:text-base opacity-90 max-w-xl mx-auto">
            La plataforma ágil diseñada para promotores de autoservicio: recepción, relleno, traspasos, auditorías FEFO y reportes Excel sin complicaciones.
          </p>
          <div className="pt-2 flex flex-wrap justify-center gap-3">
            <Button asChild size="lg" variant="secondary" className="font-bold">
              <Link to="/">Iniciar sesión / Entrar a la app</Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="bg-transparent border-white/40 text-white hover:bg-white/10">
              <Link to="/privacy">Política de Privacidad</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-10 space-y-8">
        <section className="grid sm:grid-cols-2 gap-4">
          {FEATURES.map((item) => (
            <div key={item.title} className="rounded-2xl bg-card p-5 shadow-card space-y-1.5">
              <h2 className="font-extrabold text-primary">{item.title}</h2>
              <p className="text-sm text-muted-foreground">{item.desc}</p>
            </div>
          ))}
        </section>

        <footer className="text-center text-xs text-muted-foreground pt-4 border-t">
          © 2026 Águila Inventario Pro · <Link to="/privacy" className="underline">Aviso de Privacidad</Link>
        </footer>
      </main>
    </div>
  );
}
