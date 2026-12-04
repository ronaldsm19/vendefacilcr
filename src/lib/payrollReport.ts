/**
 * Planilla por rango de fechas: lo que le toca a cada persona por las horas que marcó en la jornada
 * laboral más su parte del 10 % de servicio. Es la base del reporte en PDF (resumen + una página por
 * persona) y de la boleta que se le manda por WhatsApp.
 *
 * Puro, sin base de datos ni reloj, para poder probarlo; la carga vive en
 * src/server/services/payrollReport.ts. Importa con rutas relativas para que las pruebas corran con
 * Node sin resolver alias.
 *
 * Reglas:
 *  - Horas: solo jornadas CERRADAS que empezaron dentro del rango (las abiertas todavía no cuentan).
 *  - Por hora: tarifa × minutos / 60. Por día: tarifa × días distintos con jornada.
 *  - Fijo quincenal o mensual: se prorratea por día calendario del rango; una quincena o un mes
 *    completos dan la tarifa exacta.
 *  - 10 %: el servicio cobrado en el rango se reparte en proporción a los minutos trabajados, solo
 *    entre quienes lo reciben (tarifa con "recibe el 10 %"). Si nadie está marcado, entre todos,
 *    como hacía el reporte de servicio antes de la planilla.
 *  - Todo en colones enteros; los repartos suman exacto (mayor residuo).
 */
import type { PayMode, StaffPay } from "./payroll";

// Copias de src/lib/payroll.ts (amountForPay) y src/lib/proportionalRounding.ts: este archivo no
// importa nada en ejecución para que las pruebas corran con Node. La prueba verifica que den lo mismo.
export function amountForPay(pay: StaffPay, minutes: number, days: number): number {
  if (pay.rate <= 0) return 0;
  if (pay.mode === "hora") return Math.round((pay.rate * minutes) / 60);
  if (pay.mode === "dia") return pay.rate * days;
  return pay.rate;
}

export function distributeProportionally(total: number, weights: number[]): number[] {
  const sumWeights = weights.reduce((a, b) => a + b, 0);
  if (sumWeights <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sumWeights);
  const floors = raw.map(Math.floor);
  let leftover = total - floors.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, remainder: r - floors[i] })).sort((a, b) => b.remainder - a.remainder || a.i - b.i);
  const result = [...floors];
  for (let k = 0; k < order.length && leftover > 0; k++, leftover--) result[order[k].i] += 1;
  return result;
}

const CR_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Día de Costa Rica (YYYY-MM-DD) de un instante. */
export function crDay(d: Date): string {
  return new Date(d.getTime() - CR_OFFSET_MS).toISOString().slice(0, 10);
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
}

/** Días del tramo de pago (quincena o mes) al que pertenece ese día. */
function periodLength(mode: "quincena" | "mes", day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  const dim = daysInMonth(y, m - 1);
  if (mode === "mes") return dim;
  return d <= 15 ? 15 : dim - 15;
}

/** Días calendario de Costa Rica dentro de [from, to). */
export function daysOfRange(from: Date, to: Date): string[] {
  const out: string[] = [];
  const first = crDay(from);
  const last = crDay(new Date(to.getTime() - 1));
  for (let t = Date.parse(`${first}T00:00:00Z`); ; t += DAY_MS) {
    const key = new Date(t).toISOString().slice(0, 10);
    out.push(key);
    if (key >= last || out.length > 400) break;
  }
  return out;
}

/** Sueldo fijo que corresponde al rango, prorrateado por día del tramo al que pertenece cada día. */
export function fixedAmountForRange(pay: StaffPay, from: Date, to: Date): number {
  if (pay.rate <= 0 || (pay.mode !== "quincena" && pay.mode !== "mes")) return 0;
  const mode = pay.mode;
  const exact = daysOfRange(from, to).reduce((s, day) => s + pay.rate / periodLength(mode, day), 0);
  return Math.round(exact);
}

export function isFixedMode(mode: PayMode): boolean {
  return mode === "quincena" || mode === "mes";
}

export interface ServiceWorker {
  staffUserId: string;
  minutes: number;
  /** Si le toca parte del 10 %. */
  eligible: boolean;
}

/**
 * Reparte el 10 % entre quienes lo reciben, por minutos. Devuelve el monto y la parte (0 a 1) de
 * cada uno, en el mismo orden. Si nadie está marcado como "recibe el 10 %", entran todos.
 */
