import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { getSession, requireFeature } from "@/lib/auth";
import { requirePlan } from "@/lib/plan";
import { parseReportFilters } from "@/lib/productReport";
import { loadProductReport } from "@/server/services/productReport";

/** Reporte de ventas por producto con los filtros del panel (fechas, productos, proveedor, forma de compra). */
export async function POST(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const deniedPlan = await requirePlan(session, "finanzas");
  if (deniedPlan) return deniedPlan;
  const denied = requireFeature(session, "finanzas");
  if (denied) return denied;

  const filters = parseReportFilters(await request.json().catch(() => null));
  if ("error" in filters) return NextResponse.json({ error: filters.error }, { status: 400 });

  await connectToDatabase();
  const report = await loadProductReport(session.tenantId, filters);
  return NextResponse.json({ report });
}
