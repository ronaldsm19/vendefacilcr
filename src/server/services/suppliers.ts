import mongoose from "mongoose";
import { Supplier, MAX_SUPPLIER_NAME, MAX_SUPPLIER_NOTES } from "@/models/Supplier";
import { RawMaterial } from "@/models/RawMaterial";
import { isPurchaseMode, type PurchaseMode } from "@/lib/purchaseMode";
import { ServiceError } from "@/server/errors";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmail(v: string): boolean {
  return v.length <= 120 && EMAIL_RE.test(v);
}

export interface SupplierInput {
  name: string;
  phone: string;
  email: string;
  notes: string;
}

/** Valida los datos de un proveedor que llegan del panel. Lanza 400 con el motivo. */
export function parseSupplierInput(raw: unknown): SupplierInput {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const name = text(b.name);
  if (!name) throw new ServiceError(400, "Escribí el nombre del proveedor.");
  if (name.length > MAX_SUPPLIER_NAME) throw new ServiceError(400, `El nombre puede tener hasta ${MAX_SUPPLIER_NAME} caracteres.`);
  const email = text(b.email).toLowerCase();
  if (email && !isEmail(email)) throw new ServiceError(400, "El correo del proveedor no parece válido.");
  const phone = text(b.phone);
  if (phone.length > 30) throw new ServiceError(400, "El teléfono es demasiado largo.");
  const notes = text(b.notes);
  if (notes.length > MAX_SUPPLIER_NOTES) throw new ServiceError(400, `Las notas pueden tener hasta ${MAX_SUPPLIER_NOTES} caracteres.`);
  return { name, phone, email, notes };
}

export interface ProductSupply {
  supplierId?: string;
  purchaseMode?: PurchaseMode | "";
  rawMaterialId?: string;
  materialFactor?: number;
}

/**
 * Proveedor y forma de compra que se guardan en un producto. Solo toca los campos que vienen en el
 * cuerpo. El proveedor y el material tienen que ser del mismo negocio; "" los quita. El
 * material es en el que se convierte el producto cuando se usa como materia prima.
 */
export async function resolveProductSupply(
  tenantId: string,
  body: Record<string, unknown>,
): Promise<ProductSupply> {
  const out: ProductSupply = {};
  if (body.supplierId !== undefined) {
    const id = typeof body.supplierId === "string" ? body.supplierId.trim() : "";
    if (id) {
      const own = mongoose.isValidObjectId(id) && await Supplier.exists({ _id: id, tenantId });
      if (!own) throw new ServiceError(400, "Ese proveedor ya no existe. Elegí otro o dejalo sin proveedor.");
    }
    out.supplierId = id;
  }
  if (body.purchaseMode !== undefined) {
    if (body.purchaseMode !== "" && !isPurchaseMode(body.purchaseMode)) {
      throw new ServiceError(400, "La forma de compra no es válida.");
    }
    out.purchaseMode = body.purchaseMode as PurchaseMode | "";
  }
  if (body.rawMaterialId !== undefined) {
    const id = typeof body.rawMaterialId === "string" ? body.rawMaterialId.trim() : "";
    if (id) {
      const own = mongoose.isValidObjectId(id) && await RawMaterial.exists({ _id: id, tenantId });
      if (!own) throw new ServiceError(400, "Ese material ya no existe. Elegí otro o dejalo sin material.");
    }
    out.rawMaterialId = id;
  }
  if (body.materialFactor !== undefined) {
    const f = Number(body.materialFactor);
    if (!Number.isFinite(f) || f <= 0 || f > 1_000_000) {
      throw new ServiceError(400, "La equivalencia con el material tiene que ser un número mayor que cero.");
    }
    out.materialFactor = f;
  }
  return out;
}