export function splitService(total: number, workers: ServiceWorker[]): { amount: number; share: number; eligible: boolean }[] {
  const anyEligible = workers.some((w) => w.eligible);
  const counts = workers.map((w) => (!anyEligible || w.eligible ? w.minutes : 0));
  const sum = counts.reduce((a, b) => a + b, 0);
  const amounts = distributeProportionally(Math.max(0, Math.round(total)), counts);
  return workers.map((w, i) => ({
    amount: amounts[i],
    share: sum > 0 ? counts[i] / sum : 0,
    eligible: !anyEligible || w.eligible,
  }));
}

// ── Entrada y salida ─────────────────────────────────────────────────────────

export interface PayrollReportShiftInput {
  _id: string;
  staffUserId: string;
  startedAt: Date;
  endedAt: Date | null;
  minutes: number;
  status: "abierta" | "cerrada";
  note: string;
  paid: boolean;
}

export interface PayrollReportStaffInput {
  _id: string;
  name: string;
  role: string;
  phone: string;
  pay: StaffPay;
}

export interface PayrollReportShift {
  _id: string;
  day: string;
  startedAt: string;
  endedAt: string;
  minutes: number;
  /** Lo que paga esta jornada; null en sueldo fijo (no depende de las horas). */
  amount: number | null;
  note: string;
  paid: boolean;
}

export interface PayrollReportEmployee {
  staffUserId: string;
  name: string;
  role: string;
  phone: string;
  pay: StaffPay;
  shifts: PayrollReportShift[];
  minutes: number;
  days: number;
  hoursAmount: number;
  /** Parte del tiempo de quienes reciben el 10 %, de 0 a 1. */
  serviceShare: number;
  serviceAmount: number;
  /** Si le toca 10 %; si no, serviceAmount es 0. */
  receivesService: boolean;
  total: number;
  /** Minutos de jornadas ya cubiertas por un pago. */
  paidMinutes: number;
  /** Jornadas abiertas que empezaron en el rango: sus horas todavía no cuentan. */
  openShifts: number;
}

export interface PayrollReport {
  from: string;
  to: string;
  /** Servicio cobrado en el rango (ventas con 10 %). */
  serviceTotal: number;
  employees: PayrollReportEmployee[];
  totals: { minutes: number; hoursAmount: number; serviceAmount: number; total: number };
}

/** Reparto de `total` entre jornadas por minutos, para la columna "A pagar" de cada día. */
function amountsPerShift(pay: StaffPay, shifts: PayrollReportShiftInput[], total: number): (number | null)[] {
  if (isFixedMode(pay.mode)) return shifts.map(() => null);
  if (pay.mode === "dia") {
    // La tarifa del día va en la primera jornada del día; las demás de ese día no suman.
    const seen = new Set<string>();
    return shifts.map((s) => {
      const day = crDay(s.startedAt);
      if (seen.has(day)) return 0;
      seen.add(day);
      return pay.rate;
    });
  }
  return distributeProportionally(total, shifts.map((s) => s.minutes));
}

/**
 * Arma la planilla del rango. `staff` decide quién sale y en qué orden; las jornadas de personas
 * que no vienen en `staff` igual cuentan para repartir el 10 % (el servicio se lo ganaron entre
 * todos los que trabajaron).
 */
