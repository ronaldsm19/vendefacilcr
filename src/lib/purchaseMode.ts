/**
 * Cómo le compra el negocio un producto a su proveedor. Vacío = sin definir: el producto sale en
 * los reportes, pero no entra en ningún filtro por forma de compra.
 *  - directa: se paga al recibirlo, se venda o no.
 *  - consignacion: el proveedor lo deja y solo se le paga lo que se vendió.
 *  - propia: lo hace el negocio; no hay proveedor a quien pagarle.
 */
export const PURCHASE_MODES = ["directa", "consignacion", "propia"] as const;
export type PurchaseMode = (typeof PURCHASE_MODES)[number];

export const PURCHASE_MODE_LABELS: Record<PurchaseMode, string> = {
  directa: "Compra directa",
  consignacion: "Consignación",
  propia: "Producción propia",
};

export function isPurchaseMode(v: unknown): v is PurchaseMode {
  return PURCHASE_MODES.includes(v as PurchaseMode);
}

/** Texto corto de la forma de compra; cadena vacía si no está definida. */
export function purchaseModeLabel(v: unknown): string {
  return isPurchaseMode(v) ? PURCHASE_MODE_LABELS[v] : "";
}
