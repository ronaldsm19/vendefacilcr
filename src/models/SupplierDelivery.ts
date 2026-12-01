import mongoose, { Schema, Document, Model } from "mongoose";

/**
 * Mercadería que un proveedor le deja al negocio. Con esto la liquidación de consignación puede
 * decir cuánto se entregó y cuánto queda, además de cuánto se vendió.
 */
export interface ISupplierDelivery extends Document {
  tenantId: string;
  supplierId: string;
  productId: string;
  /** Copia del nombre, por si el producto se borra después. */
  productName: string;
  /** Unidades, o kilos si el producto se vende por kilo. */
  quantity: number;
  /** Lo que costaba cada unidad (o kilo) el día de la entrega. */
  unitCost: number;
  date: Date;
  note: string;
  addedToStock: boolean;
  createdByName: string;
  createdAt: Date;
  updatedAt: Date;
}

const SupplierDeliverySchema = new Schema(
  {
    tenantId:    { type: Schema.Types.ObjectId, ref: "Tenant", immutable: true, required: true, index: true },
    supplierId:  { type: String, required: true, index: true },
    productId:   { type: String, required: true, index: true },
    productName: { type: String, required: true, trim: true },
    quantity:    { type: Number, required: true, min: [0.001, "La cantidad tiene que ser mayor que cero"] },
    unitCost:    { type: Number, default: 0, min: 0 },
    date:        { type: Date, default: Date.now },
    note:        { type: String, default: "", trim: true, maxlength: 200 },
    // Si la entrega sumó al inventario del producto; al borrarla se le resta lo mismo.
    addedToStock: { type: Boolean, default: false },
    createdByName: { type: String, default: "" },
  },
  { timestamps: true }
);

SupplierDeliverySchema.index({ tenantId: 1, date: -1 });

export const SupplierDelivery: Model<ISupplierDelivery> =
  (mongoose.models.SupplierDelivery as Model<ISupplierDelivery>) ?? mongoose.model<ISupplierDelivery>("SupplierDelivery", SupplierDeliverySchema);
