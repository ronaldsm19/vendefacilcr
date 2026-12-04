// Prueba sin dependencias: `node src/lib/productImport.test.ts` (Node 23.6+).
// Importación de productos desde Excel: la revisión dice TODO lo que le falta a cada fila, no deja
// cargar si hay un solo error, y avisa (sin frenar) de nombres repetidos y categorías nuevas.
import { register } from 'node:module';

const hook = `
const SRC = ${JSON.stringify(new URL('../', import.meta.url).href)};
export async function resolve(specifier, context, next) {
  let s = specifier;
  if (s.startsWith('@/')) s = SRC + s.slice(2);
  const local = s.startsWith(SRC) || ((s.startsWith('./') || s.startsWith('../')) && context.parentURL && context.parentURL.startsWith(SRC));
  if (local && !/\\.[a-z]+$/i.test(s)) {
    try { return await next(s + '.ts', context); } catch { return next(s + '/index.ts', context); }
  }
  return next(s, context);
}`;
register('data:text/javascript,' + encodeURIComponent(hook), import.meta.url);

const {
  IMPORT_COLUMNS, MAX_IMPORT_ROWS, columnKey, compareKey, importTemplateSheets, parseAmount, parseYesNo,
  reviewProductImport, rowLabel,
} = await import('./productImport.ts');

let failed = 0;
function eq(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n     esperado ${JSON.stringify(expected)}\n     obtuvo   ${JSON.stringify(actual)}`}`);
}

type Row = Record<string, unknown>;
/** Filas como salen de un Excel: la primera con datos es la fila 2. */
function sheet(...rows: Row[]) {
  return rows.map((values, i) => ({ row: i + 2, values }));
}
const EMPTY = { existingProducts: [], knownCategories: [] };
const run = (rows: Row[], context = EMPTY) => reviewProductImport(sheet(...rows), context);

// ── Títulos de columna ───────────────────────────────────────────────────────
eq('título con tilde y espacios', columnKey(' Precio de venta '), 'precio_de_venta');
eq('título viejo con guion bajo', columnKey('precio_venta'), 'precio_venta');
eq('título con asterisco', columnKey('Categoría *'), 'categoria');
eq('comparar nombres sin tildes ni mayúsculas', compareKey('  CAFÉ   Negro '), 'cafe negro');

// ── Montos ───────────────────────────────────────────────────────────────────
eq('número de Excel', parseAmount(1800), 1800);
eq('texto simple', parseAmount('1800'), 1800);
eq('con signo de colones y punto de miles', parseAmount('₡1.800'), 1800);
eq('con espacio de miles', parseAmount('1 800'), 1800);
eq('con la ¢ del teclado', parseAmount('¢2.500'), 2500);
eq('colones de un CSV de Excel (el signo llega como ?)', parseAmount('?2.500'), 2500);
eq('con la palabra colones', parseAmount('1800 colones'), 1800);
eq('con CRC', parseAmount('CRC 1800'), 1800);
eq('espacio duro de Excel (U+00A0)', parseAmount('1' + String.fromCharCode(0xa0) + '800'), 1800);
eq('otra moneda no pasa', parseAmount('US$5'), null);
eq('con coma de miles', parseAmount('12,500'), 12500);
eq('miles y decimales a la tica', parseAmount('1.800,50'), 1800.5);
eq('miles y decimales a la gringa', parseAmount('1,800.50'), 1800.5);
eq('decimal con coma', parseAmount('2,5'), 2.5);
eq('millón con puntos', parseAmount('1.300.000'), 1300000);
eq('negativo', parseAmount('-500'), -500);
eq('vacío', parseAmount('  '), undefined);
eq('letras', parseAmount('mil ochocientos'), null);
eq('dos comas raras', parseAmount('1,8,0'), null);

// ── Sí / no ──────────────────────────────────────────────────────────────────
eq('sí con tilde', parseYesNo('Sí'), true);
eq('si sin tilde', parseYesNo('si'), true);
eq('TRUE de un CSV', parseYesNo('TRUE'), true);
eq('booleano de Excel', parseYesNo(false), false);
eq('no', parseYesNo('No'), false);
eq('cero', parseYesNo(0), false);
eq('vacío', parseYesNo(''), undefined);
eq('otra cosa', parseYesNo('a veces'), null);

