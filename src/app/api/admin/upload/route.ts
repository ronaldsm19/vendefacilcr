import { NextRequest, NextResponse } from "next/server";
import { getSession, requireFeature } from "@/lib/auth";
import { allowedFileType, EXTENSION_FOR } from "@/lib/fileSniff";
import { supabaseAdmin, STORAGE_BUCKET } from "@/lib/supabase";

/** Extrae el path dentro del bucket a partir de una URL pública de Supabase */
function extractStoragePath(url: string): string | null {
  const marker = `/storage/v1/object/public/${STORAGE_BUCKET}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(url.slice(idx + marker.length));
}

/**
 * Solo se borra lo que está en la carpeta del propio negocio. El bucket es uno solo para todos y
 * se borra con la llave de servicio: sin esta revisión, cualquier URL pública de otra tienda
 * (su logo, sus fotos) se podía mandar acá y desaparecía.
 */
function ownStoragePath(url: string, tenantSlug: string): string | null {
  const path = extractStoragePath(url);
  if (!path || path.includes("..") || path.includes("\\")) return null;
  return path.startsWith(`vendefacilcr/${tenantSlug}/`) ? path : null;
}

export async function POST(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const denied = requireFeature(session, "configuracion");
  if (denied) return denied;

  try {
    const formData = await request.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ error: "No se recibió ningún archivo" }, { status: 400 });
    }

    // Carpeta destino (solo valores permitidos)
    const folderParam = request.nextUrl.searchParams.get("folder") ?? "products";
    const folder = ["products", "billing", "about", "hero", "logo", "menu", "planilla", "pagina"].includes(folderParam) ? folderParam : "products";

    // Validar tipo de archivo. Solo "planilla" admite PDF, porque ahí se guardan los
    // comprobantes de pago; en el resto del panel un PDF no tiene dónde mostrarse.
    const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    if (folder === "planilla") allowedTypes.push("application/pdf");
    if (!allowedTypes.includes(file.type)) {
      return NextResponse.json(
        {
          error: folder === "planilla"
            ? "Solo se permiten imágenes (JPG, PNG, WEBP, GIF) o PDF"
            : "Solo se permiten imágenes (JPG, PNG, WEBP, GIF)",
        },
        { status: 400 }
      );
    }

    // Validar tamaño (máx 5 MB)
    if (file.size > 5 * 1024 * 1024) {
      return NextResponse.json(
        { error: "El archivo no puede superar 5 MB" },
        { status: 400 }
      );
    }

    // El tipo y la extensión salen del contenido, no de lo que diga el navegador ni del nombre:
    // así no entra un HTML o un script con etiqueta de imagen.
    const buffer = new Uint8Array(await file.arrayBuffer());
    const realType = allowedFileType(buffer, allowedTypes);
    if (!realType) {
      return NextResponse.json({ error: "El archivo no es una imagen válida" }, { status: 400 });
    }

    // Generar nombre único
    const fileName = `${Date.now()}-${Math.random().toString(36).slice(2)}.${EXTENSION_FOR[realType]}`;
    const filePath = `vendefacilcr/${session.tenantSlug}/${folder}/${fileName}`;

    // Subir nueva imagen
    const { error: uploadError } = await supabaseAdmin.storage
      .from(STORAGE_BUCKET)
      .upload(filePath, buffer, {
        contentType: realType,
        upsert: false,
      });

    if (uploadError) {
      console.error("[upload] Supabase error:", uploadError);
      return NextResponse.json({ error: uploadError.message }, { status: 500 });
    }

    // Obtener URL pública
    const { data } = supabaseAdmin.storage
      .from(STORAGE_BUCKET)
      .getPublicUrl(filePath);

    // Eliminar imagen anterior si se proporcionó
    const oldImageUrl = formData.get("oldImageUrl") as string | null;
    if (oldImageUrl) {
      const oldPath = ownStoragePath(oldImageUrl, session.tenantSlug);
      if (oldPath) {
        supabaseAdmin.storage
          .from(STORAGE_BUCKET)
          .remove([oldPath])
          .catch((err) => console.error("[upload] Error eliminando imagen anterior:", err));
      }
    }

    return NextResponse.json({ url: data.publicUrl });
  } catch (error) {
    console.error("[POST /api/admin/upload]", error);
    return NextResponse.json({ error: "Error al subir la imagen" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const denied = requireFeature(session, "configuracion");
  if (denied) return denied;

  try {
    const { url } = await request.json();
    if (!url) return NextResponse.json({ error: "URL requerida" }, { status: 400 });

    const path = ownStoragePath(String(url), session.tenantSlug);
    if (!path) return NextResponse.json({ error: "Esa imagen no es de este negocio" }, { status: 403 });

    const { error } = await supabaseAdmin.storage.from(STORAGE_BUCKET).remove([path]);
    if (error) {
      console.error("[upload DELETE] Supabase error:", error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[DELETE /api/admin/upload]", error);
    return NextResponse.json({ error: "Error al eliminar la imagen" }, { status: 500 });
  }
}
