import type { Metadata } from "next";
import { linkReviewView } from "@/server/services/mensualidad";
import { ReviewLinkActions } from "./ReviewLinkActions";
import { formatCRC } from "@/lib/billing";

/**
 * Página del enlace del correo "Comprobante por revisar". Abrirla no aprueba nada (los correos y
 * antivirus abren los enlaces solos): muestra el comprobante y pide confirmar con un botón.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Revisar pago · Ennea",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const DONE_TEXT = {
  approved: "Este pago ya se aprobó.",
  rejected: "Este comprobante ya se rechazó.",
  closed: "Este comprobante ya no está esperando revisión.",
} as const;

export default async function RevisarPagoPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ accion?: string }>;
}) {
  const { token } = await params;
  const { accion } = await searchParams;
  const view = await linkReviewView(token).catch(() => ({ state: "invalid" as const }));

  return (
    <main className="min-h-screen bg-brand-muted/40 flex items-center justify-center p-6">
      <div className="w-full max-w-lg bg-white rounded-3xl card-shadow p-6 sm:p-8 space-y-6">
        {view.state === "invalid" && (
          <div className="space-y-2 text-center">
            <h1 className="font-brand text-2xl font-bold text-brand-dark">Enlace no válido</h1>
            <p className="text-sm text-brand-dark/70">Este enlace no existe o ya venció. Revisá el pago desde el panel de Ennea.</p>
          </div>
        )}
        {view.state === "done" && (
          <div className="space-y-2 text-center">
            <p className="text-xs uppercase tracking-wide text-brand-dark/45">{view.tenantName} · {view.period}</p>
            <h1 className="font-brand text-2xl font-bold text-brand-dark">{DONE_TEXT[view.result]}</h1>
            <p className="text-sm text-brand-dark/70">No hay nada más que hacer con este enlace.</p>
          </div>
        )}
        {view.state === "pending" && (
          <>
            <div className="space-y-1">
              <p className="text-xs uppercase tracking-wide text-brand-dark/45">Comprobante por revisar</p>
              <h1 className="font-brand text-2xl font-bold text-brand-dark">{view.tenantName}</h1>
              <p className="text-sm text-brand-dark/70">Mensualidad de {view.period} · vence el {view.dueDate}</p>
            </div>
            <dl className="rounded-xl border border-brand-muted divide-y divide-brand-muted text-sm">
              {[
                ["Monto", formatCRC(view.amount)],
                ["Fecha del pago", view.paidOn],
                ["Método", view.method],
                ...(view.reference ? [["Referencia", view.reference]] : []),
                ...(view.note ? [["Nota", view.note]] : []),
                ["Lo subió", view.uploadedBy],
              ].map(([label, value]) => (
                <div key={label} className="flex items-start justify-between gap-4 px-4 py-2.5">
                  <dt className="text-brand-dark/60">{label}</dt>
                  <dd className="text-brand-dark text-right break-words">{value}</dd>
                </div>
              ))}
            </dl>
            {view.fileUrl && (view.isPdf ? (
              <a href={view.fileUrl} target="_blank" rel="noreferrer" className="block text-center text-sm font-semibold text-brand-dark underline">
                Abrir el comprobante (PDF)
              </a>
            ) : (
              <a href={view.fileUrl} target="_blank" rel="noreferrer" className="block">
                {/* eslint-disable-next-line @next/next/no-img-element -- URL firmada y temporal del almacén privado */}
                <img src={view.fileUrl} alt="Comprobante de pago" className="w-full max-h-[28rem] object-contain rounded-xl border border-brand-muted" />
              </a>
            ))}
            <ReviewLinkActions token={token} initial={accion === "rechazar" ? "rechazar" : "aprobar"} />
          </>
        )}
      </div>
    </main>
  );
}
