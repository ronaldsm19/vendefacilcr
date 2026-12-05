import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import { Supplier } from "@/models/Supplier";
import { SupplierDelivery } from "@/models/SupplierDelivery";
import { Product } from "@/models/Product";
import { RawMaterial } from "@/models/RawMaterial";
import { Expense } from "@/models/Expense";
import { StockTransfer } from "@/models/StockTransfer";
import { isPurchaseMode, type PurchaseMode } from "@/lib/purchaseMode";
import {
  balanceOf, checkPaymentAmount, deliveryInstant, deliveryTotal, isPaymentMethod, materialUnitCost, paidOf,
  PAYMENT_METHOD_LABELS, paymentStatus, saleQuantityOf, splitDelivery, toMaterialUnits,
  type PaymentMethod, type PaymentStatus,
} from "@/lib/supplierDelivery";
import { crDayKey, isDayKey, rangeLabel } from "@/lib/productReport";
import { buildDeliveryPdf, deliveryFilename, type DeliveryPdfData } from "@/lib/deliveryPdf";
import { loadPdfBusiness } from "@/server/services/productReportPdf";
import { ServiceError } from "@/server/errors";
import type { AdminPayload } from "@/lib/auth";

// ── Lectura ─────────────────────────────────────────────────────────────────

interface PaymentLean {
  _id: mongoose.Types.ObjectId;
  amount: number;
  date: Date;
  method: PaymentMethod;
  note?: string;
  expenseId?: string;
  createdByName?: string;
}

export interface DeliveryLean {
  _id: mongoose.Types.ObjectId;
  supplierId: string;
  productId: string;
  productName: string;
  quantity: number;
  unitCost?: number;
  date: Date;
  timeSet?: boolean;
  purchaseMode?: string;
  saleQuantity?: number;
  materialQuantity?: number;
  rawMaterialId?: string;
  materialName?: string;
  materialAdded?: number;
  payments?: PaymentLean[];
  note?: string;
  addedToStock?: boolean;
  createdByName?: string;
}

export interface DeliveryPaymentDTO {
  _id: string;
  amount: number;
  date: string;
  method: PaymentMethod;
  note: string;
  asExpense: boolean;
  createdByName: string;
}

export interface DeliveryDTO {
  _id: string;
  supplierId: string;
  productId: string;
  productName: string;
  quantity: number;
  saleQuantity: number;
  materialQuantity: number;
  materialName: string;
  materialAdded: number;
  unitCost: number;
  date: string;
  timeSet: boolean;
  purchaseMode: PurchaseMode | "";
  note: string;
  addedToStock: boolean;
  createdByName: string;
  total: number;
  paid: number;
  balance: number;
  status: PaymentStatus;
  payments: DeliveryPaymentDTO[];
}

export function toDeliveryDTO(d: DeliveryLean): DeliveryDTO {
  return {
    _id: String(d._id),
    supplierId: d.supplierId,
    productId: d.productId,
    productName: d.productName,
    quantity: d.quantity,
    saleQuantity: saleQuantityOf(d),
    materialQuantity: d.materialQuantity ?? 0,
    materialName: d.materialName ?? "",
    materialAdded: d.materialAdded ?? 0,
    unitCost: d.unitCost ?? 0,
    date: d.date.toISOString(),
    timeSet: d.timeSet === true,
    purchaseMode: isPurchaseMode(d.purchaseMode) ? d.purchaseMode : "",
    note: d.note ?? "",
    addedToStock: d.addedToStock === true,
    createdByName: d.createdByName ?? "",
    total: deliveryTotal(d),
    paid: paidOf(d),
    balance: balanceOf(d),
    status: paymentStatus(d),
    payments: (d.payments ?? []).map((p) => ({
      _id: String(p._id),
      amount: p.amount,
      date: new Date(p.date).toISOString(),
      method: p.method,
      note: p.note ?? "",
      asExpense: !!p.expenseId,
      createdByName: p.createdByName ?? "",
    })),
  };
}

const MAX_LISTED = 1000;

