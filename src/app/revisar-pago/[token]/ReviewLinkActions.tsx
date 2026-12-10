"use client";

import { useState } from "react";

type Mode = "aprobar" | "rechazar";

export function ReviewLinkActions({ token, initial }: { token: string; initial: Mode }) {
  const [mode, setMode] = useState<Mode>(initial);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<null | { result: "approved" | "rejected"; reactivated: boolean }>(null);

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/pagos/revision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, action: mode, reason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "No se pudo guardar. Probá de nuevo.");
      setDone(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar. Probá de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className={`rounded-xl px-4 py-3 text-sm font-medium ${done.result === "approved" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"}`}>
        {done.result === "approved"
          ? `Pago aprobado. Al negocio le llegó el correo de "Pago verificado".${done.reactivated ? " El negocio se reactivó." : ""}`
          : "Comprobante rechazado. El negocio ve el motivo y puede subir otro."}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {mode === "rechazar" && (
        <label className="block space-y-1.5">
          <span className="text-sm font-medium text-brand-dark">Motivo del rechazo (lo ve el negocio)</span>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={300}
            rows={3}
            className="w-full rounded-xl border border-brand-muted px-3 py-2 text-sm"
            placeholder="Ej.: el monto no coincide, no se ve la referencia…"
          />
        </label>
      )}
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-col sm:flex-row gap-2">
        {mode === "aprobar" ? (
          <>
            <button type="button" disabled={busy} onClick={submit} className="flex-1 rounded-full bg-emerald-700 px-5 py-3 text-sm font-bold text-white disabled:opacity-60">
              {busy ? "Aprobando…" : "Confirmar: aprobar el pago"}
            </button>
            <button type="button" disabled={busy} onClick={() => setMode("rechazar")} className="rounded-full border border-red-700 px-5 py-3 text-sm font-bold text-red-700">
              Rechazar
            </button>
          </>
        ) : (
          <>
            <button type="button" disabled={busy || reason.trim().length < 3} onClick={submit} className="flex-1 rounded-full bg-red-700 px-5 py-3 text-sm font-bold text-white disabled:opacity-60">
              {busy ? "Rechazando…" : "Confirmar: rechazar"}
            </button>
            <button type="button" disabled={busy} onClick={() => setMode("aprobar")} className="rounded-full border border-brand-muted px-5 py-3 text-sm font-bold text-brand-dark">
              Mejor aprobar
            </button>
          </>
        )}
      </div>
    </div>
  );
}
