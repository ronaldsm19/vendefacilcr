// Prueba sin dependencias: `node src/lib/supplierDelivery.test.ts` (Node 23.6+).
// Entregas de proveedores: total, pagos, saldo, reparto venta / materia prima e inventario.
import {
  balanceOf, checkPaymentAmount, deliveryInstant, deliveryTotal, inventoryValues, materialUnitCost,
  paidOf, paymentStatus, saleQuantityOf, splitDelivery, toMaterialUnits,
} from './supplierDelivery.ts';

let failed = 0;
function eq(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n     esperado ${JSON.stringify(expected)}\n     obtuvo   ${JSON.stringify(actual)}`}`);
}

// Ejemplo del cliente: 10 kg × ₡6.000 = ₡60.000 por pagar.
const d = { quantity: 10, unitCost: 6000, payments: [] as { amount: number }[] };
eq('total de la entrega', deliveryTotal(d), 60000);
eq('sin pagos: todo por pagar', [paidOf(d), balanceOf(d), paymentStatus(d)], [0, 60000, 'pendiente']);
const partial = { ...d, payments: [{ amount: 20000 }, { amount: 15000 }] };
eq('pago parcial', [paidOf(partial), balanceOf(partial), paymentStatus(partial)], [35000, 25000, 'parcial']);
const full = { ...d, payments: [{ amount: 60000 }] };
eq('pagada', [balanceOf(full), paymentStatus(full)], [0, 'pagada']);
eq('sin costo', paymentStatus({ quantity: 3, unitCost: 0 }), 'sin_costo');
eq('kilos con decimales', deliveryTotal({ quantity: 11.5, unitCost: 6000 }), 69000);

eq('pago válido', checkPaymentAmount('25000', 25000), { amount: 25000 });
eq('pago de más', 'error' in checkPaymentAmount(30000, 25000), true);
eq('pago en cero', 'error' in checkPaymentAmount(0, 25000), true);
eq('entrega ya pagada', 'error' in checkPaymentAmount(10, 0), true);

// 15 kg: 11 a la venta y 4 a materia prima.
eq('reparto 15 = 11 + 4', splitDelivery(15, 4, true), { sale: 11, material: 4 });
eq('sin materia prima', splitDelivery(15, '', true), { sale: 15, material: 0 });
eq('materia prima de más', 'error' in splitDelivery(15, 16, true), true);
eq('por unidad: entero', 'error' in splitDelivery(10, 2.5, false), true);
eq('kilos con decimales', splitDelivery(2.5, 0.75, true), { sale: 1.75, material: 0.75 });

eq('entrega vieja: todo a la venta', saleQuantityOf({ quantity: 8 }), 8);
eq('entrega nueva: lo guardado', saleQuantityOf({ quantity: 15, saleQuantity: 11, materialQuantity: 4 }), 11);

eq('1 kg = 1000 g', toMaterialUnits(4, 1000), 4000);
eq('factor vacío = 1', toMaterialUnits(4, undefined), 4);
eq('costo del gramo', materialUnitCost(6000, 1000), 6);

// 11,5 kg a costo ₡6.000 y precio ₡9.000.
eq('inventario del ejemplo', inventoryValues(11.5, 6000, 9000), { stockCost: 69000, potentialSale: 103500, potentialProfit: 34500 });
eq('existencias negativas cuentan como cero', inventoryValues(-2, 100, 200), { stockCost: 0, potentialSale: 0, potentialProfit: 0 });

eq('hora de Costa Rica', deliveryInstant('2026-12-04', '07:30')?.date.toISOString(), '2026-12-04T13:30:00.000Z');
eq('sin hora: mediodía', deliveryInstant('2026-12-04', undefined), { date: new Date('2026-12-04T18:00:00.000Z'), timeSet: false });
eq('hora inválida', deliveryInstant('2026-12-04', '25:00'), null);

if (failed) {
  console.error(`\n${failed} prueba(s) fallaron`);
  process.exit(1);
}
console.log('\nTodo bien');