/** Entregas, las más nuevas primero. Se puede filtrar por proveedor o producto. */
export async function listDeliveries(tenantId: string, opts: { supplierId?: string; productId?: string } = {}): Promise<DeliveryDTO[]> {
  await connectToDatabase();
  const query: Record<string, unknown> = { tenantId };
  for (const key of ["supplierId", "productId"] as const) {
    const v = opts[key];
    if (!v) continue;
    if (!mongoose.isValidObjectId(v)) return [];
    query[key] = v;
  }
  const docs = await SupplierDelivery.find(query).sort({ date: -1, createdAt: -1 }).limit(MAX_LISTED).lean<DeliveryLean[]>();
  return docs.map(toDeliveryDTO);
}

// ── Crear y borrar ──────────────────────────────────────────────────────────

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

interface ProductSupplyLean {
  _id: mongoose.Types.ObjectId;
  name: string;
  cost?: number;
  soldBy?: string;
  supplierId?: string;
  purchaseMode?: string;
  rawMaterialId?: string;
  materialFactor?: number;
}

/**
 * Anota mercadería que dejó un proveedor. El producto tiene que ser de ese proveedor. Con
 * `addToStock`, lo de la venta suma al producto y lo de materia prima al material vinculado. Con
 * `paidNow` se anota de una vez el pago completo (compra directa pagada al recibir).
 */
export async function createDelivery(session: AdminPayload, body: Record<string, unknown> | null): Promise<DeliveryDTO> {
  await connectToDatabase();
  const tenantId = session.tenantId;
  const supplierId = typeof body?.supplierId === "string" ? body.supplierId : "";
  const productId = typeof body?.productId === "string" ? body.productId : "";
  const quantity = Number(body?.quantity);
  if (!mongoose.isValidObjectId(supplierId) || !mongoose.isValidObjectId(productId)) {
    throw new ServiceError(400, "Elegí el proveedor y el producto.");
  }
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000) {
    throw new ServiceError(400, "La cantidad tiene que ser mayor que cero.");
  }

  let date = new Date();
  let timeSet = true;
  const day = typeof body?.date === "string" ? body.date : "";
  const time = typeof body?.time === "string" && body.time ? body.time : undefined;
  if (day) {
    if (!isDayKey(day)) throw new ServiceError(400, "La fecha de la entrega no es válida.");
    const at = deliveryInstant(day, time);
    if (!at) throw new ServiceError(400, "La hora de la entrega no es válida.");
    ({ date, timeSet } = at);
    if (date.getTime() > Date.now() + 24 * 60 * 60 * 1000) throw new ServiceError(400, "La fecha de la entrega no puede ser futura.");
  }

  const [supplier, product] = await Promise.all([
    Supplier.findOne({ _id: supplierId, tenantId }).select("name").lean<{ name: string } | null>(),
    Product.findOne({ _id: productId, tenantId })
      .select("name cost soldBy supplierId purchaseMode rawMaterialId materialFactor")
      .lean<ProductSupplyLean | null>(),
  ]);
  if (!supplier || !product) throw new ServiceError(404, "El proveedor o el producto ya no existen.");
  if (product.supplierId !== supplierId) {
    throw new ServiceError(400, `"${product.name}" no es de este proveedor. Asignáselo primero en la ficha del producto.`);
  }
  const byWeight = product.soldBy === "kg";
  if (!byWeight && !Number.isInteger(quantity)) {
    throw new ServiceError(400, `"${product.name}" se vende por unidad: la cantidad tiene que ser un número entero.`);
  }

  // Reparto venta / materia prima: solo si el producto tiene un material vinculado.
  let material: { _id: mongoose.Types.ObjectId; name: string; costPerUnit?: number } | null = null;
  const split = splitDelivery(quantity, product.rawMaterialId ? body?.materialQuantity : 0, byWeight);
  if ("error" in split) throw new ServiceError(400, split.error);
  if (split.material > 0) {
    material = mongoose.isValidObjectId(product.rawMaterialId)
      ? await RawMaterial.findOne({ _id: product.rawMaterialId, tenantId }).select("name costPerUnit").lean()
      : null;
    if (!material) throw new ServiceError(400, "El material vinculado a este producto ya no existe. Revisalo en la ficha del producto.");
  }

  const unitCost = product.cost ?? 0;
  const addToStock = body?.addToStock === true;
  const materialAdded = addToStock && material ? toMaterialUnits(split.material, product.materialFactor) : 0;
  const delivery = await SupplierDelivery.create({
    tenantId,
    supplierId, productId,
    productName: product.name,
    quantity,
    unitCost,
    date,
    timeSet,
    purchaseMode: isPurchaseMode(product.purchaseMode) ? product.purchaseMode : "",
    saleQuantity: split.sale,
    materialQuantity: split.material,
    rawMaterialId: material ? String(material._id) : "",
    materialName: material?.name ?? "",
    materialAdded,
    note: text(body?.note, 200),
    addedToStock: addToStock,
    createdByName: session.name ?? "",
  });

  if (addToStock) {
    const ops: Promise<unknown>[] = [];
    if (split.sale > 0) ops.push(Product.updateOne({ _id: productId, tenantId }, { $inc: { stock: split.sale } }));
    if (material && materialAdded > 0) {
      const update: Record<string, unknown> = { $inc: { stock: materialAdded } };
      if (!(material.costPerUnit && material.costPerUnit > 0) && unitCost > 0) {
        update.$set = { costPerUnit: materialUnitCost(unitCost, product.materialFactor) };
      }
      ops.push(RawMaterial.updateOne({ _id: material._id, tenantId }, update));
    }
    await Promise.all(ops);
  }

  if (body?.paidNow === true && deliveryTotal({ quantity, unitCost }) > 0) {
    return addPayment(session, String(delivery._id), {
      amount: deliveryTotal({ quantity, unitCost }),
      date: crDayKey(date),
      method: body.paymentMethod,
      asExpense: body.asExpense === true,
    });
  }
  return toDeliveryDTO(delivery.toObject() as DeliveryLean);
}

