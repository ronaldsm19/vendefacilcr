"use client";

import { useState } from "react";
import { Download, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS, type PaymentMethod } from "@/lib/supplierDelivery";
import { crDayKey } from "@/lib/productReport";
import { downloadPdf } from "@/components/admin/downloadPdf";
import type { DeliveryDTO } from "@/server/services/supplierDeliveries";
import { colones, crDateShort, qtyText, STATUS_CLASS } from "./deliveryText";

const inputClass = "w-full rounded-xl border border-brand-muted px-3 py-2.5 text-sm focus:border-brand-pink focus:outline-none";

/**
 * Pagos de una entrega: lo que vale, lo pagado y lo que falta, la lista de pagos (se pueden borrar
 * si se anotaron por error) y el formulario para anotar uno nuevo.
 */
export default function DeliveryPaymentsDialog({
  delivery,
  supplierName,
  byWeight,
  onChanged,
  onClose,
}: {
  delivery: DeliveryDTO;
  supplierName: string;
  byWeight: boolean;
  onChanged: (next: DeliveryDTO) => void;
  onClose: () => void;
}) {
  const d = delivery;
  const today = crDayKey(new Date());
  const [form, setForm] = useState({ amount: String(d.balance || ""), date: today, method: "efectivo" as PaymentMethod, note: "", asExpense: false });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);

  async function save() {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/supplier-deliveries/${d._id}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, amount: Number(form.amount) }),
      });
      const body = await res.json().catch(() => null) as { delivery?: DeliveryDTO; error?: string } | null;
      if (!res.ok || !body?.delivery) throw new Error(body?.error ?? "No se pudo anotar el pago.");
      onChanged(body.delivery);
      setForm({ ...form, amount: String(body.delivery.balance || ""), note: "" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo anotar el pago.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(paymentId: string) {
    if (pendingDelete !== paymentId) {
      setPendingDelete(paymentId);
      return;
    }
    setPendingDelete(null);
    setError("");
    const res = await fetch(`/api/admin/supplier-deliveries/${d._id}/payments/${paymentId}`, { method: "DELETE" });
    const body = await res.json().catch(() => null) as { delivery?: DeliveryDTO; error?: string } | null;
    if (!res.ok || !body?.delivery) {
      setError(body?.error ?? "No se pudo borrar el pago.");
      return;
    }
    onChanged(body.delivery);
    setForm((f) => ({ ...f, amount: String(body.delivery?.balance || "") }));
  }

  async function pdf() {
    setPdfBusy(true);
    setError("");
    try {
      await downloadPdf(`/api/admin/supplier-deliveries/${d._id}/pdf`, "entrega.pdf");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo generar el PDF");
    } finally {
      setPdfBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Pagos de la entrega</DialogTitle>
          <DialogDescription>
            {supplierName} · {d.productName} · {qtyText(d.quantity, byWeight)} del {crDateShort(d.date)}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 px-6 pb-6 pt-2">
          <dl className="grid grid-cols-3 gap-2 text-sm">
            <div className="rounded-xl border border-brand-muted p-3">
              <dt className="text-xs text-brand-dark/50">Valor</dt>
              <dd className="font-bold text-brand-dark">{colones(d.total)}</dd>
            </div>
            <div className="rounded-xl border border-brand-muted p-3">
              <dt className="text-xs text-brand-dark/50">Pagado</dt>
              <dd className="font-bold text-brand-dark">{colones(d.paid)}</dd>
            </div>
            <div className="rounded-xl bg-brand-dark p-3 text-white">
              <dt className="text-xs text-white/70">Por pagar</dt>
              <dd className="font-bold">{colones(d.balance)}</dd>
            </div>
          </dl>
          <p className="text-xs text-brand-dark/60">
            <span className={`mr-2 rounded-full px-2 py-0.5 font-semibold ${STATUS_CLASS[d.status]}`}>{PAYMENT_STATUS_LABELS[d.status]}</span>
            {colones(d.unitCost)} {byWeight ? "por kg" : "por unidad"} (el costo del producto el día de la entrega).
          </p>

          {d.payments.length > 0 && (
            <ul className="divide-y divide-brand-muted rounded-xl border border-brand-muted text-sm">
              {d.payments.map((p) => (
                <li key={p._id} className="flex items-center gap-3 px-3 py-2">
                  <span className="w-20 shrink-0 tabular-nums text-brand-dark/60">{crDateShort(p.date)}</span>
                  <span className="min-w-0 flex-1 truncate text-brand-dark">
                    {PAYMENT_METHOD_LABELS[p.method] ?? p.method}{p.note ? ` · ${p.note}` : ""}{p.asExpense ? " · en Gastos" : ""}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums text-brand-dark">{colones(p.amount)}</span>
                  {pendingDelete === p._id ? (
                    <button
                      type="button"
                      onClick={() => remove(p._id)}
                      onBlur={() => setPendingDelete(null)}
                      className="h-8 shrink-0 cursor-pointer rounded-lg bg-red-600 px-2.5 text-xs font-semibold text-white hover:bg-red-700"
                    >
                      ¿Borrar?
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => remove(p._id)}
                      aria-label={`Borrar el pago de ${colones(p.amount)} del ${crDateShort(p.date)}`}
                      className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg text-brand-dark/50 hover:bg-brand-muted hover:text-red-700"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {d.balance > 0 && (
            <form className="space-y-3 rounded-xl bg-brand-muted/40 p-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
              <p className="text-sm font-semibold text-brand-dark">Anotar un pago</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm font-medium text-brand-dark">Monto (₡)
                  <input className={`${inputClass} mt-1 bg-white`} type="number" inputMode="numeric" min={1} max={d.balance} required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
                </label>
                <label className="block text-sm font-medium text-brand-dark">Fecha
                  <input className={`${inputClass} mt-1 bg-white`} type="date" required max={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
                </label>
              </div>
              <label className="block text-sm font-medium text-brand-dark">Forma de pago
                <select className={`${inputClass} mt-1 bg-white`} value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as PaymentMethod })}>
                  {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
                </select>
              </label>
              <label className="block text-sm font-medium text-brand-dark">Nota <span className="font-normal text-brand-dark/60">· opcional</span>
                <input className={`${inputClass} mt-1 bg-white`} maxLength={200} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Número de comprobante, quién recibió…" />
              </label>
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" checked={form.asExpense} onChange={(e) => setForm({ ...form, asExpense: e.target.checked })} className="mt-0.5 h-5 w-5 accent-brand-pink" />
                <span>
                  <span className="block text-sm font-semibold text-brand-dark">Anotarlo también como gasto</span>
                  <span className="block text-xs text-brand-dark/60">Sale en Gastos y en Finanzas como materia prima. Si borrás el pago, se borra el gasto.</span>
                </span>
              </label>
              <div className="flex justify-end">
                <Button type="submit" disabled={saving || !form.amount}>
                  {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                  Anotar pago
                </Button>
              </div>
            </form>
          )}

          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="cancel" onClick={onClose}>Cerrar</Button>
            <Button type="button" variant="secondary" onClick={pdf} disabled={pdfBusy}>
              {pdfBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="mr-2 h-4 w-4" aria-hidden="true" />}
              Comprobante PDF
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
