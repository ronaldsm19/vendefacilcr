import type { jsPDF } from "jspdf";
import {
  BRASS, CW, M, SLATE, W,
  boxes, drawFooters, header, painter, paragraph, sectionTitle, table,
  type Cell, type Col, type ReportPdfBusiness,
} from "@/lib/enneaPdf";
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS, type PaymentMethod, type PaymentStatus } from "@/lib/supplierDelivery";
import { purchaseModeLabel } from "@/lib/purchaseMode";

/**
 * Comprobante de una entrega de proveedor: quién entregó, qué, cuánto, cuándo, la forma de compra,
 * el costo, lo pagado y lo que se le debe, con firma de "entregó" y "recibió". Los montos van sin
 * el símbolo del colón (las tipografías estándar no lo tienen); la moneda va en los encabezados.
 */

export interface DeliveryPdfData {
  _id: string;
  supplier: { name: string; phone: string; email: string };
  productName: string;
  byWeight: boolean;
  quantity: number;
  saleQuantity: number;
  materialQuantity: number;
  materialName: string;
  unitCost: number;
  date: string;
  timeSet: boolean;
  purchaseMode: string;
  note: string;
  createdByName: string;
  total: number;
  paid: number;
  balance: number;
  status: PaymentStatus;
  payments: { amount: number; date: string; method: PaymentMethod; note: string }[];
}

function money(n: number): string {
  const v = Math.round(n);
  return `${v < 0 ? "-" : ""}${Math.abs(v).toLocaleString("es-CR").replace(/[  ]/g, " ")}`;
}

function qty(n: number, byWeight: boolean): string {
  const v = byWeight ? Math.round(n * 1000) / 1000 : Math.round(n);
  return `${v.toLocaleString("es-CR", { maximumFractionDigits: 3 }).replace(/[  ]/g, " ")} ${byWeight ? "kg" : v === 1 ? "unidad" : "unidades"}`;
}

/** "04/12/2026" en Costa Rica. */
export function crDate(iso: string): string {
  return new Date(iso).toLocaleDateString("es-CR", { timeZone: "America/Costa_Rica", day: "2-digit", month: "2-digit", year: "numeric" });
}

/** "07:30" en Costa Rica. */
export function crTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("es-CR", { timeZone: "America/Costa_Rica", hour: "2-digit", minute: "2-digit", hour12: false });
}

export async function buildDeliveryPdf(d: DeliveryPdfData, business: ReportPdfBusiness, generated: string): Promise<jsPDF> {
  const { jsPDF: JsPDF } = await import("jspdf");
  const doc = new JsPDF({ unit: "mm", format: "letter" });
  const p = painter(doc);
  const when = d.timeSet ? `${crDate(d.date)} a las ${crTime(d.date)}` : crDate(d.date);
  const mode = purchaseModeLabel(d.purchaseMode) || "Forma de compra sin definir";

  header(doc, p, "Entrega de proveedor", d.supplier.name, `${when} · ${mode}`, [
    ...[d.supplier.phone, d.supplier.email].filter(Boolean),
    `Comprobante ${d._id.slice(-6).toUpperCase()}`,
    `Generado el ${generated}`,
  ]);

  const cols: Col[] = [
    { title: "Producto", w: CW - 96 },
    { title: "Cantidad", w: 34, right: true },
    { title: "Costo unit. (CRC)", w: 30, right: true },
    { title: "Total (CRC)", w: 32, right: true },
  ];
  const split = d.materialQuantity > 0
    ? `Para la venta ${qty(d.saleQuantity, d.byWeight)} · para materia prima ${qty(d.materialQuantity, d.byWeight)}${d.materialName ? ` (${d.materialName})` : ""}`
    : undefined;
  const rows: Cell[][] = [[
    { text: d.productName, sub: split, bold: true },
    { text: qty(d.quantity, d.byWeight) },
    { text: money(d.unitCost) + (d.byWeight ? " / kg" : "") },
    { text: money(d.total), bold: true },
  ]];
  table(doc, p, cols, rows);

  boxes(doc, p, [
    { label: "Valor de la entrega (CRC)", value: money(d.total) },
    { label: "Pagado (CRC)", value: money(d.paid) },
    { label: d.balance > 0 ? "Por pagar (CRC)" : "Saldo (CRC)", value: money(d.balance), dark: true },
  ]);
  paragraph(doc, p, `Estado: ${PAYMENT_STATUS_LABELS[d.status]}. ${d.purchaseMode === "consignacion"
    ? "Consignación: lo que quede sin vender se devuelve o se rebaja de la cuenta, según lo acordado con el proveedor."
    : d.purchaseMode === "directa" ? "Compra directa: se paga lo entregado, se venda o no." : ""}`.trim(), 9.5);

  if (d.payments.length > 0) {
    sectionTitle(doc, p, "Pagos");
    table(
      doc, p,
      [
        { title: "Fecha", w: 30 },
        { title: "Forma de pago", w: 40 },
        { title: "Nota", w: CW - 102 },
        { title: "Monto (CRC)", w: 32, right: true },
      ],
      d.payments.map((x) => [
        { text: crDate(x.date) },
        { text: PAYMENT_METHOD_LABELS[x.method] ?? x.method },
        { text: x.note, color: SLATE },
        { text: money(x.amount) },
      ]),
      ["Total pagado", "", "", money(d.paid)],
    );
  }

  if (d.note) paragraph(doc, p, `Nota: ${d.note}`, 9);
  if (d.createdByName) paragraph(doc, p, `Anotada por ${d.createdByName}.`, 8);

  // Firmas.
  p.ensure(24);
  p.y += 14;
  doc.setDrawColor(...BRASS);
  doc.setLineWidth(0.3);
  doc.line(M, p.y, M + 70, p.y);
  doc.line(W - M - 70, p.y, W - M, p.y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...SLATE);
  doc.text(`Entregó (${d.supplier.name})`.slice(0, 48), M, p.y + 4);
  doc.text(`Recibió (${business.name})`.slice(0, 48), W - M - 70, p.y + 4);
  p.y += 10;

  drawFooters(doc, business);
  return doc;
}

export function deliveryFilename(d: { productName: string; date: string; supplier: { name: string } }): string {
  const slug = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 30);
  const [dd, mm, yyyy] = crDate(d.date).split("/");
  return `entrega-${slug(d.supplier.name)}-${slug(d.productName)}-${yyyy}-${mm}-${dd}.pdf`;
}
