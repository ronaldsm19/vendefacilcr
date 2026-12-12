/**
 * Borrador del cierre de caja que se está llenando (arqueo, "Dejo en caja", datáfono, SINPE, notas).
 * Se guarda en este navegador mientras se escribe, para que salir a cobrar una comanda o a corregir
 * una venta y volver no borre lo contado. Va atado a la caja abierta: al cerrar el día, o si se abre
 * otra caja, deja de valer. El menú lateral lo marca como "cierre en curso".
 */
export const CASH_CLOSE_DRAFT_EVENT = "cash-close-draft-update";

export interface CashCloseDraft {
  v: 1;
  /** Caja abierta (CashSession._id) a la que pertenece. */
  sessionId: string;
  savedAt: string;
  counts: Record<string, number>;
  cashLeft: number;
  cashLeftTouched: boolean;
  notes: string;
  cardReported: string;
  cardNote: string;
  sinpeReported: string;
  sinpeNote: string;
}

const key = (tenant: string) => `cash_close_draft_${tenant}`;

/** Si el borrador tiene algo escrito (un borrador vacío no se guarda ni se marca). */
export function draftHasContent(d: Omit<CashCloseDraft, "v" | "sessionId" | "savedAt">): boolean {
  return Object.values(d.counts).some((n) => Number(n) > 0)
    || d.cashLeftTouched
    || [d.notes, d.cardReported, d.cardNote, d.sinpeReported, d.sinpeNote].some((s) => s.trim() !== "");
}

export function readCashCloseDraft(tenant: string): CashCloseDraft | null {
  try {
    const raw = localStorage.getItem(key(tenant));
    if (!raw) return null;
    const d = JSON.parse(raw) as CashCloseDraft;
    if (d?.v !== 1 || typeof d.sessionId !== "string" || !d.counts || typeof d.counts !== "object") return null;
    return {
      ...d,
      cashLeft: Number(d.cashLeft) || 0,
      cashLeftTouched: Boolean(d.cashLeftTouched),
      notes: String(d.notes ?? ""),
      cardReported: String(d.cardReported ?? ""),
      cardNote: String(d.cardNote ?? ""),
      sinpeReported: String(d.sinpeReported ?? ""),
      sinpeNote: String(d.sinpeNote ?? ""),
    };
  } catch {
    return null;
  }
}

export function saveCashCloseDraft(tenant: string, draft: Omit<CashCloseDraft, "v" | "savedAt">) {
  try {
    if (!draftHasContent(draft)) {
      clearCashCloseDraft(tenant);
      return;
    }
    const prev = localStorage.getItem(key(tenant));
    localStorage.setItem(key(tenant), JSON.stringify({ v: 1, savedAt: new Date().toISOString(), ...draft }));
    if (!prev) window.dispatchEvent(new Event(CASH_CLOSE_DRAFT_EVENT));
  } catch {}
}

export function clearCashCloseDraft(tenant: string) {
  try {
    if (localStorage.getItem(key(tenant)) == null) return;
    localStorage.removeItem(key(tenant));
    window.dispatchEvent(new Event(CASH_CLOSE_DRAFT_EVENT));
  } catch {}
}
