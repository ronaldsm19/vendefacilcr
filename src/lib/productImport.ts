/**
 * Importación de productos desde un archivo (Productos → Importar). Acá vive la revisión: recibe
 * las filas ya leídas del Excel, el CSV o el JSON y dice, fila por fila, qué le falta o qué está
 * mal a cada producto. No toca la base ni el archivo: la usan igual "Revisar archivo" (que no
 * guarda nada) y "Cargar productos" (que vuelve a revisar en el servidor antes de guardar).
 *
 * La regla del negocio es todo o nada: con un solo error no entra ningún producto. Los avisos
 * (nombre repetido, categoría nueva) no frenan la carga.
 */
import { normalizeBarcode } from "@/lib/barcode";
import { MAX_EXTRA_NAME } from "@/lib/pricing";
import { isStation, type ProductStation } from "@/lib/station";

/** Más filas que esto en un solo archivo es casi seguro un archivo equivocado. */
export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_NAME = 150;

export type ImportField =
  | "name" | "price" | "cost" | "category" | "description" | "available" | "featured" | "stock"
  | "extras" | "barcode" | "station" | "menuSection" | "toppings" | "image" | "delivery" | "deliveryNote";

interface ImportColumn {
  field: ImportField;
  /** Título de la columna en la plantilla; "" = no va en la plantilla (se acepta, pero no se enseña). */
  header: string;
  /** Otros títulos que se aceptan, ya pasados por columnKey. */
  aliases: string[];
  required: boolean;
  /** Explicación para la hoja "Instrucciones". */
  help: string;
  /** Valores válidos, en palabras, para la hoja "Instrucciones". */
  values: string;
}

/**
 * Columnas del archivo, en el orden de la plantilla. Los títulos se comparan sin mayúsculas, tildes
 * ni signos ("Precio de venta" = "precio_venta"), así un archivo viejo con los nombres de antes
 * sigue entrando.
 */
export const IMPORT_COLUMNS: ImportColumn[] = [
  {
    field: "name", header: "Nombre", aliases: ["nombre", "name", "producto"], required: true,
    help: "El nombre del producto, como lo va a ver el cliente.",
    values: `Texto, hasta ${MAX_IMPORT_NAME} letras.`,
  },
  {
    field: "price", header: "Precio de venta", aliases: ["precio_venta", "precio_de_venta", "precio", "price"], required: true,
    help: "Lo que le cobrás al cliente, en colones.",
    values: "Un número mayor que cero, sin el signo de colones. Ejemplo: 1800",
  },
  {
    field: "cost", header: "Precio de costo", aliases: ["precio_costo", "precio_de_costo", "costo", "cost"], required: false,
    help: "Lo que te cuesta a vos el producto. Sirve para ver la ganancia en los reportes.",
    values: "Un número, de 0 en adelante. Vacío = 0.",
  },
  {
    field: "category", header: "Categoría", aliases: ["categoria", "category", "familia"], required: true,
    help: "La familia del producto (Bebidas calientes, Repostería, Comidas). Si la categoría no existe, se crea sola.",
    values: "Texto. Escribila siempre igual para que los productos queden juntos.",
  },
  {
    field: "description", header: "Descripción", aliases: ["descripcion", "description"], required: false,
    help: "Un detalle corto que aparece debajo del nombre.",
    values: "Texto. Puede ir vacío.",
  },
  {
    field: "available", header: "Disponible", aliases: ["disponible", "available"], required: false,
    help: "Si el producto se puede vender desde ya.",
    values: "sí o no. Vacío = sí.",
  },
  {
    field: "featured", header: "Destacado", aliases: ["destacado", "featured"], required: false,
    help: "Si aparece entre los destacados de tu tienda.",
    values: "sí o no. Vacío = no.",
  },
  {
    field: "stock", header: "Stock", aliases: ["stock", "existencias"], required: false,
    help: "Cuántas unidades tenés ahora.",
    values: "Un número, de 0 en adelante. Vacío = 0.",
  },
  {
    field: "extras", header: "Extras", aliases: ["extras"], required: false,
    help: "Lo que el cliente le puede agregar al producto, con su precio.",
    values: "Nombre:precio, separados por una barra |. Ejemplo: Leche de almendra:300|Shot extra:500",
  },
  {
    field: "barcode", header: "Código", aliases: ["codigo", "codigo_barras", "codigo_de_barras", "barcode", "sku"], required: false,
    help: "El código de barras o el código interno del producto, si usás lector.",
    values: "Letras sin tilde, números y los signos - . / + % $, sin espacios. No se puede repetir. Puede ir vacío.",
  },
  {
    field: "station", header: "Estación", aliases: ["estacion", "station"], required: false,
    help: "A cuál impresora va el producto cuando se toma una comanda.",
    values: "cocina, bebidas o ninguna. Vacío = cocina (o bebidas, si la sección del menú es bebidas).",
  },
  {
    field: "menuSection", header: "Sección del menú", aliases: ["seccion_menu", "seccion_del_menu", "menusection"], required: false,
    help: "En cuál parte de tu menú público aparece.",
    values: "panaderia o bebidas. Vacío = panaderia.",
  },
  // Se siguen aceptando, pero no van en la plantilla: son de archivos viejos o de la carga por JSON.
  { field: "toppings", header: "", aliases: ["toppings", "ingredientes"], required: false, help: "", values: "" },
  { field: "image", header: "", aliases: ["imagen", "image"], required: false, help: "", values: "" },
  { field: "delivery", header: "", aliases: ["delivery", "envio"], required: false, help: "", values: "" },
  { field: "deliveryNote", header: "", aliases: ["nota_delivery", "nota_de_delivery", "deliverynote"], required: false, help: "", values: "" },
];

