import mongoose, { Schema } from "mongoose";
import { CashOpeningCorrectionSchema, type ICashOpeningCorrection } from "@/models/CashOpeningCorrection";

export interface ICashWithdrawal {
  amount: number;
  leftAmount: number;
  note?: string;
  date: Date;
}

/** Ingreso de efectivo a la gaveta durante el turno (menudo/cambio, vuelto que se repone, etc.). */
export interface ICashDeposit {
  amount: number;
  note?: string;
  date: Date;
}

/**
 * Cierre a medio llenar de esta caja (arqueo, "Dejo en caja", datáfono, SINPE, notas). Se guarda
 * mientras se escribe para que salir a otra sección, recargar o seguir desde otra computadora no
 * borre lo contado. Vive en la caja abierta: al cerrarla deja de usarse.
 */
export interface ICashCloseDraft {
  counts: Record<string, number>;
  cashLeft: number;
  cashLeftTouched: boolean;
  notes: string;
  cardReported: string;
  cardNote: string;
  sinpeReported: string;
  sinpeNote: string;
  updatedAt: Date;
  updatedBy: string;
}

export interface ICashSession {
  _id: string;
  tenantId: string;
  status: "open" | "closed";
  openedAt: Date;
  openingAmount: number;
  previousCashLeft?: number;
  countedAmount?: number;
  openingDifference?: number;
  openingCorrections: ICashOpeningCorrection[];
  withdrawals: ICashWithdrawal[];
  deposits: ICashDeposit[];
  closedAt?: Date;
  cashLeft?: number;
  closeId?: string;
  closeDraft?: ICashCloseDraft | null;
  createdAt: Date;
  updatedAt: Date;
}

const CashSessionSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: "Tenant", immutable: true, required: true, index: true },
    status:   { type: String, enum: ["open", "closed"], required: true, default: "open" },
    openedAt: { type: Date, required: true, default: Date.now },
    openingAmount: { type: Number, required: true, default: 0 },
    previousCashLeft:  { type: Number },
    countedAmount:     { type: Number },
    openingDifference: { type: Number },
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
    closedAt: { type: Date },
    cashLeft: { type: Number },
    closeId:  { type: Schema.Types.ObjectId, ref: "CashClose" },
    closeDraft: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true }
);

CashSessionSchema.index({ tenantId: 1, status: 1 });

export const CashSession =
  mongoose.models.CashSession || mongoose.model<ICashSession>("CashSession", CashSessionSchema);
