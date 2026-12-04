import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { getSession, requireRole } from "@/lib/auth";
import { requirePremium } from "@/lib/plan";
import { serviceErrorResponse } from "@/lib/serviceResponse";
import { loadPayrollReport, parseReportRange, renderPayrollPdf } from "@/server/services/payrollReport";

/**
 * Planilla de un rango libre de fechas: horas de la jornada laboral, monto y 10 % por persona.
 * `?format=pdf` devuelve el PDF (resumen + una boleta por persona); con `staffUserId`, solo la
 * boleta de esa persona. Solo el administrador: es el dinero del personal.
 */
export async function GET(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const deniedRole = requireRole(session, "admin");
  if (deniedRole) return deniedRole;
  const deniedPlan = await requirePremium(session.tenantId);
  if (deniedPlan) return deniedPlan;

  const params = new URL(request.url).searchParams;
  try {
    const range = parseReportRange(params.get("from"), params.get("to"));
    const staffUserId = params.get("staffUserId") ?? "";
    if (staffUserId && !mongoose.isValidObjectId(staffUserId)) {
      return NextResponse.json({ error: "Empleado no encontrado" }, { status: 404 });
    }
    if (params.get("format") !== "pdf") {
      return NextResponse.json(await loadPayrollReport(session.tenantId, range, staffUserId ? [staffUserId] : undefined));
    }
    const { pdf, filename } = await renderPayrollPdf(session.tenantId, range, staffUserId || undefined);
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
