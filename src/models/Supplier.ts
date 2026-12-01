import mongoose, { Schema, Document, Model } from "mongoose";

export const MAX_SUPPLIER_NAME = 80;
export const MAX_SUPPLIER_NOTES = 500;

/** A quién le compra el negocio. Sirve para los reportes por proveedor y para mandarle su liquidación. */
export interface ISupplier extends Document {
  tenantId: string;
  name: string;
  phone: string;
  email: string;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const SupplierSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: "Tenant", immutable: true, required: true, index: true },
    name:  { type: String, required: [true, "El nombre es requerido"], trim: true, maxlength: MAX_SUPPLIER_NAME },
    phone: { type: String, default: "", trim: true, maxlength: 30 },
    email: { type: String, default: "", trim: true, lowercase: true, maxlength: 120 },
    notes: { type: String, default: "", trim: true, maxlength: MAX_SUPPLIER_NOTES },
  },
  { timestamps: true }
);

export const Supplier: Model<ISupplier> =
  (mongoose.models.Supplier as Model<ISupplier>) ?? mongoose.model<ISupplier>("Supplier", SupplierSchema);