/**
 * Borra una entrega anotada por error y devuelve las existencias que había sumado (sin bajar de
 * cero). Si tiene pagos, primero hay que borrarlos: así ningún gasto queda huérfano.
 */
export async function deleteDelivery(tenantId: string, id: string): Promise<void> {
  if (!mongoose.isValidObjectId(id)) throw new ServiceError(404, "No encontrado");
  await connectToDatabase();
  const existing = await SupplierDelivery.findOne({ _id: id, tenantId }).select("payments").lean<{ payments?: unknown[] } | null>();
  if (!existing) throw new ServiceError(404, "No encontrado");
  if ((existing.payments ?? []).length > 0) {
    throw new ServiceError(409, "Esta entrega tiene pagos anotados. Borrá primero los pagos y después la entrega.");
  }
  const delivery = await SupplierDelivery.findOneAndDelete({ _id: id, tenantId, "payments.0": { $exists: false } }).lean<DeliveryLean | null>();
  if (!delivery) throw new ServiceError(409, "La entrega cambió mientras tanto. Recargá la página.");
  if (!delivery.addedToStock) return;
  const minus = (amount: number) => [{ $set: { stock: { $max: [0, { $subtract: [{ $ifNull: ["$stock", 0] }, amount] }] } } }];
  const sale = saleQuantityOf(delivery);
  const ops: Promise<unknown>[] = [];
  if (sale > 0 && mongoose.isValidObjectId(delivery.productId)) {
    ops.push(Product.updateOne({ _id: delivery.productId, tenantId }, minus(sale), { updatePipeline: true }));
  }
  if ((delivery.materialAdded ?? 0) > 0 && mongoose.isValidObjectId(delivery.rawMaterialId)) {
    ops.push(RawMaterial.updateOne({ _id: delivery.rawMaterialId, tenantId }, minus(delivery.materialAdded ?? 0), { updatePipeline: true }));
  }
  await Promise.all(ops);
}

// ── Pagos ───────────────────────────────────────────────────────────────────

