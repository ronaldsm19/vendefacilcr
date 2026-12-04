import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { getSession, requireRole } from "@/lib/auth";
import { requirePremium } from "@/lib/plan";
import { serviceErrorResponse } from "@/lib/serviceResponse";
import { whatsappNumber } from "@/lib/payroll";
import { payslipMessage } from "@/lib/payrollReportPdf";
import { PRIVATE_BUCKET, SIGNED_URL_DAYS, ensurePrivateBucket, signPrivateUrl, supabaseAdmin } from "@/lib/supabase";
import { parseReportRange, renderPayrollPdf } from "@/server/services/payrollReport";

/**
 * Prepara la boleta de una persona para mandarla por WhatsApp: la guarda en el almacén privado y
 * devuelve un enlace firmado (vence a los siete días), el texto del mensaje y el número.
 */
export async function POST(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const deniedRole = requireRole(session, "admin");
  if (deniedRole) return deniedRole;
  const deniedPlan = await requirePremium(session.tenantId);
  if (deniedPlan) return deniedPlan;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const staffUserId = typeof body?.staffUserId === "string" ? body.staffUserId : "";
  if (!mongoose.isValidObjectId(staffUserId)) return NextResponse.json({ error: "Empleado no encontrado" }, { status: 404 });
  try {
    const range = parseReportRange(typeof body?.from === "string" ? body.from : null, typeof body?.to === "string" ? body.to : null);
    const { pdf, filename, report, employee, businessName } = await renderPayrollPdf(session.tenantId, range, staffUserId);
    if (!employee) return NextResponse.json({ error: "Empleado no encontrado" }, { status: 404 });

    let url: string | null = null;
    try {
      await ensurePrivateBucket();
      const path = `${session.tenantSlug}/planilla/${Date.now()}-${filename}`;
      const { error } = await supabaseAdmin.storage.from(PRIVATE_BUCKET).upload(path, pdf, { contentType: "application/pdf", upsert: false });
      if (!error) url = await signPrivateUrl(path);
      else console.error("[payroll share] Supabase:", error);
    } catch (err) {
      // Sin almacén igual se puede mandar el resumen por WhatsApp; el PDF se descarga aparte.
      console.error("[payroll share]", err);
    }
    return NextResponse.json({
      url,
      expiresInDays: SIGNED_URL_DAYS,
      phone: whatsappNumber(employee.phone),
      text: payslipMessage(employee, report, businessName, url),
      filename,
    });
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
