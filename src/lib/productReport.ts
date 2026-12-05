/**
 * Reporte de ventas por producto: filtros, períodos y sumas. Todo acá es puro (sin base de datos ni
 * reloj) para poder probarlo; la carga de datos vive en src/server/services/productReport.ts.
 *
 * Qué significa cada número:
 *  - Ventas: lo cobrado por el producto (con sus extras), sin IVA, servicio, propina ni envío.
 *  - Gastos: lo que le costó al negocio lo vendido. Cada línea usa el costo guardado el día de la
 *    venta; las ventas viejas no lo tienen y usan el costo de hoy (el reporte lo avisa).
 *  - Ganancia: ventas menos gastos.
 */
import type { PurchaseMode } from "./purchaseMode";

// Copia local de la lista de src/lib/purchaseMode.ts: este archivo no importa nada en ejecución para
// que las pruebas corran con Node sin resolver rutas.
function isPurchaseMode(v: unknown): v is PurchaseMode {
  return v === "directa" || v === "consignacion" || v === "propia";
}

export const GROUP_BYS = ["day", "week", "month", "year"] as const;
export type GroupBy = (typeof GROUP_BYS)[number];
export const GROUP_BY_LABELS: Record<GroupBy, string> = { day: "Día", week: "Semana", month: "Mes", year: "Año" };

export const REPORT_SHOWS = ["todo", "ventas", "ganancias", "gastos"] as const;
export type ReportShow = (typeof REPORT_SHOWS)[number];

export type ModeFilter = "todos" | PurchaseMode;

/** Máximo de días que abarca un reporte (tres años): más allá no cabe en una hoja ni en una consulta. */
export const MAX_REPORT_DAYS = 1096;
export const MAX_REPORT_PRODUCTS = 500;

export interface ReportFilters {
  /** Primer día, AAAA-MM-DD en hora de Costa Rica. */
  from: string;
  /** Último día (incluido). */
  to: string;
  groupBy: GroupBy;
  /** Vacío = todos los productos. */
  productIds: string[];
  /** Vacío = cualquier proveedor. */
  supplierIds: string[];
  mode: ModeFilter;
  show: ReportShow;
}

// ── Fechas (Costa Rica = UTC-6, sin horario de verano) ───────────────────────

const CR_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MONTHS_LONG = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Milisegundos UTC de la medianoche "de calendario" de una clave AAAA-MM-DD (sin zona). */
function keyToUtc(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function utcToKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function isDayKey(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  return utcToKey(keyToUtc(v)) === v;
}

/** Día de Costa Rica (AAAA-MM-DD) al que pertenece un instante. */
export function crDayKey(date: Date): string {
  return utcToKey(date.getTime() - CR_OFFSET_MS);
}

export function addDays(key: string, days: number): string {
  return utcToKey(keyToUtc(key) + days * DAY_MS);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((keyToUtc(to) - keyToUtc(from)) / DAY_MS) + 1;
}

/** Rango para consultar: `{ $gte: start, $lt: endExclusive }`. */
export function rangeBoundsCR(from: string, to: string): { start: Date; endExclusive: Date } {
  return {
    start: new Date(keyToUtc(from) + CR_OFFSET_MS),
    endExclusive: new Date(keyToUtc(to) + DAY_MS + CR_OFFSET_MS),
  };
}

/** Lunes de la semana de un día. */
function mondayOf(key: string): string {
  const wd = new Date(keyToUtc(key)).getUTCDay();
  return addDays(key, -((wd + 6) % 7));
}

/** Clave del período al que pertenece un día. */
export function periodKey(dayKey: string, groupBy: GroupBy): string {
  if (groupBy === "day") return dayKey;
  if (groupBy === "week") return mondayOf(dayKey);
  if (groupBy === "month") return dayKey.slice(0, 7);
  return dayKey.slice(0, 4);
}

function shortDay(key: string, withYear: boolean): string {
  const [y, m, d] = key.split("-").map(Number);
  return `${d} ${MONTHS_SHORT[m - 1]}${withYear ? ` ${y}` : ""}`;
}

/** Nombre de un período para la tabla y el PDF; las semanas se recortan al rango pedido. */
export function periodLabel(key: string, groupBy: GroupBy, from: string, to: string): string {
  const spansYears = from.slice(0, 4) !== to.slice(0, 4);
  if (groupBy === "year") return key;
  if (groupBy === "month") {
    const [y, m] = key.split("-").map(Number);
    return `${MONTHS_LONG[m - 1]} ${y}`;
  }
  if (groupBy === "day") return shortDay(key, spansYears);
  const start = key < from ? from : key;
  const sunday = addDays(key, 6);
  const end = sunday > to ? to : sunday;
  if (start === end) return shortDay(start, spansYears);
  if (start.slice(0, 7) === end.slice(0, 7)) {
    return `${Number(start.slice(8))} al ${shortDay(end, spansYears)}`;
  }
  return `${shortDay(start, spansYears && start.slice(0, 4) !== end.slice(0, 4))} al ${shortDay(end, spansYears)}`;
}

/** Todos los períodos del rango, en orden, tengan ventas o no. */
export function listPeriodKeys(from: string, to: string, groupBy: GroupBy): string[] {
  const keys: string[] = [];
  let last = "";
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const k = periodKey(day, groupBy);
    if (k !== last) {
      keys.push(k);
      last = k;
    }
  }
  return keys;
}