// ── Archivo bueno ────────────────────────────────────────────────────────────
{
  const { review, products } = run([
    { Nombre: 'Capuchino', 'Precio de venta': 1800, 'Precio de costo': 600, 'Categoría': 'Bebidas calientes', Extras: 'Leche de almendra:300|Shot extra:500', 'Estación': 'bebidas' },
    { Nombre: 'Rollo de canela', 'Precio de venta': '1.500', 'Categoría': 'Repostería', Disponible: 'no', Stock: 12, 'Código': 'rc-01' },
  ]);
  eq('archivo bueno: se puede cargar', review.ok, true);
  eq('archivo bueno: cuentas', [review.total, review.ready, review.withErrors], [2, 2, 0]);
  eq('archivo bueno: sin errores ni avisos', [review.errors, review.warnings, review.fileErrors], [[], [], []]);
  eq('archivo bueno: primer producto limpio', products[0], {
    row: 2, name: 'Capuchino', description: '', price: 1800, cost: 600, category: 'Bebidas calientes',
    menuSection: 'panaderia', station: 'bebidas', image: '',
    extras: [{ name: 'Leche de almendra', price: 300 }, { name: 'Shot extra', price: 500 }],
    stock: 0, available: true, featured: false, delivery: false, deliveryNote: '', barcode: '',
  });
  eq('archivo bueno: segundo producto', [products[1].price, products[1].available, products[1].stock, products[1].barcode, products[1].station], [1500, false, 12, 'RC-01', 'cocina']);
  eq('categorías nuevas con su cuenta', review.newCategories, [
    { label: 'Bebidas calientes', products: 1 }, { label: 'Repostería', products: 1 },
  ]);
}

// Los nombres de columna de antes siguen entrando, igual que el JSON con arreglos.
{
  const { review, products } = run([
    { nombre: 'Pan de natilla', precio_venta: 600, precio_costo: 180, categoria: 'Panadería', seccion_menu: 'bebidas', estacion: '', disponible: 'true', destacado: 'false', stock: 15, extras: 'Natilla extra:200|Azúcar', codigo: 1003 },
    { name: 'Té frío', price: 1000, category: 'Bebidas', extras: [{ name: 'Limón', price: 0 }], toppings: ['no cuenta'] },
    { nombre: 'Gelatina', precio: 900, categoria: 'Postres', ingredientes: 'Crema|Fresas' },
  ]);
  eq('columnas viejas: se puede cargar', [review.ok, review.errors], [true, []]);
  eq('sección bebidas sin estación manda a bebidas', [products[0].menuSection, products[0].station], ['bebidas', 'bebidas']);
  eq('extra sin precio entra en ₡0', products[0].extras, [{ name: 'Natilla extra', price: 200 }, { name: 'Azúcar', price: 0 }]);
  eq('código numérico de Excel', products[0].barcode, '1003');
  eq('JSON con arreglo de extras', products[1].extras, [{ name: 'Limón', price: 0 }]);
  eq('columna vieja de ingredientes entra como extras de ₡0', products[2].extras, [{ name: 'Crema', price: 0 }, { name: 'Fresas', price: 0 }]);
}

