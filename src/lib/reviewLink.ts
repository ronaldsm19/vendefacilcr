import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Enlace firmado del correo "Comprobante por revisar": deja aprobar o rechazar un comprobante sin
 * entrar al superadmin. El enlace es la credencial, así que:
 * - va firmado con HMAC (nadie puede armar uno para otra factura);
 * - vence a los LINK_TTL_DAYS días;
 * - sirve solo mientras ESE comprobante siga esperando revisión: aprobado o rechazado, el enlace muere.
 * Abrirlo no hace nada (los correos y antivirus abren los enlaces solos): la página pide confirmar.
 */
export const LINK_TTL_DAYS = 7;

function secret(): string {
  const s = process.env.REVIEW_LINK_SECRET || process.env.JWT_SECRET;
  if (!s) throw new Error("Falta JWT_SECRET para firmar los enlaces de revisión");
  return `review-link:${s}`;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function createReviewLinkToken(paymentId: string, proofId: string, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + LINK_TTL_DAYS * 24 * 3600;
  const payload = `${paymentId}.${proofId}.${exp}`;
  return `${payload}.${sign(payload)}`;
}

export interface ReviewLink { paymentId: string; proofId: string }

/** Lo que dice un enlace válido y vigente; null si está alterado, mal armado o vencido. */
export function verifyReviewLinkToken(token: unknown, now = Date.now()): ReviewLink | null {
  if (typeof token !== "string" || token.length > 200) return null;
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [paymentId, proofId, expRaw, sig] = parts;
  if (!/^[a-f0-9]{24}$/.test(paymentId) || !/^[a-f0-9]{24}$/.test(proofId) || !/^\d{1,12}$/.test(expRaw)) return null;
  const expected = Buffer.from(sign(`${paymentId}.${proofId}.${expRaw}`));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  if (Number(expRaw) * 1000 < now) return null;
  return { paymentId, proofId };
}
