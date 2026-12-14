"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useParams } from "next/navigation";
import { notifyCashCloseDraftChanged, draftHasContent, type CashCloseDraftFields } from "@/lib/cashCloseDraft";
import { Loader2, Printer, Check, RefreshCw, Pencil, CreditCard, Smartphone, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cashCloseTicket, DEFAULT_TICKET_CONFIG, type TicketConfigData } from "@/lib/ticket";
import { buildCashClosePayload, printCierre } from "@/lib/printBridge";
import { CASH_DENOMINATIONS as DENOMS, expectedCash } from "@/lib/cashCount";
import { cardDifferenceLabel, sinpeDifferenceLabel, MAX_CARD_NOTE, type CardReconciliation } from "@/lib/cardReconciliation";
import { PaymentMethodLabel } from "@/components/admin/PaymentMethodPicker";
import { SPLIT_METHODS, isPaymentMethod } from "@/lib/payments";
import ThermalPrintButton from "@/components/admin/ThermalPrintButton";
import { useAdminSession } from "@/components/admin/SessionContext";
import CorrectOpeningDialog from "@/components/admin/caja/CorrectOpeningDialog";
import EditCashCloseDialog from "@/components/admin/caja/EditCashCloseDialog";
import ConfirmOpeningDialog from "@/components/admin/caja/ConfirmOpeningDialog";
import SectionSalesCard from "@/components/admin/SectionSalesCard";
import type { SectionTotal } from "@/lib/sections";

// ── Types ─────────────────────────────────────────────────────────────────────

interface SaleRow {
  _id: string;
  cashUserName: string;
  paymentMethod: "efectivo" | "sinpe" | "tarjeta" | "mixto";
  mixedPayment?: { efectivo: number; sinpe: number; tarjeta: number };
  total: number;
  ticketNumber?: number;
  saleDate: string;
}

interface ProductSummary {
  productId: string;
  productName: string;
  unitsSold: number;
}

interface TodayData {
  sales: SaleRow[];
  salesTotal: number;
  paymentBreakdown: { efectivo: number; sinpe: number; tarjeta: number };
  expensesTotal: number;
  profit: number;
  productsSummary: ProductSummary[];
  /** null si el negocio no tiene secciones. */
  sectionsSummary?: SectionTotal[] | null;
  date: string;
}

interface CashWithdrawal {
  amount: number;
  leftAmount: number;
  note?: string;
  date: string;
}

interface CashDeposit {
  amount: number;
  note?: string;
  date: string;
  source?: "manual" | "apertura";
}

interface OpeningCorrection {
  field: "openingAmount" | "countedAmount";
  previousAmount?: number;
  newAmount: number;
  byName: string;
  note?: string;
  date: string;
}

interface CashCloseRow {
  _id: string;
  closeDate: string;
  closedBy: string;
  closeNumber?: number;
  salesTotal: number;
  expensesTotal: number;
  profit: number;
  paymentBreakdown: { efectivo: number; sinpe: number; tarjeta: number };
  arqueo?: {
    denominaciones?: { valor: number; cantidad: number; subtotal: number }[];
    totalContado: number;
    totalEsperado: number;
    diferencia: number;
  };
  cardReconciliation?: Omit<CardReconciliation, "checkedAt"> & { checkedAt: string };
  sinpeReconciliation?: Omit<CardReconciliation, "checkedAt"> & { checkedAt: string };
  openingAmount?: number;
  openingCorrections?: OpeningCorrection[];
  withdrawals?: CashWithdrawal[];
  withdrawalsTotal?: number;
  deposits?: CashDeposit[];
  depositsTotal?: number;
  cashLeft?: number;
  salesList?: { ticketNumber: number; total: number }[];
  sectionsSummary?: SectionTotal[];
  notes?: string;
}

interface CashSessionData {
  closeDraft?: (CashCloseDraftFields & { updatedAt: string; updatedBy?: string }) | null;
  _id: string;
  status: "open" | "closed";
  openedAt: string;
  openingAmount: number;
  previousCashLeft?: number;
  countedAmount?: number;
  openingDifference?: number;
  openingCorrections?: OpeningCorrection[];
  withdrawals: CashWithdrawal[];
  deposits?: CashDeposit[];
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmt(n: number) {
  return `₡${n.toLocaleString("es-CR", { minimumFractionDigits: 0 })}`;
}

function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString("es-CR", { hour: "2-digit", minute: "2-digit" });
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("es-CR", { day: "2-digit", month: "long", year: "numeric" });
}

const CORRECTION_FIELD_LABELS: Record<OpeningCorrection["field"], string> = {
  openingAmount: "la caja inicial",
  countedAmount: "el conteo de apertura",
};

