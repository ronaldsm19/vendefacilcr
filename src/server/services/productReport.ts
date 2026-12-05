import mongoose from "mongoose";
import { Sale } from "@/models/Sale";
import { Order } from "@/models/Order";
import { Product } from "@/models/Product";
import { Supplier } from "@/models/Supplier";
import { SupplierDelivery } from "@/models/SupplierDelivery";
import { StockTransfer } from "@/models/StockTransfer";
import { Tenant } from "@/models/Tenant";
import {
  buildProductReport, rangeBoundsCR,
  type ConsignmentStock, type ProductReport, type ReportFilters, type ReportLine, type ReportProduct, type ReportSupplier,
} from "@/lib/productReport";

type RawLine = { productId?: string; name?: string; quantity?: number; weightKg?: number; revenue?: number; unitCost?: number; date: Date };

function toLine(l: RawLine): ReportLine {
  return {
    productId: typeof l.productId === "string" ? l.productId : "",
    name: l.name || "Producto sin nombre",
    quantity: l.quantity ?? 1,
    ...(l.weightKg ? { weightKg: l.weightKg } : {}),
    revenue: l.revenue ?? 0,
    ...(typeof l.unitCost === "number" ? { unitCost: l.unitCost } : {}),
    date: l.date,
  };
}

/**
 * Líneas vendidas del negocio entre dos instantes: ventas de caja y pedidos pagados (los pedidos
 * viejos de un solo producto cuentan como una línea). `productIds` acota la consulta cuando el
 * reporte es de unos pocos productos.
 */
async function soldLines(tenantOid: mongoose.Types.ObjectId, start: Date, endExclusive: Date, productIds: string[]): Promise<ReportLine[]> {
  const byProduct = productIds.length > 0 ? [{ $match: { "items.productId": { $in: productIds } } }] : [];
  const [sales, orders, legacy] = await Promise.all([
    Sale.aggregate<RawLine>([
      { $match: { tenantId: tenantOid, saleDate: { $gte: start, $lt: endExclusive } } },
      { $unwind: "$items" },
      ...byProduct,
      { $project: { _id: 0, productId: "$items.productId", name: "$items.productName", quantity: "$items.quantity", weightKg: "$items.weightKg", revenue: "$items.lineTotal", unitCost: "$items.unitCost", date: "$saleDate" } },
    ]),
    Order.aggregate<RawLine>([
      { $match: { tenantId: tenantOid, paid: true, orderedAt: { $gte: start, $lt: endExclusive } } },
      { $unwind: "$items" },
      ...byProduct,
      { $project: { _id: 0, productId: "$items.productId", name: "$items.productName", quantity: "$items.quantity", revenue: "$items.subtotal", unitCost: "$items.unitCost", date: "$orderedAt" } },
    ]),
    Order.aggregate<RawLine>([
      { $match: {
        tenantId: tenantOid, paid: true, orderedAt: { $gte: start, $lt: endExclusive }, "items.0": { $exists: false },
        ...(productIds.length > 0 ? { productId: { $in: productIds } } : {}),
      } },
      { $project: { _id: 0, productId: "$productId", name: "$productName", quantity: { $ifNull: ["$quantity", 1] }, revenue: "$total", date: "$orderedAt" } },
    ]),
  ]);
  return [...sales, ...orders, ...legacy].map(toLine);
}

/**
 * Lo entregado por los proveedores y lo vendido desde la primera entrega de cada producto, para
 * saber cuánto queda en el negocio. Solo salen los productos que tienen alguna entrega anotada.
 */
