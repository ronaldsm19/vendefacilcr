import mongoose, { Schema } from "mongoose";
import { LineExtraSchema } from "@/models/LineExtra";
import type { LineExtra } from "@/lib/pricing";

export interface ISaleItem {
  productId: string;
  productName: string;
  unitPrice: number;      // precio BASE, sin extras
  quantity: number;
  lineTotal: number;      // (unitPrice + extras) × quantity
  extras?: LineExtra[];   // copia congelada; ventas viejas no lo tienen
  weightKg?: number;      // producto por kilo: peso de la pieza (unitPrice = precio del kilo)
  /** Lo que le costaba al negocio UNA unidad de la línea el día de la venta. Ventas viejas no lo tienen. */
  unitCost?: number;
}

export interface ISaleComandaClaim {
  comandaId: string;
  items: { index: number; qty: number }[]; // qty que ESTA venta cobró de cada índice
}

/**
 * Factura de la venta. En la fase 1 es un "comprobante de venta" en PDF que se le manda por correo
 * al cliente registrado (kind "comprobante"); "electronica" y los campos de Hacienda quedan
 * reservados para cuando se emita por API. El cliente va congelado: editarlo o borrarlo del
 * registro no cambia lo que ya se le mandó.
 */
export type SaleInvoiceKind = "" | "comprobante" | "electronica";
export type SaleInvoiceEmailStatus = "" | "pendiente" | "enviado" | "fallido";

export interface ISaleInvoiceCustomer {
  idType: string;
  idNumber: string;
  name: string;
  email: string;
  ccEmails: string[];
  activityCode: string;
}

export interface ISaleInvoice {
  kind: SaleInvoiceKind;
  customer: ISaleInvoiceCustomer;
  issuedAt: Date | null;
  emailStatus: SaleInvoiceEmailStatus;
  emailSentAt: Date | null;
  emailError: string;
  sendCount: number;
  /** La venta se editó después de mandar el comprobante: el que tiene el cliente ya no coincide. */
  outdated: boolean;
  haciendaKey: string;
  haciendaStatus: string;
  providerId: string;
}

export interface ISale {
  _id: string;
  tenantId: string;
  ticketNumber: number;
  cashUserId: string;
  cashUserName: string;
  customerName: string;
  tableNumber: string;
  orderType: "LOCAL" | "PICKUP" | "EXPRESS";
  pickupTime?: string;
  deliveryAddress?: string;
  deliveryPhone?: string;
  deliveryFee?: number;
  tableId: string;        // _id de SalonTable, "" si la venta no viene de una mesa del Salón
  comandaIds: string[];   // comandas cobradas (total o parcialmente) en esta venta
  // Detalle exacto de qué índice/cantidad de cada comanda cobró ESTA venta (Fase 7), para poder
  // revertir el paidQty con precisión al eliminarla — Comanda.items[].paidQty es un acumulado
  // entre ventas y por sí solo no alcanza para saber cuánto le corresponde a una venta puntual.
  // Ventas anteriores a esta fase no lo tienen (fallback best-effort al eliminarlas).
  comandaClaims: ISaleComandaClaim[];
  items: ISaleItem[];
  subtotal: number;
  ivaEnabled: boolean;
  ivaRate: number;
  ivaAmount: number;
  serviceEnabled: boolean;
  serviceRate: number;
  serviceAmount: number;
  tipEnabled: boolean;
  tipAmount: number;
  total: number;
  paymentMethod: "efectivo" | "sinpe" | "tarjeta" | "mixto";
  mixedPayment: { efectivo: number; sinpe: number; tarjeta: number };
  notes?: string;
  /** Cliente del registro (Customer._id) si la venta lleva factura; "" si no. */
  customerId: string;
  /** Ventas anteriores a la factura no lo tienen. */
  invoice?: ISaleInvoice;
  saleDate: Date;
  createdAt: Date;
  updatedAt: Date;
}

