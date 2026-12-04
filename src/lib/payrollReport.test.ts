// Prueba sin dependencias: `node src/lib/payrollReport.test.ts` (Node 23.6+).
// Planilla por rango: horas reales de la jornada, 10 % proporcional y sueldo fijo prorrateado.
import {
  buildPayrollReport, daysOfRange, fixedAmountForRange, hoursClock, hoursDecimal, percent, rangeText, splitService,
  type PayrollReportShiftInput, type PayrollReportStaffInput,
} from './payrollReport.ts';
import { amountForPay as originalAmount, type StaffPay } from './payroll.ts';
import { distributeProportionally as originalSplit } from './proportionalRounding.ts';
import { amountForPay, distributeProportionally } from './payrollReport.ts';

let failed = 0;
function eq(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n     esperado ${JSON.stringify(expected)}\n     obtuvo   ${JSON.stringify(actual)}`}`);
}

// Medianoche de Costa Rica = 06:00 UTC.
const cr = (day: string, hm = '00:00') => new Date(`${day}T${hm}:00-06:00`);
const pay = (p: Partial<StaffPay>): StaffPay => ({ mode: 'hora', rate: 0, includesService: false, notes: '', ...p });
let n = 0;
function shift(staffUserId: string, day: string, start: string, end: string, extra: Partial<PayrollReportShiftInput> = {}): PayrollReportShiftInput {
  const startedAt = cr(day, start);
  const endedAt = cr(day, end);
  return { _id: `s${++n}`, staffUserId, startedAt, endedAt, minutes: Math.round((endedAt.getTime() - startedAt.getTime()) / 60000), status: 'cerrada', note: '', paid: false, ...extra };
}

// ── Las copias locales dan lo mismo que las originales ──────────────────────
for (const p of [pay({ rate: 1500 }), pay({ mode: 'dia', rate: 12000 }), pay({ mode: 'quincena', rate: 9 }), pay({ rate: 0 })]) {
  eq(`amountForPay igual al original (${p.mode} ${p.rate})`, amountForPay(p, 1344, 5), originalAmount(p, 1344, 5));
}
eq('reparto igual al original', distributeProportionally(40001, [3, 7, 11, 0]), originalSplit(40001, [3, 7, 11, 0]));

// ── Días y sueldo fijo ───────────────────────────────────────────────────────
eq('días de la primera quincena', daysOfRange(cr('2026-11-01'), cr('2026-11-16')).length, 15);
eq('la quincena completa da la tarifa exacta', fixedAmountForRange(pay({ mode: 'quincena', rate: 150000 }), cr('2026-11-01'), cr('2026-11-16')), 150000);
eq('la segunda quincena de febrero (13 días) también', fixedAmountForRange(pay({ mode: 'quincena', rate: 150000 }), cr('2027-02-16'), cr('2027-03-01')), 150000);
eq('un mes completo da el mensual', fixedAmountForRange(pay({ mode: 'mes', rate: 300000 }), cr('2026-11-01'), cr('2026-12-01')), 300000);
eq('una semana de un mes de 30 días = 7/30', fixedAmountForRange(pay({ mode: 'mes', rate: 300000 }), cr('2026-11-02'), cr('2026-11-09')), 70000);

// ── 10 % ─────────────────────────────────────────────────────────────────────
eq('el 10 % se reparte solo entre quienes lo reciben', splitService(1000, [
  { staffUserId: 'a', minutes: 60, eligible: true },
  { staffUserId: 'b', minutes: 60, eligible: false },
  { staffUserId: 'c', minutes: 180, eligible: true },
]).map((x) => x.amount), [250, 0, 750]);
eq('si nadie está marcado, entre todos (como antes)', splitService(1000, [
  { staffUserId: 'a', minutes: 60, eligible: false },
  { staffUserId: 'b', minutes: 60, eligible: false },
]).map((x) => x.amount), [500, 500]);
eq('sin horas no se divide entre cero', splitService(1000, [{ staffUserId: 'a', minutes: 0, eligible: true }]).map((x) => x.amount), [0]);

