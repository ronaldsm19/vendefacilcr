import mongoose, { Schema } from "mongoose";
import { CashOpeningCorrectionSchema, type ICashOpeningCorrection } from "@/models/CashOpeningCorrection";
import type { CardReconciliation, SinpeReconciliation } from "@/lib/cardReconciliation";

export interface IProductSummary {
  productId: string;
  productName: string;
  unitsSold: number;
}

export interface IArqueoDenom {
  valor: number;
  cantidad: number;
  subtotal: number;
}

export interface IArqueo {
  denominaciones: IArqueoDenom[];
  totalContado: number;
  totalEsperado: number;
  diferencia: number;
}

export interface ICashWithdrawal {
  amount: number;
  leftAmount: number;
  note?: string;
  date: Date;
}

export interface ICashDeposit {
  amount: number;
  note?: string;
  date: Date;
  /** "apertura": sobrante del conteo al abrir que se sumó al efectivo del día. */
  source?: "manual" | "apertura";
}

export interface ISaleListItem {
  ticketNumber: number;
  total: number;
}

export interface ICashClose {
  _id: string;
  tenantId: string;
  closeDate: Date;
  closedBy: string;
  closeNumber?: number;
  salesTotal: number;
  paymentBreakdown: { efectivo: number; sinpe: number; tarjeta: number };
  expensesTotal: number;
  profit: number;
  productsSummary: IProductSummary[];
  /** Ventas por sección del negocio (líneas sin cargos). Vacío si el negocio no tenía secciones. */
  sectionsSummary: { sectionId: string; name: string; revenue: number; units: number }[];
  arqueo?: IArqueo;
  /** Cuadre del datáfono. Solo existe en cierres de días que tuvieron ventas con tarjeta. */
  cardReconciliation?: CardReconciliation;
  /** Cuadre de SINPE contra el banco. Opcional: solo existe si quien cerró lo revisó. */
  sinpeReconciliation?: SinpeReconciliation;
  openingAmount: number;
  /** Copia de las correcciones de la apertura hechas mientras la caja estuvo abierta. */
  openingCorrections: ICashOpeningCorrection[];
  withdrawals: ICashWithdrawal[];
  withdrawalsTotal: number;
  deposits: ICashDeposit[];
  depositsTotal: number;
  cashLeft: number;
  salesList: ISaleListItem[];
  notes?: string;
  createdAt: Date;
}

const ProductSummarySchema = new Schema(
  {
    productId:   { type: String, required: true },
    productName: { type: String, required: true },
    unitsSold:   { type: Number, required: true },
  },
  { _id: false }
);

const CashCloseSchema = new Schema(
  {
    tenantId:  { type: Schema.Types.ObjectId, ref: "Tenant", immutable: true, required: true, index: true },
    closeDate: { type: Date, required: true },
    closedBy:  { type: String, default: "" },
    closeNumber: { type: Number },
    salesTotal: { type: Number, required: true },
    paymentBreakdown: {
      efectivo: { type: Number, default: 0 },
      sinpe:    { type: Number, default: 0 },
      tarjeta:  { type: Number, default: 0 },
    },
    expensesTotal:   { type: Number, default: 0 },
    profit:          { type: Number, default: 0 },
    productsSummary: { type: [ProductSummarySchema], default: [] },
    sectionsSummary: {
      type: [{
        sectionId: { type: String, required: true },
        name:      { type: String, required: true },
        revenue:   { type: Number, required: true },
        units:     { type: Number, required: true },
        _id: false,
      }],
      default: [],
    },
    arqueo: {
      type: {
        denominaciones: [{
          valor:    { type: Number, required: true },
          cantidad: { type: Number, required: true },
          subtotal: { type: Number, required: true },
        }],
        totalContado:  { type: Number, required: true },
        totalEsperado: { type: Number, required: true },
        diferencia:    { type: Number, required: true },
      },
      required: false,
      default: undefined,
    },
    // Sin `default: undefined` Mongoose guardaría un subdocumento vacío en todos los cierres y
    // la pantalla no podría distinguir "no hubo tarjeta" de "se cuadró en cero".
    cardReconciliation: {
      type: {
        expected:   { type: Number, required: true },
        reported:   { type: Number, required: true },
        difference: { type: Number, required: true },
        note:       { type: String, default: "" },
        checkedBy:  { type: String, default: "" },
        checkedAt:  { type: Date,   required: true },
      },
      required: false,
      default: undefined,
    },
    sinpeReconciliation: {
      type: {
        expected:   { type: Number, required: true },
        reported:   { type: Number, required: true },
        difference: { type: Number, required: true },
        note:       { type: String, default: "" },
        checkedBy:  { type: String, default: "" },
        checkedAt:  { type: Date,   required: true },
      },
      required: false,
      default: undefined,
    },
    openingAmount: { type: Number, default: 0 },
    openingCorrections: { type: [CashOpeningCorrectionSchema], default: [] },
    withdrawals: {
      type: [{
        amount:     { type: Number, required: true },
        leftAmount: { type: Number, required: true },
        note:       { type: String, default: "" },
        date:       { type: Date, required: true },
      }],
      default: [],
    },
    withdrawalsTotal: { type: Number, default: 0 },
    deposits: {
      type: [{
        amount: { type: Number, required: true },
        note:   { type: String, default: "" },
        date:   { type: Date, required: true },
        // "apertura": plata que había en la caja al abrir y que el último cierre no dejó anotada.
        source: { type: String, enum: ["manual", "apertura"], default: "manual" },
      }],
      default: [],
    },
    depositsTotal:    { type: Number, default: 0 },
    cashLeft:         { type: Number, default: 0 },
    salesList: {
      type: [{
        ticketNumber: { type: Number, default: 0 },
        total:        { type: Number, required: true },
      }],
      default: [],
    },
    notes: { type: String, default: "" },
  },
  { timestamps: true }
);

export const CashClose =
  mongoose.models.CashClose || mongoose.model<ICashClose>("CashClose", CashCloseSchema);
