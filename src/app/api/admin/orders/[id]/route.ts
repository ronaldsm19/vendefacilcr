import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import { Order } from "@/models/Order";
import { getSession, requireFeature } from "@/lib/auth";
import { normalizeOrderItems, parseOrderedAt, withOrderCosts } from "@/server/services/orderItems";
import { safeUpdate } from "@/lib/safeUpdate";

// El listado de ventas solo trae la cantidad de ítems: editar un pedido lo carga completo de acá.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const denied = requireFeature(session, "pedidos");
  if (denied) return denied;

  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  await connectToDatabase();
  const order = await Order.findOne({ _id: id, tenantId: session.tenantId }).lean();
  if (!order) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  return NextResponse.json({ order });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const denied = requireFeature(session, "pedidos");
  if (denied) return denied;

  const { id } = await params;
  await connectToDatabase();
  // El negocio dueño y la identidad del pedido no se cambian desde el cuerpo, ni con operadores ($set…).
  const body = safeUpdate(await request.json().catch(() => null));
  if (body.items !== undefined) {
    const items = normalizeOrderItems(body.items);
    if (!items) return NextResponse.json({ error: "Extras inválidos en algún producto" }, { status: 400 });
    // Lo que el pedido ya tenía conserva el costo con que se anotó; lo nuevo toma el de hoy.
    const before = await Order.findOne({ _id: id, tenantId: session.tenantId }).select("items").lean<{ items?: { productId: string; unitCost?: number }[] } | null>();
    body.items = await withOrderCosts(session.tenantId, items, before?.items ?? []);
  }
  const orderedAt = parseOrderedAt(body.orderedAt);
  if (orderedAt === "invalid") return NextResponse.json({ error: "Fecha del pedido inválida" }, { status: 400 });
  // Sin fecha se conserva la que tenía: un "" la borraba y el pedido salía del listado de ventas.
  if (orderedAt) body.orderedAt = orderedAt;
  else delete body.orderedAt;

  const order = await Order.findOneAndUpdate({ _id: id, tenantId: session.tenantId }, body, { returnDocument: "after" }).lean();
  if (!order) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  return NextResponse.json({ order });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const denied = requireFeature(session, "pedidos");
  if (denied) return denied;

  const { id } = await params;
  await connectToDatabase();
  await Order.deleteOne({ _id: id, tenantId: session.tenantId });
  return NextResponse.json({ ok: true });
}
