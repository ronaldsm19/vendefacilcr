import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import { Sale } from "@/models/Sale";
import { WorkShift } from "@/models/WorkShift";
import { splitService } from "@/lib/payrollReport";
import { readStaffPay } from "@/lib/payroll";
import { StaffUser } from "@/models/StaffUser";
import type { PeriodRange } from "@/lib/workPeriod";
import type { StaffRole } from "@/models/StaffUser";

interface WorkerAgg {
  _id: { toString(): string };
  name: string;
  role: StaffRole;
  minutes: number;
}

/**
 * Reparto del 10% de servicio del rango entre el personal, en proporción a los minutos de sus turnos
 * CERRADOS que empezaron en el rango. Solo entre quienes tienen "recibe el 10 %" en su tarifa de
 * Planilla; si nadie lo tiene marcado, entre todos. Es el mismo reparto que usa la planilla
 * (src/lib/payrollReport.ts), así el reporte y la boleta dicen lo mismo. Solo lee ventas y turnos. Los montos suman exactamente
 * serviceTotal (redondeo por mayor residuo); sin horas en el período, todos los montos son cero.
 * Los pedidos de la tienda web (Order) no cobran 10% y no cuentan.
 */
export async function computeServiceReport(tenantId: string, { from, to }: PeriodRange) {
  await connectToDatabase();
  const tenantOid = new mongoose.Types.ObjectId(tenantId);

  const [serviceAgg, workersAgg] = await Promise.all([
    Sale.aggregate<{ total: number; count: number }>([
      { $match: { tenantId: tenantOid, serviceEnabled: true, saleDate: { $gte: from, $lt: to } } },
      { $group: { _id: null, total: { $sum: "$serviceAmount" }, count: { $sum: 1 } } },
    ]),
    WorkShift.aggregate<WorkerAgg>([
      { $match: { tenantId: tenantOid, status: "cerrada", startedAt: { $gte: from, $lt: to } } },
      { $group: { _id: "$staffUserId", name: { $last: "$staffName" }, role: { $last: "$staffRole" }, minutes: { $sum: "$minutes" } } },
      { $sort: { minutes: -1 } },
    ]),
  ]);

  const serviceTotal = serviceAgg[0]?.total ?? 0;
  const salesCount = serviceAgg[0]?.count ?? 0;
  const totalMinutes = workersAgg.reduce((sum, w) => sum + w.minutes, 0);
  const staff = await StaffUser.find({ tenantId, _id: { $in: workersAgg.map((w) => w._id) } })
    .select("pay")
    .lean<{ _id: { toString(): string }; pay?: unknown }[]>();
  const eligibleById = new Map(staff.map((s) => [s._id.toString(), readStaffPay(s.pay).includesService]));
  const split = splitService(serviceTotal, workersAgg.map((w) => ({
    staffUserId: w._id.toString(), minutes: w.minutes, eligible: eligibleById.get(w._id.toString()) === true,
  })));

  return {
    from: from.toISOString(),
    to: to.toISOString(),
    serviceTotal,
    salesCount,
    totalMinutes,
    workers: workersAgg.map((w, i) => ({
      staffUserId: w._id.toString(),
      name: w.name,
      role: w.role,
      minutes: w.minutes,
      share: split[i].share,
      amount: split[i].amount,
      receivesService: split[i].eligible,
    })),
  };
}
