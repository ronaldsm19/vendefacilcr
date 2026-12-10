import { NextRequest, NextResponse } from "next/server";
import { serviceErrorResponse } from "@/lib/serviceResponse";
import { consumeAttempt } from "@/server/services/rateLimit";
import { reviewByLink } from "@/server/services/mensualidad";

/**
 * Aprobar o rechazar un comprobante desde el enlace del correo "Comprobante por revisar". Sin sesión:
 * la credencial es el enlace firmado (lib/reviewLink), que vence y sirve solo mientras ese comprobante
 * siga sin revisar. Con límite por IP para que nadie pruebe enlaces al azar.
 */
const MAX_ATTEMPTS = 20;
const WINDOW_MS = 15 * 60 * 1000;

function getIp(req: NextRequest) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

export async function POST(request: NextRequest) {
  const allowed = await consumeAttempt(`review-link-ip:${getIp(request)}`, MAX_ATTEMPTS, WINDOW_MS);
  if (!allowed) {
    return NextResponse.json({ error: "Demasiados intentos. Esperá unos minutos." }, { status: 429, headers: { "Cache-Control": "no-store" } });
  }
  try {
    const body = await request.json().catch(() => ({})) as { token?: unknown; action?: unknown; reason?: unknown };
    const result = await reviewByLink(body.token, body.action, body.reason);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
