import * as xlsx from "xlsx";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import { Product } from "@/models/Product";
import { ServiceError } from "@/server/errors";
import { requireProductRoom } from "@/lib/plan";
import { createCategory, getCategoryOrder } from "@/server/services/categories";
import {
  compareKey, reviewProductImport,
  type ImportContext, type ImportProduct, type ImportReview, type ImportSourceRow,
} from "@/lib/productImport";

export const IMPORT_EXTENSIONS = ["xlsx", "xls", "csv", "json"];
const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;

const UNREADABLE = "No se pudo leer el archivo. Revisá que sea un Excel (.xlsx) o un CSV como el de la plantilla.";

/**
 * Texto de un CSV. Excel en Windows lo guarda en la codificación vieja (Windows-1252) y casi todo
 * lo demás en UTF-8: si no es UTF-8 válido se lee como Windows-1252, así las tildes llegan bien.
 */
function decodeCsv(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/**
 * Lee el archivo y devuelve sus filas con el número que la persona ve en Excel. No valida los
 * productos: eso lo hace reviewProductImport. Lanza ServiceError 400 si el archivo no se puede leer.
 */
export async function readImportFile(file: File): Promise<ImportSourceRow[]> {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!IMPORT_EXTENSIONS.includes(ext)) {
    throw new ServiceError(400, "Ese tipo de archivo no sirve. Subí un Excel (.xlsx) o un CSV.");
  }
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new ServiceError(400, "El archivo es muy pesado (máximo 5 MB). Dejá solo la hoja de productos, sin imágenes.");
  }

  try {
    if (ext === "json") {
      const parsed: unknown = JSON.parse(await file.text());
      const list = Array.isArray(parsed) ? parsed : [parsed];
      return list.map((values, i) => ({
        row: i + 1,
        values: values && typeof values === "object" && !Array.isArray(values) ? (values as Record<string, unknown>) : {},
      }));
    }

    const bytes = await file.arrayBuffer();
    // En el CSV todo se lee como texto (raw): si no, "1.300" entra como 1,3 y "007" pierde los ceros.
    const workbook = ext === "csv"
      ? xlsx.read(decodeCsv(bytes), { type: "string", raw: true })
      : xlsx.read(bytes, { type: "array" });
    // La plantilla trae una segunda hoja de instrucciones: los productos están en "Productos" o, si
    // el archivo es de otro lado, en la primera hoja.
    const sheetName = workbook.SheetNames.find((n) => compareKey(n) === "productos") ?? workbook.SheetNames[0];
    const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
    if (!sheet) return [];
    const rows = xlsx.utils.sheet_to_json<Record<string, unknown> & { __rowNum__?: number }>(sheet, { defval: "" });
    // __rowNum__ es la fila real de la hoja (desde 0): con filas en blanco en medio, el número que
    // se le dice a la persona sigue siendo el que ve en Excel.
    return rows.map((values, i) => ({ row: (values.__rowNum__ ?? i + 1) + 1, values }));
  } catch {
    throw new ServiceError(400, UNREADABLE);
  }
}

interface LoadedContext extends ImportContext {
  /** Categorías que ya están creadas en Configuración (para comparar, sin tildes ni mayúsculas). */
  configuredKeys: Set<string>;
}

async function loadContext(tenantId: string): Promise<LoadedContext> {
  await connectToDatabase();
  const [existing, configured] = await Promise.all([
    Product.find({ tenantId }).select("name barcode category").lean<{ name: string; barcode?: string; category?: string }[]>(),
    getCategoryOrder(tenantId),
  ]);
  const configuredLabels = [...configured].sort((a, b) => a.order - b.order).map((c) => c.label);
  return {
    existingProducts: existing.map((p) => ({ name: p.name ?? "", barcode: p.barcode })),
    // Primero las configuradas: si un producto viejo la tiene escrita distinto, gana la de Configuración.
    knownCategories: [...configuredLabels, ...existing.map((p) => p.category ?? "")],
    configuredKeys: new Set(configuredLabels.map(compareKey)),
  };
}

