import { NextRequest, NextResponse } from "next/server";
import { getSession, requireFeature } from "@/lib/auth";
import { requirePlan } from "@/lib/plan";
import { serviceErrorResponse } from "@/lib/serviceResponse";
import { createDelivery, listDeliveries } from "@/server/services/supplierDeliveries";

/** Entregas anotadas, las más nuevas primero, con lo pagado y lo que se debe. Filtros: `?supplierId=` y `?productId=`. */
export async function GET(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const deniedPlan = await requirePlan(session, "finanzas");
  if (deniedPlan) return deniedPlan;
  const denied = requireFeature(session, "finanzas");
  if (denied) return denied;

  const params = new URL(request.url).searchParams;
  const deliveries = await listDeliveries(session.tenantId, {
    supplierId: params.get("supplierId") ?? "",
    productId: params.get("productId") ?? "",
  });
  return NextResponse.json({ deliveries });
}

/**
 * Anota mercadería que dejó un proveedor: cantidad, fecha y hora, reparto entre venta y materia
 * prima y, si se pagó al recibirla, el pago.
 */
export async function POST(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const deniedPlan = await requirePlan(session, "finanzas");
  if (deniedPlan) return deniedPlan;
  const denied = requireFeature(session, "finanzas");
  if (denied) return denied;

  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const delivery = await createDelivery(session, body);
    return NextResponse.json({ delivery }, { status: 201 });
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
