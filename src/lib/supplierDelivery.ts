/**
 * Cuentas de las entregas de los proveedores: cuánto vale cada entrega, cuánto se le pagó, cuánto
 * se le debe y cómo se reparte entre la venta y la materia prima. Sin imports en ejecución para
 * probarlo con Node solo; la carga de datos vive en src/server/services/supplierDeliveries.ts.
 *
 * Deuda con el proveedor = lo entregado − lo pagado, en compra directa y en consignación. En
 * consignación se informa además cuánto de eso ya se vendió o se usó (eso se paga ya).
 */

export const PAYMENT_METHODS = ["efectivo", "sinpe", "transferencia", "tarjeta", "otro"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  efectivo: "Efectivo",
  sinpe: "SINPE Móvil",
  transferencia: "Transferencia",
  tarjeta: "Tarjeta",
  otro: "Otro",
};

export function isPaymentMethod(v: unknown): v is PaymentMethod {
  return PAYMENT_METHODS.includes(v as PaymentMethod);
}

export interface DeliveryPayment {
  _id?: string;
  amount: number;
  date: Date | string;
  method: PaymentMethod | string;
  note?: string;
  /** Gasto que se anotó junto con el pago, si se pidió. */
  expenseId?: string;
  createdByName?: string;
}

export type PaymentStatus = "pendiente" | "parcial" | "pagada" | "sin_costo";

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pendiente: "Por pagar",
  parcial: "Pago parcial",
  pagada: "Pagada",
  sin_costo: "Sin costo",
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Valor de la entrega: cantidad × costo unitario, en colones enteros. */
export function deliveryTotal(d: { quantity: number; unitCost?: number }): number {
  return Math.round((d.quantity || 0) * (d.unitCost || 0));
}

export function paidOf(d: { payments?: { amount: number }[] }): number {
  return Math.round((d.payments ?? []).reduce((s, p) => s + (p.amount || 0), 0));
}

/** Lo que falta pagar de la entrega (nunca negativo). */
export function balanceOf(d: { quantity: number; unitCost?: number; payments?: { amount: number }[] }): number {
  return Math.max(0, deliveryTotal(d) - paidOf(d));
}

export function paymentStatus(d: { quantity: number; unitCost?: number; payments?: { amount: number }[] }): PaymentStatus {
  const total = deliveryTotal(d);
  if (total <= 0) return "sin_costo";
  const paid = paidOf(d);
  if (paid <= 0) return "pendiente";
  return paid >= total ? "pagada" : "parcial";
}

/**
 * Valida el monto de un pago nuevo: más que cero y sin pasarse de lo que falta. Devuelve el monto
 * redondeado o un mensaje de error.
 */
export function checkPaymentAmount(raw: unknown, balance: number): { amount: number } | { error: string } {
  const amount = Math.round(Number(raw));
  if (!Number.isFinite(amount) || amount <= 0) return { error: "El monto del pago tiene que ser mayor que cero." };
  if (balance <= 0) return { error: "Esta entrega ya está pagada." };
  if (amount > balance) return { error: `El pago pasa de lo que falta (₡${balance.toLocaleString("es-CR")}).` };
  return { amount };
}

/** Parte de la entrega que fue a la venta (las entregas viejas no la guardaban: todo). */
export function saleQuantityOf(d: { quantity: number; saleQuantity?: number | null; materialQuantity?: number | null }): number {
  if (typeof d.saleQuantity === "number") return d.saleQuantity;
  return round3(Math.max(0, d.quantity - (d.materialQuantity ?? 0)));
}

/**
 * Reparte una entrega entre la venta y la materia prima. `material` es lo que va a materia prima,
 * en unidades del producto; el resto va a la venta. En productos por unidad las dos partes son
 * enteras.
 */
export function splitDelivery(
  quantity: number,
  materialRaw: unknown,
  byWeight: boolean,
): { sale: number; material: number } | { error: string } {
  const material = materialRaw === undefined || materialRaw === null || materialRaw === "" ? 0 : Number(materialRaw);
  if (!Number.isFinite(material) || material < 0) return { error: "Lo que va para materia prima no es válido." };
  if (material > quantity + 1e-9) return { error: "Lo que va para materia prima no puede pasar de lo que entró." };
  if (!byWeight && !Number.isInteger(material)) return { error: "Este producto va por unidad: lo de materia prima tiene que ser entero." };
  return { sale: round3(quantity - material), material: round3(material) };
}

/** Cuánto material es `qty` del producto (1 kg de café = `factor` del material: 1 kg, 1000 g…). */
export function toMaterialUnits(qty: number, factor: number | undefined): number {
  const f = typeof factor === "number" && factor > 0 ? factor : 1;
  return round3(qty * f);
}

/** Costo por unidad del material a partir del costo del producto. */
export function materialUnitCost(productCost: number, factor: number | undefined): number {
  const f = typeof factor === "number" && factor > 0 ? factor : 1;
  return round2((productCost || 0) / f);
}

/**
 * Valores de una fila del inventario: venta potencial (existencias × precio), costo de lo que hay
 * (existencias × costo) y la ganancia potencial. Con el ejemplo del cliente: 11,5 kg a ₡6.000 de
 * costo y ₡9.000 de precio → costo ₡69.000, venta ₡103.500, ganancia ₡34.500.
 */
export function inventoryValues(stock: number, cost: number, price: number): { stockCost: number; potentialSale: number; potentialProfit: number } {
  const s = Math.max(0, stock || 0);
  const stockCost = Math.round(s * (cost || 0));
  const potentialSale = Math.round(s * (price || 0));
  return { stockCost, potentialSale, potentialProfit: potentialSale - stockCost };
}

/**
 * Fecha y hora de una entrega desde el día (YYYY-MM-DD) y la hora (HH:MM) de Costa Rica (UTC−6,
 * sin horario de verano). Sin hora se usa el mediodía, como las entregas viejas.
 */
export function deliveryInstant(day: string, time: string | undefined): { date: Date; timeSet: boolean } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const t = time ? /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time) : null;
  if (time && !t) return null;
  const [h, min] = t ? [Number(t[1]), Number(t[2])] : [12, 0];
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), h + 6, min));
  return { date, timeSet: !!t };
}