export function buildPayrollReport(input: {
  from: Date;
  to: Date;
  staff: PayrollReportStaffInput[];
  shifts: PayrollReportShiftInput[];
  serviceTotal: number;
  /** "recibe el 10 %" de las personas que trabajaron y no vienen en `staff` (inactivas, etc.). */
  otherEligible?: Record<string, boolean>;
}): PayrollReport {
  const { from, to } = input;
  const inRange = input.shifts
    .filter((s) => s.startedAt >= from && s.startedAt < to)
    .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
  const closed = inRange.filter((s) => s.status === "cerrada");

  const minutesByStaff = new Map<string, number>();
  for (const s of closed) minutesByStaff.set(s.staffUserId, (minutesByStaff.get(s.staffUserId) ?? 0) + s.minutes);

  const staffById = new Map(input.staff.map((s) => [s._id, s]));
  const workerIds = Array.from(new Set([...input.staff.map((s) => s._id), ...minutesByStaff.keys()]));
  const split = splitService(
    input.serviceTotal,
    workerIds.map((id) => ({
      staffUserId: id,
      minutes: minutesByStaff.get(id) ?? 0,
      eligible: staffById.has(id) ? staffById.get(id)!.pay.includesService : input.otherEligible?.[id] === true,
    })),
  );
  const serviceById = new Map(workerIds.map((id, i) => [id, split[i]]));

  const employees: PayrollReportEmployee[] = input.staff.map((st) => {
    const mine = closed.filter((s) => s.staffUserId === st._id);
    const minutes = mine.reduce((sum, s) => sum + s.minutes, 0);
    const days = new Set(mine.map((s) => crDay(s.startedAt))).size;
    const hoursAmount = isFixedMode(st.pay.mode)
      ? (minutes > 0 ? fixedAmountForRange(st.pay, from, to) : 0)
      : amountForPay(st.pay, minutes, days);
    const perShift = amountsPerShift(st.pay, mine, hoursAmount);
    const service = serviceById.get(st._id) ?? { amount: 0, share: 0, eligible: false };
    const serviceAmount = service.eligible ? service.amount : 0;
    return {
      staffUserId: st._id,
      name: st.name,
      role: st.role,
      phone: st.phone,
      pay: st.pay,
      shifts: mine.map((s, i) => ({
        _id: s._id,
        day: crDay(s.startedAt),
        startedAt: s.startedAt.toISOString(),
        endedAt: (s.endedAt ?? s.startedAt).toISOString(),
        minutes: s.minutes,
        amount: perShift[i],
        note: s.note,
        paid: s.paid,
      })),
      minutes,
      days,
      hoursAmount,
      serviceShare: service.eligible ? service.share : 0,
      serviceAmount,
      receivesService: service.eligible,
      total: hoursAmount + serviceAmount,
      paidMinutes: mine.filter((s) => s.paid).reduce((sum, s) => sum + s.minutes, 0),
      openShifts: inRange.filter((s) => s.staffUserId === st._id && s.status === "abierta").length,
    };
  });

  return {
    from: from.toISOString(),
    to: to.toISOString(),
    serviceTotal: Math.max(0, Math.round(input.serviceTotal)),
    employees,
    totals: {
      minutes: employees.reduce((s, e) => s + e.minutes, 0),
      hoursAmount: employees.reduce((s, e) => s + e.hoursAmount, 0),
      serviceAmount: employees.reduce((s, e) => s + e.serviceAmount, 0),
      total: employees.reduce((s, e) => s + e.total, 0),
    },
  };
}

// ── Texto ────────────────────────────────────────────────────────────────────

/** "6:05" a partir de minutos, como en la hoja de cálculo de los negocios. */
export function hoursClock(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}

/** "22,40" horas en decimal, con coma. */
export function hoursDecimal(minutes: number): string {
  return (Math.max(0, minutes) / 60).toLocaleString("es-CR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** "10,24 %". */
export function percent(share: number): string {
  return `${(share * 100).toLocaleString("es-CR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;
}

/** Último día incluido de un rango [from, to). */
export function lastDayOf(to: Date): string {
  return crDay(new Date(to.getTime() - 1));
}

/** "15/11/2026". */
export function dayShort(day: string): string {
  const [y, m, d] = day.split("-");
  return `${d}/${m}/${y}`;
}

/** "1 al 15 de noviembre de 2026" o "28 de octubre al 3 de noviembre de 2026". */
export function rangeText(from: Date, to: Date): string {
  const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "setiembre", "octubre", "noviembre", "diciembre"];
  const a = crDay(from).split("-").map(Number);
  const b = lastDayOf(to).split("-").map(Number);
  if (a[0] === b[0] && a[1] === b[1] && a[2] === b[2]) return `${a[2]} de ${MONTHS[a[1] - 1]} de ${a[0]}`;
  if (a[0] === b[0] && a[1] === b[1]) return `${a[2]} al ${b[2]} de ${MONTHS[a[1] - 1]} de ${a[0]}`;
  if (a[0] === b[0]) return `${a[2]} de ${MONTHS[a[1] - 1]} al ${b[2]} de ${MONTHS[b[1] - 1]} de ${a[0]}`;
  return `${a[2]} de ${MONTHS[a[1] - 1]} de ${a[0]} al ${b[2]} de ${MONTHS[b[1] - 1]} de ${b[0]}`;
}
