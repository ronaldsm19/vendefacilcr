import mongoose, { Schema, Document, Model } from "mongoose";
import { PURCHASE_MODES, type PurchaseMode } from "@/lib/purchaseMode";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/supplierDelivery";

export interface ISupplierDeliveryPayment {
  _id: mongoose.Types.ObjectId;
  amount: number;
  date: Date;
  method: PaymentMethod;
  note: string;
  /** Gasto anotado junto con el pago ("" si no se pidió). */
  expenseId: string;
  createdByName: string;
}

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
  /** Día y hora de la entrega. Sin `timeSet` (entregas viejas) es el mediodía del día. */
  date: Date;
  timeSet: boolean;
  /** Forma de compra del producto el día de la entrega ("" si no estaba definida). */
  purchaseMode: PurchaseMode | "";
  /** Parte que fue a la venta (existencias del producto). Las entregas viejas no la tienen: todo. */
  saleQuantity?: number;
  /** Parte que fue a materia prima, en unidades del producto. */
  materialQuantity: number;
  rawMaterialId: string;
  materialName: string;
  /** Lo que se le sumó al material, en sus unidades (materialQuantity × factor). */
  materialAdded: number;
  payments: ISupplierDeliveryPayment[];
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
    timeSet:     { type: Boolean, default: false },
    purchaseMode: { type: String, enum: ["", ...PURCHASE_MODES], default: "" },
    saleQuantity:     { type: Number, min: 0 },
    materialQuantity: { type: Number, default: 0, min: 0 },
    rawMaterialId:    { type: String, default: "" },
    materialName:     { type: String, default: "" },
    materialAdded:    { type: Number, default: 0, min: 0 },
    payments: {
      type: [{
        amount: { type: Number, required: true, min: [1, "El pago tiene que ser mayor que cero"] },
        date:   { type: Date, default: Date.now },
        method: { type: String, enum: PAYMENT_METHODS, default: "efectivo" },
        note:   { type: String, default: "", trim: true, maxlength: 200 },
        expenseId: { type: String, default: "" },
        createdByName: { type: String, default: "" },
      }],
      default: [],
    },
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
