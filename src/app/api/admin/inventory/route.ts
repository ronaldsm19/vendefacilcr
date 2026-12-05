import { NextRequest, NextResponse } from "next/server";
import { getSession, requireFeature } from "@/lib/auth";
import { requirePlan } from "@/lib/plan";
import { loadInventory } from "@/server/services/inventory";

/**
 * Inventario: existencias de cada producto con su venta y ganancia potencial y, si el plan incluye
 * proveedores, la última entrega y lo que se le debe al proveedor; si incluye materiales, el
 * material vinculado (para "Pasar a materia prima").
 */
export async function GET(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const deniedPlan = await requirePlan(session, "inventario");
  if (deniedPlan) return deniedPlan;
  const denied = requireFeature(session, "inventario");
  if (denied) return denied;

  const [supplyDenied, materialsDenied] = await Promise.all([requirePlan(session, "finanzas"), requirePlan(session, "materiales")]);
  return NextResponse.json(await loadInventory(session.tenantId, { supply: !supplyDenied, materials: !materialsDenied }));
}