/**
 * Revisa las filas contra lo que ya tiene el negocio y el tope de su plan. No guarda nada.
 * El tope se mide con todas las filas del archivo, para decirlo desde la primera revisión.
 */
async function review(tenantId: string, rows: ImportSourceRow[]) {
  const context = await loadContext(tenantId);
  const { review: result, products } = reviewProductImport(rows, context);
  if (result.total > 0) {
    const full = await requireProductRoom(tenantId, result.total);
    if (full) {
      const body = (await full.json()) as { error?: string };
      result.fileErrors.push(body.error ?? "El archivo no cabe en tu plan.");
      result.ok = false;
    }
  }
  return { review: result, products, context };
}

/** "Revisar archivo": el informe completo, sin tocar la base. */
export async function reviewImport(tenantId: string, rows: ImportSourceRow[]): Promise<ImportReview> {
  return (await review(tenantId, rows)).review;
}

export type ImportOutcome =
  | { loaded: true; imported: number; categoriesCreated: string[] }
  | { loaded: false; review: ImportReview };

function toDoc(tenantId: string, p: ImportProduct) {
  return {
    _id: new mongoose.Types.ObjectId(),
    tenantId: new mongoose.Types.ObjectId(tenantId),
    barcode: p.barcode,
    name: p.name,
    description: p.description,
    price: p.price,
    cost: p.cost,
    category: p.category,
    menuSection: p.menuSection,
    station: p.station,
    image: p.image,
    extras: p.extras,
    stock: p.stock,
    available: p.available,
    featured: p.featured,
    delivery: p.delivery,
    deliveryNote: p.deliveryNote,
    images: [],
    offers: [],
    sold: 0,
  };
}

/**
 * "Cargar productos": vuelve a revisar todo (lo que revisó el navegador no cuenta) y guarda solo si
 * no hay ningún error. Todo o nada: si la base rechaza un producto a medio camino, se quitan los que
 * ya habían entrado.
 */
export async function importProducts(tenantId: string, rows: ImportSourceRow[]): Promise<ImportOutcome> {
  const { review: result, products, context } = await review(tenantId, rows);
  if (!result.ok) return { loaded: false, review: result };

  const docs = products.map((p) => toDoc(tenantId, p));
  try {
    await Product.insertMany(docs, { ordered: true });
  } catch (err) {
    await Product.deleteMany({ tenantId, _id: { $in: docs.map((d) => d._id) } });
    // Índice único de códigos: otra persona guardó ese código entre la revisión y la carga.
    if (typeof err === "object" && err !== null && (err as { code?: number }).code === 11000) {
      throw new ServiceError(409, "Uno de los códigos lo acaba de tomar otro producto. No se cargó nada: revisá el archivo otra vez.", "BARCODE_TAKEN");
    }
    console.error("[import] no se pudieron guardar los productos:", err);
    throw new ServiceError(500, "No se pudieron guardar los productos. No se cargó ninguno: intentá de nuevo.");
  }

  // Product.category es texto libre: para que la categoría quede creada de verdad (se pueda ordenar
  // y ponerle sección en Configuración) hay que crearla en Category. Los productos ya entraron, así
  // que si esto falla no se pierde nada: la categoría igual aparece en los filtros.
  const categoriesCreated: string[] = [];
  const seen = new Set<string>();
  for (const p of products) {
    const key = compareKey(p.category);
    if (seen.has(key) || context.configuredKeys.has(key)) continue;
    seen.add(key);
    try {
      const { created } = await createCategory(tenantId, p.category);
      if (created) categoriesCreated.push(p.category);
    } catch (err) {
      console.error(`[import] no se pudo crear la categoría "${p.category}":`, err);
    }
  }

  return { loaded: true, imported: docs.length, categoriesCreated };
}
