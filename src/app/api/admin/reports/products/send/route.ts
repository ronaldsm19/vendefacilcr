import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { getSession, requireFeature } from "@/lib/auth";
import { requirePlan } from "@/lib/plan";
import { serviceErrorResponse } from "@/lib/serviceResponse";
import { productReportEmailHtml, sendMail } from "@/lib/email";
import { amount, soldLabel } from "@/lib/productReport";
import { Supplier } from "@/models/Supplier";
import { consumeAttempt } from "@/server/services/rateLimit";
import { parseRenderOptions, renderReportPdf } from "@/server/services/productReportPdf";
import { isEmail } from "@/server/services/suppliers";

const MAX_SENDS_PER_MINUTE = 6;
const MAX_MESSAGE = 1000;

/**
 * Manda por correo el PDF del reporte. Con `supplierId` va la liquidación de ese proveedor (y, si
 * se pide, el correo queda guardado en su ficha); sin él, el reporte general a quien se indique.
 * Espera el envío para decirle al panel si salió o no.
 */
export async function POST(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const deniedPlan = await requirePlan(session, "finanzas");
  if (deniedPlan) return deniedPlan;
  const denied = requireFeature(session, "finanzas");
  if (denied) return denied;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const to = typeof body?.to === "string" ? body.to.trim().toLowerCase() : "";
  if (!isEmail(to)) return NextResponse.json({ error: "Escribí un correo válido para mandar el reporte." }, { status: 400 });
  const message = typeof body?.message === "string" ? body.message.trim().slice(0, MAX_MESSAGE) : "";

  await connectToDatabase();
  if (!(await consumeAttempt(`report-send:${session.tenantId}`, MAX_SENDS_PER_MINUTE, 60_000))) {
    return NextResponse.json({ error: "Demasiados envíos seguidos. Esperá un minuto." }, { status: 429 });
  }

  try {
    const options = parseRenderOptions(body);
    const { pdf, filename, report, business, account } = await renderReportPdf(session.tenantId, options);

    const rows = [{ label: "Fechas", value: report.rangeLabel }];
    if (account) {
      const units = account.items.filter((i) => !i.byWeight).reduce((s, i) => s + i.sold, 0);
      const kg = account.items.filter((i) => i.byWeight).reduce((s, i) => s + i.sold, 0);
      rows.push({ label: "Vendido", value: soldLabel(units, kg) });
      if (account.hasConsignment) rows.push({ label: "Total a pagar", value: `₡${amount(account.payable)}` });
    } else {
      rows.push({ label: "Vendido", value: soldLabel(report.totals.units, report.totals.kg) });
    }
    const title = account ? (account.hasConsignment ? "Liquidación de consignación" : "Reporte de ventas") : "Reporte de ventas";
    const copy = body?.copyToMe === true && business.email && business.email.toLowerCase() !== to ? [business.email] : [];

    const result = await sendMail({
      to,
      cc: copy,
      subject: `${title} de ${business.name} · ${report.rangeLabel}`,
      html: productReportEmailHtml({
        businessName: business.name,
        title,
        message,
        rows,
        businessContact: [business.phone, business.email].filter(Boolean).join(" · "),
      }),
      attachments: [{ filename, content: pdf, contentType: "application/pdf" }],
      replyTo: business.email || undefined,
      fromName: `${business.name} vía Ennea`,
    });
    if (!result.ok) {
      return NextResponse.json({ error: "No se pudo mandar el correo. Probá de nuevo en un momento." }, { status: 502 });
    }

    // El correo que funcionó queda en la ficha del proveedor para la próxima vez.
    if (account && body?.saveEmail !== false) {
      await Supplier.updateOne({ _id: account.supplierId, tenantId: session.tenantId }, { $set: { email: to } });
    }
    return NextResponse.json({ ok: true, to, copy: copy[0] ?? "" });
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