/** Una fila del archivo con el número que la persona ve en Excel (la de los títulos es la 1). */
export interface ImportSourceRow {
  row: number;
  values: Record<string, unknown>;
}

/** Lo que ya tiene el negocio, para detectar repetidos y categorías nuevas. */
export interface ImportContext {
  existingProducts: { name: string; barcode?: string | null }[];
  /** Categorías configuradas primero y, después, las que solo están escritas en productos. */
  knownCategories: string[];
}

/** Un producto listo para guardar, con los valores ya limpios. */
export interface ImportProduct {
  row: number;
  name: string;
  description: string;
  price: number;
  cost: number;
  category: string;
  menuSection: "panaderia" | "bebidas" | "";
  station: ProductStation;
  image: string;
  extras: { name: string; price: number }[];
  stock: number;
  available: boolean;
  featured: boolean;
  delivery: boolean;
  deliveryNote: string;
  barcode: string;
}

/** Los problemas (o avisos) de una fila, todos juntos. */
export interface ImportRowReport {
  row: number;
  /** Nombre del producto; "" si la fila no lo trae. */
  name: string;
  messages: string[];
}

export interface ImportReview {
  /** Filas con datos que trae el archivo. */
  total: number;
  ready: number;
  withErrors: number;
  /** Problemas del archivo entero (falta una columna, no cabe en el plan). Frenan la carga. */
  fileErrors: string[];
  /** Filas que no se pueden cargar, con todo lo que les falta. Frenan la carga. */
  errors: ImportRowReport[];
  /** Avisos por fila que no frenan la carga (nombre repetido). */
  warnings: ImportRowReport[];
  /** Categorías que no existen todavía y se van a crear, con cuántos productos traen. */
  newCategories: { label: string; products: number }[];
  /** Títulos de columnas que no se reconocieron y se ignoran. */
  ignoredColumns: string[];
  /** true = se puede cargar: no hay ningún error. */
  ok: boolean;
}

