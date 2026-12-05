import mongoose, { Schema, Document, Model } from "mongoose";

/**
 * Traspaso de existencias de un producto a su materia prima (por ejemplo 3 kg de queso que estaban
 * para la venta pasan a la cocina). Baja el producto, sube el material y queda el registro. En
 * consignación cuenta como "usado", igual que lo vendido.
 */
export interface IStockTransfer extends Document {
  tenantId: string;
  productId: string;
  productName: string;
  rawMaterialId: string;
  materialName: string;
  materialUnit: string;
  /** En unidades (o kilos) del producto. */
  quantity: number;
  /** Lo que se le sumó al material, en sus unidades. */
  materialQuantity: number;
  /** Costo del producto el día del traspaso (por unidad o kilo). */
  unitCost: number;
  supplierId: string;
  purchaseMode: string;
  note: string;
  createdByName: string;
  date: Date;
  createdAt: Date;
  updatedAt: Date;
}

const StockTransferSchema = new Schema(
  {
    tenantId:      { type: Schema.Types.ObjectId, ref: "Tenant", immutable: true, required: true, index: true },
    productId:     { type: String, required: true, index: true },
    productName:   { type: String, required: true, trim: true },
    rawMaterialId: { type: String, required: true },
    materialName:  { type: String, default: "" },
    materialUnit:  { type: String, default: "" },
    quantity:      { type: Number, required: true, min: [0.001, "La cantidad tiene que ser mayor que cero"] },
    materialQuantity: { type: Number, required: true, min: 0 },
    unitCost:      { type: Number, default: 0, min: 0 },
    supplierId:    { type: String, default: "" },
    purchaseMode:  { type: String, default: "" },
    note:          { type: String, default: "", trim: true, maxlength: 200 },
    createdByName: { type: String, default: "" },
    date:          { type: Date, default: Date.now },
  },
  { timestamps: true }
);

StockTransferSchema.index({ tenantId: 1, date: -1 });

export const StockTransfer: Model<IStockTransfer> =
  (mongoose.models.StockTransfer as Model<IStockTransfer>) ?? mongoose.model<IStockTransfer>("StockTransfer", StockTransferSchema);
