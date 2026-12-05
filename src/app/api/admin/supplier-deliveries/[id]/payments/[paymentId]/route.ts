import { NextRequest, NextResponse } from "next/server";
import { getSession, requireFeature } from "@/lib/auth";
import { requirePlan } from "@/lib/plan";
import { serviceErrorResponse } from "@/lib/serviceResponse";
import { removePayment } from "@/server/services/supplierDeliveries";

/** Borra un pago anotado por error (y el gasto que se anotó con él). */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; paymentId: string }> }
) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const deniedPlan = await requirePlan(session, "finanzas");
  if (deniedPlan) return deniedPlan;
  const denied = requireFeature(session, "finanzas");
  if (denied) return denied;

  const { id, paymentId } = await params;
  try {
    const delivery = await removePayment(session.tenantId, id, paymentId);
    return NextResponse.json({ delivery });
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
