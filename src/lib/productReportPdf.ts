import type { jsPDF } from "jspdf";
import {
  GROUP_BY_LABELS, amount, marginLabel, quantity, showLabel, showsCost, showsProfit, showsRevenue, soldLabel, stockLabel,
  type ProductReport, type ReportShow, type SupplierAccount,
} from "@/lib/productReport";
import { purchaseModeLabel } from "@/lib/purchaseMode";

/**
 * PDF del reporte de ventas por producto y de la liquidación para un proveedor. Es la plantilla
 * estándar de Ennea para todos los negocios: colores de la marca, la campana de Ennea abajo a la
 * izquierda y el logo y el nombre del negocio abajo a la derecha, en cada página.
 *
 * Se arma en el servidor con jsPDF y las tipografías estándar, igual que el comprobante de venta:
 * llevan bien tildes y eñes, pero no el glifo del colón, así que los montos van sin símbolo y la
 * moneda se dice una vez en el encabezado.
 */

type RGB = [number, number, number];
const NAVY: RGB = [21, 34, 59];
const BRASS: RGB = [184, 144, 47];
const BRASS_INK: RGB = [122, 94, 28];
const IVORY: RGB = [246, 241, 230];
const FOG: RGB = [238, 241, 245];
const SLATE: RGB = [74, 84, 104];
const LINE: RGB = [220, 225, 232];
const TEXT: RGB = [29, 36, 51];
const WHITE: RGB = [255, 255, 255];

const W = 215.9; // carta
const H = 279.4;
const M = 16;
const CW = W - M * 2;
const TOP = 18;
const FOOTER_TOP = H - 19;
/** Con más períodos que estos la gráfica no cabe en una hoja: se pide agrupar distinto. */
const MAX_CHART_PERIODS = 62;
/** La tabla "vendido por período" de la liquidación solo cabe con pocas columnas. */
const MAX_PERIOD_COLUMNS = 6;

export interface ReportPdfBusiness {
  name: string;
  phone: string;
  address: string;
  /** Logo ya descargado y reconocido como PNG o JPEG; sin logo va solo el nombre. */
  logo?: { data: Uint8Array; format: "PNG" | "JPEG" };
}

export interface ReportPdfMeta {
  business: ReportPdfBusiness;
  /** "1 de diciembre de 2026". */
  generatedLabel: string;
  /** Filtros en palabras, para la línea bajo el encabezado. */
  filterNotes: string[];
}

interface Cell {
  text: string;
  sub?: string;
  bold?: boolean;
  color?: RGB;
}
interface Col {
  title: string;
  w: number;
  right?: boolean;
}

function fit(doc: jsPDF, text: string, width: number): string {
  if (doc.getTextWidth(text) <= width) return text;
  let t = text;
  while (t.length > 1 && doc.getTextWidth(`${t}...`) > width) t = t.slice(0, -1);
  return `${t.trimEnd()}...`;
}

/** La campana de Ennea, dibujada con trazos (viewBox de 100 del logo original). */
function drawBell(doc: jsPDF, x: number, y: number, size: number): void {
  const s = size / 100;
  const r = 33 * s;
  const k = 0.5523 * r;
  doc.setFillColor(...NAVY);
  doc.lines([[0, -k, r - k, -r, r, -r], [k, 0, r, r - k, r, r]], x + 17 * s, y + 67 * s, [1, 1], "F", true);
  doc.roundedRect(x + 10 * s, y + 71 * s, 80 * s, 8 * s, 4 * s, 4 * s, "F");
  doc.setFillColor(...BRASS);
  doc.circle(x + 50 * s, y + 28 * s, 5.5 * s, "F");
  doc.setDrawColor(...BRASS);
  doc.setLineWidth(4.5 * s);
  doc.setLineCap("round");
  doc.lines([[1 * s, -7 * s, 5.5 * s, -12.5 * s, 12 * s, -16 * s]], x + 29 * s, y + 58 * s, [1, 1], "S", false);
  doc.setLineCap("butt");
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? "")).toUpperCase() || "N";
}

