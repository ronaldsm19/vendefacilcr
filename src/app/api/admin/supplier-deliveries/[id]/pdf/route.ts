import { NextRequest, NextResponse } from "next/server";
import { getSession, requireFeature } from "@/lib/auth";
import { requirePlan } from "@/lib/plan";
import { serviceErrorResponse } from "@/lib/serviceResponse";
import { renderDeliveryPdf } from "@/server/services/supplierDeliveries";

/** Comprobante de la entrega en PDF (marca Ennea), con pagos y saldo. */
export async function GET(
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
    const { pdf, filename } = await renderDeliveryPdf(session.tenantId, id);
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