const SaleItemSchema = new Schema(
  {
    productId:   { type: String, required: true },
    productName: { type: String, required: true },
    unitPrice:   { type: Number, required: true },
    quantity:    { type: Number, required: true, min: 1 },
    lineTotal:   { type: Number, required: true },
    extras:      { type: [LineExtraSchema], default: [] },
    weightKg:    { type: Number, min: 0 },
    unitCost:    { type: Number, min: 0 },
  },
  { _id: false }
);

const SaleComandaClaimSchema = new Schema(
  {
    comandaId: { type: String, required: true },
    items: {
      type: [{ index: { type: Number, required: true }, qty: { type: Number, required: true }, _id: false }],
      default: [],
    },
  },
  { _id: false }
);

const SaleInvoiceSchema = new Schema(
  {
    kind:        { type: String, enum: ["", "comprobante", "electronica"], default: "" },
    customer: {
      idType:       { type: String, default: "" },
      idNumber:     { type: String, default: "" },
      name:         { type: String, default: "" },
      email:        { type: String, default: "" },
      ccEmails:     { type: [String], default: [] },
      activityCode: { type: String, default: "" },
    },
    issuedAt:       { type: Date, default: null },
    emailStatus:    { type: String, enum: ["", "pendiente", "enviado", "fallido"], default: "" },
    emailSentAt:    { type: Date, default: null },
    emailError:     { type: String, default: "" },
    sendCount:      { type: Number, default: 0 },
    outdated:       { type: Boolean, default: false },
    haciendaKey:    { type: String, default: "" },
    haciendaStatus: { type: String, default: "" },
    providerId:     { type: String, default: "" },
  },
  { _id: false }
);

const SaleSchema = new Schema(
  {
    tenantId:      { type: Schema.Types.ObjectId, ref: "Tenant", immutable: true, required: true, index: true },
    ticketNumber:  { type: Number, default: 0 },
    cashUserId:    { type: String, default: "" },
    cashUserName:  { type: String, default: "" },
    customerName:  { type: String, default: "" },
    tableNumber:   { type: String, default: "" },
    orderType:     { type: String, enum: ["LOCAL", "PICKUP", "EXPRESS"], default: "LOCAL" },
    pickupTime:    { type: String, default: "" },
    deliveryAddress: { type: String, default: "" },
    deliveryPhone: { type: String, default: "" },
    deliveryFee:   { type: Number, default: 0 },
    tableId:       { type: String, default: "" },
    comandaIds:    { type: [String], default: [] },
    comandaClaims: { type: [SaleComandaClaimSchema], default: [] },
    items:         { type: [SaleItemSchema], required: true },
    subtotal:      { type: Number, required: true },
    ivaEnabled:    { type: Boolean, default: false },
    ivaRate:       { type: Number, default: 13 },
    ivaAmount:     { type: Number, default: 0 },
    serviceEnabled: { type: Boolean, default: false },
    serviceRate:   { type: Number, default: 10 },
    serviceAmount: { type: Number, default: 0 },
    tipEnabled:    { type: Boolean, default: false },
    tipAmount:     { type: Number, default: 0 },
    total:         { type: Number, required: true },
    paymentMethod: { type: String, enum: ["efectivo", "sinpe", "tarjeta", "mixto"], required: true },
    mixedPayment: {
      efectivo: { type: Number, default: 0 },
      sinpe:    { type: Number, default: 0 },
      tarjeta:  { type: Number, default: 0 },
    },
    notes:    { type: String, default: "" },
    customerId: { type: String, default: "" },
    // Sin default: solo lo llevan las ventas con factura, así las demás no cargan un objeto vacío.
    invoice:  { type: SaleInvoiceSchema, default: undefined },
    saleDate: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

SaleSchema.index({ tenantId: 1, saleDate: -1 });
SaleSchema.index({ tenantId: 1, comandaIds: 1 });
// Comprobantes de un cliente (detalle en Clientes). Parcial: la gran mayoría de ventas no lleva factura.
SaleSchema.index(
  { tenantId: 1, customerId: 1, saleDate: -1 },
  { partialFilterExpression: { customerId: { $gt: "" } } }
);

export const Sale =
  mongoose.models.Sale || mongoose.model<ISale>("Sale", SaleSchema);
