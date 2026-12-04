import { sniffFileType } from "@/lib/fileSniff";
import {
  crDayKey, parseReportFilters, rangeLabel,
  type ProductReport, type ReportFilters, type SupplierAccount,
} from "@/lib/productReport";
import { PURCHASE_MODE_LABELS } from "@/lib/purchaseMode";
import {
  buildProductReportPdf, buildSupplierReportPdf, reportFilename, supplierReportFilename,
  type ReportPdfBusiness, type ReportPdfMeta,
} from "@/lib/productReportPdf";
import { ServiceError } from "@/server/errors";
import { loadProductReport, loadReportBusiness, type ReportBusiness } from "@/server/services/productReport";

const MAX_LOGO_BYTES = 2_000_000;

/**
 * Descarga el logo del negocio para ponerlo en el pie del PDF. Solo se pide al almacén propio
 * (Supabase): la dirección la escribe el negocio y el servidor no debe ir a buscar cualquier URL.
 * jsPDF solo entiende PNG y JPEG, así que lo demás se convierte con sharp si está disponible; si
 * algo falla, el PDF sale con las iniciales del negocio.
 */
export async function loadLogo(url: string): Promise<ReportPdfBusiness["logo"]> {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url || !base) return undefined;
  try {
    const target = new URL(url);
    if (target.protocol !== "https:" || target.host !== new URL(base).host) return undefined;
    const res = await fetch(target, { signal: AbortSignal.timeout(4000), redirect: "error" });
    if (!res.ok) return undefined;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_LOGO_BYTES) return undefined;
    const type = sniffFileType(bytes);
    if (!type || !type.startsWith("image/")) return undefined;

    const sharp = await import("sharp").then((m) => m.default).catch(() => null);
    if (sharp) {
      const png = await sharp(bytes).resize(256, 256, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
      return { data: new Uint8Array(png), format: "PNG" };
    }
    if (type === "image/png") return { data: bytes, format: "PNG" };
    if (type === "image/jpeg") return { data: bytes, format: "JPEG" };
    return undefined;
  } catch {
    return undefined;
  }
}

function filterNotes(report: ProductReport): string[] {
  const f = report.filters;
  const notes = [`Productos: ${f.productIds.length === 0 ? "todos" : f.productIds.length === 1 ? "1 elegido" : `${f.productIds.length} elegidos`}`];
  if (f.supplierIds.length > 0) {
    const names = report.suppliers.filter((s) => f.supplierIds.includes(s.supplierId)).map((s) => s.name);
    notes.push(`Proveedor: ${names.length > 0 ? names.join(", ") : `${f.supplierIds.length} elegido(s)`}`);
  }
  notes.push(`Compra: ${f.mode === "todos" ? "todas las formas" : PURCHASE_MODE_LABELS[f.mode].toLowerCase()}`);
  return notes;
}

/** Datos del negocio para el pie de cualquier PDF de Ennea, con el logo ya descargado. */
export async function loadPdfBusiness(tenantId: string): Promise<ReportPdfBusiness & { email: string }> {
  const business = await loadReportBusiness(tenantId);
  if (!business) throw new ServiceError(404, "Negocio no encontrado");
  return { name: business.name, phone: business.phone, address: business.address, email: business.email, logo: await loadLogo(business.logoUrl) };
}

export interface RenderedReport {
  pdf: Buffer;
  filename: string;
  report: ProductReport;
  business: ReportBusiness;
  /** La cuenta del proveedor, cuando el PDF es una liquidación. */
  account: SupplierAccount | null;
}

export interface RenderOptions {
  filters: ReportFilters;
  /** Si viene, el PDF es la liquidación de ese proveedor; si no, el reporte general. */
  supplierId?: string;
  includeSuppliers: boolean;
  hidePrices: boolean;
}

/** Lee del cuerpo de la petición qué PDF se pide. Lanza 400 si los filtros no sirven. */
export function parseRenderOptions(raw: unknown): RenderOptions {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const filters = parseReportFilters(b.filters);
  if ("error" in filters) throw new ServiceError(400, filters.error);
  const supplierId = typeof b.supplierId === "string" && /^[a-f0-9]{24}$/i.test(b.supplierId) ? b.supplierId : undefined;
  return {
    // La liquidación de un proveedor es siempre de sus productos, sin importar el filtro de proveedor.
    filters: supplierId ? { ...filters, supplierIds: [supplierId], show: "todo" } : filters,
    supplierId,
    includeSuppliers: b.includeSuppliers !== false,
    hidePrices: b.hidePrices !== false,
  };
}

/** Arma el PDF pedido (reporte general o liquidación de un proveedor) con los datos del negocio. */
export async function renderReportPdf(tenantId: string, options: RenderOptions): Promise<RenderedReport> {
  const [report, business] = await Promise.all([
    loadProductReport(tenantId, options.filters),
    loadReportBusiness(tenantId),
  ]);
  if (!business) throw new ServiceError(404, "Negocio no encontrado");

  const today = crDayKey(new Date());
  const meta: ReportPdfMeta = {
    business: { name: business.name, phone: business.phone, address: business.address, logo: await loadLogo(business.logoUrl) },
    generatedLabel: rangeLabel(today, today),
    filterNotes: filterNotes(report),
  };

  if (options.supplierId) {
    const account = report.suppliers.find((s) => s.supplierId === options.supplierId);
    if (!account) {
      throw new ServiceError(404, "Ese proveedor no tiene ventas ni entregas en estas fechas.");
    }
    const doc = await buildSupplierReportPdf(report, account, meta, { hidePrices: options.hidePrices });
    return {
      pdf: Buffer.from(doc.output("arraybuffer")),
      filename: supplierReportFilename(account.name, report.filters.from, report.filters.to),
      report, business, account,
    };
  }

  const doc = await buildProductReportPdf(report, meta, { includeSuppliers: options.includeSuppliers });
  return {
    pdf: Buffer.from(doc.output("arraybuffer")),
    filename: reportFilename(report.filters.from, report.filters.to),
    report, business, account: null,
  };
}
