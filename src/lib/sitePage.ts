/**
 * La página pública de cada negocio (enneacr.com/<negocio>): qué pestañas tiene, qué bloques lleva
 * el inicio, los textos, las fotos y el estilo. Cada negocio la arma en Configuración → Página.
 *
 * Todo vive en un solo objeto (`SiteConfig`) guardado en SiteSettings: `site` es lo publicado y
 * `siteDraft` el borrador. `readSite` es la única puerta: valida y recorta lo que llega de la base o
 * de una petición, así las vistas nunca reciben un dato a medias. Un negocio que todavía no ha
 * tocado nada usa `defaultSite`, que arma la página con lo que ya tenía (colores, portada, nosotros).
 */

export const SITE_STYLES = ["finca", "barra", "barro"] as const;
export type SiteStyle = (typeof SITE_STYLES)[number];

/** Tonos neutros y letra de cada estilo. El color principal y el de detalle los pone el negocio. */
export const SITE_STYLE_INFO: Record<SiteStyle, { name: string; desc: string; swatch: [string, string, string] }> = {
  finca: { name: "Clásico", desc: "Fondo crema y títulos con serifa.", swatch: ["#FDFCF7", "#EFE7D6", "#3A2A1F"] },
  barra: { name: "Sobrio", desc: "Fondo blanco y contraste alto.", swatch: ["#FFFFFF", "#F2F0EB", "#17191E"] },
  barro: { name: "Cálido", desc: "Tonos tierra y títulos gruesos.", swatch: ["#FFFAF4", "#F5E6D8", "#43291F"] },
};

export type SiteTabKind = "inicio" | "menu" | "historia" | "contacto" | "libre";

export interface SiteTab {
  /** Fijo para las cuatro de la casa; en las propias sale del nombre al crearlas y ya no cambia (es parte de la dirección). */
  id: string;
  kind: SiteTabKind;
  name: string;
  visible: boolean;
}

export const SITE_BLOCK_IDS = ["portada", "valores", "destacados", "pestana", "visita"] as const;
export type SiteBlockId = (typeof SITE_BLOCK_IDS)[number];
export const SITE_BLOCK_NAMES: Record<SiteBlockId, string> = {
  portada: "Portada con foto",
  valores: "Tres frases del negocio",
  destacados: "Productos destacados",
  pestana: "Destacar una pestaña",
  visita: "Horario y cómo llegar",
};

export interface SiteBlock {
  id: SiteBlockId;
  visible: boolean;
}

export type SiteButtonKind = "none" | "whatsapp" | "menu";

/** Contenido de «Nuestra historia» y de cada pestaña propia. */
export interface SitePage {
  eyebrow: string;
  title: string;
  /** Párrafos separados por un renglón en blanco. */
  text: string;
  images: string[];
  /** Lista con precio (un tour, un taller, tamaños de pizza…). El precio es texto libre. */
  rows: { name: string; price: string }[];
  buttonKind: SiteButtonKind;
  buttonLabel: string;
  /** Mensaje que se abre en WhatsApp cuando el botón es de ese tipo. */
  buttonMessage: string;
}

export interface SiteConfig {
  style: SiteStyle;
  primaryColor: string;
  accentColor: string;
  hero: { eyebrow: string; title: string; text: string; imageUrl: string };
  values: { title: string; text: string }[];
  featuredTitle: string;
  blocks: SiteBlock[];
  /** Pestaña que el inicio destaca en el bloque «pestana». */
  highlightTabId: string;
  tabs: SiteTab[];
  pages: Record<string, SitePage>;
  contact: {
    address: string;
    mapsUrl: string;
    phone: string;
    email: string;
    hours: { days: string; hours: string }[];
    note: string;
  };
  menu: { intro: string; note: string };
}

export const SITE_LIMITS = {
  customTabs: 6,
  tabName: 28,
  eyebrow: 60,
  title: 90,
  heroText: 320,
  text: 1800,
  valueTitle: 40,
  valueText: 160,
  images: 6,
  rows: 14,
  rowName: 60,
  rowPrice: 24,
  buttonLabel: 32,
  buttonMessage: 160,
  address: 200,
  phone: 30,
  email: 80,
  hours: 7,
  hoursText: 40,
  note: 200,
  menuIntro: 300,
  url: 500,
} as const;

