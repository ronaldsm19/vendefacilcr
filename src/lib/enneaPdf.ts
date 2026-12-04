import type { jsPDF } from "jspdf";

/**
 * Plantilla de los PDF de Ennea para todos los negocios: colores de la marca, la campana de Ennea
 * abajo a la izquierda y el logo y el nombre del negocio abajo a la derecha, en cada página. La
 * usan el reporte por producto, la liquidación del proveedor, la constancia de entrega y la planilla.
 *
 * Se arma con jsPDF y las tipografías estándar: llevan bien tildes y eñes, pero no el glifo del
 * colón, así que los montos van sin símbolo y la moneda se dice una vez en el encabezado.
 */

export type RGB = [number, number, number];
export const NAVY: RGB = [21, 34, 59];
export const BRASS: RGB = [184, 144, 47];
export const BRASS_INK: RGB = [122, 94, 28];
export const IVORY: RGB = [246, 241, 230];
export const FOG: RGB = [238, 241, 245];
export const SLATE: RGB = [74, 84, 104];
export const LINE: RGB = [220, 225, 232];
export const TEXT: RGB = [29, 36, 51];
export const WHITE: RGB = [255, 255, 255];

export const W = 215.9; // carta
export const H = 279.4;
export const M = 16;
export const CW = W - M * 2;
export const TOP = 18;
export const FOOTER_TOP = H - 19;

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

export interface Cell {
  text: string;
  sub?: string;
  bold?: boolean;
  color?: RGB;
}
export interface Col {
  title: string;
  w: number;
  right?: boolean;
}

export function fit(doc: jsPDF, text: string, width: number): string {
  if (doc.getTextWidth(text) <= width) return text;
  let t = text;
  while (t.length > 1 && doc.getTextWidth(`${t}...`) > width) t = t.slice(0, -1);
  return `${t.trimEnd()}...`;
}

/** La campana de Ennea, dibujada con trazos (viewBox de 100 del logo original). */
export function drawBell(doc: jsPDF, x: number, y: number, size: number): void {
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

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? "")).toUpperCase() || "N";
}

/** Pie de todas las páginas: Ennea a la izquierda, número de página al centro, el negocio a la derecha. */
export function drawFooters(doc: jsPDF, business: ReportPdfBusiness): void {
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
export function painter(doc: jsPDF) {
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
export type Painter = ReturnType<typeof painter>;

export function header(doc: jsPDF, p: Painter, kicker: string, title: string, subtitle: string, right: string[]): void {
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

export function sectionTitle(doc: jsPDF, p: Painter, text: string): void {
  p.ensure(24);
  doc.setFont("times", "bold");
  doc.setFontSize(13);
  doc.setTextColor(...NAVY);
  doc.text(text, M, p.y + 4);
  p.y += 8;
}

export function paragraph(doc: jsPDF, p: Painter, text: string, size = 8.5): void {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(size);
  doc.setTextColor(...SLATE);
  const lines = doc.splitTextToSize(text, CW) as string[];
  const lh = size * 0.45;
  p.ensure(lines.length * lh + 2);
  lines.forEach((l, i) => doc.text(l, M, p.y + 3 + i * lh));
  p.y += lines.length * lh + 3;
}

export interface Box {
  label: string;
  value: string;
  dark?: boolean;
}

export function boxes(doc: jsPDF, p: Painter, items: Box[]): void {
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

export function tableHead(doc: jsPDF, p: Painter, cols: Col[]): void {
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
export function table(doc: jsPDF, p: Painter, cols: Col[], rows: Cell[][], total?: string[]): void {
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
export function blockHeight(rows: Cell[][], extra = 0): number {
  return 8 + 5.6 + rows.reduce((h, r) => h + (r.some((c) => c.sub) ? 9.4 : 6.4), 0) + 5 + extra;
}

/** Si el bloque cabe en una página pero no en lo que queda de esta, empieza en la siguiente. */
export function keepTogether(p: Painter, height: number): void {
  if (height <= FOOTER_TOP - 4 - TOP) p.ensure(height);
}

