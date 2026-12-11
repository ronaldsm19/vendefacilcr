import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { CashSession } from "@/models/CashSession";
import { getSession, requireFeature } from "@/lib/auth";
import { requirePlan } from "@/lib/plan";

/**
 * POST /api/admin/cash-session/deposit — registra un ingreso de efectivo a la gaveta durante el
 * turno (menudo/cambio que se repone, un fondo que entra, etc.). Suma al efectivo esperado, al
 * revés del retiro. A diferencia del retiro no lleva "dejó en caja": solo entra plata.
 *
 * Con `source: "apertura"` suma el sobrante del conteo de apertura (había más plata que lo que dejó
 * anotado el último cierre). Nunca más de lo que sobró al abrir, para que no se sume dos veces.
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

  const fromOpening = body.source === "apertura";
  if (fromOpening) {
    const deposits = cashSession.deposits as { amount?: number; source?: string }[];
    const added = deposits
      .filter((d) => d.source === "apertura")
      .reduce((sum, d) => sum + (d.amount ?? 0), 0);
    const pending = Math.max(0, (cashSession.openingDifference ?? 0) - added);
    if (pending <= 0) {
      return NextResponse.json({ error: "El sobrante de la apertura ya se sumó" }, { status: 409 });
    }
    if (amount > pending) {
      return NextResponse.json({ error: `Solo sobraron ${pending} al abrir` }, { status: 400 });
    }
  }

  cashSession.deposits.push({
    amount,
    note: body.note ? String(body.note).slice(0, 200) : "",
    date: new Date(),
    source: fromOpening ? "apertura" : "manual",
  });
  await cashSession.save();

  return NextResponse.json({ session: cashSession });
}
