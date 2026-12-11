import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { Tenant } from "@/models/Tenant";
import { AccessLog } from "@/models/AccessLog";
import { consumeAttempt } from "@/server/services/rateLimit";

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;

/**
 * Anota una visita a la página pública de un negocio. La manda el navegador (VisitBeacon) porque
 * la página se sirve de caché y el servidor ya no se entera de cada visita. Es pública: lleva tope
 * por IP y solo acepta rutas de la página de ese negocio. Nunca falla hacia el cliente.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as { slug?: unknown; path?: unknown } | null;
    const slug = typeof body?.slug === "string" ? body.slug.toLowerCase() : "";
    const path = typeof body?.path === "string" ? body.path : "";
    if (!SLUG_RE.test(slug)) return NextResponse.json({ ok: false });
    const base = `/${slug}`;
    const validPath = path === base || path === `${base}/menu` || /^\/p\/[a-z0-9-]{1,40}$/.test(path.slice(base.length));
    if (!path.startsWith(base) || !validPath) return NextResponse.json({ ok: false });

    await connectToDatabase();
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
    if (!(await consumeAttempt(`visit-ip:${ip}`, 60, 10 * 60 * 1000))) return NextResponse.json({ ok: false });

    const tenant = await Tenant.findOne({ slug, status: "active" }).select("_id").lean<{ _id: unknown }>();
    if (!tenant) return NextResponse.json({ ok: false });

    await AccessLog.create({
      tenantId: tenant._id,
      tenantSlug: slug,
      ip,
      userAgent: (request.headers.get("user-agent") ?? "").slice(0, 300),
      success: true,
      event: "visit",
      path,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[POST /api/public/visit]", error);
    return NextResponse.json({ ok: false });
  }
}