/** Pie de todas las páginas: Ennea a la izquierda, número de página al centro, el negocio a la derecha. */
function drawFooters(doc: jsPDF, business: ReportPdfBusiness): void {
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setDrawColor(...BRASS);
    doc.setLineWidth(0.3);
    doc.line(M, FOOTER_TOP, W - M, FOOTER_TOP);

    drawBell(doc, M, FOOTER_TOP + 2.2, 8.5);
    doc.setFont("times", "bold");
    doc.setFontSize(13);
    doc.setTextColor(...NAVY);
    doc.text("Ennea", M + 10.5, FOOTER_TOP + 7.2);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...SLATE);
    doc.text("enneacr.com", M + 10.5, FOOTER_TOP + 10.6);

    doc.setFontSize(8);
    doc.text(`Página ${page} de ${pages}`, W / 2, FOOTER_TOP + 8, { align: "center" });

    const box = 10;
    const logoX = W - M - box;
    const logoY = FOOTER_TOP + 2;
    let drawn = false;
    if (business.logo) {
      try {
        const props = doc.getImageProperties(business.logo.data);
        const ratio = props.width > 0 && props.height > 0 ? props.width / props.height : 1;
        const w = ratio >= 1 ? box : box * ratio;
        const h = ratio >= 1 ? box / ratio : box;
        doc.addImage(business.logo.data, business.logo.format, logoX + (box - w) / 2, logoY + (box - h) / 2, w, h);
        drawn = true;
      } catch {
        drawn = false;
      }
    }
    if (!drawn) {
      doc.setFillColor(...NAVY);
      doc.circle(logoX + box / 2, logoY + box / 2, box / 2, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(...WHITE);
      doc.text(initials(business.name), logoX + box / 2, logoY + box / 2 + 1.1, { align: "center" });
    }
    const textRight = logoX - 3;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(...NAVY);
    doc.text(fit(doc, business.name, 58), textRight, FOOTER_TOP + 6.8, { align: "right" });
    const contact = [business.phone, business.address].filter(Boolean).join(" · ");
    if (contact) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...SLATE);
      doc.text(fit(doc, contact, 58), textRight, FOOTER_TOP + 10.6, { align: "right" });
    }
  }
}

/** Cursor de escritura con salto de página. */
function painter(doc: jsPDF) {
  const p = {
    y: TOP,
    /** Si no caben `h` milímetros, pasa a una página nueva. Devuelve true si saltó. */
    ensure(h: number): boolean {
      if (p.y + h <= FOOTER_TOP - 4) return false;
      doc.addPage();
      p.y = TOP;
      return true;
    },
  };
  return p;
}
type Painter = ReturnType<typeof painter>;

function header(doc: jsPDF, p: Painter, kicker: string, title: string, subtitle: string, right: string[]): void {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...BRASS_INK);
  doc.text(kicker.toUpperCase(), M, p.y, { charSpace: 0.4 });
  doc.setFont("times", "bold");
  doc.setFontSize(22);
  doc.setTextColor(...NAVY);
  doc.text(fit(doc, title, CW - 62), M, p.y + 9.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(...SLATE);
  doc.text(fit(doc, subtitle, CW - 62), M, p.y + 15.5);

  doc.setFontSize(8);
  right.forEach((line, i) => {
    doc.text(fit(doc, line, 60), W - M, p.y + 15.5 - (right.length - 1 - i) * 4, { align: "right" });
  });

  p.y += 19;
  doc.setDrawColor(...BRASS);
  doc.setLineWidth(0.7);
  doc.line(M, p.y, W - M, p.y);
  p.y += 6;
}

function sectionTitle(doc: jsPDF, p: Painter, text: string): void {
  p.ensure(24);
  doc.setFont("times", "bold");
  doc.setFontSize(13);
  doc.setTextColor(...NAVY);
  doc.text(text, M, p.y + 4);
  p.y += 8;
}

function paragraph(doc: jsPDF, p: Painter, text: string, size = 8.5): void {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(size);
  doc.setTextColor(...SLATE);
  const lines = doc.splitTextToSize(text, CW) as string[];
  const lh = size * 0.45;
  p.ensure(lines.length * lh + 2);
  lines.forEach((l, i) => doc.text(l, M, p.y + 3 + i * lh));
  p.y += lines.length * lh + 3;
}

interface Box {
  label: string;
  value: string;
  dark?: boolean;
}

function boxes(doc: jsPDF, p: Painter, items: Box[]): void {
  if (items.length === 0) return;
  const gap = 3.5;
  const w = (CW - gap * (items.length - 1)) / items.length;
  const h = 17;
  p.ensure(h + 4);
  items.forEach((b, i) => {
    const x = M + i * (w + gap);
    doc.setFillColor(...(b.dark ? NAVY : IVORY));
    doc.rect(x, p.y, w, h, "F");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...(b.dark ? LINE : SLATE));
    doc.text(fit(doc, b.label, w - 7), x + 3.5, p.y + 5.5);
    doc.setFont("times", "bold");
    doc.setFontSize(15);
    doc.setTextColor(...(b.dark ? WHITE : NAVY));
    doc.text(fit(doc, b.value, w - 7), x + 3.5, p.y + 13);
  });
  p.y += h + 6;
}

