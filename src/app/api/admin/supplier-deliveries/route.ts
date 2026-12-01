import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import { Supplier } from "@/models/Supplier";
import { SupplierDelivery } from "@/models/SupplierDelivery";
import { Product } from "@/models/Product";
import { getSession, requireFeature } from "@/lib/auth";
import { requirePlan } from "@/lib/plan";
import { isDayKey, rangeBoundsCR } from "@/lib/productReport";

const MAX_LISTED = 200;

/** Entregas anotadas, las más nuevas primero. Con `?supplierId=` solo las de ese proveedor. */
export async function GET(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const deniedPlan = await requirePlan(session, "finanzas");
  if (deniedPlan) return deniedPlan;
  const denied = requireFeature(session, "finanzas");
  if (denied) return denied;

  await connectToDatabase();
  const supplierId = new URL(request.url).searchParams.get("supplierId") ?? "";
  const query: Record<string, unknown> = { tenantId: session.tenantId };
  if (supplierId) {
    if (!mongoose.isValidObjectId(supplierId)) return NextResponse.json({ deliveries: [] });
    query.supplierId = supplierId;
  }
  const deliveries = await SupplierDelivery.find(query).sort({ date: -1, createdAt: -1 }).limit(MAX_LISTED).lean();
  return NextResponse.json({
    deliveries: deliveries.map((d) => ({
      _id: String(d._id), supplierId: d.supplierId, productId: d.productId, productName: d.productName,
      quantity: d.quantity, unitCost: d.unitCost ?? 0, date: d.date, note: d.note ?? "", addedToStock: d.addedToStock === true,
    })),
  });
}

/**
 * Anota mercadería que dejó un proveedor. El producto tiene que ser de ese proveedor. Con
 * `addToStock` también suma al inventario del producto.
 */
export async function POST(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const deniedPlan = await requirePlan(session, "finanzas");
  if (deniedPlan) return deniedPlan;
  const denied = requireFeature(session, "finanzas");
  if (denied) return denied;

  await connectToDatabase();
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const supplierId = typeof body?.supplierId === "string" ? body.supplierId : "";
  const productId = typeof body?.productId === "string" ? body.productId : "";
  const quantity = Number(body?.quantity);
  if (!mongoose.isValidObjectId(supplierId) || !mongoose.isValidObjectId(productId)) {
    return NextResponse.json({ error: "Elegí el proveedor y el producto." }, { status: 400 });
  }
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000) {
    return NextResponse.json({ error: "La cantidad tiene que ser mayor que cero." }, { status: 400 });
  }
  // Fecha del día elegido (hora de Costa Rica), al mediodía para que no cambie de día por la zona.
  let date = new Date();
  if (body?.date !== undefined && body.date !== "") {
    if (!isDayKey(body.date)) return NextResponse.json({ error: "La fecha de la entrega no es válida." }, { status: 400 });
    date = new Date(rangeBoundsCR(body.date, body.date).start.getTime() + 12 * 60 * 60 * 1000);
    if (date.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
      return NextResponse.json({ error: "La fecha de la entrega no puede ser futura." }, { status: 400 });
    }
  }

  const [supplier, product] = await Promise.all([
    Supplier.exists({ _id: supplierId, tenantId: session.tenantId }),
    Product.findOne({ _id: productId, tenantId: session.tenantId }).select("name cost soldBy supplierId").lean<{ name: string; cost?: number; soldBy?: string; supplierId?: string } | null>(),
  ]);
  if (!supplier || !product) return NextResponse.json({ error: "El proveedor o el producto ya no existen." }, { status: 404 });
  if (product.supplierId !== supplierId) {
    return NextResponse.json({ error: `"${product.name}" no es de este proveedor. Asignáselo primero en la ficha del producto.` }, { status: 400 });
  }
  if (product.soldBy !== "kg" && !Number.isInteger(quantity)) {
    return NextResponse.json({ error: `"${product.name}" se vende por unidad: la cantidad tiene que ser un número entero.` }, { status: 400 });
  }

  const addToStock = body?.addToStock === true;
  const delivery = await SupplierDelivery.create({
    tenantId: session.tenantId,
    supplierId, productId,
    productName: product.name,
    quantity,
    unitCost: product.cost ?? 0,
    date,
    note: typeof body?.note === "string" ? body.note.trim().slice(0, 200) : "",
    addedToStock: addToStock,
    createdByName: session.name ?? "",
  });
  if (addToStock) {
    await Product.updateOne({ _id: productId, tenantId: session.tenantId }, { $inc: { stock: quantity } });
  }
  return NextResponse.json({ delivery: { _id: String(delivery._id) } }, { status: 201 });
}
