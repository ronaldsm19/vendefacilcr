// Prueba sin dependencias: `node --experimental-strip-types src/lib/billing.test.ts` (Node 22+).
// El programa Restaurantes Fundadores: qué paga cada mes un negocio Premium que entra al programa.
import {
  DEFAULT_PLAN_PRICES,
  DEFAULT_TENANT_BILLING,
  crMidnight,
  founderSchedule,
  founderStageDates,
  formatCrDate,
  periodDueDate,
  periodDueFor,
  upcomingPeriodFor,
  priceFor,
  resolveBilling,
  type TenantBilling,
} from './billing.ts';

let failed = 0;
function eq(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FALLA'} ${label}: ${JSON.stringify(actual)}${ok ? '' : ` (esperado ${JSON.stringify(expected)})`}`);
}

const prices = DEFAULT_PLAN_PRICES; // Premium 24 900
// Entra en diciembre 2026: diciembre sin costo, enero a marzo al 50%, desde abril el 20%.
const founder: TenantBilling = { ...DEFAULT_TENANT_BILLING, founderStart: crMidnight(2026, 12, 1) };
const pay = (y: number, m: number, plan = 'premium', b = founder) => priceFor(plan, b, prices, periodDueDate(y, m)).amount;

eq('noviembre (antes de empezar, mientras se configura)', pay(2026, 11), 0);
eq('diciembre, mes 1', pay(2026, 12), 0);
eq('enero, mes 2: 50%', pay(2027, 1), 12500);
eq('febrero, mes 3: 50%', pay(2027, 2), 12500);
eq('marzo, mes 4: 50%', pay(2027, 3), 12500);
eq('abril, mes 5: 20%', pay(2027, 4), 19900);
eq('dos años después, sigue el 20%', pay(2029, 4), 19900);

eq('etiqueta del mes sin costo', priceFor('premium', founder, prices, periodDueDate(2026, 12)).discountLabel, 'Restaurante fundador: mes sin costo');
eq('etiqueta del 50%', priceFor('premium', founder, prices, periodDueDate(2027, 2)).discountLabel, 'Restaurante fundador −50%');
eq('etiqueta del 20%', priceFor('premium', founder, prices, periodDueDate(2027, 5)).discountLabel, 'Restaurante fundador −20%');

// Fechas de fin de cada etapa (las ve el dueño en "Mi plan").
const fmt = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);
eq('el mes sin costo termina el 31/12', fmt(resolveBilling('premium', founder, periodDueDate(2026, 12)).freeUntil), crMidnight(2026, 12, 31).toISOString());
eq('el 50% termina el 31/3', fmt(resolveBilling('premium', founder, periodDueDate(2027, 2)).discountUntil), crMidnight(2027, 3, 31).toISOString());
eq('el 20% no tiene fin', resolveBilling('premium', founder, periodDueDate(2027, 6)).discountUntil, null);

// Fuera de Premium el programa no aplica: paga la lista de su plan.
eq('en Pro paga la lista de Pro', pay(2027, 1, 'pro'), 17900);
// Sin programa, nada cambia.
eq('sin programa paga la lista', pay(2027, 1, 'premium', DEFAULT_TENANT_BILLING), 24900);

// Cruza de año: entra en noviembre.
const nov: TenantBilling = { ...DEFAULT_TENANT_BILLING, founderStart: crMidnight(2026, 11, 1) };
eq('calendario que cruza de año', founderSchedule(nov.founderStart!), {
  free: 'noviembre 2026', halfFrom: 'diciembre 2026', halfTo: 'febrero 2027', foreverFrom: 'marzo 2027',
});
eq('marzo ya va al 20%', pay(2027, 3, 'premium', nov), 19900);

// Cobro por fecha de ingreso (caso Quesos Canaán): entró el 14/11/2026 como fundador.
const canaan: TenantBilling = { ...DEFAULT_TENANT_BILLING, founderStart: crMidnight(2026, 11, 14), billingStart: crMidnight(2026, 11, 14) };
const dueC = (y: number, m: number) => periodDueFor(canaan, y, m);
const payC = (y: number, m: number) => priceFor('premium', canaan, prices, dueC(y, m)).amount;
eq('Canaán: le vence cada 14', formatCrDate(dueC(2026, 12)), formatCrDate(crMidnight(2026, 12, 14)));
eq('Canaán: noviembre (14/11 al 13/12) sin costo', payC(2026, 11), 0);
eq('Canaán: diciembre (desde el 14/12) al 50%', payC(2026, 12), 12500);
eq('Canaán: febrero al 50%', payC(2027, 2), 12500);
eq('Canaán: marzo (desde el 14/3) al 20%', payC(2027, 3), 19900);
eq('Canaán: el 13/12 todavía es su mes gratis', priceFor('premium', canaan, prices, crMidnight(2026, 12, 13)).amount, 0);
eq('Canaán: etapas con fechas', founderStageDates(canaan.founderStart!), {
  freeFrom: formatCrDate(crMidnight(2026, 11, 14)), freeTo: formatCrDate(crMidnight(2026, 12, 13)),
  halfFrom: formatCrDate(crMidnight(2026, 12, 14)), halfTo: formatCrDate(crMidnight(2027, 3, 13)),
  foreverFrom: formatCrDate(crMidnight(2027, 3, 14)),
});
eq('Canaán: el mes gratis termina el 13/12', fmt(resolveBilling('premium', canaan, dueC(2026, 11)).freeUntil), crMidnight(2026, 12, 13).toISOString());
eq('Canaán: el 9/12 su próximo cobro es el 14/12', formatCrDate(upcomingPeriodFor(canaan, crMidnight(2026, 12, 9)).due), formatCrDate(crMidnight(2026, 12, 14)));
eq('Canaán: el 15/12 su próximo cobro es el 14/1', formatCrDate(upcomingPeriodFor(canaan, crMidnight(2026, 12, 15)).due), formatCrDate(crMidnight(2027, 1, 14)));

// Sin fecha de ingreso todo sigue igual: vence el 1.
eq('sin fecha vence el 1', formatCrDate(periodDueFor(DEFAULT_TENANT_BILLING, 2027, 1)), formatCrDate(crMidnight(2027, 1, 1)));
// Entró un 31: en febrero vence el 28 y en marzo el 31.
const d31: TenantBilling = { ...DEFAULT_TENANT_BILLING, billingStart: crMidnight(2026, 1, 31) };
eq('entró el 31: febrero vence el 28', formatCrDate(periodDueFor(d31, 2027, 2)), formatCrDate(crMidnight(2027, 2, 28)));
eq('entró el 31: marzo vence el 31', formatCrDate(periodDueFor(d31, 2027, 3)), formatCrDate(crMidnight(2027, 3, 31)));

console.log(failed ? `\n${failed} prueba(s) fallaron` : '\nTodo bien');
process.exit(failed ? 1 : 0);
