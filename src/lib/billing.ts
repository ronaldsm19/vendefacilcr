/**
 * Cobro de la mensualidad de cada negocio: precio de lista, descuentos, planes sin costo y fechas.
 * Lógica pura, sin base: la usan el cobro automático, las rutas y las pantallas del superadmin.
 *
 * Fechas en hora de Costa Rica (UTC−6, sin horario de verano): una factura "vence el 1/12" a las
 * 00:00 de Costa Rica, y los días se cuentan en esa zona aunque el servidor corra en UTC.
 */

export type PlanKey = "emprende" | "pro" | "premium";
export const PLAN_KEYS: PlanKey[] = ["emprende", "pro", "premium"];
export const PLAN_LABELS: Record<PlanKey, string> = { emprende: "Emprende", pro: "Pro", premium: "Premium" };
export const DEFAULT_PLAN_PRICES: Record<PlanKey, number> = { emprende: 12900, pro: 17900, premium: 24900 };

export type DiscountType = "none" | "percent" | "amount";

/** Lo que el superadmin define para el cobro de un negocio. */
export interface TenantBilling {
  discountType: DiscountType;
  /** Porcentaje (1–100) o monto en colones, según discountType. */
  discountValue: number;
  /** Último día (inclusive) en que aplica el descuento; null = sin fecha de fin. */
  discountUntil: Date | string | null;
  discountLabel: string;
  free: boolean;
  /** Último día (inclusive) sin costo; null = sin fecha de fin. */
  freeUntil: Date | string | null;
  freeReason: string;
  /**
   * Programa Restaurantes Fundadores: el primer mes del programa (00:00 de CR del día 1); null = no
   * está en el programa. Mientras esté, el precio sale del calendario del programa y no de los
   * campos de arriba (ver resolveBilling).
   */
  founderStart: Date | string | null;
  /**
   * Inicio del servicio: el día en que el negocio empezó con nosotros. Fija su día de cobro (entró el
   * 14 → cada mes vence el 14). null = negocio viejo sin fecha: vence el día 1, como siempre.
   */
  billingStart: Date | string | null;
}

export const DEFAULT_TENANT_BILLING: TenantBilling = {
  discountType: "none", discountValue: 0, discountUntil: null, discountLabel: "",
  free: false, freeUntil: null, freeReason: "", founderStart: null, billingStart: null,
};

// ── Programa Restaurantes Fundadores ────────────────────────────────────────

/**
 * Cupos del programa. Es un dato interno: no se publica en el landing ni en la propuesta.
 * Cuenta todos los negocios que entraron, también los que ya no están activos.
 */
export const FOUNDER_SLOTS = 10;
/** El programa es del plan Premium: en otro plan el negocio paga el precio de lista de ese plan. */
export const FOUNDER_PLAN: PlanKey = "premium";
export const FOUNDER_LABEL = "Restaurante fundador";

/**
 * El calendario del programa, por meses de cobro contados desde el primero:
 * - mes 1 (y cualquier mes anterior, mientras se configura): sin costo;
 * - meses 2 a 4: 50% de descuento;
 * - del mes 5 en adelante: 20% de descuento, sin fecha de fin.
 */
export const FOUNDER_STAGES = { freeMonths: 1, halfMonths: 3, halfPercent: 50, foreverPercent: 20 } as const;

/** El cobro de un negocio con los valores por defecto para lo que falte (negocios viejos). */
export function billingOf(tenant: { billing?: Partial<TenantBilling> | null }): TenantBilling {
  return { ...DEFAULT_TENANT_BILLING, ...(tenant.billing ?? {}) };
}

export const formatCRC = (n: number) => `₡${Math.round(n).toLocaleString("es-CR")}`;

/** Los descuentos se redondean a los ₡100 más cercanos: 24.900 − 20% = 19.920 → 19.900. */
export const roundTo100 = (n: number) => Math.round(n / 100) * 100;

// ── Fechas en Costa Rica ─────────────────────────────────────────────────────

const CR_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface CrDay { y: number; m: number; d: number }

export function crDay(date: Date): CrDay {
  const x = new Date(date.getTime() - CR_OFFSET_MS);
  return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() };
}

/** 00:00 de Costa Rica del día dado (acepta meses y días fuera de rango: 13/2026 → 1/2027). */
export function crMidnight(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m - 1, d) + CR_OFFSET_MS);
}

export function startOfCrDay(date: Date): Date {
  const { y, m, d } = crDay(date);
  return crMidnight(y, m, d);
}

export const addDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY_MS);

/** Días enteros de a hasta b (ambos llevados a las 00:00 de CR). */
export function daysBetween(a: Date, b: Date): number {
  return Math.round((startOfCrDay(b).getTime() - startOfCrDay(a).getTime()) / DAY_MS);
}

