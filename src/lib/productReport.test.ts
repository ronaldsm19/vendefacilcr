// Prueba sin dependencias: `node src/lib/productReport.test.ts` (Node 23.6+).
// Reporte de ventas por producto: fechas de Costa Rica, filtros, sumas y cuenta por proveedor.
import {
  addDays, amount, buildProductReport, crDayKey, daysBetween, isDayKey, listPeriodKeys, marginLabel,
  parseReportFilters, periodKey, periodLabel, quantity, quickRange, rangeBoundsCR, rangeLabel, soldLabel,
  unitCostFor, type ReportFilters, type ReportLine, type ReportProduct,
} from './productReport.ts';

let failed = 0;
function eq(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n     esperado ${JSON.stringify(expected)}\n     obtuvo   ${JSON.stringify(actual)}`}`);
}

// ── Fechas ───────────────────────────────────────────────────────────────────
eq('una venta a las 11 p. m. de Costa Rica es de ese día, no del siguiente', crDayKey(new Date('2026-11-08T05:00:00Z')), '2026-11-07');
eq('una venta a la medianoche de Costa Rica ya es del día nuevo', crDayKey(new Date('2026-11-08T06:00:00Z')), '2026-11-08');
eq('el rango de un mes empieza a la medianoche de Costa Rica', rangeBoundsCR('2026-11-01', '2026-11-30').start.toISOString(), '2026-11-01T06:00:00.000Z');
eq('y termina, sin incluirla, en la medianoche del día siguiente', rangeBoundsCR('2026-11-01', '2026-11-30').endExclusive.toISOString(), '2026-12-01T06:00:00.000Z');
eq('días de noviembre', daysBetween('2026-11-01', '2026-11-30'), 30);
eq('sumar días cruza el mes', addDays('2026-11-30', 1), '2026-12-01');
eq('fecha inventada no pasa', isDayKey('2026-02-30'), false);
eq('fecha real pasa', isDayKey('2026-02-28'), true);

