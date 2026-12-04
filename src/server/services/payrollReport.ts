import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import { StaffUser, type StaffRole } from "@/models/StaffUser";
import { WorkShift } from "@/models/WorkShift";
import { Sale } from "@/models/Sale";
import { readStaffPay } from "@/lib/payroll";
import { buildPayrollReport, crDay, lastDayOf, type PayrollReport, type PayrollReportEmployee } from "@/lib/payrollReport";
import { buildPayrollPdf, buildPayslipPdf, payrollFilename, payslipFilename } from "@/lib/payrollReportPdf";
import { rangeLabel } from "@/lib/productReport";
import { ServiceError } from "@/server/errors";
import { parseDateRange } from "@/server/services/workShifts";
import { loadPdfBusiness } from "@/server/services/productReportPdf";
import type { PeriodRange } from "@/lib/workPeriod";

interface ShiftLean {
  _id: mongoose.Types.ObjectId;
  staffUserId: mongoose.Types.ObjectId;
  startedAt: Date;
  endedAt: Date | null;
  minutes: number;
  status: "abierta" | "cerrada";
  note?: string;
  adjustNote?: string;
  edits?: { note?: string }[];
  payrollPaymentId?: mongoose.Types.ObjectId | null;
}

/** Observación de la jornada para la boleta: la nota de la persona y la del ajuste más reciente. */
function shiftNote(s: ShiftLean): string {
  const lastEdit = [...(s.edits ?? [])].reverse().find((e) => e.note?.trim())?.note?.trim() ?? "";
  return Array.from(new Set([s.note?.trim(), s.adjustNote?.trim(), lastEdit].filter(Boolean))).join(" · ").slice(0, 120);
}

/** Servicio (10 %) cobrado en ventas del rango. Los pedidos de la tienda web no cobran servicio. */
export async function serviceTotalInRange(tenantId: string, range: PeriodRange): Promise<number> {
  const agg = await Sale.aggregate<{ total: number }>([
    { $match: { tenantId: new mongoose.Types.ObjectId(tenantId), serviceEnabled: true, saleDate: { $gte: range.from, $lt: range.to } } },
    { $group: { _id: null, total: { $sum: "$serviceAmount" } } },
  ]);
  return agg[0]?.total ?? 0;
}

/**
 * Planilla del rango con las horas reales de la jornada laboral y el 10 %. Salen las personas
 * activas (y las inactivas que trabajaron en el rango). Con `staffIds` solo esas.
 */
export async function loadPayrollReport(tenantId: string, range: PeriodRange, staffIds?: string[]): Promise<PayrollReport> {
  await connectToDatabase();
  const [staff, shifts, serviceTotal] = await Promise.all([
    StaffUser.find({ tenantId })
      .select("name role pay phone active")
      .sort({ name: 1 })
      .lean<{ _id: mongoose.Types.ObjectId; name: string; role: StaffRole; pay?: unknown; phone?: string; active?: boolean }[]>(),
    WorkShift.find({ tenantId, startedAt: { $gte: range.from, $lt: range.to } })
      .select("staffUserId startedAt endedAt minutes status note adjustNote edits.note payrollPaymentId")
      .lean<ShiftLean[]>(),
    serviceTotalInRange(tenantId, range),
  ]);

  const worked = new Set(shifts.map((s) => String(s.staffUserId)));
  const wanted = staffIds && staffIds.length > 0 ? new Set(staffIds) : null;
  const listed = staff.filter((s) => {
    const id = String(s._id);
    if (wanted) return wanted.has(id);
    return s.active !== false || worked.has(id);
  });
  const listedIds = new Set(listed.map((s) => String(s._id)));
  const otherEligible: Record<string, boolean> = {};
  for (const s of staff) {
    if (!listedIds.has(String(s._id))) otherEligible[String(s._id)] = readStaffPay(s.pay).includesService;
  }

  return buildPayrollReport({
    from: range.from,
    to: range.to,
    staff: listed.map((s) => ({ _id: String(s._id), name: s.name, role: s.role, phone: s.phone ?? "", pay: readStaffPay(s.pay) })),
    shifts: shifts.map((s) => ({
      _id: String(s._id),
      staffUserId: String(s.staffUserId),
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      minutes: s.minutes ?? 0,
      status: s.status,
      note: shiftNote(s),
      paid: !!s.payrollPaymentId,
    })),
    serviceTotal,
    otherEligible,
  });
}

// ── PDF ─────────────────────────────────────────────────────────────────────

const MAX_RANGE_DAYS = 370;

/** Rango del reporte; lanza 400 si no sirve o pasa de un año. */
export function parseReportRange(fromRaw: string | null, toRaw: string | null): PeriodRange {
  const range = parseDateRange(fromRaw, toRaw);
  if (range.to.getTime() - range.from.getTime() > MAX_RANGE_DAYS * 24 * 60 * 60 * 1000) {
    throw new ServiceError(400, "El rango puede ser de hasta un año.");
  }
  return range;
}

export interface RenderedPayroll {
  pdf: Buffer;
  filename: string;
  report: PayrollReport;
  employee: PayrollReportEmployee | null;
  businessName: string;
}

/** Planilla del rango en PDF (resumen + boletas) o, con `staffUserId`, la boleta de esa persona. */
export async function renderPayrollPdf(tenantId: string, range: PeriodRange, staffUserId?: string): Promise<RenderedPayroll> {
  const [report, business] = await Promise.all([
    loadPayrollReport(tenantId, range, staffUserId ? [staffUserId] : undefined),
    loadPdfBusiness(tenantId),
  ]);
  const today = crDay(new Date());
  const generated = rangeLabel(today, today);
  const fromDay = crDay(range.from);
  const toDay = lastDayOf(range.to);
  if (staffUserId) {
    const employee = report.employees[0];
    if (!employee) throw new ServiceError(404, "Empleado no encontrado");
    const doc = await buildPayslipPdf(report, employee, business, generated);
    return { pdf: Buffer.from(doc.output("arraybuffer")), filename: payslipFilename(employee.name, fromDay, toDay), report, employee, businessName: business.name };
  }
  const doc = await buildPayrollPdf(report, business, generated);
  return { pdf: Buffer.from(doc.output("arraybuffer")), filename: payrollFilename(fromDay, toDay), report, employee: null, businessName: business.name };
}
