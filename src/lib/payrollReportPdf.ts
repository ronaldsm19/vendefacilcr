import type { jsPDF } from "jspdf";
import {
  NAVY, SLATE, CW, M, W, BRASS,
  boxes, drawFooters, header, painter, paragraph, sectionTitle, table,
  type Cell, type Col, type Painter, type ReportPdfBusiness,
} from "@/lib/enneaPdf";
import { PAY_MODE_LABELS, payRateLabel } from "@/lib/payroll";
import {
  dayShort, hoursClock, hoursDecimal, percent, rangeText,
  type PayrollReport, type PayrollReportEmployee,
} from "@/lib/payrollReport";

/**
 * PDF de la planilla del rango (una página de resumen y una por persona) y boleta de pago de una
 * persona. Mismo formato que la hoja que ya usan los negocios: por cada día fecha, entrada, salida,
 * horas, monto y observaciones; al final el 10 % según su parte del tiempo y los totales.
 *
 * Los montos van sin el símbolo del colón (las tipografías estándar no lo tienen); la moneda se
 * dice en los encabezados.
 */

const RATE_WORDS: Record<string, string> = { hora: "por hora", dia: "por día", quincena: "por quincena", mes: "por mes" };
const ROLE: Record<string, string> = { cajero: "Cajero", mesero: "Mesero", admin: "Administración" };

function money(n: number): string {
  const v = Math.round(n);
  return `${v < 0 ? "-" : ""}${Math.abs(v).toLocaleString("es-CR").replace(/[  ]/g, " ")}`;
}

/** "14:55" en hora de Costa Rica. */
function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString("es-CR", { timeZone: "America/Costa_Rica", hour: "2-digit", minute: "2-digit", hour12: false });
}

function employeePage(doc: jsPDF, p: Painter, e: PayrollReportEmployee, report: PayrollReport, generated: string): void {
  const from = new Date(report.from);
  const to = new Date(report.to);
  header(doc, p, "Boleta de pago", e.name, `${rangeText(from, to)} · ${ROLE[e.role] ?? e.role}`, [
    e.pay.rate > 0 ? `Tarifa: ${money(e.pay.rate)} colones ${RATE_WORDS[e.pay.mode]}` : "Sin tarifa",
    PAY_MODE_LABELS[e.pay.mode],
    `Generada el ${generated}`,
  ]);

  const cols: Col[] = [
    { title: "Fecha", w: 24 },
    { title: "Entrada", w: 20 },
    { title: "Salida", w: 20 },
    { title: "Horas", w: 18, right: true },
    { title: "A pagar (CRC)", w: 28, right: true },
    { title: "Observaciones", w: CW - 110 },
  ];
  const rows: Cell[][] = e.shifts.map((s) => [
    { text: dayShort(s.day) },
    { text: clock(s.startedAt) },
    { text: clock(s.endedAt) },
    { text: hoursClock(s.minutes) },
    { text: s.amount === null ? "-" : money(s.amount) },
    { text: [s.note, s.paid ? "Ya pagado" : ""].filter(Boolean).join(" · "), color: SLATE },
  ]);
  if (rows.length === 0) {
    paragraph(doc, p, "No marcó jornadas cerradas en estas fechas.", 9.5);
  } else {
    table(doc, p, cols, rows, ["Total", "", "", hoursClock(e.minutes), money(e.hoursAmount), `${hoursDecimal(e.minutes)} horas`]);
  }
  if (e.pay.mode === "quincena" || e.pay.mode === "mes") {
    paragraph(doc, p, "Sueldo fijo: el monto no depende de las horas; se calcula por los días del rango.");
  }

  sectionTitle(doc, p, "10 % de servicio");
  if (!e.receivesService) {
    paragraph(doc, p, "No recibe parte del 10 % de servicio.", 9.5);
  } else {
    paragraph(
      doc, p,
      `Servicio cobrado en estas fechas: ${money(report.serviceTotal)} colones. Se reparte según el tiempo trabajado; a ${e.name} le toca el ${percent(e.serviceShare)} del tiempo: ${money(e.serviceAmount)} colones.`,
      9.5,
    );
  }

  boxes(doc, p, [
    { label: "Horas", value: `${hoursClock(e.minutes)} (${hoursDecimal(e.minutes)})` },
    { label: "Por horas (CRC)", value: money(e.hoursAmount) },
    { label: "10 % de servicio (CRC)", value: money(e.serviceAmount) },
    { label: "Total a pagar (CRC)", value: money(e.total), dark: true },
  ]);

  if (e.openShifts > 0) {
    paragraph(doc, p, `Tiene ${e.openShifts === 1 ? "una jornada abierta" : `${e.openShifts} jornadas abiertas`} en estas fechas: no se cuenta hasta que se cierre.`);
  }

  // Firma.
  p.ensure(22);
  p.y += 12;
  doc.setDrawColor(...BRASS);
  doc.setLineWidth(0.3);
  doc.line(M, p.y, M + 70, p.y);
  doc.line(W - M - 70, p.y, W - M, p.y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...SLATE);
  doc.text("Recibido conforme", M, p.y + 4);
  doc.text("Entregado por", W - M - 70, p.y + 4);
  p.y += 10;
}

