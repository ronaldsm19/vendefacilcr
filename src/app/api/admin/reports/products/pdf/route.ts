import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { getSession, requireFeature } from "@/lib/auth";
import { requirePlan } from "@/lib/plan";
import { serviceErrorResponse } from "@/lib/serviceResponse";
import { parseRenderOptions, renderReportPdf } from "@/server/services/productReportPdf";

/**
 * PDF del reporte de ventas por producto. Con `supplierId` sale la liquidación de ese proveedor;
 * sin él, el reporte general.
 */
export async function POST(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const deniedPlan = await requirePlan(session, "finanzas");
  if (deniedPlan) return deniedPlan;
  const denied = requireFeature(session, "finanzas");
  if (denied) return denied;

  await connectToDatabase();
  try {
    const options = parseRenderOptions(await request.json().catch(() => null));
    const { pdf, filename } = await renderReportPdf(session.tenantId, options);
    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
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