function tableHead(doc: jsPDF, p: Painter, cols: Col[]): void {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...SLATE);
  let x = M;
  for (const c of cols) {
    doc.text(c.title, c.right ? x + c.w - 1.5 : x + 1.5, p.y + 4, c.right ? { align: "right" } : undefined);
    x += c.w;
  }
  p.y += 5.6;
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.4);
  doc.line(M, p.y, W - M, p.y);
}

/** Tabla con encabezado que se repite en cada página y, si se pide, una fila de total al final. */
function table(doc: jsPDF, p: Painter, cols: Col[], rows: Cell[][], total?: string[]): void {
  p.ensure(20);
  tableHead(doc, p, cols);
  for (const row of rows) {
    const tall = row.some((c) => c.sub);
    const h = tall ? 9.4 : 6.4;
    if (p.ensure(h + 1)) tableHead(doc, p, cols);
    let x = M;
    row.forEach((cell, i) => {
      const c = cols[i];
      doc.setFont("helvetica", cell.bold ? "bold" : "normal");
      doc.setFontSize(9.5);
      doc.setTextColor(...(cell.color ?? (cell.bold ? NAVY : TEXT)));
      const tx = c.right ? x + c.w - 1.5 : x + 1.5;
      doc.text(fit(doc, cell.text, c.w - 3), tx, p.y + 4.4, c.right ? { align: "right" } : undefined);
      if (cell.sub) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.setTextColor(...SLATE);
        doc.text(fit(doc, cell.sub, c.w - 3), tx, p.y + 7.8, c.right ? { align: "right" } : undefined);
      }
      x += c.w;
    });
    p.y += h;
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.2);
    doc.line(M, p.y, W - M, p.y);
  }
  if (total) {
    if (p.ensure(8)) tableHead(doc, p, cols);
    doc.setFillColor(...FOG);
    doc.rect(M, p.y, CW, 7.2, "F");
    let x = M;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...NAVY);
    total.forEach((text, i) => {
      const c = cols[i];
      if (text) doc.text(fit(doc, text, c.w - 3), c.right ? x + c.w - 1.5 : x + 1.5, p.y + 4.9, c.right ? { align: "right" } : undefined);
      x += c.w;
    });
    p.y += 7.2;
  }
  p.y += 5;
}

/** Alto de una tabla corta con su título, para no partirla entre dos páginas. */
function blockHeight(rows: Cell[][], extra = 0): number {
  return 8 + 5.6 + rows.reduce((h, r) => h + (r.some((c) => c.sub) ? 9.4 : 6.4), 0) + 5 + extra;
}

/** Si el bloque cabe en una página pero no en lo que queda de esta, empieza en la siguiente. */
function keepTogether(p: Painter, height: number): void {
  if (height <= FOOTER_TOP - 4 - TOP) p.ensure(height);
}

function metricOf(show: ReportShow): { key: "revenue" | "cost" | "profit"; title: string } {
  if (show === "gastos") return { key: "cost", title: "Gastos" };
  if (show === "ganancias") return { key: "profit", title: "Ganancia" };
  return { key: "revenue", title: "Ventas" };
}

function periodWord(report: ProductReport): string {
  return GROUP_BY_LABELS[report.filters.groupBy].toLowerCase();
}

function chart(doc: jsPDF, p: Painter, report: ProductReport): void {
  const metric = metricOf(report.filters.show);
  if (report.periods.length < 2) return;
  if (report.periods.length > MAX_CHART_PERIODS) {
    sectionTitle(doc, p, `${metric.title} por ${periodWord(report)}`);
    paragraph(doc, p, `Son ${report.periods.length} períodos y no caben en una hoja. Para ver la gráfica, agrupá el reporte por semana o por mes.`);
    return;
  }
  sectionTitle(doc, p, `${metric.title} por ${periodWord(report)}`);
  const max = Math.max(1, ...report.periods.map((x) => x[metric.key]));
  const labelW = 32;
  const valueW = 26;
  const barW = CW - labelW - valueW - 4;
  for (const period of report.periods) {
    p.ensure(6);
    const value = period[metric.key];
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...SLATE);
    doc.text(fit(doc, period.label, labelW - 2), M, p.y + 3.4);
    doc.setFillColor(...FOG);
    doc.rect(M + labelW, p.y + 0.6, barW, 3.6, "F");
    if (value > 0) {
      doc.setFillColor(...NAVY);
      doc.rect(M + labelW, p.y + 0.6, Math.max(0.6, (value / max) * barW), 3.6, "F");
    }
    doc.setTextColor(...TEXT);
    doc.text(amount(value), W - M, p.y + 3.4, { align: "right" });
    p.y += 5.4;
  }
  p.y += 5;
}

