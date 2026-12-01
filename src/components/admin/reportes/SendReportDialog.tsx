"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FileText, Loader2 } from "lucide-react";
import { soldLabel, type ProductReport, type SupplierAccount } from "@/lib/productReport";
import { colones, downloadBlob, fetchReportPdf, sendReportEmail, whatsappNumber, type PdfRequest } from "./reportClient";

type Channel = "correo" | "whatsapp" | "descargar";

const CHANNELS: { id: Channel; label: string }[] = [
  { id: "correo", label: "Correo" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "descargar", label: "Solo descargar" },
];

/**
 * Mandar el reporte: la liquidación de un proveedor (`account`) o el reporte general. Por correo
 * sale desde el servidor con el PDF adjunto; por WhatsApp se comparte el archivo desde el
 * teléfono, o se descarga y se abre el chat en la computadora.
 */
export default function SendReportDialog({
  report,
  account,
  includeSuppliers,
  onClose,
  onSent,
}: {
  report: ProductReport;
  /** null = reporte general. */
  account: SupplierAccount | null;
  includeSuppliers: boolean;
  onClose: () => void;
  /** El correo salió bien: el proveedor quedó con ese correo guardado. */
  onSent?: () => void;
}) {
  const range = report.rangeLabel.charAt(0).toLowerCase() + report.rangeLabel.slice(1);
  const [channel, setChannel] = useState<Channel>("correo");
  const [to, setTo] = useState(account?.email ?? "");
  const [message, setMessage] = useState(
    account
      ? `Hola, ${account.name}. Le paso el detalle de lo que se vendió de sus productos (${range}) y el monto que le corresponde. Cualquier duda me avisa.`
      : `Hola. Te paso el reporte de ventas por producto (${range}).`
  );
  const [hidePrices, setHidePrices] = useState(true);
  const [copyToMe, setCopyToMe] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const request: PdfRequest = {
    filters: report.filters,
    ...(account ? { supplierId: account.supplierId, hidePrices } : { includeSuppliers }),
  };
  const units = account ? account.items.filter((i) => !i.byWeight).reduce((s, i) => s + i.sold, 0) : report.totals.units;
  const kg = account ? account.items.filter((i) => i.byWeight).reduce((s, i) => s + i.sold, 0) : report.totals.kg;

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setError("");
    setDone("");
    try {
      setDone(await action());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Algo salió mal. Probá de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  function viewPdf() {
    // La pestaña se abre antes de pedir el PDF: después de la espera el navegador la bloquearía.
    const tab = window.open("", "_blank");
    run(async () => {
      try {
        const { blob } = await fetchReportPdf(request);
        const url = URL.createObjectURL(blob);
        if (tab) tab.location.href = url;
        else window.location.href = url;
        return "";
      } catch (err) {
        tab?.close();
        throw err;
      }
    });
  }

  function submit() {
    if (channel === "correo") {
      run(async () => {
        const sent = await sendReportEmail({ ...request, to, message, copyToMe });
        onSent?.();
        return `Listo: se mandó a ${sent.to}${sent.copy ? `, con copia a ${sent.copy}` : ""}.`;
      });
      return;
    }
    if (channel === "descargar") {
      run(async () => {
        const { blob, filename } = await fetchReportPdf(request);
        downloadBlob(blob, filename);
        return "Listo: el PDF quedó en tus descargas.";
      });
      return;
    }
    run(async () => {
      const { blob, filename } = await fetchReportPdf(request);
      const file = new File([blob], filename, { type: "application/pdf" });
      if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], text: message });
          return "Listo: elegí WhatsApp en la lista para mandarlo.";
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") return "";
        }
      }
      downloadBlob(blob, filename);
      const phone = whatsappNumber(account?.phone ?? "");
      window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`, "_blank", "noopener");
      return "El PDF quedó en tus descargas y se abrió WhatsApp con el mensaje: adjuntá el archivo en el chat.";
    });
  }

  const sendLabel = channel === "correo" ? "Enviar" : channel === "whatsapp" ? "Compartir" : "Descargar";

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{account ? `Enviar a ${account.name}` : "Enviar el reporte"}</DialogTitle>
          <DialogDescription>
            {account
              ? "Le llega el PDF con lo que se vendió de sus productos y cuánto le toca."
              : "Se manda el PDF del reporte con los filtros que elegiste."}
          </DialogDescription>
        </DialogHeader>

        <div className="px-6 pb-6 pt-2 space-y-5">
          <div className="flex items-center gap-3 rounded-xl border border-brand-muted p-3">
            <FileText className="h-7 w-7 shrink-0 text-brand-dark/70" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-brand-dark">{account ? "Liquidación del proveedor" : "Reporte de ventas por producto"}</p>
              <p className="text-xs text-brand-dark/60">{report.rangeLabel} · {soldLabel(units, kg)} vendido</p>
            </div>
            {account?.hasConsignment && (
              <div className="text-right">
                <p className="text-xs text-brand-dark/60">A pagar</p>
                <p className="font-brand text-lg font-bold text-brand-dark">{colones(account.payable)}</p>
              </div>
            )}
          </div>

          <div>
            <p className="mb-2 text-sm font-semibold text-brand-dark">Cómo lo mandás</p>
            <div className="grid grid-cols-3 gap-2">
              {CHANNELS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={channel === c.id}
                  onClick={() => { setChannel(c.id); setError(""); setDone(""); }}
                  className={`h-11 rounded-xl border text-sm font-semibold transition-colors cursor-pointer ${
                    channel === c.id
                      ? "gradient-bg text-white border-transparent"
                      : "bg-white text-brand-dark/70 border-brand-muted hover:border-brand-pink/40"
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          {channel === "correo" && (
            <div>
              <label htmlFor="report-send-to" className="mb-1 block text-sm font-semibold text-brand-dark">
                {account ? "Correo del proveedor" : "Correo de quien lo recibe"}
              </label>
              <input
                id="report-send-to"
                type="email"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="nombre@correo.com"
                className="w-full rounded-xl border border-brand-muted px-3 py-2.5 text-sm focus:border-brand-pink focus:outline-none"
              />
              {account && (
                <p className="mt-1 text-xs text-brand-dark/60">Queda guardado en la ficha del proveedor para la próxima vez.</p>
              )}
            </div>
          )}

          {channel !== "descargar" && (
            <div>
              <label htmlFor="report-send-message" className="mb-1 block text-sm font-semibold text-brand-dark">Mensaje</label>
              <textarea
                id="report-send-message"
                rows={4}
                maxLength={1000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="w-full resize-none rounded-xl border border-brand-muted px-3 py-2.5 text-sm leading-relaxed focus:border-brand-pink focus:outline-none"
              />
            </div>
          )}

          {(account || channel === "correo") && (
            <div className="space-y-3 rounded-xl bg-brand-muted/60 p-4">
              {account && (
                <label className="flex cursor-pointer items-start gap-3">
                  <input type="checkbox" checked={hidePrices} onChange={(e) => setHidePrices(e.target.checked)} className="mt-0.5 h-5 w-5 accent-brand-pink" />
                  <span>
                    <span className="block text-sm font-semibold text-brand-dark">No mostrar mi precio de venta</span>
                    <span className="block text-xs text-brand-dark/60">El proveedor solo ve cuánto se vendió y cuánto se le paga.</span>
                  </span>
                </label>
              )}
              {channel === "correo" && (
                <label className="flex cursor-pointer items-start gap-3">
                  <input type="checkbox" checked={copyToMe} onChange={(e) => setCopyToMe(e.target.checked)} className="mt-0.5 h-5 w-5 accent-brand-pink" />
                  <span>
                    <span className="block text-sm font-semibold text-brand-dark">Mandarme una copia</span>
                    <span className="block text-xs text-brand-dark/60">Al correo del negocio.</span>
                  </span>
                </label>
              )}
            </div>
          )}

          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          {done && <p role="status" className="rounded-xl bg-green-50 px-3 py-2 text-sm text-green-800">{done}</p>}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="cancel" onClick={onClose}>{done ? "Cerrar" : "Volver"}</Button>
            <Button type="button" variant="secondary" onClick={viewPdf} disabled={busy}>Ver el PDF</Button>
            <Button type="button" onClick={submit} disabled={busy || (channel === "correo" && !to.trim())}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
              {sendLabel}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