/** Título de columna sin mayúsculas, tildes ni signos: "Precio de venta" → "precio_de_venta". */
export function columnKey(header: string): string {
  return plain(header).replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

/** Texto para comparar nombres y categorías: sin mayúsculas, sin tildes y con un solo espacio. */
export function compareKey(text: string): string {
  return plain(text).replace(/\s+/g, " ").trim();
}

/** Tildes y diéresis sueltas (marcas U+0300 a U+036F) que deja normalize("NFD"). */
const ACCENTS = new RegExp(`[${String.fromCharCode(0x300)}-${String.fromCharCode(0x36f)}]`, "g");

function plain(text: string): string {
  return text.normalize("NFD").replace(ACCENTS, "").toLowerCase();
}

function isEmpty(v: unknown): boolean {
  return v === undefined || v === null || (typeof v === "string" && v.trim() === "");
}

function asText(v: unknown): string {
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return "";
}

/**
 * Lee un monto escrito como lo escribe la gente: 1800, "1800", "₡1.800", "1 800", "1,800.50" o "1800 colones".
 * undefined = vacío; null = no es un número.
 */
export function parseAmount(raw: unknown): number | null | undefined {
  if (isEmpty(raw)) return undefined;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string") return null;
  // Fuera el signo de colones (₡, o la ¢ y el ? con que queda en un CSV de Excel), los espacios y "CRC".
  let t = raw.replace(/[₡¢?\s]/g, "").replace(/^crc|crc$|colones$/i, "");
  const negative = t.startsWith("-");
  if (negative) t = t.slice(1);
  const dot = t.lastIndexOf(".");
  const comma = t.lastIndexOf(",");
  if (dot >= 0 && comma >= 0) {
    // Con los dos signos, el último es el decimal y el otro separa los miles.
    const thousands = dot > comma ? "," : ".";
    t = t.split(thousands).join("");
    if (dot < comma) t = t.replace(",", ".");
  } else if (dot >= 0 || comma >= 0) {
    const sep = dot >= 0 ? "." : ",";
    // "1.300" y "12,500" son miles: en colones nadie cobra con tres decimales.
    if (new RegExp(`^\\d{1,3}(\\${sep}\\d{3})+$`).test(t)) t = t.split(sep).join("");
    else t = t.replace(sep, ".");
  }
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return negative ? -n : n;
}

const YES = new Set(["si", "s", "yes", "y", "true", "verdadero", "1", "x"]);
const NO = new Set(["no", "n", "false", "falso", "0"]);

/** Lee un sí o no. undefined = vacío; null = no se entiende. */
export function parseYesNo(raw: unknown): boolean | null | undefined {
  if (isEmpty(raw)) return undefined;
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "number") return raw === 1 ? true : raw === 0 ? false : null;
  if (typeof raw !== "string") return null;
  const t = compareKey(raw);
  if (YES.has(t)) return true;
  if (NO.has(t)) return false;
  return null;
}

const ALIAS_TO_FIELD = new Map<string, ImportField>(
  IMPORT_COLUMNS.flatMap((c) => c.aliases.map((a) => [a, c.field] as [string, ImportField]))
);

/** Pasa una fila del archivo a campos conocidos; lo que no se reconoce queda en `unknown`. */
function readFields(values: Record<string, unknown>): { fields: Partial<Record<ImportField, unknown>>; unknown: string[] } {
  const fields: Partial<Record<ImportField, unknown>> = {};
  const unknown: string[] = [];
  for (const [header, value] of Object.entries(values)) {
    // SheetJS llama "__EMPTY" a las columnas sin título: no son de nadie.
    if (header.startsWith("__EMPTY")) continue;
    const field = ALIAS_TO_FIELD.get(columnKey(header));
    if (!field) { unknown.push(header.trim()); continue; }
    // Si dos columnas dan el mismo campo (precio y precio_venta), vale la primera que trae algo.
    if (isEmpty(fields[field])) fields[field] = value;
  }
  return { fields, unknown };
}

function readExtras(
  fields: Partial<Record<ImportField, unknown>>,
  messages: string[]
): { name: string; price: number }[] {
  const fromExtras = !isEmpty(fields.extras);
  const raw = fromExtras ? fields.extras : fields.toppings;
  const parts: unknown[] = typeof raw === "string" ? raw.split("|") : Array.isArray(raw) ? raw : [];
  const out: { name: string; price: number }[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    let name = "";
    let price: number | null | undefined = 0;
    let shown = "";
    if (part && typeof part === "object") {
      const o = part as { name?: unknown; price?: unknown };
      name = asText(o.name);
      price = parseAmount(o.price);
      shown = name || "(sin nombre)";
    } else {
      const text = asText(part);
      if (!text) continue;
      shown = text;
      // La columna vieja de toppings trae solo nombres: cada uno entra como extra de ₡0.
      const sep = fromExtras ? text.lastIndexOf(":") : -1;
      if (sep === 0) { messages.push(`al extra "${text}" le falta el nombre (va como Nombre:precio)`); continue; }
      name = (sep > 0 ? text.slice(0, sep) : text).trim();
      price = sep > 0 ? parseAmount(text.slice(sep + 1)) : 0;
    }
    if (!name) { messages.push(`al extra "${shown}" le falta el nombre (va como Nombre:precio)`); continue; }
    if (name.length > MAX_EXTRA_NAME) {
      messages.push(`el nombre del extra "${name.slice(0, 30)}…" es muy largo (máximo ${MAX_EXTRA_NAME} letras)`);
      continue;
    }
    if (price === undefined || price === null) {
      messages.push(`el extra "${shown}" no trae un precio válido (va como Nombre:precio, por ejemplo "Leche de almendra:300")`);
      continue;
    }
    if (price < 0) { messages.push(`el precio del extra "${name}" no puede ser negativo`); continue; }
    const key = compareKey(name);
    if (seen.has(key)) { messages.push(`el extra "${name}" está repetido`); continue; }
    seen.add(key);
    out.push({ name, price });
  }
  return out;
}

