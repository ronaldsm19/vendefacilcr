import { NextRequest, NextResponse } from "next/server";
import { getSession, requireFeature } from "@/lib/auth";
import { serviceErrorResponse } from "@/lib/serviceResponse";
import { importProducts, readImportFile, reviewImport } from "@/server/services/productImport";

/**
 * Importación de productos desde un archivo, en dos pasos con el mismo archivo:
 *   accion=revisar → devuelve el informe (errores por fila, avisos, categorías nuevas). No guarda.
 *   accion=cargar  → vuelve a revisar en el servidor y guarda solo si no hay ningún error.
 * Sin `accion` se revisa: lo que no pide cargar de forma explícita nunca guarda.
 *
 * Los errores del archivo viajan en una respuesta 200 ({ review }): son la respuesta que la persona
 * pidió, no una falla del sistema, y así no llenan el registro de errores.
 */
export async function POST(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const denied = requireFeature(session, "productos:editar");
  if (denied) return denied;

  const formData = await request.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No se recibió ningún archivo" }, { status: 400 });
  const load = formData.get("accion") === "cargar";

  try {
    const rows = await readImportFile(file);
    if (!load) return NextResponse.json({ review: await reviewImport(session.tenantId, rows) });
    return NextResponse.json(await importProducts(session.tenantId, rows));
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