/**
 * Anota un pago al proveedor por una entrega. Con `asExpense` se anota también como gasto (materia
 * prima) para que salga en Gastos y en Finanzas; al borrar el pago se borra ese gasto.
 */
export async function addPayment(session: AdminPayload, id: string, body: Record<string, unknown> | null): Promise<DeliveryDTO> {
  if (!mongoose.isValidObjectId(id)) throw new ServiceError(404, "No encontrado");
  await connectToDatabase();
  const tenantId = session.tenantId;
  const delivery = await SupplierDelivery.findOne({ _id: id, tenantId }).lean<DeliveryLean | null>();
  if (!delivery) throw new ServiceError(404, "No encontrado");

  const checked = checkPaymentAmount(body?.amount, balanceOf(delivery));
  if ("error" in checked) throw new ServiceError(400, checked.error);
  const method: PaymentMethod = isPaymentMethod(body?.method) ? body.method : "efectivo";
  let date = new Date();
  if (typeof body?.date === "string" && body.date) {
    const at = isDayKey(body.date) ? deliveryInstant(body.date, undefined) : null;
    if (!at) throw new ServiceError(400, "La fecha del pago no es válida.");
    // Si es hoy, se guarda la hora real; si no, el mediodía de ese día.
    date = body.date === crDayKey(new Date()) ? new Date() : at.date;
    if (date.getTime() > Date.now() + 24 * 60 * 60 * 1000) throw new ServiceError(400, "La fecha del pago no puede ser futura.");
  }
  const note = text(body?.note, 200);

  let expenseId = "";
  if (body?.asExpense === true) {
    const supplier = await Supplier.findOne({ _id: delivery.supplierId, tenantId }).select("name").lean<{ name: string } | null>();
    const expense = await Expense.create({
      tenantId,
      title: `Pago a ${supplier?.name ?? "proveedor"}: ${delivery.productName}`.slice(0, 120),
      items: [{ description: `${delivery.productName} (entrega del ${crDayKey(delivery.date).split("-").reverse().join("/")})`, amount: checked.amount }],
      total: checked.amount,
      date,
      category: "materia_prima",
      notes: [PAYMENT_METHOD_LABELS[method], note].filter(Boolean).join(" · "),
    });
    expenseId = String(expense._id);
  }

  const updated = await SupplierDelivery.findOneAndUpdate(
    { _id: id, tenantId },
    { $push: { payments: { amount: checked.amount, date, method, note, expenseId, createdByName: session.name ?? "" } } },
    { returnDocument: "after" },
  ).lean<DeliveryLean | null>();
  if (!updated) {
    if (expenseId) await Expense.deleteOne({ _id: expenseId, tenantId });
    throw new ServiceError(404, "No encontrado");
  }
  // Dos pagos a la vez podrían pasarse del total: si pasa, se deshace este.
  if (paidOf(updated) > deliveryTotal(updated)) {
    await removePayment(tenantId, id, String(updated.payments?.[updated.payments.length - 1]?._id ?? ""));
    throw new ServiceError(409, "Otro pago se anotó mientras tanto y este pasaba del total. Recargá la página.");
  }
  return toDeliveryDTO(updated);
}

/** Borra un pago (anotado por error) y el gasto que se anotó con él, si lo hay. */
export async function removePayment(tenantId: string, id: string, paymentId: string): Promise<DeliveryDTO> {
  if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(paymentId)) throw new ServiceError(404, "No encontrado");
  await connectToDatabase();
  const before = await SupplierDelivery.findOneAndUpdate(
    { _id: id, tenantId, "payments._id": paymentId },
    { $pull: { payments: { _id: paymentId } } },
    { returnDocument: "before" },
  ).lean<DeliveryLean | null>();
  if (!before) throw new ServiceError(404, "El pago ya no existe.");
  const removed = before.payments?.find((p) => String(p._id) === paymentId);
  if (removed?.expenseId && mongoose.isValidObjectId(removed.expenseId)) {
    await Expense.deleteOne({ _id: removed.expenseId, tenantId });
  }
  return toDeliveryDTO({ ...before, payments: (before.payments ?? []).filter((p) => String(p._id) !== paymentId) });
}

