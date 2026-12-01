import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { Supplier } from "@/models/Supplier";
import { Product } from "@/models/Product";
import { getSession, requireFeature } from "@/lib/auth";
import { requirePlan } from "@/lib/plan";
import { parseSupplierInput } from "@/server/services/suppliers";
import { serviceErrorResponse } from "@/lib/serviceResponse";

/** Proveedores del negocio, con cuántos productos tiene cada uno. */
export async function GET(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const deniedPlan = await requirePlan(session, "finanzas");
  if (deniedPlan) return deniedPlan;
  const denied = requireFeature(session, "finanzas");
  if (denied) return denied;

  await connectToDatabase();
  const [suppliers, products] = await Promise.all([
    Supplier.find({ tenantId: session.tenantId }).sort({ name: 1 }).lean(),
    Product.find({ tenantId: session.tenantId, supplierId: { $nin: ["", null] } }).select("supplierId").lean() as Promise<Array<{ supplierId?: string }>>,
  ]);
  const counts = new Map<string, number>();
  for (const p of products) {
    if (p.supplierId) counts.set(p.supplierId, (counts.get(p.supplierId) ?? 0) + 1);
  }
  return NextResponse.json({
    suppliers: suppliers.map((s) => ({
      _id: String(s._id), name: s.name, phone: s.phone ?? "", email: s.email ?? "", notes: s.notes ?? "",
      productCount: counts.get(String(s._id)) ?? 0,
    })),
  });
}

export async function POST(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const deniedPlan = await requirePlan(session, "finanzas");
  if (deniedPlan) return deniedPlan;
  const denied = requireFeature(session, "finanzas");
  if (denied) return denied;

  await connectToDatabase();
  let input;
  try {
    input = parseSupplierInput(await request.json().catch(() => null));
  } catch (err) {
    return serviceErrorResponse(err);
  }
  const supplier = await Supplier.create({ tenantId: session.tenantId, ...input });
  return NextResponse.json({
    supplier: { _id: String(supplier._id), name: supplier.name, phone: supplier.phone, email: supplier.email, notes: supplier.notes, productCount: 0 },
  }, { status: 201 });
}