function longDay(key: string, withMonth: boolean, withYear: boolean): string {
  const [y, m, d] = key.split("-").map(Number);
  return `${d}${withMonth ? ` de ${MONTHS_LONG[m - 1]}` : ""}${withYear ? ` de ${y}` : ""}`;
}

/** "Del 1 al 30 de noviembre de 2026". */
export function rangeLabel(from: string, to: string): string {
  if (from === to) return longDay(from, true, true);
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  return `Del ${longDay(from, !sameMonth, !sameYear)} al ${longDay(to, true, true)}`;
}

export const QUICK_RANGES = ["hoy", "ayer", "semana", "mes", "mes-pasado", "anio"] as const;
export type QuickRange = (typeof QUICK_RANGES)[number];
export const QUICK_RANGE_LABELS: Record<QuickRange, string> = {
  hoy: "Hoy",
  ayer: "Ayer",
  semana: "Esta semana",
  mes: "Este mes",
  "mes-pasado": "Mes pasado",
  anio: "Este año",
};

/** Fechas de un atajo, contando desde `today` (día de Costa Rica). */
export function quickRange(kind: QuickRange, today: string): { from: string; to: string } {
  const [y, m] = today.split("-").map(Number);
  if (kind === "hoy") return { from: today, to: today };
  if (kind === "ayer") {
    const d = addDays(today, -1);
    return { from: d, to: d };
  }
  if (kind === "semana") return { from: mondayOf(today), to: today };
  if (kind === "mes") return { from: `${today.slice(0, 7)}-01`, to: today };
  if (kind === "anio") return { from: `${y}-01-01`, to: today };
  const firstThis = `${today.slice(0, 7)}-01`;
  const lastPrev = addDays(firstThis, -1);
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  return { from: `${py}-${pad(pm)}-01`, to: lastPrev };
}

// ── Filtros ──────────────────────────────────────────────────────────────────

function idList(raw: unknown): string[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > MAX_REPORT_PRODUCTS) return null;
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== "string" || !/^[a-f0-9]{24}$/i.test(v)) return null;
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

/** Valida los filtros que llegan del panel. Devuelve el motivo si algo no sirve. */
export function parseReportFilters(raw: unknown): ReportFilters | { error: string } {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (!isDayKey(b.from) || !isDayKey(b.to)) return { error: "Elegí las fechas del reporte." };
  if (b.from > b.to) return { error: "La fecha inicial no puede ser posterior a la final." };
  if (daysBetween(b.from, b.to) > MAX_REPORT_DAYS) return { error: "El reporte puede abarcar hasta tres años." };
  const groupBy = GROUP_BYS.includes(b.groupBy as GroupBy) ? (b.groupBy as GroupBy) : "day";
  const productIds = idList(b.productIds);
  const supplierIds = idList(b.supplierIds);
  if (!productIds || !supplierIds) return { error: "La lista de productos o proveedores no es válida." };
  const mode: ModeFilter = isPurchaseMode(b.mode) ? b.mode : "todos";
  const show = REPORT_SHOWS.includes(b.show as ReportShow) ? (b.show as ReportShow) : "todo";
  return { from: b.from, to: b.to, groupBy, productIds, supplierIds, mode, show };
}