export function formatCrDate(date: Date | string): string {
  const { y, m, d } = crDay(new Date(date));
  return `${d}/${m}/${y}`;
}

/** Valor para un <input type="date"> (AAAA-MM-DD en hora de CR). */
export function toInputDate(date: Date | string | null | undefined): string {
  if (!date) return "";
  const { y, m, d } = crDay(new Date(date));
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** De un <input type="date"> a las 00:00 de CR de ese día (null si está vacío o mal). */
export function fromInputDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? crMidnight(Number(match[1]), Number(match[2]), Number(match[3])) : null;
}

export const MONTH_NAMES =["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const periodLabel = (y: number, m: number) => `${MONTH_NAMES[m - 1]} ${y}`;

/** El mes siguiente a (y, m). */
export function nextPeriod(y: number, m: number): { y: number; m: number } {
  return m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 };
}

export const periodKey = (y: number, m: number) => y * 100 + m;

/** Fecha de vencimiento de un mes: el día de cobro a las 00:00 de CR (el 31 cae el último día en meses cortos). */
export const periodDueDate = (y: number, m: number, dueDay = 1) => crMidnight(y, m, Math.min(dueDay, daysInMonth(y, m)));

export function daysInMonth(y: number, m: number): number {
  return crDay(crMidnight(y, m + 1, 0)).d;
}

/** El día del mes en que le vence la mensualidad a un negocio: el de su inicio del servicio (o del programa de fundadores); si no tiene, el 1. */
export function billingDayOf(billing: Pick<TenantBilling, "billingStart" | "founderStart">): number {
  const start = billing.billingStart ?? billing.founderStart;
  return start ? crDay(new Date(start)).d : 1;
}

/** Vencimiento del mes (y, m) de un negocio, según su día de cobro. */
export function periodDueFor(billing: Pick<TenantBilling, "billingStart" | "founderStart">, y: number, m: number): Date {
  return periodDueDate(y, m, billingDayOf(billing));
}

/** El primer cobro de un negocio que vence hoy o después: el mes y su vencimiento. */
export function upcomingPeriodFor(billing: Pick<TenantBilling, "billingStart" | "founderStart">, now: Date): { y: number; m: number; due: Date } {
  const today = startOfCrDay(now);
  const { y, m } = crDay(now);
  const due = periodDueFor(billing, y, m);
  if (due.getTime() >= today.getTime()) return { y, m, due };
  const n = nextPeriod(y, m);
  return { ...n, due: periodDueFor(billing, n.y, n.m) };
}

// ── Precio ──────────────────────────────────────────────────────────────────

/** Si una fecha "hasta" (inclusive) todavía cubre el día dado. */
function coversDay(until: Date | string | null, day: Date): boolean {
  if (!until) return true;
  return startOfCrDay(day).getTime() <= startOfCrDay(new Date(until)).getTime();
}

/** De un <input type="month"> (AAAA-MM) a las 00:00 de CR del día 1 de ese mes (null si está mal). */
export function fromInputMonth(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) return null;
  return crMidnight(Number(match[1]), Number(match[2]), 1);
}

/** Valor para un <input type="month"> (AAAA-MM en hora de CR). */
export function toInputMonth(date: Date | string | null | undefined): string {
  if (!date) return "";
  const { y, m } = crDay(new Date(date));
  return `${y}-${String(m).padStart(2, "0")}`;
}

/**
 * Meses de cobro cumplidos desde el inicio del programa hasta el día dado (0 = el primer mes). Se
 * cuentan de aniversario a aniversario: si entró el 14 de noviembre, del 14/11 al 13/12 es el mes 0
 * y el 14/12 empieza el mes 1. Con inicio el día 1 es lo mismo que contar meses de calendario.
 */
function monthsSince(start: Date | string, day: Date): number {
  const s = crDay(new Date(start));
  const d = crDay(day);
  const months = (d.y * 12 + d.m) - (s.y * 12 + s.m);
  return d.d < Math.min(s.d, daysInMonth(d.y, d.m)) ? months - 1 : months;
}

/** Las etapas del programa a partir de su primer mes, para mostrarlas ("diciembre 2026", etc.). */
export function founderSchedule(start: Date | string) {
  const s = crDay(new Date(start));
  const at = (offset: number) => { const d = crDay(crMidnight(s.y, s.m + offset, 1)); return periodLabel(d.y, d.m); };
  const { freeMonths, halfMonths } = FOUNDER_STAGES;
  return {
    free: at(0),
    halfFrom: at(freeMonths),
    halfTo: at(freeMonths + halfMonths - 1),
    foreverFrom: at(freeMonths + halfMonths),
  };
}

/**
 * Las etapas del programa con fechas exactas, contadas de aniversario a aniversario desde su inicio
 * (entró el 14/11 → sin costo hasta el 13/12, al 50% del 14/12 al 13/03, el 20% desde el 14/03).
 */