// ── Inventario ──────────────────────────────────────────────────────────────

export interface ProductSupplyStats {
  lastDelivery: string | null;
  /** Lo que se le debe al proveedor por las entregas de este producto. */
  debt: number;
}

/** Última entrega y deuda con el proveedor por producto. */
export async function supplyStatsByProduct(tenantId: string): Promise<Record<string, ProductSupplyStats>> {
  await connectToDatabase();
  const rows = await SupplierDelivery.aggregate<{ _id: string; last: Date; debt: number }>([
    { $match: { tenantId: new mongoose.Types.ObjectId(tenantId) } },
    {
      $project: {
        productId: 1,
        date: 1,
        balance: {
          $max: [0, {
            $subtract: [
              { $round: [{ $multiply: ["$quantity", { $ifNull: ["$unitCost", 0] }] }, 0] },
              { $sum: { $ifNull: ["$payments.amount", []] } },
            ],
          }],
        },
      },
    },
    { $group: { _id: "$productId", last: { $max: "$date" }, debt: { $sum: "$balance" } } },
  ]);
  const out: Record<string, ProductSupplyStats> = {};
  for (const r of rows) out[r._id] = { lastDelivery: r.last ? r.last.toISOString() : null, debt: Math.round(r.debt) };
  return out;
}

// ── Pasar a materia prima ───────────────────────────────────────────────────

export interface TransferDTO {
  _id: string;
  productId: string;
  productName: string;
  materialName: string;
  materialUnit: string;
  quantity: number;
  materialQuantity: number;
  unitCost: number;
  note: string;
  createdByName: string;
  date: string;
}

/**
 * Pasa existencias de un producto a su materia prima: baja el producto (sin dejarlo negativo),
 * sube el material vinculado y deja el registro.
 */
export async function transferToMaterial(session: AdminPayload, body: Record<string, unknown> | null): Promise<TransferDTO> {
  await connectToDatabase();
  const tenantId = session.tenantId;
  const productId = typeof body?.productId === "string" ? body.productId : "";
  const quantity = Number(body?.quantity);
  if (!mongoose.isValidObjectId(productId)) throw new ServiceError(400, "Elegí el producto.");
  if (!Number.isFinite(quantity) || quantity <= 0) throw new ServiceError(400, "La cantidad tiene que ser mayor que cero.");

  const product = await Product.findOne({ _id: productId, tenantId })
    .select("name cost soldBy stock supplierId purchaseMode rawMaterialId materialFactor")
    .lean<(ProductSupplyLean & { stock?: number }) | null>();
  if (!product) throw new ServiceError(404, "El producto ya no existe.");
  if (product.soldBy !== "kg" && !Number.isInteger(quantity)) {
    throw new ServiceError(400, `"${product.name}" va por unidad: la cantidad tiene que ser entera.`);
  }
  if (!product.rawMaterialId || !mongoose.isValidObjectId(product.rawMaterialId)) {
    throw new ServiceError(400, `"${product.name}" no tiene un material vinculado. Elegilo en la ficha del producto.`);
  }
  const material = await RawMaterial.findOne({ _id: product.rawMaterialId, tenantId })
    .select("name unit costPerUnit").lean<{ _id: mongoose.Types.ObjectId; name: string; unit: string; costPerUnit?: number } | null>();
  if (!material) throw new ServiceError(400, "El material vinculado ya no existe. Revisalo en la ficha del producto.");

  // Baja solo si alcanza: el filtro por existencias evita dejarlo negativo si dos personas lo hacen a la vez.
  const taken = await Product.updateOne(
    { _id: productId, tenantId, stock: { $gte: quantity - 1e-9 } },
    [{ $set: { stock: { $max: [0, { $round: [{ $subtract: [{ $ifNull: ["$stock", 0] }, quantity] }, 3] }] } } }],
    { updatePipeline: true },
  );
  if (taken.modifiedCount === 0) {
    const unit = product.soldBy === "kg" ? "kg" : "unidades";
    throw new ServiceError(400, `No alcanza: de "${product.name}" hay ${(product.stock ?? 0).toLocaleString("es-CR", { maximumFractionDigits: 3 })} ${unit} para la venta.`);
  }
  const materialQuantity = toMaterialUnits(quantity, product.materialFactor);
  const update: Record<string, unknown> = { $inc: { stock: materialQuantity } };
  if (!(material.costPerUnit && material.costPerUnit > 0) && (product.cost ?? 0) > 0) {
    update.$set = { costPerUnit: materialUnitCost(product.cost ?? 0, product.materialFactor) };
  }
  await RawMaterial.updateOne({ _id: material._id, tenantId }, update);
  const t = await StockTransfer.create({
    tenantId,
    productId,
    productName: product.name,
    rawMaterialId: String(material._id),
    materialName: material.name,
    materialUnit: material.unit,
    quantity,
    materialQuantity,
    unitCost: product.cost ?? 0,
    supplierId: product.supplierId ?? "",
    purchaseMode: product.purchaseMode ?? "",
    note: text(body?.note, 200),
    createdByName: session.name ?? "",
    date: new Date(),
  });
  return toTransferDTO(t.toObject());
}