/** Texto de un valor que no se entendió, para mostrarlo en el mensaje sin que estorbe. */
function quote(raw: unknown): string {
  const t = typeof raw === "object" && raw !== null ? JSON.stringify(raw) : String(raw).trim();
  return `"${t.length > 40 ? `${t.slice(0, 40)}…` : t}"`;
}

/**
 * Revisa todas las filas del archivo. Devuelve el informe y, aparte, los productos listos para
 * guardar (solo los de filas sin errores). Con `review.ok` en false no hay que guardar ninguno.
 */
export function reviewProductImport(
  rows: ImportSourceRow[],
  context: ImportContext
): { review: ImportReview; products: ImportProduct[] } {
  const fileErrors: string[] = [];
  const errors: ImportRowReport[] = [];
  const warnings: ImportRowReport[] = [];
  const products: ImportProduct[] = [];

  const read = rows.map((r) => ({ row: r.row, ...readFields(r.values) }));
  // Filas con algún dato: una fila en blanco en medio del Excel no es un producto.
  const parsed = read.filter((r) => Object.values(r.fields).some((v) => !isEmpty(v)));
  const ignoredColumns = [...new Set(read.flatMap((r) => r.unknown))].filter(Boolean);

  // Una columna obligatoria que no está en el archivo se dice una sola vez, no en cada fila.
  const present = new Set<ImportField>();
  for (const r of read) for (const f of Object.keys(r.fields) as ImportField[]) present.add(f);
  const missingColumns = new Set<ImportField>();
  if (parsed.length > 0) {
    for (const c of IMPORT_COLUMNS) {
      if (c.required && !present.has(c.field)) {
        missingColumns.add(c.field);
        fileErrors.push(`Al archivo le falta la columna "${c.header}". Tiene que estar en la primera fila, como en la plantilla.`);
      }
    }
  }

  if (parsed.length === 0) {
    fileErrors.push("El archivo no trae ningún producto. Los títulos van en la primera fila y los productos desde la segunda.");
  }
  if (parsed.length > MAX_IMPORT_ROWS) {
    fileErrors.push(`El archivo trae ${parsed.length} productos y se pueden cargar hasta ${MAX_IMPORT_ROWS} por archivo. Partilo en varios.`);
  }

  // Categorías que ya existen: la del archivo toma la escritura que ya tiene el negocio ("cafe" → "Café").
  const categoryLabel = new Map<string, string>();
  for (const label of context.knownCategories) {
    const key = compareKey(label);
    if (key && !categoryLabel.has(key)) categoryLabel.set(key, label.trim());
  }
  const newCategoryCount = new Map<string, number>();

  const existingNames = new Set(context.existingProducts.map((p) => compareKey(p.name)).filter(Boolean));
  const existingCodes = new Map<string, string>();
  for (const p of context.existingProducts) {
    if (p.barcode) existingCodes.set(p.barcode.toUpperCase(), p.name);
  }
  /** Nombre (para comparar) → primera fila del archivo que lo trae. */
  const namesInFile = new Map<string, number>();
  /** Código → primera fila del archivo que lo trae. */
  const codesInFile = new Map<string, number>();

  for (const { row, fields } of parsed) {
    const problems: string[] = [];
    const notes: string[] = [];

    const name = asText(fields.name);
    if (!name) {
      if (!missingColumns.has("name")) problems.push("falta el nombre");
    } else if (name.length > MAX_IMPORT_NAME) {
      problems.push(`el nombre es muy largo (máximo ${MAX_IMPORT_NAME} letras)`);
    }

    const price = parseAmount(fields.price);
    if (price === undefined) {
      if (!missingColumns.has("price")) problems.push("falta el precio de venta");
    } else if (price === null) {
      problems.push(`el precio de venta ${quote(fields.price)} no es un número`);
    } else if (price <= 0) {
      problems.push("el precio de venta tiene que ser mayor que cero");
    }

    const cost = parseAmount(fields.cost);
    if (cost === null) problems.push(`el precio de costo ${quote(fields.cost)} no es un número`);
    else if (cost !== undefined && cost < 0) problems.push("el precio de costo no puede ser negativo");

    let category = asText(fields.category);
    if (!category) {
      if (!missingColumns.has("category")) problems.push("falta la categoría");
    } else {
      const key = compareKey(category);
      const known = categoryLabel.get(key);
      if (known) {
        category = known;
      } else {
        // Categoría nueva: la primera escritura del archivo es la que queda para todas las filas.
        categoryLabel.set(key, category);
      }
      if (newCategoryCount.has(category) || !known) {
        newCategoryCount.set(category, (newCategoryCount.get(category) ?? 0) + 1);
      }
    }

    const stock = parseAmount(fields.stock);
    if (stock === null) problems.push(`el stock ${quote(fields.stock)} no es un número`);
    else if (stock !== undefined && stock < 0) problems.push("el stock no puede ser negativo");

    const available = parseYesNo(fields.available);
    if (available === null) problems.push(`en "Disponible" va sí o no, y dice ${quote(fields.available)}`);
    const featured = parseYesNo(fields.featured);
    if (featured === null) problems.push(`en "Destacado" va sí o no, y dice ${quote(fields.featured)}`);
    const delivery = parseYesNo(fields.delivery);
    if (delivery === null) problems.push(`en "delivery" va sí o no, y dice ${quote(fields.delivery)}`);

    const sectionKey = compareKey(asText(fields.menuSection));
    let menuSection: "panaderia" | "bebidas" | "" = "panaderia";
    if (sectionKey === "panaderia" || sectionKey === "bebidas") menuSection = sectionKey;
    else if (sectionKey !== "") {
      problems.push(`la sección del menú ${quote(fields.menuSection)} no existe: va panaderia o bebidas, o vacía`);
    }

    const stationKey = compareKey(asText(fields.station));
    let station: ProductStation = menuSection === "bebidas" ? "bebidas" : "cocina";
    if (isStation(stationKey)) station = stationKey;
    else if (stationKey !== "") {
      problems.push(`la estación ${quote(fields.station)} no existe: va cocina, bebidas o ninguna, o vacía`);
    }

    const extras = readExtras(fields, problems);

    const barcode = normalizeBarcode(fields.barcode);
    if (barcode === null) {
      problems.push(`el código ${quote(fields.barcode)} no sirve: solo letras sin tilde, números y los signos - . / + % $, sin espacios`);
    } else if (barcode) {
      const firstRow = codesInFile.get(barcode);
      if (firstRow !== undefined) {
        problems.push(`el código ${barcode} está repetido: también lo tiene la fila ${firstRow}`);
      } else {
        codesInFile.set(barcode, row);
        const owner = existingCodes.get(barcode);
        if (owner !== undefined) problems.push(`el código ${barcode} ya lo tiene tu producto "${owner}"`);
      }
    }

    if (name) {
      const key = compareKey(name);
      if (existingNames.has(key)) notes.push("ya tenés un producto con este nombre; si lo cargás va a quedar repetido");
      const firstRow = namesInFile.get(key);
      if (firstRow !== undefined) notes.push(`tiene el mismo nombre que la fila ${firstRow} de este archivo`);
      else namesInFile.set(key, row);
    }

    if (notes.length > 0) warnings.push({ row, name, messages: notes });
    if (problems.length > 0) {
      errors.push({ row, name, messages: problems });
      continue;
    }
    // Sin problemas en la fila, lo único que puede faltar es una columna entera (ya avisada arriba).
    if (missingColumns.size > 0 || typeof price !== "number") continue;
    products.push({
      row, name, description: asText(fields.description), price,
      cost: cost ?? 0,
      category, menuSection, station,
      image: asText(fields.image),
      extras,
      stock: stock ?? 0,
      available: available ?? true,
      featured: featured ?? false,
      delivery: delivery ?? false,
      deliveryNote: asText(fields.deliveryNote),
      barcode: barcode ?? "",
    });
  }

  const review: ImportReview = {
    total: parsed.length,
    // Si falta una columna obligatoria no hay ninguna fila lista, aunque no tenga otro problema.
    ready: products.length,
    withErrors: parsed.length - products.length,
    fileErrors,
    errors,
    warnings,
    newCategories: [...newCategoryCount].map(([label, count]) => ({ label, products: count })),
    ignoredColumns,
    ok: fileErrors.length === 0 && errors.length === 0 && products.length > 0,
  };
  return { review, products };
}

