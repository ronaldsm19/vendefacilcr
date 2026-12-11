import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { SiteSettings } from "@/models/SiteSettings";
import { getSession, requireFeature } from "@/lib/auth";
import { readSite } from "@/lib/sitePage";
import { loadSite, revalidateSite } from "@/server/services/sitePage";

/**
 * La página pública del negocio, para el editor de Configuración → Página.
 * GET devuelve lo que el editor necesita para la vista previa (con el borrador, si hay uno).
 * PUT guarda el borrador o, con `publish: true`, lo publica. DELETE descarta el borrador.
 */
export async function GET(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const denied = requireFeature(session, "configuracion");
  if (denied) return denied;

  try {
    const load = await loadSite({ tenantId: session.tenantId }, "draft");
    if (load.status !== "ok") return NextResponse.json({ error: "Negocio no disponible" }, { status: 404 });
    return NextResponse.json({ data: load.data, hasDraft: load.hasDraft, isPublished: load.isPublished });
  } catch (error) {
    console.error("[GET /api/admin/site]", error);
    return NextResponse.json({ error: "No se pudo cargar la página" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const denied = requireFeature(session, "configuracion");
  if (denied) return denied;

  try {
    const body = (await request.json().catch(() => null)) as { site?: unknown; publish?: unknown } | null;
    const site = readSite(body?.site);
    if (!site) return NextResponse.json({ error: "Faltan los datos de la página" }, { status: 400 });
    const publish = body?.publish === true;

    await connectToDatabase();
    const filter = { tenantId: session.tenantId };
    const before = publish
      ? await SiteSettings.findOne(filter).select("site").lean<{ site?: unknown }>()
      : null;
    await SiteSettings.findOneAndUpdate(
      filter,
      publish
        ? { $set: { site, tenantId: session.tenantId }, $unset: { siteDraft: 1 } }
        : { $set: { siteDraft: site, tenantId: session.tenantId } },
      { upsert: true },
    );
    // Se refrescan también las direcciones de las pestañas que existían antes, por si alguna se quitó.
    if (publish) revalidateSite(session.tenantSlug, [site, readSite(before?.site)]);
    return NextResponse.json({ site, hasDraft: !publish, isPublished: publish ? true : undefined });
  } catch (error) {
    console.error("[PUT /api/admin/site]", error);
    return NextResponse.json({ error: "No se pudo guardar la página" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const denied = requireFeature(session, "configuracion");
  if (denied) return denied;

  try {
    await connectToDatabase();
    await SiteSettings.updateOne({ tenantId: session.tenantId }, { $unset: { siteDraft: 1 } });
    const load = await loadSite({ tenantId: session.tenantId }, "published");
    if (load.status !== "ok") return NextResponse.json({ error: "Negocio no disponible" }, { status: 404 });
    return NextResponse.json({ data: load.data, hasDraft: false, isPublished: load.isPublished });
  } catch (error) {
    console.error("[DELETE /api/admin/site]", error);
    return NextResponse.json({ error: "No se pudo descartar el borrador" }, { status: 500 });
  }
}