export function showsRevenue(show: ReportShow): boolean {
  return show === "todo" || show === "ventas";
}
export function showsCost(show: ReportShow): boolean {
  return show === "todo" || show === "gastos";
}
export function showsProfit(show: ReportShow): boolean {
  return show === "todo" || show === "ganancias";
}

// ── Datos de entrada ─────────────────────────────────────────────────────────

/** Una línea vendida (de una venta de caja o de un pedido pagado). */
export interface ReportLine {
  productId: string;
  name: string;
  /** Piezas de la línea. */
  quantity: number;
  /** Producto por kilo: peso de cada pieza. */
  weightKg?: number;
  /** Lo cobrado por la línea, con extras. */
  revenue: number;
  /** Costo de UNA pieza guardado el día de la venta, si la venta ya lo guardaba. */
  unitCost?: number;
  date: Date;
}

export interface ReportProduct {
  id: string;
  name: string;
  /** Costo de hoy: por unidad, o por kilo si se vende por kilo. */
  cost: number;
  soldBy: string;
  supplierId: string;
  purchaseMode: string;
}

export interface ReportSupplier {
  id: string;
  name: string;
  email: string;
  phone: string;
}

/** Movimiento de consignación de un producto: lo entregado y lo vendido desde la primera entrega. */
export interface ConsignmentStock {
  /** Entregado dentro de las fechas del reporte. */
  deliveredInRange: number;
  /** Entregado desde siempre hasta el último día del reporte. */
  deliveredToDate: number;
  /** Vendido desde la primera entrega hasta el último día del reporte. */
  soldSinceFirst: number;
  /** Usado como materia prima (al recibirlo o pasado después) desde la primera entrega. */
  usedSinceFirst?: number;
}

// ── Resultado ────────────────────────────────────────────────────────────────

export interface ReportRow {
  key: string;
  productId: string;
  name: string;
  supplierId: string;
  supplierName: string;
  mode: PurchaseMode | "";
  /** Piezas vendidas a precio fijo. */
  units: number;
  /** Kilos vendidos (productos por kilo). */
  kg: number;
  revenue: number;
  cost: number;
  profit: number;
  /** Ganancia sobre ventas, de 0 a 100 con un decimal; null si no hubo ventas. */
  margin: number | null;
  /** Alguna línea no tenía costo guardado y se usó el de hoy. */
  estimatedCost: boolean;
  /** Lo vendido en cada período (clave del período); solo los períodos con ventas. */
  byPeriod: Record<string, { units: number; kg: number }>;
}

export interface ReportTotals {
  units: number;
  kg: number;
  revenue: number;
  cost: number;
  profit: number;
  margin: number | null;
}

export interface ReportPeriod {
  key: string;
  label: string;
  units: number;
  kg: number;
  revenue: number;
  cost: number;
  profit: number;
}

export interface SupplierAccountItem {
  productId: string;
  name: string;
  mode: PurchaseMode | "";
  byWeight: boolean;
  /** Entregado en las fechas del reporte; null si no hay entregas anotadas. */
  delivered: number | null;
  /** Vendido en las fechas del reporte (unidades, o kilos si es por kilo). */
  sold: number;
  /** Lo que queda en el negocio; null si no hay entregas anotadas. */
  remaining: number | null;
  /** Costo acordado de hoy (por unidad o por kilo). */
  unitCost: number;
  /** Costo de lo vendido: lo que se le paga en consignación. */
  soldCost: number;
  revenue: number;
}

export interface SupplierAccount {
  supplierId: string;
  name: string;
  email: string;
  phone: string;
  items: SupplierAccountItem[];
  /** Lo que se le debe por lo vendido en consignación. */
  payable: number;
  /** Costo de lo vendido que se compró de contado (ya pagado al comprar). */
  directCost: number;
  hasConsignment: boolean;
}

export interface ProductReport {
  filters: ReportFilters;
  rangeLabel: string;
  rows: ReportRow[];
  totals: ReportTotals;
  periods: ReportPeriod[];
  suppliers: SupplierAccount[];
  /** Algún gasto se calculó con el costo de hoy. */
  estimatedCost: boolean;
}