const FIXED_TABS: { id: string; kind: SiteTabKind; name: string }[] = [
  { id: "inicio", kind: "inicio", name: "Inicio" },
  { id: "menu", kind: "menu", name: "Menú" },
  { id: "historia", kind: "historia", name: "Nuestra historia" },
  { id: "contacto", kind: "contacto", name: "Contacto" },
];
const FIXED_IDS = new Set(FIXED_TABS.map((t) => t.id));
/** No se pueden usar como dirección de una pestaña propia. */
const RESERVED_IDS = new Set([...FIXED_IDS, "admin", "p", "api"]);
const TAB_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export const EMPTY_PAGE: SitePage = {
  eyebrow: "", title: "", text: "", images: [], rows: [], buttonKind: "none", buttonLabel: "", buttonMessage: "",
};

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "";
}

/** Una sola línea: sin saltos de renglón. */
function line(v: unknown, max: number): string {
  return str(v, max * 2).replace(/\s+/g, " ").slice(0, max);
}

/** Solo direcciones http(s) completas: es lo que se pone en `src` y `href`. */
export function isHttpUrl(v: unknown): v is string {
  if (typeof v !== "string" || v.length > SITE_LIMITS.url || /[\s"'<>`]/.test(v)) return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function url(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : "";
  return isHttpUrl(s) ? s : "";
}

function hex(v: unknown, fallback: string): string {
  return typeof v === "string" && HEX_RE.test(v) ? v : fallback;
}

/** Convierte un nombre en la parte de la dirección de una pestaña propia: «Tour del queso» → `tour-del-queso`. */
export function tabIdFromName(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base = name
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "pestana";
  let id = base;
  for (let n = 2; used.has(id) || RESERVED_IDS.has(id); n++) id = `${base}-${n}`;
  return id;
}

function readPage(raw: unknown): SitePage {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const kind = r.buttonKind === "whatsapp" || r.buttonKind === "menu" ? r.buttonKind : "none";
  return {
    eyebrow: line(r.eyebrow, SITE_LIMITS.eyebrow),
    title: line(r.title, SITE_LIMITS.title),
    text: str(r.text, SITE_LIMITS.text),
    images: (Array.isArray(r.images) ? r.images : []).map(url).filter(Boolean).slice(0, SITE_LIMITS.images),
    rows: (Array.isArray(r.rows) ? r.rows : [])
      .map((x) => {
        const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
        return { name: line(o.name, SITE_LIMITS.rowName), price: line(o.price, SITE_LIMITS.rowPrice) };
      })
      .filter((x) => x.name)
      .slice(0, SITE_LIMITS.rows),
    buttonKind: kind,
    buttonLabel: line(r.buttonLabel, SITE_LIMITS.buttonLabel),
    buttonMessage: line(r.buttonMessage, SITE_LIMITS.buttonMessage),
  };
}

/**
 * Valida y normaliza una configuración. Devuelve null si no hay nada que leer. Siempre deja las
 * cuatro pestañas de la casa (con «Inicio» de primera y a la vista) y los cinco bloques del inicio.
 */
export function readSite(raw: unknown): SiteConfig | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;

  // Pestañas: las de la casa una sola vez, las propias con id válido y sin repetir.
  const tabs: SiteTab[] = [];
  const seen = new Set<string>();
  let custom = 0;
  for (const t of Array.isArray(r.tabs) ? r.tabs : []) {
    const o = obj(t);
    const id = typeof o.id === "string" ? o.id : "";
    if (!id || seen.has(id)) continue;
    const fixed = FIXED_TABS.find((f) => f.id === id);
    if (!fixed && (!TAB_ID_RE.test(id) || RESERVED_IDS.has(id) || custom >= SITE_LIMITS.customTabs)) continue;
    if (!fixed) custom++;
    seen.add(id);
    tabs.push({
      id,
      kind: fixed ? fixed.kind : "libre",
      name: line(o.name, SITE_LIMITS.tabName) || (fixed ? fixed.name : "Pestaña"),
      visible: id === "inicio" ? true : o.visible !== false,
    });
  }
  for (const f of FIXED_TABS) if (!seen.has(f.id)) tabs.push({ ...f, visible: f.id !== "historia" });
  tabs.sort((a, b) => Number(b.id === "inicio") - Number(a.id === "inicio"));

  const blocks: SiteBlock[] = [];
  for (const b of Array.isArray(r.blocks) ? r.blocks : []) {
    const o = obj(b);
    const id = SITE_BLOCK_IDS.find((x) => x === o.id);
    if (id && !blocks.some((x) => x.id === id)) blocks.push({ id, visible: o.visible !== false });
  }
  for (const id of SITE_BLOCK_IDS) if (!blocks.some((x) => x.id === id)) blocks.push({ id, visible: true });

  const rawPages = obj(r.pages);
  const pages: Record<string, SitePage> = {};
  for (const t of tabs) if (t.kind === "historia" || t.kind === "libre") pages[t.id] = readPage(rawPages[t.id]);

  const hero = obj(r.hero);
  const contact = obj(r.contact);
  const menu = obj(r.menu);
  const values = (Array.isArray(r.values) ? r.values : []).slice(0, 3).map((v) => {
    const o = obj(v);
    return { title: line(o.title, SITE_LIMITS.valueTitle), text: line(o.text, SITE_LIMITS.valueText) };
  });
  while (values.length < 3) values.push({ title: "", text: "" });

  const highlight = typeof r.highlightTabId === "string" && pages[r.highlightTabId] ? r.highlightTabId : "";

  return {
    style: SITE_STYLES.find((s) => s === r.style) ?? "finca",
    primaryColor: hex(r.primaryColor, "#3F5B3A"),
    accentColor: hex(r.accentColor, "#B8791F"),
    hero: {
      eyebrow: line(hero.eyebrow, SITE_LIMITS.eyebrow),
      title: line(hero.title, SITE_LIMITS.title),
      text: str(hero.text, SITE_LIMITS.heroText),
      imageUrl: url(hero.imageUrl),
    },
    values,
    featuredTitle: line(r.featuredTitle, SITE_LIMITS.valueTitle) || "Lo más pedido",
    blocks,
    highlightTabId: highlight,
    tabs,
    pages,
    contact: {
      address: str(contact.address, SITE_LIMITS.address),
      mapsUrl: url(contact.mapsUrl),
      phone: line(contact.phone, SITE_LIMITS.phone),
      email: line(contact.email, SITE_LIMITS.email),
      hours: (Array.isArray(contact.hours) ? contact.hours : [])
        .map((h) => {
          const o = obj(h);
          return { days: line(o.days, SITE_LIMITS.hoursText), hours: line(o.hours, SITE_LIMITS.hoursText) };
        })
        .filter((h) => h.days || h.hours)
        .slice(0, SITE_LIMITS.hours),
      note: str(contact.note, SITE_LIMITS.note),
    },
    menu: { intro: str(menu.intro, SITE_LIMITS.menuIntro), note: str(menu.note, SITE_LIMITS.note) },
  };
}

/** Lo que el negocio ya tenía antes de existir esta página (Configuración → Marca, Portada y Nosotros). */
export interface LegacySiteSource {
  name: string;
  theme?: { primaryColor?: string; accentColor?: string; heroImageUrl?: string } | null;
  hero?: { tagline?: string; subtagline?: string; badge?: string } | null;
  about?: { title?: string; paragraph1?: string; paragraph2?: string; images?: string[] } | null;
}

/** La página de un negocio que todavía no ha configurado nada: se arma con lo que ya tenía. */
export function defaultSite(src: LegacySiteSource): SiteConfig {
  const about = src.about ?? {};
  const aboutText = [about.paragraph1, about.paragraph2].map((p) => (p ?? "").trim()).filter(Boolean).join("\n\n");
  const hasStory = Boolean(aboutText || (about.images ?? []).length);
  const site = readSite({
    style: "finca",
    primaryColor: src.theme?.primaryColor,
    accentColor: src.theme?.accentColor,
    hero: {
      eyebrow: src.hero?.badge,
      title: src.hero?.tagline,
      text: src.hero?.subtagline,
      imageUrl: src.theme?.heroImageUrl,
    },
    tabs: FIXED_TABS.map((t) => ({ ...t, visible: t.id === "historia" ? hasStory : true })),
    pages: { historia: { title: about.title, text: aboutText, images: about.images } },
    highlightTabId: hasStory ? "historia" : "",
  });
  // readSite solo devuelve null si no recibe un objeto.
  return site as SiteConfig;
}

export function isFixedTab(id: string): boolean {
  return FIXED_IDS.has(id);
}

export function visibleTabs(site: SiteConfig): SiteTab[] {
  return site.tabs.filter((t) => t.visible);
}

/** Dirección de una pestaña dentro de la página del negocio (`base` = `/<negocio>`). */
export function tabHref(base: string, tab: Pick<SiteTab, "id" | "kind">): string {
  if (tab.kind === "inicio") return base || "/";
  if (tab.kind === "menu") return `${base}/menu`;
  return `${base}/p/${tab.id}`;
}

export function paragraphs(text: string): string[] {
  return text.split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean);
}