// ── Todos los problemas, fila por fila ───────────────────────────────────────
{
  const { review, products } = run([
    { Nombre: 'Capuchino', 'Precio de venta': '', 'Categoría': 'Bebidas' },
    { Nombre: '', 'Precio de venta': 'gratis', 'Categoría': '', Disponible: 'tal vez', Stock: -3, 'Estación': 'barra', Extras: 'Leche:abc|:200', 'Código': 'café 1' },
    { Nombre: 'Café negro', 'Precio de venta': 1200, 'Categoría': 'Bebidas' },
    { Nombre: 'Agua', 'Precio de venta': 0, 'Precio de costo': -1, 'Categoría': 'Bebidas', 'Sección del menú': 'postres' },
  ]);
  eq('con errores no se puede cargar', review.ok, false);
  eq('cuentas con errores', [review.total, review.ready, review.withErrors], [4, 1, 3]);
  eq('solo queda lista la fila buena', products.map((p: { name: string }) => p.name), ['Café negro']);
  eq('fila 2: falta el precio', review.errors[0], { row: 2, name: 'Capuchino', messages: ['falta el precio de venta'] });
  eq('encabezado de la fila', rowLabel(review.errors[0]), 'Fila 2, "Capuchino"');
  eq('fila 3: trae TODOS sus problemas, no solo el primero', review.errors[1], {
    row: 3, name: '', messages: [
      'falta el nombre',
      'el precio de venta "gratis" no es un número',
      'falta la categoría',
      'el stock no puede ser negativo',
      'en "Disponible" va sí o no, y dice "tal vez"',
      'la estación "barra" no existe: va cocina, bebidas o ninguna, o vacía',
      'el extra "Leche:abc" no trae un precio válido (va como Nombre:precio, por ejemplo "Leche de almendra:300")',
      'al extra ":200" le falta el nombre (va como Nombre:precio)',
      'el código "café 1" no sirve: solo letras sin tilde, números y los signos - . / + % $, sin espacios',
    ],
  });
  eq('encabezado sin nombre', rowLabel(review.errors[1]), 'Fila 3 (sin nombre)');
  eq('fila 5: precio en cero, costo negativo y sección inventada', review.errors[2].messages, [
    'el precio de venta tiene que ser mayor que cero',
    'el precio de costo no puede ser negativo',
    'la sección del menú "postres" no existe: va panaderia o bebidas, o vacía',
  ]);
}

// Más de 8 filas malas: salen todas.
{
  const { review } = run(Array.from({ length: 25 }, (_, i) => ({ Nombre: `Producto ${i + 1}`, 'Precio de venta': 'x', 'Categoría': 'Varios' })));
  eq('25 filas malas: 25 errores', review.errors.length, 25);
}

// ── Códigos de barras ────────────────────────────────────────────────────────
{
  const { review } = run([
    { Nombre: 'Queso tierno', 'Precio de venta': 3000, 'Categoría': 'Quesos', 'Código': 'q-01' },
    { Nombre: 'Queso maduro', 'Precio de venta': 4000, 'Categoría': 'Quesos', 'Código': 'Q-01' },
    { Nombre: 'Natilla', 'Precio de venta': 1500, 'Categoría': 'Lácteos', 'Código': 1105 },
  ], { existingProducts: [{ name: 'Natilla casera', barcode: '1105' }], knownCategories: [] });
  eq('código repetido en el archivo (sin distinguir mayúsculas)', review.errors[0], { row: 3, name: 'Queso maduro', messages: ['el código Q-01 está repetido: también lo tiene la fila 2'] });
  eq('código que ya tiene otro producto del negocio', review.errors[1], { row: 4, name: 'Natilla', messages: ['el código 1105 ya lo tiene tu producto "Natilla casera"'] });
  eq('con códigos repetidos no se carga', review.ok, false);
}

// ── Avisos: no frenan la carga ───────────────────────────────────────────────
{
  const { review, products } = run([
    { Nombre: 'capuchino', 'Precio de venta': 1800, 'Categoría': 'bebidas calientes' },
    { Nombre: 'Café Negro', 'Precio de venta': 1200, 'Categoría': 'BEBIDAS CALIENTES' },
    { Nombre: 'CAFE NEGRO', 'Precio de venta': 1300, 'Categoría': 'Smoothies' },
    { Nombre: 'Batido de fresa', 'Precio de venta': 2000, 'Categoría': 'smoothies' },
    { Nombre: 'Tamal', 'Precio de venta': 1500, 'Categoría': 'comidas' },
  ], {
    existingProducts: [{ name: 'Capuchino' }, { name: 'Empanada', barcode: '' }],
    knownCategories: ['Bebidas calientes', 'Comidas'],
  });
  eq('con avisos igual se puede cargar', [review.ok, review.ready, review.withErrors], [true, 5, 0]);
  eq('aviso: ya existe en el negocio', review.warnings[0], { row: 2, name: 'capuchino', messages: ['ya tenés un producto con este nombre; si lo cargás va a quedar repetido'] });
  eq('aviso: repetido dentro del archivo', review.warnings[1], { row: 4, name: 'CAFE NEGRO', messages: ['tiene el mismo nombre que la fila 3 de este archivo'] });
  eq('solo esos dos avisos', review.warnings.length, 2);
  eq('la categoría toma la escritura que ya tiene el negocio', products.map((p: { category: string }) => p.category), ['Bebidas calientes', 'Bebidas calientes', 'Smoothies', 'Smoothies', 'Comidas']);
  eq('categoría nueva: una sola, con la primera escritura', review.newCategories, [{ label: 'Smoothies', products: 2 }]);
}