export function founderStageDates(start: Date | string) {
  const s = crDay(new Date(start));
  const anniversary = (offset: number) => { const a = crDay(crMidnight(s.y, s.m + offset, 1)); return periodDueDate(a.y, a.m, s.d); };
  const { freeMonths, halfMonths } = FOUNDER_STAGES;
  return {
    freeFrom: formatCrDate(anniversary(0)),
    freeTo: formatCrDate(addDays(anniversary(freeMonths), -1)),
    halfFrom: formatCrDate(anniversary(freeMonths)),
    halfTo: formatCrDate(addDays(anniversary(freeMonths + halfMonths), -1)),
    foreverFrom: formatCrDate(anniversary(freeMonths + halfMonths)),
  };
}

/**
 * El cobro que rige un día dado. Para un negocio del programa de fundadores en el plan Premium, sale
 * del calendario del programa; para cualquier otro, es el que definió el superadmin tal cual.
 * Las fechas "hasta" que devuelve son las del fin de cada etapa, para mostrarlas al dueño.
 */
export function resolveBilling(plan: string, billing: TenantBilling, day: Date): TenantBilling {
  if (!billing.founderStart || plan !== FOUNDER_PLAN) return billing;
  const s = crDay(new Date(billing.founderStart));
  // Último día de una etapa: el día antes del aniversario siguiente (con inicio el 1, el último del mes).
  const lastDayOf = (offset: number) => {
    const a = crDay(crMidnight(s.y, s.m + offset + 1, 1));
    return addDays(periodDueDate(a.y, a.m, s.d), -1);
  };
  const k = monthsSince(billing.founderStart, day);
  const { freeMonths, halfMonths, halfPercent, foreverPercent } = FOUNDER_STAGES;
  const base = { ...billing, free: false, freeUntil: null, freeReason: "", discountLabel: FOUNDER_LABEL, discountType: "percent" as const };
  if (k < freeMonths) {
    return { ...base, free: true, freeUntil: lastDayOf(freeMonths - 1), freeReason: `${FOUNDER_LABEL}: mes sin costo`, discountType: "none", discountValue: 0, discountUntil: null, discountLabel: "" };
  }
  if (k < freeMonths + halfMonths) {
    return { ...base, discountValue: halfPercent, discountUntil: lastDayOf(freeMonths + halfMonths - 1) };
  }
  return { ...base, discountValue: foreverPercent, discountUntil: null };
}

export function isFreeOn(billing: TenantBilling, day: Date): boolean {
  return billing.free && coversDay(billing.freeUntil, day);
}

export function discountActiveOn(billing: TenantBilling, day: Date): boolean {
  return billing.discountType !== "none" && billing.discountValue > 0 && coversDay(billing.discountUntil, day);
}

export interface PriceBreakdown {
  listAmount: number;
  discountAmount: number;
  /** Lo que paga. 0 si es sin costo. */
  amount: number;
  /** "Cliente fundador −20%", "Cortesía", o "" sin descuento. */
  discountLabel: string;
  free: boolean;
}

export function describeDiscount(billing: TenantBilling): string {
  const amount = billing.discountType === "percent" ? `−${billing.discountValue}%` : `−${formatCRC(billing.discountValue)}`;
  return [billing.discountLabel.trim() || "Descuento", amount].join(" ");
}

/** Lo que paga un negocio por un mes, según su plan y su cobro, en la fecha de vencimiento de ese mes. */
export function priceFor(
  plan: string,
  rawBilling: TenantBilling,
  prices: Record<PlanKey, number>,
  onDay: Date,
): PriceBreakdown {
  const billing = resolveBilling(plan, rawBilling, onDay);
  const listAmount = prices[plan as PlanKey] ?? DEFAULT_PLAN_PRICES[plan as PlanKey] ?? DEFAULT_PLAN_PRICES.emprende;
  if (isFreeOn(billing, onDay)) {
    return { listAmount, discountAmount: listAmount, amount: 0, discountLabel: billing.freeReason.trim() || "Cortesía", free: true };
  }
  if (!discountActiveOn(billing, onDay)) {
    return { listAmount, discountAmount: 0, amount: listAmount, discountLabel: "", free: false };
  }
  const raw = billing.discountType === "percent"
    ? listAmount * (1 - Math.min(100, billing.discountValue) / 100)
    : listAmount - billing.discountValue;
  const amount = Math.max(0, roundTo100(raw));
  return { listAmount, discountAmount: listAmount - amount, amount, discountLabel: describeDiscount(billing), free: false };
}

// ── Métodos de pago ─────────────────────────────────────────────────────────

export const PAYMENT_METHODS = [
  { value: "sinpe", label: "SINPE Móvil" },
  { value: "transferencia", label: "Transferencia" },
  { value: "efectivo", label: "Efectivo" },
  { value: "otro", label: "Otro" },
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]["value"];
