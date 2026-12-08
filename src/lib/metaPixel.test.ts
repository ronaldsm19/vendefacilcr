// Prueba sin dependencias: `node --experimental-strip-types src/lib/metaPixel.test.ts` (Node 22+).
// En qué entornos se carga el píxel de Meta del landing.
import { META_PIXEL_ID, metaPixelEnabled } from './metaPixel.ts';

let failed = 0;
function eq(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n     esperado ${JSON.stringify(expected)}\n     obtuvo   ${JSON.stringify(actual)}`}`);
}

eq('el identificador son solo números', /^\d{10,20}$/.test(META_PIXEL_ID), true);

eq('producción en Vercel', metaPixelEnabled({ NODE_ENV: 'production', VERCEL_ENV: 'production' }), true);
eq('producción sin las variables de Vercel', metaPixelEnabled({ NODE_ENV: 'production' }), true);
eq('vista previa de Vercel', metaPixelEnabled({ NODE_ENV: 'production', VERCEL_ENV: 'preview' }), false);
eq('vercel dev', metaPixelEnabled({ NODE_ENV: 'development', VERCEL_ENV: 'development' }), false);
eq('next dev', metaPixelEnabled({ NODE_ENV: 'development' }), false);
eq('sin entorno', metaPixelEnabled({}), false);

eq('encendido a mano en local', metaPixelEnabled({ NODE_ENV: 'development', META_PIXEL: 'on' }), true);
eq('encendido a mano en una vista previa', metaPixelEnabled({ NODE_ENV: 'production', VERCEL_ENV: 'preview', META_PIXEL: 'on' }), true);
eq('apagado a mano en producción', metaPixelEnabled({ NODE_ENV: 'production', VERCEL_ENV: 'production', META_PIXEL: 'off' }), false);
eq('otro valor no cambia nada', metaPixelEnabled({ NODE_ENV: 'production', VERCEL_ENV: 'production', META_PIXEL: '1' }), true);

if (failed) {
  console.log(`\n${failed} fallo(s)`);
  process.exit(1);
}
