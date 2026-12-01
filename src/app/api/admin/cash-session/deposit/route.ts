import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { CashSession } from "@/models/CashSession";
import { getSession, requireFeature } from "@/lib/auth";
import { requirePlan } from "@/lib/plan";

/**
 * POST /api/admin/cash-session/deposit — registra un ingreso de efectivo a la gaveta durante el
 * turno (menudo/cambio que se repone, un fondo que entra, etc.). Suma al efectivo esperado, al
 * revés del retiro. A diferencia del retiro no lleva "dejó en caja": solo entra plata.
 */
export async function POST(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const deniedPlan = await requirePlan(session, "cierre-de-caja");
  if (deniedPlan) return deniedPlan;
  const denied = requireFeature(session, "cierre-de-caja");
  if (denied) return denied;

  await connectToDatabase();
  const body = await request.json();

  const amount = Number(body.amount);
  if (isNaN(amount) || amount <= 0) {
    return NextResponse.json({ error: "Monto inválido" }, { status: 400 });
  }

  const cashSession = await CashSession.findOne({ tenantId: session.tenantId, status: "open" });
  if (!cashSession) {
    return NextResponse.json({ error: "No hay una caja abierta" }, { status: 404 });
  }

  cashSession.deposits.push({
    amount,
    note: body.note ? String(body.note) : "",
    date: new Date(),
  });
  await cashSession.save();

  return NextResponse.json({ session: cashSession });
}
