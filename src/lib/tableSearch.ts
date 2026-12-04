/**
 * Búsqueda de las tablas del panel (inventario, productos, materiales, entregas…). Puro, sin React:
 * lo usan las pantallas y las pruebas.
 *
 * Se busca sin tildes ni mayúsculas ("cafe" encuentra "Café") y por palabras sueltas en cualquier
 * orden ("grano cafe" encuentra "Café en grano"): así se escribe rápido en el teléfono.
 */

/** Minúsculas y sin tildes; la ñ se conserva para no confundir "año" con "ano". */
export function normalizeText(v: unknown): string {
  return String(v ?? "")
    .toLowerCase()
    .replace(/ñ/g, "\u0001")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\u0001/g, "ñ")
    .trim();
}

/** true si cada palabra de la búsqueda aparece en alguno de los campos. Búsqueda vacía = todo. */
export function matchesSearch(query: string, ...fields: unknown[]): boolean {
  const words = normalizeText(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = fields.map(normalizeText).join(" ");
  return words.every((w) => haystack.includes(w));
}

/** Valores distintos y ordenados de una columna, para llenar un filtro. Ignora los vacíos. */
export function distinctValues(values: unknown[]): string[] {
  const set = new Set<string>();
  for (const v of values) {
    const s = String(v ?? "").trim();
    if (s) set.add(s);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, "es"));
}
