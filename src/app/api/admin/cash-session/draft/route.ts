import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import { CashSession } from "@/models/CashSession";
import { getSession, requireFeature } from "@/lib/auth";
import { requirePlan } from "@/lib/plan";
import { draftHasContent, sanitizeDraft } from "@/lib/cashCloseDraft";

/**
 * Borrador del cierre de caja a medio llenar, guardado en la caja abierta (lib/cashCloseDraft).
 * GET: si hay uno (para el "1" del menú). PUT: lo guarda. DELETE: lo descarta.
 * PUT y DELETE llevan el id de la caja: si mientras tanto se cerró o se abrió otra, no se toca nada.
 */
async function guard(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return { error: NextResponse.json({ error: "No autorizado" }, { status: 401 }) };
  const deniedPlan = await requirePlan(session, "cierre-de-caja");
  if (deniedPlan) return { error: deniedPlan };
  const denied = requireFeature(session, "cierre-de-caja");
  if (denied) return { error: denied };
  await connectToDatabase();
  return { session };
}

const noStore = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest) {
  const g = await guard(request);
  if (g.error) return g.error;
  const open = await CashSession.findOne({ tenantId: g.session.tenantId, status: "open" })
    .select("closeDraft.updatedAt closeDraft.updatedBy").lean() as { closeDraft?: { updatedAt?: Date; updatedBy?: string } | null } | null;
  const d = open?.closeDraft;
  return NextResponse.json(
    { pending: Boolean(d?.updatedAt), updatedAt: d?.updatedAt ?? null, updatedBy: d?.updatedBy ?? "" },
    { headers: noStore },
  );
}

export async function PUT(request: NextRequest) {
  const g = await guard(request);
  if (g.error) return g.error;
  const body = await request.json().catch(() => null) as { sessionId?: unknown; draft?: unknown } | null;
  const sessionId = typeof body?.sessionId === "string" ? body.sessionId : "";
  if (!mongoose.isValidObjectId(sessionId)) return NextResponse.json({ error: "Caja inválida" }, { status: 400 });
  const draft = sanitizeDraft(body?.draft);
  if (!draft) return NextResponse.json({ error: "Borrador inválido" }, { status: 400 });

  const now = new Date();
  const value = draftHasContent(draft) ? { ...draft, updatedAt: now, updatedBy: g.session.name ?? "" } : null;
  const r = await CashSession.updateOne(
    { _id: sessionId, tenantId: g.session.tenantId, status: "open" },
    { $set: { closeDraft: value } },
  );
  // La caja se cerró mientras tanto (el último guardado puede llegar justo después de cerrar el día):
  // no es un error, simplemente ya no hay borrador que guardar.
  if (r.matchedCount === 0) return NextResponse.json({ ok: false, closed: true, pending: false }, { headers: noStore });
  return NextResponse.json({ ok: true, pending: value != null, updatedAt: value?.updatedAt ?? null }, { headers: noStore });
}

export async function DELETE(request: NextRequest) {
  const g = await guard(request);
  if (g.error) return g.error;
  const sessionId = request.nextUrl.searchParams.get("sessionId") ?? "";
  if (!mongoose.isValidObjectId(sessionId)) return NextResponse.json({ error: "Caja inválida" }, { status: 400 });
  await CashSession.updateOne(
    { _id: sessionId, tenantId: g.session.tenantId, status: "open" },
    { $set: { closeDraft: null } },
  );
  return NextResponse.json({ ok: true }, { headers: noStore });
}
