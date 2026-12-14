// Prueba sin dependencias: `node --experimental-strip-types src/lib/sitePage.test.ts` (Node 22+).
// Configuración de la página pública de cada negocio: validación, valores iniciales y direcciones.
import {
  SITE_BLOCK_IDS, SITE_LIMITS, defaultSite, formatWhatsapp, fullRows, homeProducts, isHttpUrl, paragraphs, readSite, readableOn, textTone,
  tabHref, tabIdFromName, visibleTabs,
} from './sitePage.ts';

let failed = 0;
function eq(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n     esperado ${JSON.stringify(expected)}\n     obtuvo   ${JSON.stringify(actual)}`}`);
}

// ── readSite ──
eq('sin objeto → null', [readSite(null), readSite('x'), readSite([])], [null, null, null]);

const empty = readSite({})!;
eq('vacío: las cuatro pestañas de la casa, con Inicio de primera', empty.tabs.map((t) => t.id), ['inicio', 'menu', 'historia', 'contacto']);
eq('vacío: la historia nace apagada y el resto a la vista', empty.tabs.map((t) => t.visible), [true, true, false, true]);
eq('vacío: los cinco bloques del inicio', empty.blocks.map((b) => b.id), [...SITE_BLOCK_IDS]);
eq('vacío: estilo y colores por defecto', [empty.style, empty.primaryColor, empty.accentColor], ['finca', '#3F5B3A', '#B8791F']);
eq('vacío: siempre tres frases', empty.values.length, 3);

const dirty = readSite({
  style: 'neón',
  primaryColor: 'red',
  accentColor: '#abcdef',
  tabs: [
    { id: 'contacto', name: '  Dónde   estamos ', visible: false },
    { id: 'inicio', name: 'Portada', visible: false },
    { id: 'tour-del-queso', name: 'Tour del queso' },
    { id: 'tour-del-queso', name: 'Repetida' },
    { id: 'admin', name: 'Reservada' },
    { id: 'Con Espacios', name: 'Inválida' },
  ],
  blocks: [{ id: 'visita', visible: false }, { id: 'inventado' }, { id: 'visita' }],
  highlightTabId: 'tour-del-queso',
  hero: { title: 'x'.repeat(500), imageUrl: 'javascript:alert(1)' },
  pages: {
    'tour-del-queso': {
      title: 'Tour',
      text: 'Uno\r\n\r\nDos',
      images: ['https://a.supabase.co/x.jpg', 'ftp://malo', 'data:image/png;base64,AAAA', 42],
      rows: [{ name: 'Adulto', price: '₡8 000' }, { name: '', price: '₡1' }],
      buttonKind: 'transferir',
    },
    huerfana: { title: 'No tiene pestaña' },
  },
  contact: { mapsUrl: 'maps.google.com/x', hours: [{ days: 'Lunes', hours: '8–5' }, {}] },
})!;
eq('estilo desconocido → el primero', dirty.style, 'finca');
eq('color inválido → el de fábrica; el válido se respeta', [dirty.primaryColor, dirty.accentColor], ['#3F5B3A', '#abcdef']);
eq('pestañas: Inicio sube de primera, sin repetidas, reservadas ni ids inválidos', dirty.tabs.map((t) => t.id), ['inicio', 'contacto', 'tour-del-queso', 'menu', 'historia']);
eq('Inicio no se puede apagar', dirty.tabs[0].visible, true);
eq('el nombre se limpia de espacios', dirty.tabs[1].name, 'Dónde estamos');
eq('bloques: los conocidos una vez, en su orden, y se completan los que faltan', dirty.blocks.map((b) => `${b.id}:${b.visible}`), ['visita:false', 'portada:true', 'valores:true', 'destacados:true', 'pestana:true']);
eq('el título se recorta', dirty.hero.title.length, SITE_LIMITS.title);
eq('una foto que no es http(s) se descarta', dirty.hero.imageUrl, '');
eq('fotos de la pestaña: solo direcciones http(s)', dirty.pages['tour-del-queso'].images, ['https://a.supabase.co/x.jpg']);
eq('renglones sin nombre se descartan', dirty.pages['tour-del-queso'].rows, [{ name: 'Adulto', price: '₡8 000' }]);
eq('botón desconocido → sin botón', dirty.pages['tour-del-queso'].buttonKind, 'none');
eq('solo hay contenido de pestañas que existen', Object.keys(dirty.pages).sort(), ['historia', 'tour-del-queso']);
eq('pestaña destacada válida se conserva', dirty.highlightTabId, 'tour-del-queso');
eq('enlace de mapa sin http se descarta', dirty.contact.mapsUrl, '');
eq('horario: renglones vacíos fuera', dirty.contact.hours, [{ days: 'Lunes', hours: '8–5' }]);
eq('leer dos veces da lo mismo', readSite(dirty), dirty);

const many = readSite({ tabs: Array.from({ length: 12 }, (_, i) => ({ id: `propia-${i}`, name: `Propia ${i}` })) })!;
eq('tope de pestañas propias', many.tabs.filter((t) => t.kind === 'libre').length, SITE_LIMITS.customTabs);
eq('destacar una pestaña que no existe → ninguna', readSite({ highlightTabId: 'fantasma' })!.highlightTabId, '');