// ── Cálculo ──────────────────────────────────────────────────────────────────

/** Costo de UNA pieza: el costo del producto, o kilo × peso (en colones enteros) si es por kilo. */
export function unitCostFor(cost: number, weightKg?: number): number {
  const c = Number.isFinite(cost) && cost > 0 ? cost : 0;
  return weightKg ? Math.round(c * weightKg) : c;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function marginOf(revenue: number, profit: number): number | null {
  return revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : null;
}

function modeOf(p: ReportProduct | undefined): PurchaseMode | "" {
  return p && isPurchaseMode(p.purchaseMode) ? p.purchaseMode : "";
}

/** Si un producto entra en el reporte con estos filtros. `p` falta cuando el producto ya se borró. */
function passes(filters: ReportFilters, productId: string, p: ReportProduct | undefined): boolean {
  if (filters.productIds.length > 0 && !filters.productIds.includes(productId)) return false;
  if (filters.supplierIds.length > 0 && !(p && filters.supplierIds.includes(p.supplierId))) return false;
  if (filters.mode !== "todos" && modeOf(p) !== filters.mode) return false;
  return true;
}

export function buildProductReport(input: {
  filters: ReportFilters;
  lines: ReportLine[];
  products: ReportProduct[];
  suppliers: ReportSupplier[];
  /** Por producto en consignación; lo que no esté acá no tiene entregas anotadas. */
  consignment?: Record<string, ConsignmentStock>;
}): ProductReport {
  const { filters, lines } = input;
  const productById = new Map(input.products.map((p) => [p.id, p]));
  const supplierById = new Map(input.suppliers.map((s) => [s.id, s]));
  const consignment = input.consignment ?? {};

  const rows = new Map<string, ReportRow>();
  const periods = new Map<string, ReportPeriod>();
  for (const key of listPeriodKeys(filters.from, filters.to, filters.groupBy)) {
    periods.set(key, { key, label: periodLabel(key, filters.groupBy, filters.from, filters.to), units: 0, kg: 0, revenue: 0, cost: 0, profit: 0 });
  }

  for (const line of lines) {
    const day = crDayKey(line.date);
    if (day < filters.from || day > filters.to) continue;
    const p = productById.get(line.productId);
    if (!passes(filters, line.productId, p)) continue;

    const key = line.productId || `nombre:${line.name}`;
    const stored = typeof line.unitCost === "number" && Number.isFinite(line.unitCost) && line.unitCost >= 0;
    const unitCost = stored ? (line.unitCost as number) : unitCostFor(p?.cost ?? 0, line.weightKg);
    const cost = unitCost * line.quantity;
    const kg = line.weightKg ? round3(line.weightKg * line.quantity) : 0;
    const units = line.weightKg ? 0 : line.quantity;

    let row = rows.get(key);
    if (!row) {
      const supplier = p ? supplierById.get(p.supplierId) : undefined;
      row = {
        key,
        productId: line.productId,
        name: p?.name ?? line.name,
        supplierId: supplier ? supplier.id : "",
        supplierName: supplier ? supplier.name : "",
        mode: modeOf(p),
        units: 0, kg: 0, revenue: 0, cost: 0, profit: 0, margin: null,
        estimatedCost: false,
        byPeriod: {},
      };
      rows.set(key, row);
    }
    row.units += units;
    row.kg = round3(row.kg + kg);
    row.revenue += line.revenue;
    row.cost += cost;
    if (!stored) row.estimatedCost = true;

    const pKey = periodKey(day, filters.groupBy);
    const mine = row.byPeriod[pKey] ?? (row.byPeriod[pKey] = { units: 0, kg: 0 });
    mine.units += units;
    mine.kg = round3(mine.kg + kg);

    const period = periods.get(pKey);
    if (period) {
      period.units += units;
      period.kg = round3(period.kg + kg);
      period.revenue += line.revenue;
      period.cost += cost;
    }
  }

  const rowList = Array.from(rows.values())
    .map((r) => ({ ...r, profit: r.revenue - r.cost, margin: marginOf(r.revenue, r.revenue - r.cost) }))
    .sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name, "es"));
  const periodList = Array.from(periods.values()).map((p) => ({ ...p, profit: p.revenue - p.cost }));

  const totals: ReportTotals = { units: 0, kg: 0, revenue: 0, cost: 0, profit: 0, margin: null };
  for (const r of rowList) {
    totals.units += r.units;
    totals.kg = round3(totals.kg + r.kg);
    totals.revenue += r.revenue;
    totals.cost += r.cost;
  }
  totals.profit = totals.revenue - totals.cost;
  totals.margin = marginOf(totals.revenue, totals.profit);

  // Cuenta por proveedor: los productos con proveedor que entran en los filtros y que se vendieron
  // o tienen mercadería entregada.
  const rowByProduct = new Map(rowList.filter((r) => r.productId).map((r) => [r.productId, r]));
  const accounts = new Map<string, SupplierAccount>();
  for (const p of input.products) {
    const supplier = supplierById.get(p.supplierId);
    if (!supplier || !passes(filters, p.id, p)) continue;
    const row = rowByProduct.get(p.id);
    const stock = consignment[p.id];
    if (!row && !(stock && stock.deliveredToDate > 0)) continue;

    const byWeight = p.soldBy === "kg";
    const mode = modeOf(p);
    const item: SupplierAccountItem = {
      productId: p.id,
      name: p.name,
      mode,
      byWeight,
      delivered: stock ? round3(stock.deliveredInRange) : null,
      sold: row ? (byWeight ? row.kg : row.units) : 0,
      remaining: stock ? Math.max(0, round3(stock.deliveredToDate - stock.soldSinceFirst - (stock.usedSinceFirst ?? 0))) : null,
      unitCost: p.cost > 0 ? p.cost : 0,
      soldCost: row ? row.cost : 0,
      revenue: row ? row.revenue : 0,
    };
    let account = accounts.get(supplier.id);
    if (!account) {
      account = { supplierId: supplier.id, name: supplier.name, email: supplier.email, phone: supplier.phone, items: [], payable: 0, directCost: 0, hasConsignment: false };
      accounts.set(supplier.id, account);
    }
    account.items.push(item);
    if (mode === "consignacion") {
      account.payable += item.soldCost;
      account.hasConsignment = true;
    } else {
      account.directCost += item.soldCost;
    }
  }
  const suppliers = Array.from(accounts.values())
    .map((a) => ({ ...a, items: a.items.sort((x, y) => y.soldCost - x.soldCost || x.name.localeCompare(y.name, "es")) }))
    .sort((a, b) => b.payable - a.payable || a.name.localeCompare(b.name, "es"));

  return {
    filters,
    rangeLabel: rangeLabel(filters.from, filters.to),
    rows: rowList,
    totals,
    periods: periodList,
    suppliers,
    estimatedCost: rowList.some((r) => r.estimatedCost),
  };
}