/** «Fila 14, "Capuchino": falta el precio de venta» — el encabezado de cada fila del informe. */
export function rowLabel(report: Pick<ImportRowReport, "row" | "name">): string {
  return report.name ? `Fila ${report.row}, "${report.name}"` : `Fila ${report.row} (sin nombre)`;
}

// ── Plantilla de ejemplo ─────────────────────────────────────────────────────

const TEMPLATE_COLUMNS = IMPORT_COLUMNS.filter((c) => c.header);

/** Productos de ejemplo de la plantilla: una cafetería chica, con y sin los datos opcionales. */
const TEMPLATE_EXAMPLES: Partial<Record<ImportField, string | number>>[] = [
  {
    name: "Capuchino", price: 1800, cost: 600, category: "Bebidas calientes",
    description: "Espresso con leche vaporizada", available: "sí", featured: "sí",
    extras: "Leche de almendra:300|Shot extra:500", station: "bebidas", menuSection: "bebidas",
  },
  {
    name: "Café negro", price: 1200, cost: 300, category: "Bebidas calientes",
    description: "Café chorreado, taza mediana", available: "sí", featured: "no",
    station: "bebidas", menuSection: "bebidas",
  },
  {
    name: "Rollo de canela", price: 1500, cost: 500, category: "Repostería",
    description: "Con glaseado de azúcar", available: "sí", featured: "sí", stock: 12,
    barcode: "1001", station: "cocina", menuSection: "panaderia",
  },
  {
    name: "Sándwich de jamón y queso", price: 2800, cost: 1100, category: "Comidas",
    description: "En pan artesanal, con ensalada", available: "sí", featured: "no",
    extras: "Queso extra:400", station: "cocina", menuSection: "panaderia",
  },
];

