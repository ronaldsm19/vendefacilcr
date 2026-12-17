"use client";

import { useState } from "react";
import { Download, Loader2, MessageCircle, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { STICKY_THEAD, TableScroll } from "@/components/admin/TableToolbar";
import { formatCRTime, type PeriodRange } from "@/lib/workPeriod";
import { money, payRateLabel } from "@/lib/payroll";
import { dayShort, hoursClock, hoursDecimal, percent, rangeText, type PayrollReportEmployee } from "@/lib/payrollReport";

/** Descarga un PDF de la planilla y devuelve el archivo (para compartirlo desde el teléfono). */
export async function fetchPayrollPdf(range: PeriodRange, staffUserId?: string): Promise<File> {
  const qs = new URLSearchParams({ from: range.from.toISOString(), to: range.to.toISOString(), format: "pdf" });
  if (staffUserId) qs.set("staffUserId", staffUserId);
  const res = await fetch(`/api/admin/payroll/report?${qs}`);
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error ?? "No se pudo generar el PDF");
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "planilla.pdf";
  return new File([await res.blob()], name, { type: "application/pdf" });
}

export function saveFile(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Boleta de pago de una persona para el período elegido: lo mismo que va en el PDF (cada día con
 * entrada, salida, horas, monto y observaciones, más el 10 % y los totales), y los dos botones
 * para entregarla: descargar o mandar por WhatsApp.
 */
export default function PayslipDialog({
  employee,
  range,
  serviceTotal,
  onClose,
}: {
  employee: PayrollReportEmployee;
  range: PeriodRange;
  serviceTotal: number;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState<"" | "pdf" | "wa" | "share">("");
  const [error, setError] = useState("");
  const e = employee;
  const canShareFiles = typeof navigator !== "undefined" && typeof navigator.canShare === "function"
    && navigator.canShare({ files: [new File([""], "x.pdf", { type: "application/pdf" })] });

  async function download() {
    setBusy("pdf");
    setError("");
    try {
      saveFile(await fetchPayrollPdf(range, e.staffUserId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo generar la boleta");
    } finally {
      setBusy("");
    }
  }

  /** Abre WhatsApp con el resumen y el enlace a la boleta en PDF (vence en siete días). */
  async function whatsapp() {
    setBusy("wa");
    setError("");
    // La ventana se abre antes de esperar al servidor: si se abre después, el navegador la bloquea.
    const win = window.open("", "_blank");
    try {
      const res = await fetch("/api/admin/payroll/report/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ staffUserId: e.staffUserId, from: range.from.toISOString(), to: range.to.toISOString() }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "No se pudo preparar la boleta");
      const url = `https://wa.me/${body.phone ?? ""}?text=${encodeURIComponent(body.text)}`;
      if (win) win.location.href = url;
      else window.location.href = url;
    } catch (err) {
      win?.close();
      setError(err instanceof Error ? err.message : "No se pudo preparar la boleta");
    } finally {
      setBusy("");
    }
  }

  /** En el teléfono: comparte el PDF mismo (WhatsApp lo adjunta como documento). */
  async function shareFile() {
    setBusy("share");
    setError("");
    try {
      const file = await fetchPayrollPdf(range, e.staffUserId);
      await navigator.share({ files: [file], title: file.name });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setError(err instanceof Error ? err.message : "No se pudo compartir");
      }
    } finally {
      setBusy("");
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Boleta de {e.name}</DialogTitle>
          <DialogDescription>{rangeText(range.from, range.to)} · {payRateLabel(e.pay)}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 px-6 pb-6 pt-2">
          {e.shifts.length === 0 ? (
            <p className="rounded-xl bg-brand-muted/50 px-4 py-3 text-sm text-brand-dark/70">No marcó jornadas cerradas en estas fechas.</p>
          ) : (
            <div className="rounded-xl border border-brand-muted">
              <TableScroll contained className="max-h-[45dvh]">
                <table className="w-full min-w-[520px] text-sm">
                  <thead className={STICKY_THEAD}>
                    <tr className="text-xs uppercase text-brand-dark/50">
                      <th className="px-3 py-2 text-left">Fecha</th>
                      <th className="px-3 py-2 text-left">Entrada</th>
                      <th className="px-3 py-2 text-left">Salida</th>
                      <th className="px-3 py-2 text-right">Horas</th>
                      <th className="px-3 py-2 text-right">A pagar</th>
                      <th className="px-3 py-2 text-left">Observaciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {e.shifts.map((s) => (
                      <tr key={s._id} className="border-t border-brand-muted/60">
                        <td className="whitespace-nowrap px-3 py-2 tabular-nums">{dayShort(s.day)}</td>
                        <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formatCRTime(new Date(s.startedAt))}</td>
                        <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formatCRTime(new Date(s.endedAt))}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{hoursClock(s.minutes)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{s.amount === null ? "—" : money(s.amount)}</td>
                        <td className="px-3 py-2 text-xs text-brand-dark/60">{[s.note, s.paid ? "Ya pagado" : ""].filter(Boolean).join(" · ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            </div>
          )}

          <div className="rounded-xl bg-brand-muted/40 px-4 py-3 text-sm text-brand-dark/80">
            <p className="font-semibold text-brand-dark">10 % de servicio</p>
            {e.receivesService ? (
              <p>Se cobraron {money(serviceTotal)} de servicio. Le toca el {percent(e.serviceShare)} del tiempo: <b>{money(e.serviceAmount)}</b>.</p>
            ) : (
              <p>No recibe parte del 10 %. Se activa en su tarifa (botón del lápiz).</p>
            )}
          </div>

          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-brand-muted p-3">
              <dt className="text-xs text-brand-dark/50">Horas</dt>
              <dd className="font-bold text-brand-dark">{hoursClock(e.minutes)} <span className="text-xs font-normal text-brand-dark/50">({hoursDecimal(e.minutes)})</span></dd>
            </div>
            <div className="rounded-xl border border-brand-muted p-3">
              <dt className="text-xs text-brand-dark/50">Por horas</dt>
              <dd className="font-bold text-brand-dark">{money(e.hoursAmount)}</dd>
            </div>
            <div className="rounded-xl border border-brand-muted p-3">
              <dt className="text-xs text-brand-dark/50">10 %</dt>
              <dd className="font-bold text-brand-dark">{money(e.serviceAmount)}</dd>
            </div>
            <div className="rounded-xl bg-brand-dark p-3 text-white">
              <dt className="text-xs text-white/70">Total a pagar</dt>
              <dd className="font-bold">{money(e.total)}</dd>
            </div>
          </dl>
          {e.openShifts > 0 && (
            <p className="text-xs text-amber-700">Tiene una jornada sin cerrar en estas fechas: no cuenta hasta que se cierre.</p>
          )}
          {!e.phone && <p className="text-xs text-brand-dark/50">No tiene teléfono guardado: WhatsApp te va a pedir elegir el contacto.</p>}
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="cancel" onClick={onClose}>Cerrar</Button>
            {canShareFiles && (
              <Button type="button" variant="secondary" onClick={shareFile} disabled={busy !== ""}>
                {busy === "share" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Share2 className="mr-2 h-4 w-4" />} Compartir PDF
              </Button>
            )}
            <Button type="button" variant="secondary" onClick={download} disabled={busy !== ""}>
              {busy === "pdf" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />} Descargar PDF
            </Button>
            <Button type="button" onClick={whatsapp} disabled={busy !== ""}>
              {busy === "wa" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <MessageCircle className="mr-2 h-4 w-4" />} Enviar por WhatsApp
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
