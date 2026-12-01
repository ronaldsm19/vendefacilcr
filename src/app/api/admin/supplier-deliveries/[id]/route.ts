import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import { SupplierDelivery } from "@/models/SupplierDelivery";
import { Product } from "@/models/Product";
import { getSession, requireFeature } from "@/lib/auth";
import { requirePlan } from "@/lib/plan";

/** Borra una entrega anotada por error. Si había sumado al inventario, se le resta lo mismo (sin bajar de cero). */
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
  const delivery = await SupplierDelivery.findOneAndDelete({ _id: id, tenantId: session.tenantId }).lean();
  if (!delivery) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  if (delivery.addedToStock && mongoose.isValidObjectId(delivery.productId)) {
    await Product.updateOne(
      { _id: delivery.productId, tenantId: session.tenantId },
      [{ $set: { stock: { $max: [0, { $subtract: [{ $ifNull: ["$stock", 0] }, delivery.quantity] }] } } }],
      { updatePipeline: true }
    );
  }
  return NextResponse.json({ ok: true });
}