/** Blanco u oscuro, lo que se lea mejor encima de `hexColor`. */
export function readableOn(hexColor: string): string {
  const n = parseInt(hexColor.slice(1), 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.45 ? "#1F1A17" : "#FFFFFF";
}

/** Luminancia relativa (WCAG) de un color «#RRGGBB». */
function luminance(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Contraste contra blanco que debe alcanzar un color del negocio para usarse en textos (WCAG AA). */
const TEXT_CONTRAST = 4.5;

/**
 * El mismo color, oscurecido lo necesario para leerse como texto sobre los fondos claros de la página
 * (precios, textos pequeños). Conserva el tono: un rosado claro pasa a un rosado profundo, no a gris.
 * Un color que ya se lee bien vuelve igual.
 */
export function textTone(hexColor: string): string {
  const n = parseInt(hexColor.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const contrast = (cr: number, cg: number, cb: number) => 1.05 / (luminance(cr, cg, cb) + 0.05);
  if (contrast(r, g, b) >= TEXT_CONTRAST) return hexColor;

  // A HSL, para bajar solo la luminosidad.
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
  let l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const h = d === 0 ? 0 : max === R ? ((G - B) / d + 6) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  const rgb = (light: number): [number, number, number] => {
    const c = (1 - Math.abs(2 * light - 1)) * s, x = c * (1 - Math.abs((h % 2) - 1)), m = light - c / 2;
    const [r1, g1, b1] = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
    return [Math.round((r1 + m) * 255), Math.round((g1 + m) * 255), Math.round((b1 + m) * 255)];
  };
  let out = rgb(l);
  while (l > 0 && contrast(...out) < TEXT_CONTRAST) {
    l = Math.max(0, l - 0.01);
    out = rgb(l);
  }
  return `#${out.map((c) => c.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

export function colones(n: number): string {
  return `₡${Math.round(n).toLocaleString("es-CR")}`;
}

/** «50688001234» → «+506 8800-1234». Otros números se muestran con el + adelante. */
export function formatWhatsapp(digits: string): string {
  const cr = /^506(\d{4})(\d{4})$/.exec(digits);
  return cr ? `+506 ${cr[1]}-${cr[2]}` : `+${digits}`;
}

export function whatsappLink(number: string, message: string): string {
  return `https://wa.me/${number.replace(/\D/g, "")}?text=${encodeURIComponent(message)}`;
}

// ── Lo que las vistas reciben ya armado desde el servidor ──────────────────────────────────────

export interface SiteBusiness {
  slug: string;
  name: string;
  logoUrl: string;
  whatsapp: string;
  instagram: string;
  facebook: string;
  tiktok: string;
  youtube: string;
}

export interface SiteProduct {
  id: string;
  name: string;
  description: string;
  price: number;
  soldBy: "unidad" | "kg";
  image: string;
  images: string[];
  category: string;
  featured: boolean;
  extras: { name: string; price: number }[];
  offers: { qty: number; price: number }[];
  delivery: boolean;
  deliveryNote: string;
}

/** Un grupo del menú: una sección del negocio (o uno solo sin nombre si no usa secciones). */
export interface SiteMenuGroup {
  id: string;
  name: string;
  categories: string[];
}

export interface SiteData {
  business: SiteBusiness;
  site: SiteConfig;
  products: SiteProduct[];
  groups: SiteMenuGroup[];
}

/** Cuántas tarjetas mostrar para llenar filas de 4 (2 en celular) sin dejar una sola al final. */
export function fullRows(count: number, max: number): number {
  const n = Math.min(count, max);
  return n >= 4 ? n - (n % 4) : n;
}

/** Título del bloque de productos del inicio cuando el negocio todavía no marcó destacados. */
export const HOME_FALLBACK_TITLE = "Algunos de nuestros productos";

/**
 * Los productos del bloque del inicio: los destacados del negocio y, si todavía no marcó ninguno, algunos
 * con foto (cada foto una sola vez) para que el inicio no quede vacío. `fallback` dice cuál de los dos fue.
 */
export function homeProducts<T extends { featured: boolean; image: string }>(products: T[], max: number): { items: T[]; fallback: boolean } {
  const featured = products.filter((p) => p.featured);
  if (featured.length > 0) return { items: featured.slice(0, fullRows(featured.length, max)), fallback: false };
  const seen = new Set<string>();
  const withPhoto = products.filter((p) => p.image && !seen.has(p.image) && seen.add(p.image));
  return { items: withPhoto.slice(0, fullRows(withPhoto.length, max)), fallback: true };
}
