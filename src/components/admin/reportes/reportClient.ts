import { amount, type ReportFilters } from "@/lib/productReport";

/** Monto con el símbolo del colón, para la pantalla (el PDF va sin símbolo). */
export function colones(n: number): string {
  return `₡${amount(n)}`;
}

export interface PdfRequest {
  filters: ReportFilters;
  /** Con proveedor sale su liquidación; sin él, el reporte general. */
  supplierId?: string;
  includeSuppliers?: boolean;
  hidePrices?: boolean;
}

async function errorOf(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => null) as { error?: string } | null;
  return data?.error ?? fallback;
}

/** Pide el PDF al servidor. Lanza un Error con el motivo si no se pudo armar. */
export async function fetchReportPdf(request: PdfRequest): Promise<{ blob: Blob; filename: string }> {
  const res = await fetch("/api/admin/reports/products/pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  if (!res.ok) throw new Error(await errorOf(res, "No se pudo generar el PDF."));
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "reporte.pdf";
  return { blob: await res.blob(), filename: name };
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Sin soltarla enseguida: algunos navegadores todavía están leyendo el archivo.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Manda el reporte por correo. Devuelve a quién llegó o lanza un Error con el motivo. */
export async function sendReportEmail(body: PdfRequest & { to: string; message: string; copyToMe: boolean }): Promise<{ to: string; copy: string }> {
  const res = await fetch("/api/admin/reports/products/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await errorOf(res, "No se pudo mandar el correo."));
  return res.json();
}

/** Número para wa.me: solo dígitos, con 506 adelante si es un número de Costa Rica de 8 dígitos. */
export function whatsappNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length === 8 ? `506${digits}` : digits;
}