function totalSold(report: ProductReport): string {
  return soldLabel(report.totals.units, report.totals.kg);
}

/** Reporte general: resumen, gráfica por período, detalle por producto y cuenta por proveedor. */
export async function buildProductReportPdf(
  report: ProductReport,
  meta: ReportPdfMeta,
  options: { includeSuppliers: boolean },
): Promise<jsPDF> {
  const { jsPDF: JsPDF } = await import("jspdf");
  const doc = new JsPDF({ unit: "mm", format: "letter" });
  const p = painter(doc);
  const show = report.filters.show;
  const rev = showsRevenue(show);
  const cost = showsCost(show);
  const profit = showsProfit(show);

  header(doc, p, "Reporte", "Ventas por producto", `${report.rangeLabel} · agrupado por ${periodWord(report)}`, [
    `Generado el ${meta.generatedLabel}`,
    "Montos en colones",
  ]);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...SLATE);
  const notes = [...meta.filterNotes, `Muestra: ${showLabel(show)}`].join("   ·   ");
  (doc.splitTextToSize(notes, CW) as string[]).forEach((l) => {
    doc.text(l, M, p.y + 2);
    p.y += 3.8;
  });
  p.y += 3;

  const summary: Box[] = [{ label: "Vendido", value: totalSold(report) }];
  if (rev) summary.push({ label: "Ventas", value: amount(report.totals.revenue) });
  if (cost) summary.push({ label: "Gastos", value: amount(report.totals.cost) });
  if (profit) {
    summary.push({
      label: report.totals.margin === null ? "Ganancia" : `Ganancia · ${marginLabel(report.totals.margin)}`,
      value: amount(report.totals.profit),
      dark: true,
    });
  }
  boxes(doc, p, summary);

  if (report.rows.length === 0) {
    paragraph(doc, p, "No hubo ventas de estos productos en las fechas elegidas.", 10);
    drawFooters(doc, meta.business);
    return doc;
  }

  chart(doc, p, report);

  sectionTitle(doc, p, "Detalle por producto");
  const withMargin = rev && profit;
  const money = (rev ? 1 : 0) + (cost ? 1 : 0) + (profit ? 1 : 0);
  const soldW = 30;
  const moneyW = 27;
  const marginW = withMargin ? 18 : 0;
  const cols: Col[] = [{ title: "Producto", w: CW - soldW - moneyW * money - marginW }, { title: "Vendido", w: soldW, right: true }];
  if (rev) cols.push({ title: "Ventas", w: moneyW, right: true });
  if (cost) cols.push({ title: "Gastos", w: moneyW, right: true });
  if (profit) cols.push({ title: "Ganancia", w: moneyW, right: true });
  if (withMargin) cols.push({ title: "Margen", w: marginW, right: true });

  const rows: Cell[][] = report.rows.map((r) => {
    const sub = [r.supplierName, purchaseModeLabel(r.mode)].filter(Boolean).join(" · ");
    const cells: Cell[] = [{ text: r.name, sub: sub || undefined, bold: true }, { text: soldLabel(r.units, r.kg) }];
    if (rev) cells.push({ text: amount(r.revenue) });
    if (cost) cells.push({ text: `${amount(r.cost)}${r.estimatedCost ? " *" : ""}` });
    if (profit) cells.push({ text: `${amount(r.profit)}${!cost && r.estimatedCost ? " *" : ""}` });
    if (withMargin) cells.push({ text: marginLabel(r.margin) });
    return cells;
  });
  const total = ["Total", totalSold(report)];
  if (rev) total.push(amount(report.totals.revenue));
  if (cost) total.push(amount(report.totals.cost));
  if (profit) total.push(amount(report.totals.profit));
  if (withMargin) total.push(marginLabel(report.totals.margin));
  table(doc, p, cols, rows, total);
  p.y -= 2;
  paragraph(doc, p, "Ventas es lo cobrado por cada producto con sus extras, sin IVA, servicio, propina ni envío. Gastos es el costo de cada producto por lo vendido. Ganancia es la diferencia.", 8);
  if (report.estimatedCost && (cost || profit)) {
    paragraph(doc, p, "* Algunas ventas de estas fechas no guardaban el costo del día: para esas se usó el costo que el producto tiene hoy.", 8);
  }
  p.y += 3;

  if (options.includeSuppliers && report.suppliers.length > 0) {
    const sCols: Col[] = [
      { title: "Proveedor", w: 56 },
      { title: "Forma de compra", w: 34 },
      { title: "Productos", w: 22, right: true },
      { title: "Monto", w: 28, right: true },
      { title: "", w: CW - 56 - 34 - 22 - 28 },
    ];
    const sRows: Cell[][] = [];
    let payable = 0;
    for (const s of report.suppliers) {
      const consigned = s.items.filter((i) => i.mode === "consignacion");
      const others = s.items.filter((i) => i.mode !== "consignacion");
      if (consigned.length > 0) {
        payable += s.payable;
        sRows.push([
          { text: s.name, bold: true }, { text: "Consignación" }, { text: String(consigned.length) },
          { text: amount(s.payable), bold: true }, { text: "   Por pagar", color: BRASS_INK },
        ]);
      }
      if (others.length > 0) {
        sRows.push([
          { text: s.name, bold: true }, { text: "Compra directa" }, { text: String(others.length) },
          { text: amount(s.directCost) }, { text: "   Pagado al comprar", color: SLATE },
        ]);
      }
    }
    keepTogether(p, blockHeight(sRows, payable > 0 ? 9 : 0));
    sectionTitle(doc, p, "Cuenta por proveedor");
    table(doc, p, sCols, sRows);
    if (payable > 0) paragraph(doc, p, `Total por pagar en consignación: ${amount(payable)} colones.`, 9.5);
  }

  drawFooters(doc, meta.business);
  return doc;
}