/** Rastro de las correcciones de la apertura: quién, cuándo y de cuánto a cuánto. */
function OpeningCorrectionsList({ items }: { items: OpeningCorrection[] }) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-1">
      {items.map((c, i) => (
        <p key={i} className="flex items-start gap-1.5 text-[11px] text-brand-dark/50">
          <Pencil className="w-3 h-3 shrink-0 mt-0.5" />
          <span>
            <span className="font-mono">{fmtTime(c.date)}</span> · {c.byName || "Alguien"} corrigió {CORRECTION_FIELD_LABELS[c.field]}:{" "}
            {c.previousAmount != null ? fmt(c.previousAmount) : "sin dato"} → <span className="font-semibold text-brand-dark/70">{fmt(c.newAmount)}</span>
            {c.note && <span className="italic"> · {c.note}</span>}
          </span>
        </p>
      ))}
    </div>
  );
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function CierreDeCajaPage() {
  const adminSession = useAdminSession();
  // La apertura la corrige cualquiera con acceso a caja mientras está abierta; un cierre ya hecho, solo el admin.
  const isAdmin = adminSession.role === "admin";
  const [today, setToday]         = useState<TodayData | null>(null);
  const [closes, setCloses]       = useState<CashCloseRow[]>([]);
  const [businessName, setBusinessName] = useState("");
  const [ticketConfig, setTicketConfig] = useState<TicketConfigData>(DEFAULT_TICKET_CONFIG);
  const [loading, setLoading]     = useState(true);
  const [closing, setClosing]     = useState(false);
  const [closedToday, setClosedToday] = useState(false);
  const [counts, setCounts]       = useState<Record<number, number>>(
    Object.fromEntries(DENOMS.map((d) => [d.valor, 0]))
  );

  // ── Apertura / retiros de caja ────────────────────────────────────
  const [session, setSession] = useState<{ open: CashSessionData | null; previousCashLeft: number | null }>({ open: null, previousCashLeft: null });
  // Texto, no número: el campo vacío no cuenta como ₡0 (abrir sin escribir nada dejaba avisos falsos de faltante).
  const [openingInput, setOpeningInput]   = useState("");
  const [openingLoading, setOpeningLoading] = useState(false);
  const [confirmingOpening, setConfirmingOpening] = useState(false);
  const [openError, setOpenError]         = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState(0);
  const [withdrawLeft, setWithdrawLeft]     = useState(0);
  const [withdrawNote, setWithdrawNote]     = useState("");
  const [withdrawing, setWithdrawing]       = useState(false);
  const [depositAmount, setDepositAmount]   = useState(0);
  const [depositNote, setDepositNote]       = useState("");
  const [depositing, setDepositing]         = useState(false);
  const [cashLeft, setCashLeft]             = useState(0);
  const [cashLeftTouched, setCashLeftTouched] = useState(false);
  const [notes, setNotes]                   = useState("");
  const [cardReported, setCardReported]     = useState("");
  const [cardNote, setCardNote]             = useState("");
  const [sinpeReported, setSinpeReported]   = useState("");
  const [sinpeNote, setSinpeNote]           = useState("");
  const [todayCloseId, setTodayCloseId]     = useState<string | null>(null);
  const [closingWithdrawDone, setClosingWithdrawDone] = useState(false);
  const [correctingOpening, setCorrectingOpening] = useState(false);
  const [editingCloseId, setEditingCloseId] = useState<string | null>(null);
  const [closeError, setCloseError]         = useState("");
  // Borrador del cierre: lo escrito se guarda en la caja abierta (servidor) para que salir a otra
  // sección, recargar o seguir desde otra computadora no lo borre. draftFor = la caja cuyo borrador ya
  // se cargó (antes no se guarda nada, para no pisarlo con el formulario vacío del primer render).
  const { tenant: tenantSlug } = useParams<{ tenant: string }>();
  const [draftFor, setDraftFor]             = useState<string | null>(null);
  const [draftRestored, setDraftRestored]   = useState<{ at: string; by: string } | null>(null);
  const [draftSaveState, setDraftSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const draftTimer   = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftPayload = useRef<{ sessionId: string; draft: CashCloseDraftFields } | null>(null);
  const draftPending = useRef(false);

  const loadData = useCallback(async () => {
    const [todayRes, closesRes, meRes, sessionRes] = await Promise.all([
      fetch("/api/admin/cash-close/today").then((r) => r.json()),
      fetch("/api/admin/cash-close").then((r) => r.json()),
      fetch("/api/admin/auth/me").then((r) => r.json()).catch(() => ({})),
      fetch("/api/admin/cash-session").then((r) => r.json()).catch(() => ({ open: null, previousCashLeft: null })),
    ]);
    setToday(todayRes);
    setBusinessName(meRes.tenantName ?? "");
    if (meRes.ticketConfig) setTicketConfig({ ...DEFAULT_TICKET_CONFIG, ...meRes.ticketConfig });
    setSession({ open: sessionRes.open ?? null, previousCashLeft: sessionRes.previousCashLeft ?? null });
    const allCloses: CashCloseRow[] = closesRes.closes ?? [];
    setCloses(allCloses);
    // Verificar si ya se cerró hoy
    const todayStr = new Date().toDateString();
    const foundToday = allCloses.find((c) => new Date(c.closeDate).toDateString() === todayStr);
    setClosedToday(!!foundToday);
    if (foundToday) setTodayCloseId(foundToday._id);
    setLoading(false);
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  // ── Derivados de arqueo / caja ────────────────────────────────────
  const totalContado = DENOMS.reduce((s, d) => s + d.valor * (counts[d.valor] ?? 0), 0);
  const withdrawalsList = session.open?.withdrawals ?? [];
  const withdrawalsTotal = withdrawalsList.reduce((s, w) => s + (w.amount ?? 0), 0);
  const depositsList = session.open?.deposits ?? [];
  const depositsTotal = depositsList.reduce((s, d) => s + (d.amount ?? 0), 0);
  // Sobrante del conteo de apertura que todavía no se sumó al efectivo del día: plata que había en la
  // caja y que el último cierre no dejó anotada en "Dejo en caja" (lo típico: dejaron ₡0).
  const openingSurplusAdded = depositsList.filter((d) => d.source === "apertura").reduce((s, d) => s + (d.amount ?? 0), 0);
  const openingSurplusPending = Math.max(0, (session.open?.openingDifference ?? 0) - openingSurplusAdded);

  const todayClose = closes.find((c) => c._id === todayCloseId) ?? null;
  const editingClose = closes.find((c) => c._id === editingCloseId) ?? null;
  const efectivoEsperado = expectedCash({
    openingAmount: session.open?.openingAmount,
    paymentBreakdown: today?.paymentBreakdown,
    depositsTotal,
    withdrawalsTotal,
  });
  const diferencia = totalContado - efectivoEsperado;

  // ── Cuadre del datáfono ───────────────────────────────────────────
  // Solo se pide cuando el día tuvo ventas con tarjeta: un día de puro efectivo y SINPE cierra
  // igual que siempre. El servidor repite esta misma validación con las ventas de la base, así
  // que desactivar el botón es comodidad, no la barrera.
  const cardExpected = today?.paymentBreakdown.tarjeta ?? 0;
  const cardRequired = cardExpected > 0;
  const cardReportedNum = cardReported.trim() === "" ? NaN : Number(cardReported);
  const cardFilled = Number.isFinite(cardReportedNum) && cardReportedNum >= 0;
  const cardDiff = cardFilled ? Math.round((cardReportedNum - cardExpected) * 100) / 100 : 0;
  const cardNeedsNote = cardFilled && cardDiff !== 0 && cardNote.trim() === "";
  const cardReady = !cardRequired || (cardFilled && !cardNeedsNote);

  // ── Cuadre de SINPE (opcional) ────────────────────────────────────
  // Se ofrece cuando el día tuvo ventas por SINPE. Dejarlo vacío no bloquea el cierre; si se llena
  // y no cuadra con el banco, hay que anotar por qué (misma regla que valida el servidor).
  const sinpeExpected = today?.paymentBreakdown.sinpe ?? 0;
  const sinpeOffered = sinpeExpected > 0;
  const sinpeReportedNum = sinpeReported.trim() === "" ? NaN : Number(sinpeReported);
  const sinpeFilled = Number.isFinite(sinpeReportedNum) && sinpeReportedNum >= 0;
  const sinpeDiff = sinpeFilled ? Math.round((sinpeReportedNum - sinpeExpected) * 100) / 100 : 0;
  const sinpeNeedsNote = sinpeOffered && sinpeFilled && sinpeDiff !== 0 && sinpeNote.trim() === "";
  const closeReady = cardReady && !sinpeNeedsNote;
  const blockReason =
    !session.open ? "Primero abrí la caja"
    : !today?.sales.length ? "No hay ventas para cerrar"
    : cardRequired && !cardFilled ? "Falta comparar el cierre del datáfono"
    : cardNeedsNote ? "Explicá la diferencia del datáfono"
    : sinpeNeedsNote ? "Explicá la diferencia del SINPE"
    : "";

  const defaultCashLeft = withdrawalsList.length > 0 ? withdrawalsList[withdrawalsList.length - 1].leftAmount : totalContado;

  // Al tener la caja abierta: recupera el cierre que se estaba llenando en esta caja (desde
  // cualquier computadora). Solo una vez por caja: las recargas de datos no pisan lo que se escribe.
  const openSessionId = session.open?._id ?? null;
  const serverDraft = session.open?.closeDraft ?? null;
  useEffect(() => {
    if (loading || !openSessionId || closedToday || draftFor === openSessionId) return;
    // La versión anterior guardaba el borrador en el navegador: se limpia.
    try { localStorage.removeItem(`cash_close_draft_${tenantSlug}`); } catch {}
    if (serverDraft) {
      setCounts({
        ...Object.fromEntries(DENOMS.map((d) => [d.valor, 0])),
        ...Object.fromEntries(Object.entries(serverDraft.counts ?? {}).map(([k, v]) => [Number(k), Math.max(0, Number(v) || 0)])),
      });
      setCashLeft(serverDraft.cashLeft ?? 0);
      setCashLeftTouched(Boolean(serverDraft.cashLeftTouched));
      setNotes(serverDraft.notes ?? "");
      setCardReported(serverDraft.cardReported ?? "");
      setCardNote(serverDraft.cardNote ?? "");
      setSinpeReported(serverDraft.sinpeReported ?? "");
      setSinpeNote(serverDraft.sinpeNote ?? "");
      setDraftRestored({ at: serverDraft.updatedAt, by: serverDraft.updatedBy ?? "" });
      draftPending.current = true;
    }
    setDraftFor(openSessionId);
  }, [loading, openSessionId, closedToday, draftFor, serverDraft, tenantSlug]);

  const flushDraft = useCallback(async (keepalive = false) => {
    if (draftTimer.current) { clearTimeout(draftTimer.current); draftTimer.current = null; }
    const payload = draftPayload.current;
    if (!payload) return;
    draftPayload.current = null;
    if (!keepalive) setDraftSaveState("saving");
    try {
      const res = await fetch("/api/admin/cash-session/draft", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        keepalive,
      });
      if (keepalive) return;
      if (!res.ok) { setDraftSaveState("error"); return; }
      const data = await res.json().catch(() => ({}));
      if (data.closed) { setDraftSaveState("idle"); return; }
      setDraftSaveState("saved");
      const nowPending = draftHasContent(payload.draft);
      if (nowPending !== draftPending.current) {
        draftPending.current = nowPending;
        notifyCashCloseDraftChanged();
      }
    } catch {
      if (!keepalive) {
        // Sin conexión: se reintenta en el próximo cambio con lo último escrito.
        draftPayload.current = draftPayload.current ?? payload;
        setDraftSaveState("error");
      }
    }
  }, []);

  // Mientras se llena, se guarda en el servidor un momento después de dejar de escribir.
  useEffect(() => {
    if (!openSessionId || closedToday || draftFor !== openSessionId) return;
    draftPayload.current = {
      sessionId: openSessionId,
      draft: { counts: Object.fromEntries(Object.entries(counts).map(([k, v]) => [String(k), v])), cashLeft, cashLeftTouched, notes, cardReported, cardNote, sinpeReported, sinpeNote },
    };
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => { void flushDraft(); }, 800);
  }, [openSessionId, closedToday, draftFor, counts, cashLeft, cashLeftTouched, notes, cardReported, cardNote, sinpeReported, sinpeNote, flushDraft]);

  // Al salir de la pantalla (o esconder la pestaña) se manda lo que faltaba guardar.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden" && draftPayload.current) void flushDraft(true); };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      if (draftPayload.current) {
        void flushDraft(true).then(() => notifyCashCloseDraftChanged());
      }
    };
  }, [flushDraft]);

  useEffect(() => {
    if (!cashLeftTouched) setCashLeft(defaultCashLeft);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultCashLeft, cashLeftTouched]);

  const openingCounted = openingInput.trim() === "" ? NaN : Number(openingInput);
  const openingValid = Number.isFinite(openingCounted) && openingCounted >= 0;

  /** Si lo contado no coincide con lo que quedó en el último cierre, primero se confirma. */
  function handleOpenClick() {
    if (!openingValid || openingLoading) return;
    if (session.previousCashLeft !== null && openingCounted !== session.previousCashLeft) {
      setConfirmingOpening(true);
      return;
    }
    handleOpenSession();
  }

  async function handleOpenSession() {
    if (!openingValid) return;
    setOpenError("");
    setOpeningLoading(true);
    try {
      const body = session.previousCashLeft === null
        ? { openingAmount: openingCounted }
        : { openingAmount: session.previousCashLeft, countedAmount: openingCounted };
      const res = await fetch("/api/admin/cash-session/open", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setOpenError(data.error ?? "No se pudo abrir la caja");
        return;
      }
      setOpeningInput("");
      await loadData();
    } catch {
      setOpenError("No se pudo abrir la caja. Revisá tu conexión.");
    } finally {
      // También si falló: el error se muestra en el formulario, que queda detrás de la confirmación.
      setConfirmingOpening(false);
      setOpeningLoading(false);
    }
  }

  async function handleWithdraw() {
    if (withdrawAmount <= 0) return;
    setWithdrawing(true);
    try {
      const res = await fetch("/api/admin/cash-session/withdraw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: withdrawAmount, leftAmount: withdrawLeft, note: withdrawNote }),
      });
      if (res.ok) {
        setWithdrawAmount(0);
        setWithdrawLeft(0);
        setWithdrawNote("");
        await loadData();
      }
    } finally {
      setWithdrawing(false);
    }
  }

  async function handleDeposit() {
    if (depositAmount <= 0) return;
    setDepositing(true);
    try {
      const res = await fetch("/api/admin/cash-session/deposit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: depositAmount, note: depositNote }),
      });
      if (res.ok) {
        setDepositAmount(0);
        setDepositNote("");
        await loadData();
      }
    } finally {
      setDepositing(false);
    }
  }

  const [addingOpening, setAddingOpening] = useState(false);
  const [openingAddError, setOpeningAddError] = useState("");
  async function handleAddOpeningSurplus() {
    if (openingSurplusPending <= 0) return;
    setAddingOpening(true);
    setOpeningAddError("");
    try {
      const res = await fetch("/api/admin/cash-session/deposit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: openingSurplusPending,
          source: "apertura",
          note: "Había en caja al abrir (el último cierre dejó menos anotado)",
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setOpeningAddError(d.error ?? "No se pudo sumar. Probá de nuevo.");
        return;
      }
      await loadData();
    } catch {
      setOpeningAddError("No se pudo sumar. Revisá tu conexión.");
    } finally {
      setAddingOpening(false);
    }
  }

  async function handleClosingWithdrawal() {
    const base = totalContado > 0 ? totalContado : efectivoEsperado;
    const amount = base - cashLeft;
    if (amount <= 0 || !session.open) return;
    setWithdrawing(true);
    try {
      const res = await fetch("/api/admin/cash-session/withdraw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount, leftAmount: cashLeft, note: "Retiro al cierre del día" }),
      });
      if (res.ok) {
        // Reset denomination counts — user needs to re-count only what queda en caja
        const fresh: Record<number, number> = {};
        for (const d of DENOMS) fresh[d.valor] = 0;
        setCounts(fresh);
        setClosingWithdrawDone(true);
        await loadData();
      }
    } finally {
      setWithdrawing(false);
    }
  }

  function discardDraft() {
    if (draftTimer.current) { clearTimeout(draftTimer.current); draftTimer.current = null; }
    draftPayload.current = null;
    if (openSessionId) {
      void fetch(`/api/admin/cash-session/draft?sessionId=${openSessionId}`, { method: "DELETE" })
        .finally(() => { draftPending.current = false; notifyCashCloseDraftChanged(); });
    }
    setDraftRestored(null);
    setCounts(Object.fromEntries(DENOMS.map((d) => [d.valor, 0])));
    setNotes("");
    setCardReported("");
    setCardNote("");
    setSinpeReported("");
    setSinpeNote("");
    setCashLeftTouched(false);
  }

  async function handleClose() {
    if (!today || !closeReady) return;
    if (cashLeft === 0 && (totalContado > 0 || efectivoEsperado > 0)
      && !window.confirm("Vas a dejar ₡0 en caja, así que mañana la caja arranca en ₡0.\n\n¿De verdad no queda plata en la caja? Si queda, tocá Cancelar y poné cuánto en “Dejo en caja”.")) return;
    setCloseError("");
    setClosing(true);
    try {
      const denominaciones = DENOMS
        .filter((d) => (counts[d.valor] ?? 0) > 0)
        .map((d) => ({ valor: d.valor, cantidad: counts[d.valor], subtotal: d.valor * counts[d.valor] }));

      const res = await fetch("/api/admin/cash-close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          closeDate:        new Date().toISOString(),
          salesTotal:       today.salesTotal,
          paymentBreakdown: today.paymentBreakdown,
          expensesTotal:    today.expensesTotal,
          profit:           today.profit,
          productsSummary:  today.productsSummary,
          arqueo: {
            denominaciones,
            totalContado,
            totalEsperado: efectivoEsperado,
            diferencia,
          },
          openingAmount:    session.open?.openingAmount ?? 0,
          withdrawals:      session.open?.withdrawals ?? [],
          withdrawalsTotal,
          deposits:         session.open?.deposits ?? [],
          depositsTotal,
          cashLeft,
          salesList: today.sales.map((s) => ({ ticketNumber: s.ticketNumber ?? 0, total: s.total })),
          notes,
          ...(cardRequired ? { cardReconciliation: { reported: cardReportedNum, note: cardNote } } : {}),
          ...(sinpeOffered && sinpeFilled ? { sinpeReconciliation: { reported: sinpeReportedNum, note: sinpeNote } } : {}),
        }),
      });
      if (!res.ok) {
        // El conteo y las notas se conservan: solo hay que revisar el esperado y volver a cerrar.
        const data = await res.json().catch(() => ({}));
        setCloseError(data.error ?? "No se pudo cerrar la caja");
        if (data.code === "OPENING_CHANGED") await loadData();
        return;
      }
      // La caja ya se cerró: el borrador muere con ella. Nada pendiente por guardar.
      if (draftTimer.current) { clearTimeout(draftTimer.current); draftTimer.current = null; }
      draftPayload.current = null;
      draftPending.current = false;
      setDraftRestored(null);
      setCounts(Object.fromEntries(DENOMS.map((d) => [d.valor, 0])));
      setNotes("");
      setCardReported("");
      setCardNote("");
      setSinpeReported("");
      setSinpeNote("");
      setCashLeftTouched(false);
      await loadData();
      notifyCashCloseDraftChanged();
    } catch {
      setCloseError("No se pudo cerrar la caja. Revisá tu conexión.");
    } finally {
      setClosing(false);
    }
  }

  function handlePrint() {
    if (!today) return;
    const closeNumber = closedToday
      ? (closes[0]?.closeNumber ?? closes.length)
      : (closes[0]?.closeNumber ?? 0) + 1;
    // Cuando la caja ya está cerrada, los datos correctos están en todayClose (DB).
    // session.open es null en ese punto y daría openingAmount=0 y withdrawals=[].
    cashCloseTicket({
      businessName: businessName || "Mi negocio",
      closeNumber,
      date: todayClose?.closeDate ?? new Date().toISOString(),
      paymentBreakdown: today.paymentBreakdown,
      salesTotal: today.salesTotal,
      expensesTotal: today.expensesTotal,
      profit: today.profit,
      productsSummary: today.productsSummary,
      sectionsSummary: todayClose?.sectionsSummary?.length ? todayClose.sectionsSummary : (today.sectionsSummary ?? undefined),
      arqueo: todayClose?.arqueo
        ?? (totalContado > 0 ? { totalContado, totalEsperado: efectivoEsperado, diferencia } : undefined),
      cardReconciliation: todayClose?.cardReconciliation,
      sinpeReconciliation: todayClose?.sinpeReconciliation,
      openingAmount: todayClose?.openingAmount ?? session.open?.openingAmount ?? 0,
      withdrawals: todayClose?.withdrawals ?? session.open?.withdrawals ?? [],
      withdrawalsTotal: todayClose?.withdrawalsTotal ?? withdrawalsTotal,
      deposits: todayClose?.deposits ?? session.open?.deposits ?? [],
      depositsTotal: todayClose?.depositsTotal ?? depositsTotal,
      cashLeft: todayClose?.cashLeft ?? cashLeft,
      salesList: today.sales.map((s) => ({ ticketNumber: s.ticketNumber ?? 0, total: s.total })),
      notes: todayClose?.notes ?? notes,
    }, ticketConfig);
  }

  function printHistoryTicket(c: CashCloseRow, index: number) {
    // closes viene ordenado de más reciente a más antiguo → número = total - index (fallback para cierres viejos sin closeNumber)
    cashCloseTicket({
      businessName: businessName || "Mi negocio",
      closeNumber: c.closeNumber ?? (closes.length - index),
      date: c.closeDate,
      closedBy: c.closedBy,
      paymentBreakdown: c.paymentBreakdown,
      salesTotal: c.salesTotal,
      expensesTotal: c.expensesTotal,
      profit: c.profit,
      arqueo: c.arqueo,
      cardReconciliation: c.cardReconciliation,
      sinpeReconciliation: c.sinpeReconciliation,
      openingAmount: c.openingAmount,
      withdrawals: c.withdrawals,
      withdrawalsTotal: c.withdrawalsTotal,
      deposits: c.deposits,
      depositsTotal: c.depositsTotal,
      cashLeft: c.cashLeft,
      salesList: c.salesList,
      sectionsSummary: c.sectionsSummary,
      notes: c.notes,
    }, ticketConfig);
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-6 h-6 animate-spin text-brand-pink" />
      </div>
    );
  }

  const monedas  = DENOMS.filter((d) => d.tipo === "moneda");
  const billetes = DENOMS.filter((d) => d.tipo === "billete");
  const showArqueo = !!session.open && !closedToday;

  return (
    <>
      {/* ── Print styles ── */}
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #print-area, #print-area * { visibility: visible !important; }
          #print-area { position: fixed; inset: 0; padding: 24px; }
          .no-print { display: none !important; }
        }
      `}</style>

      <div className="max-w-5xl mx-auto py-6 px-4">

        {/* ── Header ───────────────────────────────────────────────── */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6 no-print">
          <div className="flex items-center gap-3">
            <h1 className="font-brand text-xl sm:text-2xl font-bold text-brand-dark">Cierre de caja</h1>
            {session.open && !closedToday && (
              <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-700 border border-emerald-200">
                Caja abierta
              </span>
            )}
            {closedToday && (
              <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-500 border border-gray-200">
                <Check className="w-3 h-3" /> Caja cerrada
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button" onClick={loadData}
              className="p-2 rounded-xl border border-brand-muted text-brand-dark/50 hover:text-brand-dark hover:bg-brand-muted/20 transition-colors"
              title="Actualizar"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            {/* Térmica + PDF: visibles solo cuando caja está cerrada */}
            {closedToday && (
              <ThermalPrintButton
                printFn={printCierre}
                label="Térmica"
                className="py-1.5 px-3 text-sm"
                getPayload={() => {
                  const closeNumber = closes[0]?.closeNumber ?? closes.length;
                  return buildCashClosePayload({
                    businessName: businessName || "Mi negocio",
                    closeNumber,
                    date: todayClose?.closeDate ?? new Date().toISOString(),
                    paymentBreakdown: today!.paymentBreakdown,
                    salesTotal: today!.salesTotal,
                    expensesTotal: today!.expensesTotal,
                    profit: today!.profit,
                    productsSummary: today!.productsSummary,
                    arqueo: todayClose?.arqueo ?? (totalContado > 0 ? { totalContado, totalEsperado: efectivoEsperado, diferencia } : undefined),
                    cardReconciliation: todayClose?.cardReconciliation,
                    sinpeReconciliation: todayClose?.sinpeReconciliation,
                    openingAmount: todayClose?.openingAmount ?? 0,
                    withdrawals: todayClose?.withdrawals ?? [],
                    withdrawalsTotal: todayClose?.withdrawalsTotal ?? withdrawalsTotal,
                    deposits: todayClose?.deposits ?? [],
                    depositsTotal: todayClose?.depositsTotal ?? depositsTotal,
                    cashLeft: todayClose?.cashLeft ?? cashLeft,
                    salesList: today!.sales.map((s) => ({ ticketNumber: s.ticketNumber ?? 0, total: s.total })),
                    notes: todayClose?.notes ?? notes,
                  }, ticketConfig, todayClose?.arqueo?.denominaciones);
                }}
                onPdfFallback={handlePrint}
              />
            )}
            <Button
              variant="secondary" onClick={handlePrint}
              disabled={!closedToday}
              title={!closedToday ? "Disponible al cerrar la caja" : undefined}
              className="gap-2 text-sm"
            >
              <Printer className="w-4 h-4" />
              <span className="hidden sm:inline">Ticket </span>PDF
            </Button>
            {closedToday && isAdmin && todayClose && (
              <Button variant="secondary" onClick={() => setEditingCloseId(todayClose._id)} className="gap-2 text-sm">
                <Pencil className="w-4 h-4" />
                Editar cierre
              </Button>
            )}
            {!closedToday && (
              <Button
                onClick={handleClose}
                disabled={closing || !today?.sales.length || !session.open || !closeReady}
                title={blockReason || undefined}
                className="gap-2 text-sm"
              >
                {closing && <Loader2 className="w-4 h-4 animate-spin" />}
                Cerrar el día
              </Button>
            )}
          </div>
        </div>

        {closeError && (
          <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 no-print">
            {closeError}
          </div>
        )}

        {/* ── ESTADO: Sin sesión, sin cierre → solo apertura ───────── */}
        {!session.open && !closedToday && (
          <div className="max-w-md mx-auto">
            <section className="bg-white rounded-2xl border border-brand-muted p-6 space-y-4">
              <h2 className="font-semibold text-brand-dark text-lg">Apertura de caja</h2>
              {session.previousCashLeft === null ? (
                <p className="text-sm text-brand-dark/50">
                  Primera vez que abrís la caja. Contá el efectivo físico actual para definir la caja inicial.
                </p>
              ) : (
                <p className="text-sm text-brand-dark/50">
                  La caja inicial es lo que quedó en el último cierre:{" "}
                  <span className="font-semibold text-brand-dark">{fmt(session.previousCashLeft)}</span>.
                  Contá el efectivo que hay ahora y escribilo, aunque sea el mismo monto.
                </p>
              )}
              <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="flex-1">
                  <label htmlFor="opening-counted" className="block text-sm font-medium text-brand-dark mb-1">
                    {session.previousCashLeft === null ? "Efectivo actual en caja" : "Efectivo contado ahora"}
                  </label>
                  <input
                    id="opening-counted"
                    type="number" min={0} step={1} inputMode="numeric"
                    value={openingInput} placeholder="Escribí el monto"
                    onChange={(e) => setOpeningInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") handleOpenClick(); }}
                    className="w-full border border-brand-muted rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-brand-pink"
                  />
                </div>
                <Button onClick={handleOpenClick} disabled={openingLoading || !openingValid} className="gap-2 shrink-0">
                  {openingLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Abrir caja
                </Button>
              </div>
              {openError && <p className="text-sm text-red-600">{openError}</p>}
            </section>
          </div>
        )}

        {/* ── ESTADO: Caja abierta o modo edición → layout 2 columnas ── */}
        {showArqueo && (
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-5" id="print-area">

            {/* ── Columna izquierda: resumen + retiros ─────────────── */}
            <div className="lg:col-span-2 space-y-4">

              {/* Print header */}
              <div className="hidden print:block text-center mb-2">
                <p className="font-bold text-lg">Reporte de cierre de caja</p>
                <p className="text-sm text-gray-500">{today?.date ? fmtDate(today.date) : ""}</p>
              </div>

              {/* Resumen del día */}
              <section className="bg-white rounded-2xl border border-brand-muted p-4 space-y-3">
                <h2 className="font-semibold text-brand-dark">
                  {today?.date ? fmtDate(today.date) : "Hoy"}
                  {(today?.sales.length ?? 0) === 0 && (
                    <span className="ml-2 text-xs font-normal text-brand-dark/40">Sin ventas</span>
                  )}
                </h2>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { label: "Ventas",   value: fmt(today?.salesTotal ?? 0),   color: "text-emerald-600" },
                    { label: "Gastos",   value: fmt(today?.expensesTotal ?? 0), color: "text-red-500" },
                    { label: "Ganancia", value: fmt(today?.profit ?? 0),        color: (today?.profit ?? 0) >= 0 ? "text-emerald-600" : "text-red-500" },
                    { label: "Facturas", value: String(today?.sales.length ?? 0), color: "text-brand-pink" },
                  ].map((kpi) => (
                    <div key={kpi.label} className="bg-gray-50 rounded-xl p-2.5">
                      <p className="text-xs text-brand-dark/50">{kpi.label}</p>
                      <p className={`text-base font-bold ${kpi.color}`}>{kpi.value}</p>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1 border-t border-brand-muted/50">
                  {SPLIT_METHODS.map((m) => (
                    <div key={m} className="text-center">
                      <PaymentMethodLabel method={m} iconClass="w-3 h-3" className="text-[10px] text-brand-dark/40 mb-0.5" />
                      <p className="text-sm font-bold text-brand-dark">{fmt(today?.paymentBreakdown[m] ?? 0)}</p>
                    </div>
                  ))}
                </div>
              </section>

              {/* Retiros — solo con sesión abierta */}
              {session.open && (
                <section className="bg-white rounded-2xl border border-brand-muted p-4 space-y-3 no-print">
                  <div className="flex items-center justify-between">
                    <h2 className="font-semibold text-brand-dark">Movimientos de caja</h2>
                    <span className="flex items-center gap-1.5 text-xs text-brand-dark/50">
                      C. inicial: <span className="font-semibold text-brand-dark">{fmt(session.open.openingAmount)}</span>
                      <Button
                        type="button" variant="ghost" size="icon-sm"
                        onClick={() => setCorrectingOpening(true)}
                        title="Corregir el conteo de apertura"
                        aria-label="Corregir el conteo de apertura"
                        className="text-brand-dark/50"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </Button>
                    </span>
                  </div>

                  <OpeningCorrectionsList items={session.open.openingCorrections ?? []} />

                  {session.open.openingDifference != null && session.open.openingDifference < 0 && (
                    <div className="rounded-xl px-3 py-2 text-xs font-medium bg-red-50 border border-red-200 text-red-700 space-y-1">
                      <p>
                        ⚠ Al abrir contaste {fmt(session.open.countedAmount ?? 0)}, pero el último cierre dejó{" "}
                        {fmt(session.open.openingAmount)} en caja: faltan {fmt(Math.abs(session.open.openingDifference))}.
                      </p>
                      <p className="font-normal">
                        Si te equivocaste al contar, corregí el conteo con el lápiz. Si de verdad falta, el cierre lo va a mostrar como faltante.
                      </p>
                    </div>
                  )}
                  {openingSurplusPending > 0 && (
                    <div className="rounded-xl px-3 py-2.5 text-xs bg-amber-50 border border-amber-200 text-amber-800 space-y-2">
                      <p className="font-medium">
                        Al abrir contaste {fmt(session.open.countedAmount ?? 0)}, pero el último cierre dejó anotado{" "}
                        {fmt(session.open.openingAmount)} en caja. Hay {fmt(openingSurplusPending)} que el sistema todavía no cuenta.
                      </p>
                      <p>
                        Si esa plata de verdad estaba en la caja (por ejemplo, ayer se puso ₡0 en “Dejo en caja”), sumala para que
                        el efectivo esperado del día salga bien. Si te equivocaste al contar, corregí el conteo con el lápiz.
                      </p>
                      <Button
                        type="button" size="sm" onClick={handleAddOpeningSurplus} disabled={addingOpening}
                        className="w-full gap-2"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {addingOpening ? "Sumando…" : `Sumar ${fmt(openingSurplusPending)} al efectivo del día`}
                      </Button>
                      {openingAddError && <p className="text-red-700">{openingAddError}</p>}
                    </div>
                  )}
                  {(session.open.openingDifference ?? 0) > 0 && openingSurplusPending === 0 && (
                    <div className="rounded-xl px-3 py-2 text-xs font-medium bg-emerald-50 border border-emerald-200 text-emerald-700">
                      ✓ Lo que sobró al abrir ({fmt(openingSurplusAdded)}) ya está sumado al efectivo del día.
                    </div>
                  )}

                  {session.open.withdrawals.length > 0 && (
                    <div className="space-y-1">
                      {session.open.withdrawals.map((w, i) => (
                        <div key={i} className="flex items-center justify-between gap-2 text-sm border-b border-gray-50 py-1">
                          <div>
                            <span className="text-brand-dark/60 font-mono text-xs">{fmtTime(w.date)}</span>
                            {w.note && <span className="ml-1.5 text-brand-dark/40 text-xs">{w.note}</span>}
                          </div>
                          <div className="text-right">
                            <p className="font-semibold text-brand-dark text-xs">−{fmt(w.amount)}</p>
                            <p className="text-[10px] text-brand-dark/40">Dejó: {fmt(w.leftAmount)}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {depositsList.length > 0 && (
                    <div className="space-y-1">
                      {depositsList.map((dep, i) => (
                        <div key={`dep-${i}`} className="flex items-center justify-between gap-2 text-sm border-b border-gray-50 py-1">
                          <div>
                            <span className="text-brand-dark/60 font-mono text-xs">{fmtTime(dep.date)}</span>
                            <span className="ml-1.5 text-emerald-600 text-[10px] font-medium">Ingreso</span>
                            {dep.note && <span className="ml-1.5 text-brand-dark/40 text-xs">{dep.note}</span>}
                          </div>
                          <p className="font-semibold text-emerald-600 text-xs text-right">+{fmt(dep.amount)}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  <p className="text-xs font-semibold text-brand-dark/70 pt-1">Retiro de caja</p>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { label: "Retirar",        value: withdrawAmount, set: (v: number) => setWithdrawAmount(v) },
                      { label: "Dejar en caja",  value: withdrawLeft,   set: (v: number) => setWithdrawLeft(v) },
                    ].map(({ label, value, set }) => (
                      <div key={label} className="col-span-1">
                        <label className="block text-xs font-medium text-brand-dark mb-1">{label}</label>
                        <input
                          type="number" min={0} step={1}
                          value={value || ""} placeholder="0"
                          onChange={(e) => set(Math.max(0, Number(e.target.value)))}
                          className="w-full border border-brand-muted rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-brand-pink"
                        />
                      </div>
                    ))}
                    <div>
                      <label className="block text-xs font-medium text-brand-dark mb-1">Nota</label>
                      <input
                        type="text" value={withdrawNote} placeholder="Opcional"
                        onChange={(e) => setWithdrawNote(e.target.value)}
                        className="w-full border border-brand-muted rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-brand-pink"
                      />
                    </div>
                  </div>
                  <Button onClick={handleWithdraw} disabled={withdrawing || withdrawAmount <= 0} className="gap-2 text-sm w-full">
                    {withdrawing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Registrar retiro
                  </Button>

                  <div className="border-t border-brand-muted/50 pt-3 space-y-2">
                    <p className="text-xs font-semibold text-emerald-700">Ingreso de efectivo</p>
                    <p className="text-[10px] text-brand-dark/40 -mt-1">
                      Para menudo o cambio que entra a la gaveta durante el día. Suma al efectivo esperado.
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-xs font-medium text-brand-dark mb-1">Ingresar</label>
                        <input
                          type="number" min={0} step={1}
                          value={depositAmount || ""} placeholder="0"
                          onChange={(e) => setDepositAmount(Math.max(0, Number(e.target.value)))}
                          className="w-full border border-brand-muted rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-brand-pink"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-xs font-medium text-brand-dark mb-1">Nota</label>
                        <input
                          type="text" value={depositNote} placeholder="Ej: menudo para vuelto"
                          onChange={(e) => setDepositNote(e.target.value)}
                          className="w-full border border-brand-muted rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-brand-pink"
                        />
                      </div>
                    </div>
                    <Button variant="secondary" onClick={handleDeposit} disabled={depositing || depositAmount <= 0} className="gap-2 text-sm w-full">
                      {depositing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Registrar ingreso
                    </Button>
                  </div>
                </section>
              )}
            </div>

            {/* ── Columna derecha: arqueo compacto + cierre ────────── */}
            <div className="lg:col-span-3 space-y-4">
              <section className="bg-white rounded-2xl border border-brand-muted p-4 space-y-3 no-print">

                {/* Header con total en vivo */}
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-semibold text-brand-dark">Arqueo de caja</h2>
                    <p className="text-xs text-brand-dark/40 mt-0.5">Ingresá la cantidad de cada denominación.</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[10px] text-brand-dark/40 uppercase tracking-wider">Total contado</p>
                    <p className={`text-xl font-bold tabular-nums ${totalContado > 0 ? "text-brand-dark" : "text-brand-dark/30"}`}>
                      {fmt(totalContado)}
                    </p>
                  </div>
                </div>
                {draftRestored && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sky-50 border border-sky-200 px-3 py-2 text-xs text-sky-800">
                    <span>
                      Seguís con el cierre que quedó a medias (guardado a las{" "}
                      {new Date(draftRestored.at).toLocaleTimeString("es-CR", { hour: "numeric", minute: "2-digit", timeZone: "America/Costa_Rica" })}
                      {draftRestored.by ? ` por ${draftRestored.by}` : ""}).
                    </span>
                    <button type="button" onClick={discardDraft} className="font-semibold underline underline-offset-2">
                      Empezar de cero
                    </button>
                  </div>
                )}
                <p className={`text-[11px] ${draftSaveState === "error" ? "text-red-600" : "text-brand-dark/45"}`}>
                  {draftSaveState === "saving" ? "Guardando…"
                    : draftSaveState === "saved" ? "✓ Guardado. Podés salir y seguir después, aquí o desde otra computadora."
                    : draftSaveState === "error" ? "No se pudo guardar (¿sin conexión?). Se reintenta al seguir escribiendo."
                    : "Lo que vas contando se guarda solo: podés salir y seguir después, aquí o desde otra computadora."}
                </p>

                {/* Cuadrícula compacta: monedas | billetes */}
                <div className="grid grid-cols-2 gap-x-4 gap-y-0">
                  {/* Monedas */}
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-brand-dark/40 mb-2">Monedas</p>
                    <div className="space-y-1">
                      {monedas.map((d) => (
                        <div key={d.valor} className="flex items-center gap-1.5">
                          <span className="text-xs text-brand-dark w-10 shrink-0">{d.label}</span>
                          <input
                            type="number" min={0} step={1}
                            value={counts[d.valor] || ""} placeholder="0"
                            onChange={(e) => setCounts((prev) => ({ ...prev, [d.valor]: Math.max(0, parseInt(e.target.value) || 0) }))}
                            className="w-14 text-center border border-brand-muted rounded-md px-1.5 py-1 text-xs focus:outline-none focus:border-brand-pink"
                          />
                          <span className="text-[11px] text-brand-dark/50 tabular-nums flex-1 text-right">
                            {d.valor * (counts[d.valor] ?? 0) > 0 ? fmt(d.valor * (counts[d.valor] ?? 0)) : "—"}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Billetes */}
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-brand-dark/40 mb-2">Billetes</p>
                    <div className="space-y-1">
                      {billetes.map((d) => (
                        <div key={d.valor} className="flex items-center gap-1.5">
                          <span className="text-xs text-brand-dark w-14 shrink-0">{d.label}</span>
                          <input
                            type="number" min={0} step={1}
                            value={counts[d.valor] || ""} placeholder="0"
                            onChange={(e) => setCounts((prev) => ({ ...prev, [d.valor]: Math.max(0, parseInt(e.target.value) || 0) }))}
                            className="w-14 text-center border border-brand-muted rounded-md px-1.5 py-1 text-xs focus:outline-none focus:border-brand-pink"
                          />
                          <span className="text-[11px] text-brand-dark/50 tabular-nums flex-1 text-right">
                            {d.valor * (counts[d.valor] ?? 0) > 0 ? fmt(d.valor * (counts[d.valor] ?? 0)) : "—"}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Comparativa en tiempo real */}
                <div className="border-t border-brand-muted/50 pt-2.5 space-y-1.5">
                  <div className="flex justify-between text-xs text-brand-dark/60">
                    <span>Efectivo esperado en caja</span>
                    <span className="tabular-nums font-medium text-brand-dark">{fmt(efectivoEsperado)}</span>
                  </div>
                  {depositsTotal > 0 && (
                    <div className="flex justify-between text-[11px] text-brand-dark/40">
                      <span>Incluye ingresos de efectivo</span>
                      <span className="tabular-nums">+{fmt(depositsTotal)}</span>
                    </div>
                  )}
                  {efectivoEsperado < 0 && (
                    <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-800">
                      El efectivo esperado salió negativo: salió más plata de la que el sistema sabe que entró.
                      Casi siempre es porque el cierre anterior dejó anotado menos de lo que de verdad quedó en
                      “Dejo en caja” (hoy la caja arrancó en {fmt(session.open?.openingAmount ?? 0)}), o porque entró
                      menudo sin registrarlo.{" "}
                      {openingSurplusPending > 0
                        ? `Arriba, en Movimientos de caja, tocá “Sumar ${fmt(openingSurplusPending)} al efectivo del día”.`
                        : "Registrá lo que entró con Ingreso de efectivo, en Movimientos de caja."}
                    </div>
                  )}
                  {totalContado > 0 && (
                    <div className={`flex justify-between items-center text-xs font-semibold rounded-lg px-3 py-2 ${
                      diferencia === 0
                        ? "bg-emerald-50 text-emerald-700"
                        : diferencia < 0
                        ? "bg-red-50 text-red-700"
                        : "bg-amber-50 text-amber-700"
                    }`}>
                      <span>
                        {diferencia === 0 && "✓ Cuadra exacto"}
                        {diferencia < 0 && `⚠ Faltante`}
                        {diferencia > 0 && `ℹ Sobrante`}
                      </span>
                      <span className="tabular-nums">
                        {diferencia !== 0 && `${diferencia > 0 ? "+" : ""}${fmt(diferencia)}`}
                      </span>
                    </div>
                  )}

                  {/* Banner de retiro de cierre */}
                  {(() => {
                    const base = totalContado > 0 ? totalContado : efectivoEsperado;
                    const retiro = base - cashLeft;
                    if (closingWithdrawDone || cashLeft <= 0 || retiro <= 0) return null;
                    return (
                      <div className="flex items-center justify-between gap-2 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                        <div>
                          <p className="text-xs font-semibold text-blue-800">Retiro al cierre</p>
                          <p className="text-[11px] text-blue-600">
                            Retirás {fmt(retiro)} y dejás {fmt(cashLeft)} en caja.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleClosingWithdrawal}
                          disabled={withdrawing}
                          className="shrink-0 text-xs font-semibold px-3 py-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors"
                        >
                          {withdrawing ? "..." : `Retirar ${fmt(retiro)}`}
                        </button>
                      </div>
                    );
                  })()}

                  {/* Mensaje post-retiro: re-contar lo que queda */}
                  {closingWithdrawDone && (
                    <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                      <p className="text-xs font-semibold text-emerald-800">✓ Retiro registrado</p>
                      <p className="text-[11px] text-emerald-700">
                        Ahora contá las denominaciones que quedan en caja ({fmt(cashLeft)}).
                      </p>
                    </div>
                  )}
                </div>

                {/* ── Cuadre del datáfono ── */}
                {cardRequired && (
                  <div className={`rounded-xl border p-3 space-y-2 ${
                    !cardFilled ? "border-amber-300 bg-amber-50"
                    : cardDiff === 0 ? "border-emerald-200 bg-emerald-50"
                    : "border-red-200 bg-red-50"
                  }`}>
                    <div className="flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-brand-dark/60 shrink-0" />
                      <h3 className="text-sm font-semibold text-brand-dark">Cierre del datáfono</h3>
                    </div>
                    <p className="text-[11px] text-brand-dark/60">
                      Sacá el cierre del datáfono y escribí el total que imprime. Sin esa comparación no se
                      puede cerrar el día.
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-brand-dark/40">Tarjeta en el sistema</p>
                        <p className="text-base font-bold tabular-nums text-brand-dark">{fmt(cardExpected)}</p>
                      </div>
                      <div>
                        <label htmlFor="card-reported" className="block text-[10px] uppercase tracking-wider text-brand-dark/40 mb-1">
                          Total del datáfono
                        </label>
                        <input
                          id="card-reported"
                          type="number" min={0} step={1} inputMode="numeric"
                          value={cardReported} placeholder="0"
                          onChange={(e) => setCardReported(e.target.value)}
                          className="w-full border border-brand-muted bg-white rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-brand-pink"
                        />
                      </div>
                    </div>

                    {cardFilled && (
                      <div className={`flex justify-between items-center text-xs font-semibold rounded-lg px-3 py-2 ${
                        cardDiff === 0 ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"
                      }`}>
                        <span>{cardDiff === 0 ? "✓ Cuadra con el sistema" : `⚠ ${cardDifferenceLabel(cardDiff)}`}</span>
                        <span className="tabular-nums">
                          {cardDiff !== 0 && `${cardDiff > 0 ? "+" : ""}${fmt(cardDiff)}`}
                        </span>
                      </div>
                    )}

                    {cardFilled && cardDiff !== 0 && (
                      <div>
                        <label htmlFor="card-note" className="block text-[11px] font-medium text-brand-dark mb-1">
                          ¿Por qué no cuadra? *
                        </label>
                        <textarea
                          id="card-note"
                          rows={2}
                          maxLength={MAX_CARD_NOTE}
                          value={cardNote}
                          placeholder="Ej: una venta se cobró en tarjeta y se anotó en efectivo"
                          onChange={(e) => setCardNote(e.target.value)}
                          className="w-full border border-brand-muted bg-white rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:border-brand-pink resize-none"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* ── Cuadre de SINPE (opcional) ── */}
                {sinpeOffered && (
                  <div className={`rounded-xl border p-3 space-y-2 ${
                    !sinpeFilled ? "border-brand-muted bg-gray-50"
                    : sinpeDiff === 0 ? "border-emerald-200 bg-emerald-50"
                    : "border-red-200 bg-red-50"
                  }`}>
                    <div className="flex items-center gap-2">
                      <Smartphone className="w-4 h-4 text-brand-dark/60 shrink-0" />
                      <h3 className="text-sm font-semibold text-brand-dark">Cuadre de SINPE</h3>
                      <span className="text-[10px] uppercase tracking-wider text-brand-dark/40">Opcional</span>
                    </div>
                    <p className="text-[11px] text-brand-dark/60">
                      Revisá en el banco cuánto entró hoy por SINPE y escribilo. Si lo dejás vacío, el día se cierra igual.
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-brand-dark/40">SINPE en el sistema</p>
                        <p className="text-base font-bold tabular-nums text-brand-dark">{fmt(sinpeExpected)}</p>
                      </div>
                      <div>
                        <label htmlFor="sinpe-reported" className="block text-[10px] uppercase tracking-wider text-brand-dark/40 mb-1">
                          Total en el banco
                        </label>
                        <input
                          id="sinpe-reported"
                          type="number" min={0} step={1} inputMode="numeric"
                          value={sinpeReported} placeholder="0"
                          onChange={(e) => setSinpeReported(e.target.value)}
                          className="w-full border border-brand-muted bg-white rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-brand-pink"
                        />
                      </div>
                    </div>

                    {sinpeFilled && (
                      <div className={`flex justify-between items-center text-xs font-semibold rounded-lg px-3 py-2 ${
                        sinpeDiff === 0 ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"
                      }`}>
                        <span>{sinpeDiff === 0 ? "✓ Cuadra con el sistema" : `⚠ ${sinpeDifferenceLabel(sinpeDiff)}`}</span>
                        <span className="tabular-nums">
                          {sinpeDiff !== 0 && `${sinpeDiff > 0 ? "+" : ""}${fmt(sinpeDiff)}`}
                        </span>
                      </div>
                    )}

                    {sinpeFilled && sinpeDiff !== 0 && (
                      <div>
                        <label htmlFor="sinpe-note" className="block text-[11px] font-medium text-brand-dark mb-1">
                          ¿Por qué no cuadra? *
                        </label>
                        <textarea
                          id="sinpe-note"
                          rows={2}
                          maxLength={MAX_CARD_NOTE}
                          value={sinpeNote}
                          placeholder="Ej: una venta por SINPE se anotó en efectivo, o no se registró"
                          onChange={(e) => setSinpeNote(e.target.value)}
                          className="w-full border border-brand-muted bg-white rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:border-brand-pink resize-none"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Dejo en caja + Observaciones */}
                <div className="grid grid-cols-2 gap-3 pt-1 border-t border-brand-muted/50">
                  <div>
                    <label className="block text-xs font-medium text-brand-dark mb-1">Dejo en caja</label>
                    <input
                      type="number" min={0} step={1}
                      value={cashLeft || ""} placeholder="0"
                      onChange={(e) => { setCashLeft(Math.max(0, Number(e.target.value))); setCashLeftTouched(true); }}
                      className="w-full border border-brand-muted rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-brand-pink"
                    />
                    <p className="text-[10px] text-brand-dark/40 mt-0.5">El efectivo que queda en la caja: con esto arranca mañana</p>
                    {cashLeft === 0 && totalContado > 0 && (
                      <p className="text-[10px] font-medium text-red-600 mt-0.5">
                        Mañana la caja va a arrancar en ₡0. Si queda plata en la caja, poné cuánto: si no, mañana el cierre no cuadra.
                      </p>
                    )}
                    {totalContado > 0 && cashLeft > totalContado && (
                      <p className="text-[10px] text-amber-600 mt-0.5">
                        Estás dejando más ({fmt(cashLeft)}) de lo que contaste ({fmt(totalContado)}).
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-brand-dark mb-1">Observaciones</label>
                    <textarea
                      rows={2}
                      value={notes} placeholder="Notas (opcional)"
                      onChange={(e) => setNotes(e.target.value)}
                      className="w-full border border-brand-muted rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:border-brand-pink resize-none"
                    />
                  </div>
                </div>

                {/* Botón de cierre — dentro del panel en desktop */}
                <Button
                  onClick={handleClose}
                  disabled={closing || !today?.sales.length || !session.open || !closeReady}
                  title={blockReason || undefined}
                  className="w-full gap-2"
                >
                  {closing && <Loader2 className="w-4 h-4 animate-spin" />}
                  Cerrar el día
                </Button>
                {blockReason && !closing && (
                  <p className="text-[11px] text-center text-amber-600 -mt-1">{blockReason}</p>
                )}
              </section>
            </div>
          </div>
        )}

        {/* ── Ventas del día + Productos (debajo del grid) ─────────── */}
        {(showArqueo || closedToday) && (
          <div className="mt-5 grid grid-cols-1 lg:grid-cols-2 gap-5" id="print-area">

            {/* Ventas del día */}
            {(today?.sales.length ?? 0) > 0 && (
              <section className="bg-white rounded-2xl border border-brand-muted p-4 space-y-3">
                <h2 className="font-semibold text-brand-dark">Ventas del día</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-brand-muted text-brand-dark/50 text-xs">
                        <th className="text-left py-1.5 pr-3 font-medium">Hora</th>
                        <th className="text-left py-1.5 pr-3 font-medium">Encargado</th>
                        <th className="text-left py-1.5 pr-3 font-medium">Método</th>
                        <th className="text-right py-1.5 font-medium">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {today?.sales.map((sale) => (
                        <tr key={sale._id} className="border-b border-gray-50 hover:bg-gray-50 transition-colors align-top">
                          <td className="py-1.5 pr-3 text-brand-dark/60 font-mono text-xs">{fmtTime(sale.saleDate)}</td>
                          <td className="py-1.5 pr-3 text-brand-dark/70 text-xs">{sale.cashUserName || "—"}</td>
                          <td className="py-1.5 pr-3">
                            {isPaymentMethod(sale.paymentMethod)
                              ? <PaymentMethodLabel method={sale.paymentMethod} iconClass="w-3.5 h-3.5" className="text-xs font-medium text-brand-dark" />
                              : <span className="text-xs">{sale.paymentMethod}</span>}
                            {sale.paymentMethod === "mixto" && sale.mixedPayment && (
                              <div className="mt-0.5 space-y-0.5">
                                {SPLIT_METHODS.map((m) =>
                                  (sale.mixedPayment![m] ?? 0) > 0 ? (
                                    <div key={m} className="text-[10px] text-brand-dark/40">
                                      <PaymentMethodLabel method={m} iconClass="w-2.5 h-2.5" />: {fmt(sale.mixedPayment![m])}
                                    </div>
                                  ) : null
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-1.5 text-right font-semibold text-brand-dark text-sm">{fmt(sale.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Ventas por sección del negocio */}
            {today?.sectionsSummary && today.sectionsSummary.length > 0 && (
              <SectionSalesCard totals={today.sectionsSummary} compact />
            )}

            {/* Productos vendidos */}
            {(today?.productsSummary.filter((p) => p.unitsSold > 0).length ?? 0) > 0 && (
              <section className="bg-white rounded-2xl border border-brand-muted p-4 space-y-3">
                <h2 className="font-semibold text-brand-dark">Productos vendidos</h2>
                <div className="space-y-0.5 max-h-64 overflow-y-auto">
                  {today?.productsSummary.filter((p) => p.unitsSold > 0).map((p) => (
                    <div key={p.productId} className="flex items-center justify-between gap-2 py-1.5 border-b border-gray-50 text-sm">
                      <span className="text-brand-dark text-sm">{p.productName}</span>
                      <span className="font-bold tabular-nums text-brand-pink text-xs shrink-0">{p.unitsSold} und.</span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* ── ESTADO: Caja cerrada → resumen del cierre ────────────── */}
        {closedToday && todayClose && (
          <section className="mt-5 bg-white rounded-2xl border border-emerald-200 p-4 space-y-3 no-print">
            <div className="flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600" />
              <h2 className="font-semibold text-brand-dark">Cierre registrado</h2>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <div className="bg-gray-50 rounded-xl p-2.5">
                <p className="text-xs text-brand-dark/50 mb-0.5">C. Inicial</p>
                <p className="font-semibold">{fmt(todayClose.openingAmount ?? 0)}</p>
              </div>
              <div className="bg-gray-50 rounded-xl p-2.5">
                <p className="text-xs text-brand-dark/50 mb-0.5">Dejo en caja</p>
                <p className="font-semibold">{fmt(todayClose.cashLeft ?? 0)}</p>
              </div>
              {todayClose.arqueo && (
                <div className="bg-gray-50 rounded-xl p-2.5">
                  <p className="text-xs text-brand-dark/50 mb-0.5">Arqueo contado</p>
                  <p className={`font-semibold ${todayClose.arqueo.diferencia === 0 ? "text-emerald-600" : todayClose.arqueo.diferencia < 0 ? "text-red-500" : "text-amber-600"}`}>
                    {fmt(todayClose.arqueo.totalContado)}
                    {todayClose.arqueo.diferencia !== 0 && (
                      <span className="ml-1 text-xs">({todayClose.arqueo.diferencia > 0 ? "+" : ""}{fmt(todayClose.arqueo.diferencia)})</span>
                    )}
                  </p>
                </div>
              )}
              <div className="bg-gray-50 rounded-xl p-2.5">
                <p className="text-xs text-brand-dark/50 mb-0.5">Ganancia neta</p>
                <p className={`font-semibold ${(today?.profit ?? 0) >= 0 ? "text-emerald-600" : "text-red-500"}`}>
                  {fmt(today?.profit ?? 0)}
                </p>
              </div>
            </div>
            {todayClose.cardReconciliation && (
              <div className={`rounded-xl px-3 py-2 text-xs border ${
                todayClose.cardReconciliation.difference === 0
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-red-200 bg-red-50 text-red-700"
              }`}>
                <p className="font-semibold">
                  Datáfono: {fmt(todayClose.cardReconciliation.reported)} · Sistema: {fmt(todayClose.cardReconciliation.expected)}
                  {todayClose.cardReconciliation.difference !== 0 && (
                    <> · {cardDifferenceLabel(todayClose.cardReconciliation.difference)}{" "}
                      {todayClose.cardReconciliation.difference > 0 ? "+" : ""}{fmt(todayClose.cardReconciliation.difference)}</>
                  )}
                </p>
                {todayClose.cardReconciliation.note && (
                  <p className="mt-0.5 italic opacity-80">{todayClose.cardReconciliation.note}</p>
                )}
              </div>
            )}
            {todayClose.sinpeReconciliation && (
              <div className={`rounded-xl px-3 py-2 text-xs border ${
                todayClose.sinpeReconciliation.difference === 0
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-red-200 bg-red-50 text-red-700"
              }`}>
                <p className="font-semibold">
                  SINPE en el banco: {fmt(todayClose.sinpeReconciliation.reported)} · Sistema: {fmt(todayClose.sinpeReconciliation.expected)}
                  {todayClose.sinpeReconciliation.difference !== 0 && (
                    <> · {sinpeDifferenceLabel(todayClose.sinpeReconciliation.difference)}{" "}
                      {todayClose.sinpeReconciliation.difference > 0 ? "+" : ""}{fmt(todayClose.sinpeReconciliation.difference)}</>
                  )}
                </p>
                {todayClose.sinpeReconciliation.note && (
                  <p className="mt-0.5 italic opacity-80">{todayClose.sinpeReconciliation.note}</p>
                )}
              </div>
            )}
            <OpeningCorrectionsList items={todayClose.openingCorrections ?? []} />
            {todayClose.notes && (
              <p className="text-xs text-brand-dark/50 italic border-t border-brand-muted/50 pt-2">{todayClose.notes}</p>
            )}
          </section>
        )}

        {/* ── Historial de cierres ──────────────────────────────────── */}
        {closes.length > 0 && (
          <section className="mt-5 bg-white rounded-2xl border border-brand-muted p-4 space-y-3 no-print">
            <h2 className="font-semibold text-brand-dark">Historial de cierres</h2>
            <div className="space-y-2">
              {closes.map((c, i) => (
                <div key={c._id} className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-gray-50 border border-gray-100 text-sm">
                  <div>
                    <p className="font-medium text-brand-dark text-sm">{fmtDate(c.closeDate)}</p>
                    {c.closedBy && <p className="text-xs text-brand-dark/40">{c.closedBy}</p>}
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <p className="font-bold text-emerald-600 text-sm">{fmt(c.salesTotal)}</p>
                      <p className="text-xs text-brand-dark/40">Ganancia: {fmt(c.profit)}</p>
                      {(c.sectionsSummary ?? []).filter((s) => s.revenue !== 0).map((s) => (
                        <p key={s.sectionId} className="text-xs text-brand-dark/40">{s.name}: {fmt(s.revenue)}</p>
                      ))}
                      {c.arqueo && (
                        <p className={`text-xs mt-0.5 ${
                          c.arqueo.diferencia === 0 ? "text-emerald-600" :
                          c.arqueo.diferencia < 0   ? "text-red-500" : "text-amber-600"
                        }`}>
                          Arqueo: {fmt(c.arqueo.totalContado)}
                          {c.arqueo.diferencia !== 0 && ` (${c.arqueo.diferencia > 0 ? "+" : ""}${fmt(c.arqueo.diferencia)})`}
                        </p>
                      )}
                      {c.cardReconciliation && (
                        <p className={`text-xs mt-0.5 ${c.cardReconciliation.difference === 0 ? "text-emerald-600" : "text-red-500"}`}>
                          Datáfono: {fmt(c.cardReconciliation.reported)}
                          {c.cardReconciliation.difference !== 0 && ` (${c.cardReconciliation.difference > 0 ? "+" : ""}${fmt(c.cardReconciliation.difference)})`}
                        </p>
                      )}
                      {c.sinpeReconciliation && (
                        <p className={`text-xs mt-0.5 ${c.sinpeReconciliation.difference === 0 ? "text-emerald-600" : "text-red-500"}`}>
                          SINPE banco: {fmt(c.sinpeReconciliation.reported)}
                          {c.sinpeReconciliation.difference !== 0 && ` (${c.sinpeReconciliation.difference > 0 ? "+" : ""}${fmt(c.sinpeReconciliation.difference)})`}
                        </p>
                      )}
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <ThermalPrintButton
                        printFn={printCierre}
                        label=""
                        className="p-2 text-sm"
                        getPayload={() => buildCashClosePayload({
                          businessName: businessName || "Mi negocio",
                          closeNumber: c.closeNumber ?? (closes.length - i),
                          date: c.closeDate,
                          closedBy: c.closedBy,
                          paymentBreakdown: c.paymentBreakdown,
                          salesTotal: c.salesTotal,
                          expensesTotal: c.expensesTotal,
                          profit: c.profit,
                          productsSummary: [],
                          arqueo: c.arqueo,
                          cardReconciliation: c.cardReconciliation,
                          sinpeReconciliation: c.sinpeReconciliation,
                          openingAmount: c.openingAmount,
                          withdrawals: c.withdrawals,
                          withdrawalsTotal: c.withdrawalsTotal,
                          deposits: c.deposits,
                          depositsTotal: c.depositsTotal,
                          cashLeft: c.cashLeft,
                          salesList: c.salesList,
                          notes: c.notes,
                        }, ticketConfig, c.arqueo?.denominaciones)}
                        onPdfFallback={() => printHistoryTicket(c, i)}
                      />
                      <button
                        type="button"
                        onClick={() => printHistoryTicket(c, i)}
                        title="Descargar ticket PDF"
                        className="p-2 rounded-lg border border-brand-muted text-brand-dark/50 hover:text-brand-pink hover:border-brand-pink/40 transition-colors"
                      >
                        <Printer className="w-4 h-4" />
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => setEditingCloseId(c._id)}
                          title="Editar cierre"
                          aria-label={`Editar cierre del ${fmtDate(c.closeDate)}`}
                          className="p-2 rounded-lg border border-brand-muted text-brand-dark/50 hover:text-brand-pink hover:border-brand-pink/40 transition-colors"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

      </div>

      {confirmingOpening && session.previousCashLeft !== null && openingValid && (
        <ConfirmOpeningDialog
          previousCashLeft={session.previousCashLeft}
          countedAmount={openingCounted}
          opening={openingLoading}
          onCorrect={() => {
            setConfirmingOpening(false);
            // Después de que el modal devuelve el foco, para poder corregir el monto de una vez.
            setTimeout(() => document.getElementById("opening-counted")?.focus(), 0);
          }}
          onConfirm={handleOpenSession}
        />
      )}

      {editingClose && (
        <EditCashCloseDialog
          close={editingClose}
          canEditCashLeft={editingClose._id === closes[0]?._id && !session.open}
          onClose={() => setEditingCloseId(null)}
          onSaved={async () => {
            setEditingCloseId(null);
            await loadData();
          }}
        />
      )}

      {correctingOpening && session.open && (
        <CorrectOpeningDialog
          cashSession={session.open}
          onClose={() => setCorrectingOpening(false)}
          onSaved={async () => {
            setCorrectingOpening(false);
            setCloseError("");
            await loadData();
          }}
        />
      )}
    </>
  );
}
