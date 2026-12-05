import { NextRequest, NextResponse } from "next/server";
import { getSession, requireFeature } from "@/lib/auth";
import { requirePlan } from "@/lib/plan";
import { serviceErrorResponse } from "@/lib/serviceResponse";
import { listTransfers, transferToMaterial } from "@/server/services/supplierDeliveries";

async function guard(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return { error: NextResponse.json({ error: "No autorizado" }, { status: 401 }) };
  const deniedPlan = await requirePlan(session, "materiales");
  if (deniedPlan) return { error: deniedPlan };
  const denied = requireFeature(session, "inventario") ?? requireFeature(session, "materiales");
  if (denied) return { error: denied };
  return { session };
}

/** Historial de lo que pasó de la venta a materia prima. `?productId=` para uno solo. */
export async function GET(request: NextRequest) {
  const g = await guard(request);
  if (g.error) return g.error;
  const productId = new URL(request.url).searchParams.get("productId") ?? "";
  return NextResponse.json({ transfers: await listTransfers(g.session.tenantId, productId) });
}

/** Pasa existencias de un producto a su material: `{ productId, quantity, note }`. */
export async function POST(request: NextRequest) {
  const g = await guard(request);
  if (g.error) return g.error;
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const transfer = await transferToMaterial(g.session, body);
    return NextResponse.json({ transfer }, { status: 201 });
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
