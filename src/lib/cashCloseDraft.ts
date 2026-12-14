/**
 * Borrador del cierre de caja que se está llenando (arqueo, "Dejo en caja", datáfono, SINPE, notas).
 * Se guarda en la caja abierta, en el servidor, mientras se escribe: así salir a cobrar una comanda,
 * recargar o seguir desde otra computadora no borra lo contado. Al cerrar el día deja de valer.
 */
export const CASH_CLOSE_DRAFT_EVENT = "cash-close-draft-update";

export interface CashCloseDraftFields {
  counts: Record<string, number>;
  cashLeft: number;
  cashLeftTouched: boolean;
  notes: string;
  cardReported: string;
  cardNote: string;
  sinpeReported: string;
  sinpeNote: string;
}

const TEXT_MAX = 500;

/** Si el borrador tiene algo escrito (uno vacío no se guarda ni se marca en el menú). */
export function draftHasContent(d: CashCloseDraftFields): boolean {
  return Object.values(d.counts).some((n) => Number(n) > 0)
    || d.cashLeftTouched
    || [d.notes, d.cardReported, d.cardNote, d.sinpeReported, d.sinpeNote].some((s) => s.trim() !== "");
}

/** Limpia lo que llega del navegador: solo números enteros y textos cortos. */
export function sanitizeDraft(raw: unknown): CashCloseDraftFields | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const counts: Record<string, number> = {};
  if (r.counts && typeof r.counts === "object") {
    for (const [k, v] of Object.entries(r.counts as Record<string, unknown>).slice(0, 30)) {
      if (!/^\d{1,6}$/.test(k)) continue;
      const n = Math.floor(Number(v));
      if (Number.isFinite(n) && n > 0 && n < 1_000_000) counts[k] = n;
    }
  }
  const str = (v: unknown) => (typeof v === "string" ? v.slice(0, TEXT_MAX) : "");
  const cashLeft = Math.max(0, Math.floor(Number(r.cashLeft) || 0));
  return {
    counts,
    cashLeft: Number.isFinite(cashLeft) ? Math.min(cashLeft, 1_000_000_000) : 0,
    cashLeftTouched: r.cashLeftTouched === true,
    notes: str(r.notes),
    cardReported: str(r.cardReported),
    cardNote: str(r.cardNote),
    sinpeReported: str(r.sinpeReported),
    sinpeNote: str(r.sinpeNote),
  };
}

/** Avisa al menú que el borrador cambió (se guardó o se borró) para que actualice el "1". */
export function notifyCashCloseDraftChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CASH_CLOSE_DRAFT_EVENT));
}