function summaryPage(doc: jsPDF, p: Painter, report: PayrollReport, generated: string): void {
  const from = new Date(report.from);
  const to = new Date(report.to);
  header(doc, p, "Planilla", "Pago al personal", rangeText(from, to), [`${report.employees.length} personas`, `Generada el ${generated}`]);
  boxes(doc, p, [
    { label: "Horas trabajadas", value: hoursClock(report.totals.minutes) },
    { label: "Por horas (CRC)", value: money(report.totals.hoursAmount) },
    { label: "10 % repartido (CRC)", value: money(report.totals.serviceAmount) },
    { label: "Total a pagar (CRC)", value: money(report.totals.total), dark: true },
  ]);
  const cols: Col[] = [
    { title: "Persona", w: CW - 128 },
    { title: "Horas", w: 18, right: true },
    { title: "Tarifa", w: 30 },
    { title: "Por horas", w: 24, right: true },
    { title: "% tiempo", w: 18, right: true },
    { title: "10 %", w: 18, right: true },
    { title: "Total CRC", w: 20, right: true },
  ];
  const rows: Cell[][] = report.employees.map((e) => [
    { text: e.name, sub: ROLE[e.role] ?? e.role, bold: true },
    { text: hoursClock(e.minutes) },
    { text: payRateLabel(e.pay).replace("₡", ""), color: SLATE },
    { text: money(e.hoursAmount) },
    { text: e.receivesService ? percent(e.serviceShare) : "-" },
    { text: money(e.serviceAmount) },
    { text: money(e.total), bold: true, color: NAVY },
  ]);
  table(doc, p, cols, rows, [
    "Total", hoursClock(report.totals.minutes), "", money(report.totals.hoursAmount), "",
    money(report.totals.serviceAmount), money(report.totals.total),
  ]);
  paragraph(
    doc, p,
    `Horas tomadas de la jornada laboral (solo jornadas cerradas). Servicio cobrado en estas fechas: ${money(report.serviceTotal)} colones, repartido por tiempo trabajado entre quienes reciben el 10 %. En las páginas siguientes va la boleta de cada persona.`,
  );
  paragraph(doc, p, "Control interno de pagos: no calcula cargas sociales ni aguinaldo y no es un documento tributario.", 7.5);
}

async function newDoc(): Promise<jsPDF> {
  const { jsPDF: JsPDF } = await import("jspdf");
  return new JsPDF({ unit: "mm", format: "letter" });
}

/** Planilla del rango: resumen y, si `withSlips`, una boleta por persona en páginas aparte. */
export async function buildPayrollPdf(report: PayrollReport, business: ReportPdfBusiness, generated: string, withSlips = true): Promise<jsPDF> {
  const doc = await newDoc();
  const p = painter(doc);
  summaryPage(doc, p, report, generated);
  if (withSlips) {
    for (const e of report.employees) {
      doc.addPage();
      p.y = 18;
      employeePage(doc, p, e, report, generated);
    }
  }
  drawFooters(doc, business);
  return doc;
}

/** Boleta de una persona. */
export async function buildPayslipPdf(report: PayrollReport, employee: PayrollReportEmployee, business: ReportPdfBusiness, generated: string): Promise<jsPDF> {
  const doc = await newDoc();
  const p = painter(doc);
  employeePage(doc, p, employee, report, generated);
  drawFooters(doc, business);
  return doc;
}

function slug(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "persona";
}

export function payrollFilename(fromDay: string, toDay: string): string {
  return `planilla-${fromDay}-al-${toDay}.pdf`;
}

export function payslipFilename(name: string, fromDay: string, toDay: string): string {
  return `boleta-${slug(name)}-${fromDay}-al-${toDay}.pdf`;
}

/** Mensaje de WhatsApp que acompaña la boleta. */
export function payslipMessage(e: PayrollReportEmployee, report: PayrollReport, businessName: string, link?: string | null): string {
  const lines = [
    `Hola ${e.name.split(" ")[0]}, te comparto tu boleta de pago de ${businessName}.`,
    `Período: ${rangeText(new Date(report.from), new Date(report.to))}`,
    `Horas: ${hoursClock(e.minutes)} (${hoursDecimal(e.minutes)} h) · ₡${e.hoursAmount.toLocaleString("es-CR")}`,
  ];
  if (e.receivesService) lines.push(`10 % de servicio (${percent(e.serviceShare)} del tiempo): ₡${e.serviceAmount.toLocaleString("es-CR")}`);
  lines.push(`Total: ₡${e.total.toLocaleString("es-CR")}`);
  if (link) lines.push("", `Boleta en PDF: ${link}`);
  return lines.join("\n");
}