// ── Texto ────────────────────────────────────────────────────────────────────

/** Monto en colones con punto de miles y sin símbolo: "252.000". */
export function amount(n: number): string {
  const r = Math.round(n);
  const s = String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return r < 0 ? `-${s}` : s;
}

/** Cantidad con hasta tres decimales y coma: 7,25. */
export function quantity(n: number): string {
  const r = round3(n);
  const [int, dec] = String(Math.abs(r)).split(".");
  const head = int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${r < 0 ? "-" : ""}${head}${dec ? `,${dec}` : ""}`;
}

/** "14 u", "7,25 kg" o las dos cosas si el producto se vendió de las dos formas. */
export function soldLabel(units: number, kg: number): string {
  const parts: string[] = [];
  if (units > 0 || kg === 0) parts.push(`${quantity(units)} u`);
  if (kg > 0) parts.push(`${quantity(kg)} kg`);
  return parts.join(" · ");
}

export function stockLabel(n: number | null, byWeight: boolean): string {
  return n === null ? "—" : `${quantity(n)} ${byWeight ? "kg" : "u"}`;
}

export function marginLabel(m: number | null): string {
  return m === null ? "—" : `${String(m).replace(".", ",")} %`;
}

/** Qué columnas de dinero muestra el reporte, en palabras: "ventas, gastos y ganancia". */
export function showLabel(show: ReportShow): string {
  if (show === "ventas") return "ventas";
  if (show === "gastos") return "gastos";
  if (show === "ganancias") return "ganancia";
  return "ventas, gastos y ganancia";
}
