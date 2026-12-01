import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import { Supplier } from "@/models/Supplier";
import { SupplierDelivery } from "@/models/SupplierDelivery";
import { Product } from "@/models/Product";
import { getSession, requireFeature } from "@/lib/auth";
import { requirePlan } from "@/lib/plan";
import { parseSupplierInput } from "@/server/services/suppliers";
import { serviceErrorResponse } from "@/lib/serviceResponse";

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const deniedPlan = await requirePlan(session, "finanzas");
  if (deniedPlan) return deniedPlan;
  const denied = requireFeature(session, "finanzas");
  if (denied) return denied;

  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  await connectToDatabase();
  let input;
  try {
    input = parseSupplierInput(await request.json().catch(() => null));
  } catch (err) {
    return serviceErrorResponse(err);
  }
  const supplier = await Supplier.findOneAndUpdate(
    { _id: id, tenantId: session.tenantId },
    { $set: input },
    { returnDocument: "after", runValidators: true }
  ).lean();
  if (!supplier) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  return NextResponse.json({
    supplier: { _id: String(supplier._id), name: supplier.name, phone: supplier.phone ?? "", email: supplier.email ?? "", notes: supplier.notes ?? "" },
  });
}

/** Borra el proveedor: sus productos quedan sin proveedor y sus entregas anotadas se borran. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const deniedPlan = await requirePlan(session, "finanzas");
  if (deniedPlan) return deniedPlan;
  const denied = requireFeature(session, "finanzas");
  if (denied) return denied;

  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  await connectToDatabase();
  const deleted = await Supplier.deleteOne({ _id: id, tenantId: session.tenantId });
  if (deleted.deletedCount === 0) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  await Promise.all([
    Product.updateMany({ tenantId: session.tenantId, supplierId: id }, { $set: { supplierId: "" } }),
    SupplierDelivery.deleteMany({ tenantId: session.tenantId, supplierId: id }),
  ]);
  return NextResponse.json({ ok: true });
}