function toTransferDTO(t: {
  _id: unknown; productId: string; productName: string; materialName?: string; materialUnit?: string; quantity: number;
  materialQuantity: number; unitCost?: number; note?: string; createdByName?: string; date: Date;
}): TransferDTO {
  return {
    _id: String(t._id),
    productId: t.productId,
    productName: t.productName,
    materialName: t.materialName ?? "",
    materialUnit: t.materialUnit ?? "",
    quantity: t.quantity,
    materialQuantity: t.materialQuantity,
    unitCost: t.unitCost ?? 0,
    note: t.note ?? "",
    createdByName: t.createdByName ?? "",
    date: new Date(t.date).toISOString(),
  };
}

export async function listTransfers(tenantId: string, productId?: string): Promise<TransferDTO[]> {
  await connectToDatabase();
  const query: Record<string, unknown> = { tenantId };
  if (productId) {
    if (!mongoose.isValidObjectId(productId)) return [];
    query.productId = productId;
  }
  const docs = await StockTransfer.find(query).sort({ date: -1 }).limit(300).lean();
  return docs.map((t) => toTransferDTO(t as unknown as Parameters<typeof toTransferDTO>[0]));
}

// ── PDF ─────────────────────────────────────────────────────────────────────

/** Comprobante en PDF de una entrega, con sus pagos y lo que falta. */
export async function renderDeliveryPdf(tenantId: string, id: string): Promise<{ pdf: Buffer; filename: string }> {
  if (!mongoose.isValidObjectId(id)) throw new ServiceError(404, "No encontrado");
  await connectToDatabase();
  const doc = await SupplierDelivery.findOne({ _id: id, tenantId }).lean<DeliveryLean | null>();
  if (!doc) throw new ServiceError(404, "No encontrado");
  const d = toDeliveryDTO(doc);
  const [supplier, product, business] = await Promise.all([
    mongoose.isValidObjectId(d.supplierId)
      ? Supplier.findOne({ _id: d.supplierId, tenantId }).select("name phone email").lean<{ name: string; phone?: string; email?: string } | null>()
      : null,
    mongoose.isValidObjectId(d.productId)
      ? Product.findOne({ _id: d.productId, tenantId }).select("soldBy").lean<{ soldBy?: string } | null>()
      : null,
    loadPdfBusiness(tenantId),
  ]);
  const data: DeliveryPdfData = {
    ...d,
    supplier: { name: supplier?.name ?? "Proveedor", phone: supplier?.phone ?? "", email: supplier?.email ?? "" },
    // Si el producto se borró, una cantidad con decimales delata que iba por kilo.
    byWeight: product ? product.soldBy === "kg" : !Number.isInteger(d.quantity),
  };
  const today = crDayKey(new Date());
  const pdf = await buildDeliveryPdf(data, business, rangeLabel(today, today));
  return { pdf: Buffer.from(pdf.output("arraybuffer")), filename: deliveryFilename(data) };
}