// ── defaultSite ──
const legacy = defaultSite({
  name: 'Café El Roble',
  theme: { primaryColor: '#14532D', accentColor: '#D97706', heroImageUrl: 'https://x.supabase.co/hero.jpg' },
  hero: { tagline: 'El café del barrio', subtagline: 'Desayunos todo el día', badge: 'Desde 2014' },
  about: { title: 'Un café para quedarse', paragraph1: 'Abrimos en una casa vieja.', paragraph2: 'Tostamos aquí.', images: ['https://x.supabase.co/1.jpg'] },
});
eq('toma los colores de la marca', [legacy.primaryColor, legacy.accentColor], ['#14532D', '#D97706']);
eq('toma la portada', legacy.hero, { eyebrow: 'Desde 2014', title: 'El café del barrio', text: 'Desayunos todo el día', imageUrl: 'https://x.supabase.co/hero.jpg' });
eq('«Nosotros» pasa a ser la historia', [legacy.pages.historia.title, legacy.pages.historia.text, legacy.pages.historia.images.length], ['Un café para quedarse', 'Abrimos en una casa vieja.\n\nTostamos aquí.', 1]);
eq('con historia: la pestaña se ve y el inicio la destaca', [visibleTabs(legacy).map((t) => t.id), legacy.highlightTabId], [['inicio', 'menu', 'historia', 'contacto'], 'historia']);
const bare = defaultSite({ name: 'Nuevo' });
eq('sin nada: sin pestaña de historia ni destacada', [visibleTabs(bare).map((t) => t.id), bare.highlightTabId], [['inicio', 'menu', 'contacto'], '']);

// ── Utilidades ──
eq('dirección de cada pestaña', [
  tabHref('/cafe', { id: 'inicio', kind: 'inicio' }), tabHref('/cafe', { id: 'menu', kind: 'menu' }),
  tabHref('/cafe', { id: 'historia', kind: 'historia' }), tabHref('/cafe', { id: 'tour', kind: 'libre' }),
], ['/cafe', '/cafe/menu', '/cafe/p/historia', '/cafe/p/tour']);
eq('id desde el nombre: sin tildes ni espacios', tabIdFromName('Tour del Queso ñandú', []), 'tour-del-queso-nandu');
eq('id repetido o reservado: lleva número', [tabIdFromName('Menú', []), tabIdFromName('Pizzas', ['pizzas', 'pizzas-2'])], ['menu-2', 'pizzas-3']);
eq('nombre sin letras: id genérico', tabIdFromName('¡¡!!', []), 'pestana');
eq('isHttpUrl', [isHttpUrl('https://a.b/c'), isHttpUrl('http://a.b'), isHttpUrl('javascript:x'), isHttpUrl('https://a.b/"onload'), isHttpUrl(5)], [true, true, false, false, false]);
eq('párrafos', paragraphs('Uno\n\nDos\nTres\n\n\n'), ['Uno', 'Dos', 'Tres']);
eq('texto legible sobre el color', [readableOn('#14532D'), readableOn('#FFD166'), readableOn('#FFFFFF')], ['#FFFFFF', '#1F1A17', '#1F1A17']);
eq('WhatsApp con formato', [formatWhatsapp('50688001234'), formatWhatsapp('14155550100')], ['+506 8800-1234', '+14155550100']);

// ── Colores del negocio usados como texto ──
const contrastOnWhite = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 1.05 / (0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255) + 0.05);
};
eq('un color que ya se lee no cambia', [textTone('#14532D'), textTone('#7C2D12'), textTone('#000000')], ['#14532D', '#7C2D12', '#000000']);
const pink = textTone('#E9A0BC');
eq('un rosado claro se oscurece hasta leerse', [pink !== '#E9A0BC', contrastOnWhite(pink) >= 4.5, contrastOnWhite(pink) < 5], [true, true, true]);
const pinkN = parseInt(pink.slice(1), 16);
eq('y sigue siendo rosado (rojo > azul > verde)', [(pinkN >> 16) > (pinkN & 255), (pinkN & 255) > ((pinkN >> 8) & 255)], [true, true]);
eq('amarillo, blanco y gris claro también llegan al contraste', ['#FFD166', '#FFFFFF', '#D4D4D4'].map((c) => contrastOnWhite(textTone(c)) >= 4.5), [true, true, true]);

// ── Productos del inicio ──
const prod = (id: string, featured: boolean, image: string) => ({ id, featured, image });
eq('filas completas: 5 → 4, 9 → 8, 3 → 3', [fullRows(5, 8), fullRows(9, 8), fullRows(3, 8)], [4, 8, 3]);
eq('con destacados: solo esos, aunque no tengan foto', homeProducts([prod('a', true, ''), prod('b', false, 'x.jpg'), prod('c', true, 'y.jpg')], 8),
  { items: [prod('a', true, ''), prod('c', true, 'y.jpg')], fallback: false });
eq('sin destacados: los que tienen foto, cada foto una vez', homeProducts([prod('a', false, ''), prod('b', false, 'x.jpg'), prod('c', false, 'x.jpg'), prod('d', false, 'y.jpg')], 8),
  { items: [prod('b', false, 'x.jpg'), prod('d', false, 'y.jpg')], fallback: true });
eq('sin destacados y con muchas fotos: filas completas', homeProducts(Array.from({ length: 11 }, (_, i) => prod(String(i), false, `${i}.jpg`)), 8).items.length, 8);
eq('sin destacados ni fotos: nada', homeProducts([prod('a', false, '')], 8), { items: [], fallback: true });

if (failed) {
  console.log(`\n${failed} fallo(s)`);
  process.exit(1);
}
