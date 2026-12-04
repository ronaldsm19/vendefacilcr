import { NextRequest, NextResponse } from "next/server";
import { getSession, requireRole } from "@/lib/auth";
import { requirePremium } from "@/lib/plan";
import { serviceErrorResponse } from "@/lib/serviceResponse";
import { previewPayment } from "@/server/services/payroll";
import { parseDateRange } from "@/server/services/workShifts";

/** Vista previa de un pago: horas (o sueldo) y 10 % que va a poner el sistema, sin guardar nada. */
export async function POST(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const deniedRole = requireRole(session, "admin");
  if (deniedRole) return deniedRole;
  const deniedPlan = await requirePremium(session.tenantId);
  if (deniedPlan) return deniedPlan;

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const range = parseDateRange(String(body.periodFrom ?? ""), String(body.periodTo ?? ""));
    return NextResponse.json(await previewPayment(session.tenantId, {
      staffUserId: String(body.staffUserId ?? ""),
      shiftIds: Array.isArray(body.shiftIds) ? body.shiftIds.map(String) : [],
      periodFrom: range.from,
      periodTo: range.to,
    }));
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
