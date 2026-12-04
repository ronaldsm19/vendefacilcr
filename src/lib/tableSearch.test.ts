// Prueba sin dependencias: `node src/lib/tableSearch.test.ts` (Node 23.6+).
// Búsqueda de las tablas del panel: sin tildes, por palabras y sin perder la ñ.
import { distinctValues, matchesSearch, normalizeText } from './tableSearch.ts';

let failed = 0;
function eq(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n     esperado ${JSON.stringify(expected)}\n     obtuvo   ${JSON.stringify(actual)}`}`);
}

eq('quita tildes y mayúsculas', normalizeText('Café ÁRABE'), 'cafe arabe');
eq('conserva la ñ', normalizeText('Piña Año'), 'piña año');
eq('null y números no revientan', [normalizeText(null), normalizeText(12)], ['', '12']);
eq('"cafe" encuentra "Café"', matchesSearch('cafe', 'Café en grano'), true);
eq('palabras en cualquier orden', matchesSearch('grano cafe', 'Café en grano'), true);
eq('cada palabra tiene que estar', matchesSearch('cafe molido', 'Café en grano'), false);
eq('busca en varios campos a la vez', matchesSearch('quesos 7501', 'Queso', 'Quesos', '750123'), true);
eq('búsqueda vacía muestra todo', matchesSearch('   ', 'lo que sea'), true);
eq('"ano" no encuentra "año"', matchesSearch('ano', 'Feliz año'), false);
eq('valores distintos ordenados, sin vacíos', distinctValues(['Tienda', '', 'Cafetería', 'Tienda', null]), ['Cafetería', 'Tienda']);

if (failed) {
  console.log(`\n${failed} prueba(s) fallaron`);
  process.exit(1);
}