// Volver a subir el mismo archivo: todas las filas avisan.
{
  const rows = [
    { Nombre: 'Capuchino', 'Precio de venta': 1800, 'Categoría': 'Bebidas' },
    { Nombre: 'Rollo de canela', 'Precio de venta': 1500, 'Categoría': 'Repostería' },
  ];
  const { review } = run(rows, { existingProducts: rows.map((r) => ({ name: r.Nombre })), knownCategories: ['Bebidas', 'Repostería'] });
  eq('archivo repetido: avisa en todas las filas', review.warnings.map((w: { row: number }) => w.row), [2, 3]);
  eq('archivo repetido: sin categorías nuevas', review.newCategories, []);
  eq('archivo repetido: no frena', review.ok, true);
}

// ── Problemas del archivo entero ─────────────────────────────────────────────
{
  const { review, products } = run([
    { Producto: 'Capuchino', Valor: 1800, Familia: 'Bebidas' },
    { Producto: 'Café', Valor: 1200, Familia: 'Bebidas' },
  ]);
  eq('falta una columna: se dice una vez, no por fila', [review.fileErrors, review.errors], [
    ['Al archivo le falta la columna "Precio de venta". Tiene que estar en la primera fila, como en la plantilla.'], [],
  ]);
  eq('falta una columna: nada listo', [review.ok, review.ready, review.withErrors, products.length], [false, 0, 2, 0]);
  eq('columna que no se reconoce', review.ignoredColumns, ['Valor']);
}
{
  const { review } = run([{ Nombre: '', 'Precio de venta': '', 'Categoría': '   ' }]);
  eq('archivo sin productos', [review.ok, review.total, review.fileErrors], [false, 0, ['El archivo no trae ningún producto. Los títulos van en la primera fila y los productos desde la segunda.']]);
}
{
  const { review } = run([
    { Nombre: 'Capuchino', 'Precio de venta': 1800, 'Categoría': 'Bebidas' },
    { Nombre: '', 'Precio de venta': '', 'Categoría': '' },
    { Nombre: 'Café', 'Precio de venta': 1200, 'Categoría': 'Bebidas' },
  ]);
  eq('una fila en blanco en medio no cuenta ni estorba', [review.ok, review.total], [true, 2]);
}
{
  const many = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => ({ Nombre: `P${i}`, 'Precio de venta': 100, 'Categoría': 'Varios' }));
  const { review } = run(many);
  eq('archivo demasiado grande', [review.ok, review.fileErrors.length], [false, 1]);
}

// ── Plantilla ────────────────────────────────────────────────────────────────
{
  const { productos, instrucciones } = importTemplateSheets();
  const [headers, ...examples] = productos;
  eq('la plantilla trae 4 productos de ejemplo', examples.length, 4);
  eq('las obligatorias van primero', headers.slice(0, 2).concat(headers[3]), ['Nombre', 'Precio de venta', 'Categoría']);
  const rows = examples.map((cells: (string | number)[]) => Object.fromEntries(headers.map((h: string | number, i: number) => [h, cells[i]])));
  const { review, products } = run(rows);
  eq('la plantilla pasa su propia revisión', [review.ok, review.errors, review.warnings, review.ignoredColumns], [true, [], [], []]);
  eq('los ejemplos entran completos', products.length, 4);
  const explained = instrucciones.filter((r: string[]) => r.length === 4).slice(1);
  eq('las instrucciones explican cada columna de la plantilla', explained.map((r: string[]) => r[0]), headers);
  eq('y dicen cuáles son obligatorias', explained.filter((r: string[]) => r[1] === 'Sí').map((r: string[]) => r[0]), ['Nombre', 'Precio de venta', 'Categoría']);
  eq('cada columna de la plantilla tiene su explicación', IMPORT_COLUMNS.filter((c: { header: string; help: string; values: string }) => c.header && (!c.help || !c.values)), []);
}

if (failed) { console.log(`\n${failed} fallaron`); process.exit(1); }
console.log('\ntodo bien');
