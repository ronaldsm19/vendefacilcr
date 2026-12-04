import type { jsPDF } from "jspdf";
import {
  GROUP_BY_LABELS, amount, marginLabel, quantity, showLabel, showsCost, showsProfit, showsRevenue, soldLabel, stockLabel,
  type ProductReport, type ReportShow, type SupplierAccount,
} from "@/lib/productReport";
import { purchaseModeLabel } from "@/lib/purchaseMode";
import {
  NAVY, BRASS_INK, FOG, SLATE, TEXT, W, M, CW,
  fit, drawFooters, painter, header, sectionTitle, paragraph, boxes, table, blockHeight, keepTogether,
  type Cell, type Col, type Box, type Painter, type ReportPdfMeta,
} from "@/lib/enneaPdf";

export type { ReportPdfBusiness, ReportPdfMeta } from "@/lib/enneaPdf";

/**
 * PDF del reporte de ventas por producto y de la liquidación para un proveedor. Es la plantilla
 * estándar de Ennea para todos los negocios: colores de la marca, la campana de Ennea abajo a la
 * izquierda y el logo y el nombre del negocio abajo a la derecha, en cada página.
 *
 * Se arma en el servidor con jsPDF y las tipografías estándar, igual que el comprobante de venta:
 * llevan bien tildes y eñes, pero no el glifo del colón, así que los montos van sin símbolo y la
 * moneda se dice una vez en el encabezado.
 */

/** Con más períodos que estos la gráfica no cabe en una hoja: se pide agrupar distinto. */
const MAX_CHART_PERIODS = 62;
/** La tabla "vendido por período" de la liquidación solo cabe con pocas columnas. */
const MAX_PERIOD_COLUMNS = 6;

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
