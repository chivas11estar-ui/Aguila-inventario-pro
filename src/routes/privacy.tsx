import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Aviso de Privacidad — Águila Inventario Pro" },
      { name: "description", content: "Política de privacidad y resguardo de datos de Águila Inventario Pro." },
    ],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <main className="min-h-screen bg-background py-10 px-4">
      <div className="mx-auto max-w-2xl rounded-3xl bg-card p-6 sm:p-8 shadow-card space-y-5">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-2xl font-extrabold text-primary">Aviso de Privacidad</h1>
          <Button asChild variant="secondary" size="sm">
            <Link to="/">Volver al inicio</Link>
          </Button>
        </div>
        <p className="text-xs italic text-muted-foreground">Última actualización: Noviembre 2026</p>

        <p className="text-sm leading-relaxed">
          En <strong>Águila Inventario Pro</strong> nos tomamos en serio la privacidad y seguridad de tu información. Este documento explica cómo recopilamos, usamos y protegemos tus datos operativos en tienda.
        </p>

        <section className="space-y-2">
          <h2 className="font-bold text-primary">1. Datos que recopilamos</h2>
          <ul className="list-disc pl-5 text-sm space-y-1 text-muted-foreground">
            <li><strong className="text-foreground">Información de cuenta:</strong> Correo electrónico, nombre del promotor y códigos de determinante de tienda.</li>
            <li><strong className="text-foreground">Datos de inventario:</strong> Movimientos de entrada, salidas de relleno, traslados entre bodegas, lotes, caducidades y auditorías físicas.</li>
            <li><strong className="text-foreground">Ubicación aproximada (opcional):</strong> Coordenadas consultadas únicamente para mostrar el clima local en tu turno.</li>
            <li><strong className="text-foreground">Cámara (bajo demanda):</strong> Acceso temporal al abrir el escáner óptico de códigos de barras; no se graban ni almacenan imágenes o videos.</li>
          </ul>
        </section>

        <section className="space-y-2">
          <h2 className="font-bold text-primary">2. Seguridad y aislamiento por determinante</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            El acceso a los registros está protegido por políticas de seguridad por fila (RLS) y funciones transaccionales en servidor para garantizar que cada promotor solo consulte y modifique las tiendas asignadas a su cuenta.
          </p>
        </section>
      </div>
    </main>
  );
}