async function consignmentStock(
  tenantId: string,
  tenantOid: mongoose.Types.ObjectId,
  start: Date,
  endExclusive: Date,
  products: ReportProduct[],
): Promise<Record<string, ConsignmentStock>> {
  const deliveries = await SupplierDelivery.find({ tenantId, date: { $lt: endExclusive } })
    .select("productId quantity materialQuantity date").lean() as Array<{ productId: string; quantity: number; materialQuantity?: number; date: Date }>;
  if (deliveries.length === 0) return {};

  const first = new Map<string, Date>();
  const out: Record<string, ConsignmentStock> = {};
  for (const d of deliveries) {
    const s = out[d.productId] ?? (out[d.productId] = { deliveredInRange: 0, deliveredToDate: 0, soldSinceFirst: 0, usedSinceFirst: 0 });
    s.deliveredToDate += d.quantity;
    // Lo que entró directo a materia prima no queda para la venta: cuenta como usado.
    s.usedSinceFirst = (s.usedSinceFirst ?? 0) + (d.materialQuantity ?? 0);
    if (d.date >= start) s.deliveredInRange += d.quantity;
    const f = first.get(d.productId);
    if (!f || d.date < f) first.set(d.productId, d.date);
  }

  const ids = Object.keys(out);
  const earliest = new Date(Math.min(...Array.from(first.values()).map((d) => d.getTime())));
  const byWeight = new Set(products.filter((p) => p.soldBy === "kg").map((p) => p.id));
  for (const line of await soldLines(tenantOid, earliest, endExclusive, ids)) {
    const since = first.get(line.productId);
    const s = out[line.productId];
    if (!since || !s || line.date < since) continue;
    s.soldSinceFirst += byWeight.has(line.productId) ? (line.weightKg ?? 0) * line.quantity : line.quantity;
  }
  // Lo que se pasó de la venta a materia prima también cuenta como usado.
  const transfers = await StockTransfer.find({ tenantId, productId: { $in: ids }, date: { $lt: endExclusive } })
    .select("productId quantity date").lean() as Array<{ productId: string; quantity: number; date: Date }>;
  for (const t of transfers) {
    const since = first.get(t.productId);
    const s = out[t.productId];
    if (!since || !s || t.date < since) continue;
    s.usedSinceFirst = (s.usedSinceFirst ?? 0) + t.quantity;
  }
  return out;
}

/** Arma el reporte de ventas por producto de un negocio con los filtros ya validados. */
export async function loadProductReport(tenantId: string, filters: ReportFilters): Promise<ProductReport> {
  const tenantOid = new mongoose.Types.ObjectId(tenantId);
  const { start, endExclusive } = rangeBoundsCR(filters.from, filters.to);

  const [lines, productDocs, supplierDocs] = await Promise.all([
    soldLines(tenantOid, start, endExclusive, filters.productIds),
    Product.find({ tenantId }).select("name cost soldBy supplierId purchaseMode").lean() as Promise<Array<{ _id: unknown; name: string; cost?: number; soldBy?: string; supplierId?: string; purchaseMode?: string }>>,
    Supplier.find({ tenantId }).select("name email phone").lean() as Promise<Array<{ _id: unknown; name: string; email?: string; phone?: string }>>,
  ]);

  const products: ReportProduct[] = productDocs.map((p) => ({
    id: String(p._id),
    name: p.name,
    cost: p.cost ?? 0,
    soldBy: p.soldBy ?? "unidad",
    supplierId: p.supplierId ?? "",
    purchaseMode: p.purchaseMode ?? "",
  }));
  const suppliers: ReportSupplier[] = supplierDocs.map((s) => ({ id: String(s._id), name: s.name, email: s.email ?? "", phone: s.phone ?? "" }));
  const consignment = await consignmentStock(tenantId, tenantOid, start, endExclusive, products);

  return buildProductReport({ filters, lines, products, suppliers, consignment });
}

/** Datos del negocio que van en el encabezado y el pie del PDF. */
export interface ReportBusiness {
  name: string;
  phone: string;
  address: string;
  email: string;
  logoUrl: string;
}

export async function loadReportBusiness(tenantId: string): Promise<ReportBusiness | null> {
  const t = await Tenant.findById(tenantId).select("name email logoUrl ticketConfig").lean<{
    name: string; email?: string; logoUrl?: string;
    ticketConfig?: { businessName?: string; phone?: string; address?: string; email?: string };
  } | null>();
  if (!t) return null;
  const cfg = t.ticketConfig ?? {};
  return {
    name: cfg.businessName?.trim() || t.name,
    phone: cfg.phone?.trim() ?? "",
    address: cfg.address?.trim() ?? "",
    email: (cfg.email || t.email || "").trim(),
    logoUrl: t.logoUrl ?? "",
  };
}