function sumStock(values: Array<{ n: number | null; byWeight: boolean }>): string {
  let units = 0;
  let kg = 0;
  let any = false;
  for (const v of values) {
    if (v.n === null) continue;
    any = true;
    if (v.byWeight) kg += v.n;
    else units += v.n;
  }
  return any ? soldLabel(units, kg) : "-";
}

/**
 * Lo que se le manda a un proveedor: cuánto entregó, cuánto se vendió, cuánto queda y cuánto se le
 * paga. Con `hidePrices` (lo normal) no muestra lo que cobra el negocio al público.
 */
export async function buildSupplierReportPdf(
  report: ProductReport,
  account: SupplierAccount,
  meta: ReportPdfMeta,
  options: { hidePrices: boolean },
): Promise<jsPDF> {
  const { jsPDF: JsPDF } = await import("jspdf");
  const doc = new JsPDF({ unit: "mm", format: "letter" });
  const p = painter(doc);

  header(
    doc, p,
    account.hasConsignment ? "Liquidación de consignación" : "Reporte para proveedor",
    account.name,
    report.rangeLabel,
    [`De parte de ${meta.business.name}`, `Generado el ${meta.generatedLabel}`, "Montos en colones"],
  );

  const sold = sumStock(account.items.map((i) => ({ n: i.sold, byWeight: i.byWeight })));
  const anyDelivered = account.items.some((i) => i.delivered !== null);
  const top: Box[] = [];
  if (anyDelivered) top.push({ label: "Entregado en estas fechas", value: sumStock(account.items.map((i) => ({ n: i.delivered, byWeight: i.byWeight }))) });
  top.push({ label: "Vendido", value: sold });
  if (account.hasConsignment) top.push({ label: "Total a pagarle", value: amount(account.payable), dark: true });
  boxes(doc, p, top);

  sectionTitle(doc, p, "Detalle por producto");
  const showRevenue = !options.hidePrices;
  const cols: Col[] = [{ title: "Producto", w: 0 }];
  if (anyDelivered) cols.push({ title: "Entregado", w: 24, right: true });
  cols.push({ title: "Vendido", w: 24, right: true });
  if (anyDelivered) cols.push({ title: "Queda", w: 22, right: true });
  cols.push({ title: "Precio acordado", w: 30, right: true });
  if (showRevenue) cols.push({ title: "Venta al público", w: 30, right: true });
  cols.push({ title: account.hasConsignment ? "A pagar" : "Costo", w: 26, right: true });
  cols[0].w = CW - cols.slice(1).reduce((s, c) => s + c.w, 0);

  let direct = false;
  const rows: Cell[][] = account.items.map((i) => {
    const consigned = i.mode === "consignacion";
    if (!consigned && account.hasConsignment) direct = true;
    const cells: Cell[] = [{ text: i.name, bold: true, sub: consigned || !account.hasConsignment ? undefined : "Compra directa: ya pagado" }];
    if (anyDelivered) cells.push({ text: stockLabel(i.delivered, i.byWeight).replace("—", "-") });
    cells.push({ text: stockLabel(i.sold, i.byWeight) });
    if (anyDelivered) cells.push({ text: stockLabel(i.remaining, i.byWeight).replace("—", "-") });
    cells.push({ text: i.unitCost > 0 ? `${amount(i.unitCost)}${i.byWeight ? " / kg" : ""}` : "-" });
    if (showRevenue) cells.push({ text: amount(i.revenue) });
    cells.push({ text: consigned || !account.hasConsignment ? amount(i.soldCost) : "-", bold: consigned });
    return cells;
  });
  const total: string[] = ["Total"];
  if (anyDelivered) total.push(sumStock(account.items.map((i) => ({ n: i.delivered, byWeight: i.byWeight }))));
  total.push(sold);
  if (anyDelivered) total.push(sumStock(account.items.map((i) => ({ n: i.remaining, byWeight: i.byWeight }))));
  total.push("");
  if (showRevenue) total.push(amount(account.items.reduce((s, i) => s + i.revenue, 0)));
  total.push(amount(account.hasConsignment ? account.payable : account.directCost));
  table(doc, p, cols, rows, total);

  // Vendido por período, si son pocas columnas.
  if (report.periods.length >= 2 && report.periods.length <= MAX_PERIOD_COLUMNS) {
    const rowById = new Map(report.rows.map((r) => [r.productId, r]));
    const colW = 19.5;
    const pCols: Col[] = [
      { title: "Producto", w: CW - colW * (report.periods.length + 1) },
      ...report.periods.map((x) => ({ title: x.label, w: colW, right: true })),
      { title: "Total", w: colW, right: true },
    ];
    const pRows: Cell[][] = account.items.map((i) => {
      const by = rowById.get(i.productId)?.byPeriod ?? {};
      return [
        { text: i.name },
        ...report.periods.map((x) => {
          const v = by[x.key];
          const n = v ? (i.byWeight ? v.kg : v.units) : 0;
          return { text: n > 0 ? quantity(n) : "-" };
        }),
        { text: quantity(i.sold), bold: true },
      ];
    });
    keepTogether(p, blockHeight(pRows));
    sectionTitle(doc, p, `Vendido por ${periodWord(report)}`);
    table(doc, p, pCols, pRows);
  }

  const notes: string[] = [];
  if (account.hasConsignment) {
    notes.push("Se paga solo lo vendido, al precio acordado con el proveedor. Lo que queda sigue en el negocio para la próxima liquidación o se devuelve.");
  }
  if (direct) notes.push("Los productos de compra directa ya se pagaron al recibirlos: se muestran solo para informar cuánto se vendió.");
  if (options.hidePrices) notes.push("Este documento no muestra el precio de venta al público.");
  if (report.estimatedCost) notes.push("Algunas ventas de estas fechas no guardaban el costo del día: para esas se usó el precio acordado de hoy.");
  if (notes.length > 0) paragraph(doc, p, notes.join(" "), 9);

  if (account.hasConsignment) {
    p.ensure(30);
    p.y += 8;
    const half = (CW - 14) / 2;
    const blocks = [
      { title: "Pago", caption: "Forma de pago y fecha" },
      { title: "Recibido conforme", caption: "Firma del proveedor" },
    ];
    blocks.forEach((b, i) => {
      const x = M + i * (half + 14);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(...NAVY);
      doc.text(b.title, x, p.y + 3);
      doc.setDrawColor(...SLATE);
      doc.setLineWidth(0.3);
      doc.line(x, p.y + 16, x + half, p.y + 16);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...SLATE);
      doc.text(b.caption, x, p.y + 20);
    });
    p.y += 24;
  }

  drawFooters(doc, meta.business);
  return doc;
}

function slug(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "reporte";
}

export function reportFilename(from: string, to: string): string {
  return `reporte-ventas-${from}${to === from ? "" : `-a-${to}`}.pdf`;
}

export function supplierReportFilename(supplierName: string, from: string, to: string): string {
  return `liquidacion-${slug(supplierName)}-${from}${to === from ? "" : `-a-${to}`}.pdf`;
}