eq('la semana empieza en lunes', periodKey('2026-11-08', 'week'), '2026-11-02');
eq('el lunes es de su propia semana', periodKey('2026-11-09', 'week'), '2026-11-09');
eq('mes', periodKey('2026-11-08', 'month'), '2026-11');
eq('año', periodKey('2026-11-08', 'year'), '2026');
eq('semanas de noviembre de 2026', listPeriodKeys('2026-11-01', '2026-11-30', 'week'), ['2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
eq('la primera semana se recorta al rango', periodLabel('2026-10-26', 'week', '2026-11-01', '2026-11-30'), '1 nov');
eq('una semana entera', periodLabel('2026-11-02', 'week', '2026-11-01', '2026-11-30'), '2 al 8 nov');
eq('la última semana se recorta al rango', periodLabel('2026-11-30', 'week', '2026-11-01', '2026-11-30'), '30 nov');
eq('semana entre dos meses', periodLabel('2026-11-30', 'week', '2026-11-01', '2026-12-31'), '30 nov al 6 dic');
eq('mes con nombre', periodLabel('2026-11', 'month', '2026-01-01', '2026-12-31'), 'noviembre 2026');
eq('día con año cuando el rango cruza de año', periodLabel('2026-01-02', 'day', '2025-12-30', '2026-01-05'), '2 ene 2026');

eq('rango de un mes', rangeLabel('2026-11-01', '2026-11-30'), 'Del 1 al 30 de noviembre de 2026');
eq('rango de un día', rangeLabel('2026-11-07', '2026-11-07'), '7 de noviembre de 2026');
eq('rango entre meses', rangeLabel('2026-10-15', '2026-11-30'), 'Del 15 de octubre al 30 de noviembre de 2026');
eq('rango entre años', rangeLabel('2025-12-01', '2026-01-31'), 'Del 1 de diciembre de 2025 al 31 de enero de 2026');

eq('atajo: mes pasado', quickRange('mes-pasado', '2026-12-01'), { from: '2026-11-01', to: '2026-11-30' });
eq('atajo: mes pasado en enero', quickRange('mes-pasado', '2026-01-15'), { from: '2025-12-01', to: '2025-12-31' });
eq('atajo: esta semana', quickRange('semana', '2026-12-03'), { from: '2026-11-30', to: '2026-12-03' });
eq('atajo: este mes', quickRange('mes', '2026-12-03'), { from: '2026-12-01', to: '2026-12-03' });
eq('atajo: este año', quickRange('anio', '2026-12-03'), { from: '2026-01-01', to: '2026-12-03' });
eq('atajo: ayer', quickRange('ayer', '2026-12-01'), { from: '2026-11-30', to: '2026-11-30' });

// ── Filtros ──────────────────────────────────────────────────────────────────
const okFilters = parseReportFilters({ from: '2026-11-01', to: '2026-11-30', groupBy: 'week', mode: 'consignacion', show: 'ganancias', productIds: ['a'.repeat(24)] });
eq('filtros válidos', okFilters, { from: '2026-11-01', to: '2026-11-30', groupBy: 'week', productIds: ['a'.repeat(24)], supplierIds: [], mode: 'consignacion', show: 'ganancias' });
eq('sin fechas no hay reporte', 'error' in parseReportFilters({}), true);
eq('fechas al revés', 'error' in parseReportFilters({ from: '2026-11-30', to: '2026-11-01' }), true);
eq('más de tres años', 'error' in parseReportFilters({ from: '2020-01-01', to: '2026-11-01' }), true);
eq('un id que no es id', 'error' in parseReportFilters({ from: '2026-11-01', to: '2026-11-30', productIds: [{ $ne: '' }] }), true);
eq('valores raros caen en lo normal', (parseReportFilters({ from: '2026-11-01', to: '2026-11-30', groupBy: 'siglo', mode: 'x', show: 'y' }) as ReportFilters).mode, 'todos');

// ── Sumas ────────────────────────────────────────────────────────────────────
const P = (n: number) => String(n).padStart(24, '0');
const products: ReportProduct[] = [
  { id: P(1), name: 'Café especial 340 g', cost: 5000, soldBy: 'unidad', supplierId: P(91), purchaseMode: 'directa' },
  { id: P(2), name: 'Queso tierno ½ kg', cost: 3000, soldBy: 'unidad', supplierId: P(92), purchaseMode: 'consignacion' },
  { id: P(3), name: 'Natilla casera 500 ml', cost: 1400, soldBy: 'unidad', supplierId: P(92), purchaseMode: 'consignacion' },
  { id: P(4), name: 'Pan de masa madre', cost: 1100, soldBy: 'unidad', supplierId: '', purchaseMode: 'propia' },
  { id: P(5), name: 'Capuchino', cost: 550, soldBy: 'unidad', supplierId: '', purchaseMode: '' },
  { id: P(6), name: 'Queso por kilo', cost: 6000, soldBy: 'kg', supplierId: P(92), purchaseMode: 'consignacion' },
  { id: P(7), name: 'Mermelada sin ventas', cost: 2000, soldBy: 'unidad', supplierId: P(92), purchaseMode: 'consignacion' },
];
const suppliers = [
  { id: P(91), name: 'Tostadora El Cerro', email: '', phone: '' },
  { id: P(92), name: 'Don Justo', email: 'justo@example.com', phone: '' },
];
const at = (day: string, hour = 18) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00Z`);
const lines: ReportLine[] = [
  // Café: 42 a ₡6.000, con el costo guardado en la venta.
  { productId: P(1), name: 'Café especial 340 g', quantity: 40, revenue: 240000, unitCost: 5000, date: at('2026-11-03') },
  { productId: P(1), name: 'Café especial 340 g', quantity: 2, revenue: 12000, unitCost: 5000, date: at('2026-11-20') },
  // Queso: 14 a ₡3.800. Una venta vieja sin costo guardado usa el de hoy.
  { productId: P(2), name: 'Queso tierno ½ kg', quantity: 10, revenue: 38000, unitCost: 3000, date: at('2026-11-05') },
  { productId: P(2), name: 'Queso tierno ½ kg', quantity: 4, revenue: 15200, date: at('2026-11-25') },
  { productId: P(3), name: 'Natilla casera 500 ml', quantity: 26, revenue: 49400, unitCost: 1400, date: at('2026-11-10') },
  { productId: P(4), name: 'Pan de masa madre', quantity: 58, revenue: 145000, unitCost: 1100, date: at('2026-11-12') },
  { productId: P(5), name: 'Capuchino', quantity: 131, revenue: 235800, unitCost: 550, date: at('2026-11-15') },
  // Por kilo: dos piezas de 0,75 kg a ₡8.000 el kilo; el costo guardado es por pieza.
  { productId: P(6), name: 'Queso por kilo', quantity: 2, weightKg: 0.75, revenue: 12000, unitCost: 4500, date: at('2026-11-18') },
  // Fuera de fechas: a las 11 p. m. del 31 de octubre y a las 12:30 a. m. del 1 de diciembre (hora CR).
  { productId: P(1), name: 'Café especial 340 g', quantity: 5, revenue: 30000, unitCost: 5000, date: new Date('2026-11-01T05:00:00Z') },
  { productId: P(1), name: 'Café especial 340 g', quantity: 5, revenue: 30000, unitCost: 5000, date: new Date('2026-12-01T06:30:00Z') },
  // Producto que ya no existe.
  { productId: P(50), name: 'Producto borrado', quantity: 1, revenue: 1000, date: at('2026-11-22') },
];
const base: ReportFilters = { from: '2026-11-01', to: '2026-11-30', groupBy: 'week', productIds: [], supplierIds: [], mode: 'todos', show: 'todo' };
const consignment = {
  [P(2)]: { deliveredInRange: 16, deliveredToDate: 16, soldSinceFirst: 14 },
  [P(7)]: { deliveredInRange: 0, deliveredToDate: 6, soldSinceFirst: 0 },
};

const all = buildProductReport({ filters: base, lines, products, suppliers, consignment });
const row = (name: string) => all.rows.find((r) => r.name === name);

eq('lo de fuera de fechas no entra', row('Café especial 340 g')?.units, 42);
eq('ventas del café', row('Café especial 340 g')?.revenue, 252000);
eq('gastos del café', row('Café especial 340 g')?.cost, 210000);
eq('ganancia del café', row('Café especial 340 g')?.profit, 42000);
eq('margen del café', row('Café especial 340 g')?.margin, 16.7);
eq('el queso suma la venta sin costo guardado con el costo de hoy', row('Queso tierno ½ kg')?.cost, 42000);
eq('y lo avisa', row('Queso tierno ½ kg')?.estimatedCost, true);
eq('el café no avisa nada', row('Café especial 340 g')?.estimatedCost, false);
eq('el producto por kilo cuenta kilos, no piezas', [row('Queso por kilo')?.units, row('Queso por kilo')?.kg], [0, 1.5]);
eq('costo del producto por kilo', row('Queso por kilo')?.cost, 9000);
eq('el producto borrado sale con el nombre de la venta', row('Producto borrado')?.revenue, 1000);
eq('ordenado de mayor a menor venta', all.rows[0].name, 'Café especial 340 g');
eq('total de ventas', all.totals.revenue, 252000 + 53200 + 49400 + 145000 + 235800 + 12000 + 1000);
eq('total de gastos', all.totals.cost, 210000 + 42000 + 36400 + 63800 + 72050 + 9000);
eq('la ganancia es ventas menos gastos', all.totals.profit, all.totals.revenue - all.totals.cost);
eq('unidades y kilos totales', [all.totals.units, all.totals.kg], [42 + 14 + 26 + 58 + 131 + 1, 1.5]);
eq('el reporte avisa que hay costos estimados', all.estimatedCost, true);

eq('períodos: todas las semanas, con o sin ventas', all.periods.map((p) => p.label), ['1 nov', '2 al 8 nov', '9 al 15 nov', '16 al 22 nov', '23 al 29 nov', '30 nov']);
eq('ventas de la semana del 2 al 8', all.periods[1].revenue, 240000 + 38000);
eq('la suma de los períodos es el total', all.periods.reduce((s, p) => s + p.revenue, 0), all.totals.revenue);

eq('cada producto guarda lo vendido por período', row('Queso tierno ½ kg')?.byPeriod, { '2026-11-02': { units: 10, kg: 0 }, '2026-11-23': { units: 4, kg: 0 } });

const justo = all.suppliers.find((s) => s.name === 'Don Justo');
eq('a Don Justo se le paga lo vendido en consignación', justo?.payable, 42000 + 36400 + 9000);
eq('sus productos, del que más se le debe al que menos', justo?.items.map((i) => i.name), ['Queso tierno ½ kg', 'Natilla casera 500 ml', 'Queso por kilo', 'Mermelada sin ventas']);
const queso = justo?.items.find((i) => i.name === 'Queso tierno ½ kg');
eq('queso: entregado, vendido y lo que queda', [queso?.delivered, queso?.sold, queso?.remaining], [16, 14, 2]);
const natilla = justo?.items.find((i) => i.name === 'Natilla casera 500 ml');
eq('sin entregas anotadas no se inventa lo entregado', [natilla?.delivered, natilla?.remaining], [null, null]);
const mermelada = justo?.items.find((i) => i.name === 'Mermelada sin ventas');
eq('un producto entregado antes y sin ventas sale con lo que queda', [mermelada?.delivered, mermelada?.sold, mermelada?.remaining], [0, 0, 6]);
const cerro = all.suppliers.find((s) => s.name === 'Tostadora El Cerro');
eq('compra directa no se debe: va como costo ya pagado', [cerro?.payable, cerro?.directCost, cerro?.hasConsignment], [0, 210000, false]);
eq('primero el proveedor al que más se le debe', all.suppliers[0].name, 'Don Justo');

const consig = buildProductReport({ filters: { ...base, mode: 'consignacion' }, lines, products, suppliers, consignment });
eq('filtro por consignación', consig.rows.map((r) => r.name), ['Queso tierno ½ kg', 'Natilla casera 500 ml', 'Queso por kilo']);
const propia = buildProductReport({ filters: { ...base, mode: 'propia' }, lines, products, suppliers });
eq('filtro por producción propia: el que no tiene forma definida no entra', propia.rows.map((r) => r.name), ['Pan de masa madre']);
const two = buildProductReport({ filters: { ...base, productIds: [P(1), P(2)] }, lines, products, suppliers });
eq('filtro por productos elegidos', two.rows.map((r) => r.name), ['Café especial 340 g', 'Queso tierno ½ kg']);
const bySupplier = buildProductReport({ filters: { ...base, supplierIds: [P(92)] }, lines, products, suppliers, consignment });
eq('filtro por proveedor', bySupplier.rows.length, 3);
eq('con filtro de proveedor el producto borrado no entra', bySupplier.rows.some((r) => r.name === 'Producto borrado'), false);
eq('y solo queda la cuenta de ese proveedor', bySupplier.suppliers.map((s) => s.name), ['Don Justo']);
const none = buildProductReport({ filters: { ...base, productIds: [P(4)], mode: 'consignacion' }, lines, products, suppliers });
eq('filtros que no dejan nada', [none.rows.length, none.totals.revenue, none.totals.margin], [0, 0, null]);
const byMonth = buildProductReport({ filters: { ...base, groupBy: 'month' }, lines, products, suppliers });
eq('agrupado por mes', byMonth.periods.map((p) => [p.label, p.revenue]), [['noviembre 2026', all.totals.revenue]]);

// ── Texto ────────────────────────────────────────────────────────────────────
eq('costo por pieza de un producto por kilo', unitCostFor(6000, 0.75), 4500);
eq('costo negativo o inválido es cero', [unitCostFor(-5), unitCostFor(Number.NaN)], [0, 0]);
eq('miles con punto', amount(789400), '789.400');
eq('negativo', amount(-1500), '-1.500');
eq('cantidad con coma', quantity(7.25), '7,25');
eq('vendido por unidad', soldLabel(14, 0), '14 u');
eq('vendido por kilo', soldLabel(0, 1.5), '1,5 kg');
eq('vendido de las dos formas', soldLabel(3, 2), '3 u · 2 kg');
eq('margen con coma', marginLabel(41.4), '41,4 %');
eq('sin ventas no hay margen', marginLabel(null), '—');

if (failed > 0) {
  console.error(`\n${failed} prueba(s) fallaron`);
  process.exit(1);
}
console.log('\nTodo bien');