/**
 * Contenido de la plantilla de Excel: la hoja de productos (títulos + ejemplos) y la hoja de
 * instrucciones, como tablas de celdas. Quien arma el archivo .xlsx es el modal (usa `xlsx`).
 */
export function importTemplateSheets(): { productos: (string | number)[][]; instrucciones: string[][] } {
  const productos: (string | number)[][] = [
    TEMPLATE_COLUMNS.map((c) => c.header),
    ...TEMPLATE_EXAMPLES.map((ex) => TEMPLATE_COLUMNS.map((c) => ex[c.field] ?? "")),
  ];
  const instrucciones: string[][] = [
    ["Cómo llenar la hoja \"Productos\""],
    ["1. Escribí un producto por fila, desde la fila 2. No cambiés ni borrés los títulos de la fila 1."],
    ["2. Los productos de ejemplo son para guiarte: borralos antes de subir el archivo."],
    ["3. Las columnas obligatorias son Nombre, Precio de venta y Categoría. Las demás pueden ir vacías."],
    ["4. Guardá el archivo y subilo en Productos → Importar. Primero se revisa; si algo está mal, te decimos en cuál fila."],
    ["5. Las fotos se agregan después, desde cada producto."],
    [],
    ["Columna", "¿Obligatoria?", "Para qué sirve", "Qué se puede escribir"],
    ...TEMPLATE_COLUMNS.map((c) => [c.header, c.required ? "Sí" : "No", c.help, c.values]),
  ];
  return { productos, instrucciones };
}
