import { NextRequest, NextResponse } from "next/server";
import { getSession, requireFeature } from "@/lib/auth";
import { requirePlan } from "@/lib/plan";
import { serviceErrorResponse } from "@/lib/serviceResponse";
import { deleteDelivery } from "@/server/services/supplierDeliveries";

/** Borra una entrega anotada por error y devuelve las existencias que había sumado. */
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
  try {
    await deleteDelivery(session.tenantId, id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
