import type { PaymentStatus } from "@/lib/supplierDelivery";

export function crDateShort(iso: string): string {
  return new Date(iso).toLocaleDateString("es-CR", { timeZone: "America/Costa_Rica", day: "2-digit", month: "2-digit", year: "numeric" });
}

export function crTimeShort(iso: string): string {
  return new Date(iso).toLocaleTimeString("es-CR", { timeZone: "America/Costa_Rica", hour: "2-digit", minute: "2-digit", hour12: false });
}

export function colones(n: number): string {
  return `₡${Math.round(n).toLocaleString("es-CR")}`;
}

/** "11,5 kg" o "3 u". */
export function qtyText(n: number, byWeight: boolean): string {
  return `${n.toLocaleString("es-CR", { maximumFractionDigits: 3 })} ${byWeight ? "kg" : "u"}`;
}

export const STATUS_CLASS: Record<PaymentStatus, string> = {
  pendiente: "bg-red-50 text-red-700",
  parcial: "bg-amber-50 text-amber-700",
  pagada: "bg-emerald-50 text-emerald-700",
  sin_costo: "bg-brand-muted text-brand-dark/60",
};