// ── Ejemplo de la boleta de Jordyn (noviembre): ₡1.500/h ─────────────────────
const staff: PayrollReportStaffInput[] = [
  { _id: 'j', name: 'Jordyn', role: 'mesero', phone: '', pay: pay({ rate: 1500, includesService: true }) },
  { _id: 'k', name: 'Kim', role: 'cajero', phone: '', pay: pay({ rate: 2000, includesService: true }) },
  { _id: 'c', name: 'Cocina', role: 'cajero', phone: '', pay: pay({ mode: 'dia', rate: 12000 }) },
];
const shifts = [
  shift('j', '2026-11-15', '14:55', '21:00', { note: 'Cerró caja' }),
  shift('j', '2026-11-19', '16:29', '20:08'),
  shift('j', '2026-11-20', '15:09', '20:32', { paid: true }),
  shift('j', '2026-11-21', '14:51', '19:08'),
  shift('j', '2026-11-26', '17:00', '20:00'),
  shift('k', '2026-11-10', '08:00', '16:00'),
  shift('c', '2026-11-10', '06:00', '10:00'),
  shift('c', '2026-11-10', '11:00', '14:00'),
  shift('c', '2026-11-11', '06:00', '10:00'),
  // Fuera del rango y abierta: no cuentan.
  shift('j', '2026-12-01', '10:00', '12:00'),
  shift('k', '2026-11-28', '08:00', '08:00', { status: 'abierta', endedAt: null, minutes: 0 }),
];
const r = buildPayrollReport({ from: cr('2026-11-01'), to: cr('2026-12-01'), staff, shifts, serviceTotal: 40000 });
const j = r.employees[0];
eq('horas de Jordyn: 22 h 24 min', [j.minutes, hoursClock(j.minutes), hoursDecimal(j.minutes)], [1344, '22:24', '22,40']);
eq('pago por horas: 22,4 h × 1.500', j.hoursAmount, 33600);
eq('cada día paga sus minutos y suman el total', [j.shifts.map((s) => s.amount), j.shifts.reduce((s, x) => s + (x.amount ?? 0), 0)], [[9125, 5475, 8075, 6425, 4500], 33600]);
eq('la observación del día viaja a la boleta', j.shifts[0].note, 'Cerró caja');
eq('la cocina no recibe 10 % y su tiempo no reduce el de los demás', r.employees[2].serviceAmount, 0);
eq('el 10 % se reparte por minutos entre Jordyn y Kim', [j.serviceAmount, r.employees[1].serviceAmount], [29474, 10526]);
eq('su parte del tiempo', percent(j.serviceShare), '73,68 %');
eq('total = horas + 10 %', j.total, 33600 + 29474);
eq('jornadas ya pagadas se marcan', j.paidMinutes, 323);
eq('jornada abierta se avisa y no suma', [r.employees[1].openShifts, r.employees[1].minutes], [1, 480]);
eq('por día: cuenta días distintos, no jornadas', [r.employees[2].days, r.employees[2].hoursAmount, r.employees[2].shifts.map((s) => s.amount)], [2, 24000, [12000, 0, 12000]]);
eq('los totales suman todo el 10 %', r.totals.serviceAmount, 40000);

const fixed = buildPayrollReport({
  from: cr('2026-11-01'), to: cr('2026-11-16'),
  staff: [{ _id: 'f', name: 'Fija', role: 'cajero', phone: '', pay: pay({ mode: 'quincena', rate: 150000 }) }],
  shifts: [shift('f', '2026-11-03', '08:00', '17:00')], serviceTotal: 0,
});
eq('sueldo fijo: la quincena entera y sin monto por día', [fixed.employees[0].hoursAmount, fixed.employees[0].shifts[0].amount], [150000, null]);

eq('rango del mismo mes', rangeText(cr('2026-11-01'), cr('2026-11-16')), '1 al 15 de noviembre de 2026');
eq('rango que cruza meses', rangeText(cr('2026-10-28'), cr('2026-11-04')), '28 de octubre al 3 de noviembre de 2026');

if (failed) {
  console.log(`\n${failed} prueba(s) fallaron`);
  process.exit(1);
}
