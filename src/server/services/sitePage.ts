/**
 * Arma todo lo que la página pública de un negocio necesita para pintarse: datos del negocio, la
 * configuración de la página y el menú ya agrupado. Lo usan las tres rutas públicas (inicio, menú
 * y pestañas) y el editor del panel, que así muestra en la vista previa exactamente lo mismo.
 */
import { revalidatePath } from "next/cache";
import { connectToDatabase } from "@/lib/mongodb";
import { Tenant } from "@/models/Tenant";
import { Product } from "@/models/Product";
import { SiteSettings } from "@/models/SiteSettings";
import { getCategoryOrder } from "@/server/services/categories";
import { ensureExtrasMigrated } from "@/server/services/productExtras";
import { normalizeExtras } from "@/lib/pricing";
import { orderCategories } from "@/lib/categories";
import { OTHER_SECTION_ID, categorySectionMap, readSections, sectionOfCategory, visibleSections } from "@/lib/sections";
import {
  defaultSite, isHttpUrl, readSite, tabHref,
  type SiteBusiness, type SiteConfig, type SiteData, type SiteMenuGroup, type SiteProduct,
} from "@/lib/sitePage";

interface TenantLean {
  _id: unknown;
  slug: string;
  name: string;
  status?: string;
  logoUrl?: string;
  whatsappNumber?: string;
  instagram?: string;
  facebook?: string;
  tiktok?: string;
  youtube?: string;
  sections?: unknown;
  theme?: { primaryColor?: string; accentColor?: string; heroImageUrl?: string };
}

const TENANT_FIELDS = "slug name status logoUrl whatsappNumber instagram facebook tiktok youtube sections theme";

export type SiteLoad =
  | { status: "missing" }
  | { status: "inactive"; name: string }
  | { status: "ok"; data: SiteData; hasDraft: boolean; isPublished: boolean };

/** Las redes se guardan tal como el dueño las escribió: solo se enlazan si son una dirección completa. */
function link(v: string | undefined): string {
  const s = (v ?? "").trim();
  return isHttpUrl(s) ? s : "";
}

async function loadProducts(tenantId: string): Promise<SiteProduct[]> {
  await ensureExtrasMigrated(tenantId);
  // Los de precio libre (cada pieza vale distinto) se venden solo en la caja: no van a la página.
  const docs = await Product.find({ tenantId, available: true, soldBy: { $ne: "libre" } })
    .select("name description price soldBy extras image images category featured offers delivery deliveryNote")
    .sort({ createdAt: 1 })
    .lean<Array<Record<string, unknown>>>();
  return docs.map((p) => ({
    id: String(p._id),
    name: String(p.name ?? ""),
    description: String(p.description ?? ""),
    price: Number(p.price) || 0,
    soldBy: p.soldBy === "kg" ? "kg" : "unidad",
    image: typeof p.image === "string" ? p.image : "",
    images: Array.isArray(p.images) ? p.images.filter((x): x is string => typeof x === "string" && x !== "") : [],
    category: String(p.category ?? ""),
    featured: p.featured === true,
    extras: (normalizeExtras(p.extras) ?? []).map((e) => ({ name: e.name, price: e.price })),
    offers: (Array.isArray(p.offers) ? p.offers : [])
      .map((o) => ({ qty: Number((o as { qty?: unknown }).qty), price: Number((o as { price?: unknown }).price) }))
      .filter((o) => o.qty > 0 && o.price >= 0),
    delivery: p.delivery === true,
    deliveryNote: typeof p.deliveryNote === "string" ? p.deliveryNote : "",
  }));
}

/** Agrupa el menú por sección del negocio; sin secciones queda un solo grupo sin nombre. */
async function buildGroups(tenant: TenantLean, products: SiteProduct[]): Promise<SiteMenuGroup[]> {
  const catOrder = await getCategoryOrder(String(tenant._id)).catch(() => []);
  const sections = readSections(tenant.sections);
  if (sections.length === 0) {
    const categories = orderCategories(catOrder, products.map((p) => p.category));
    return categories.length ? [{ id: OTHER_SECTION_ID, name: "", categories }] : [];
  }
  const map = categorySectionMap(sections, catOrder);
  const sectionOf = (p: SiteProduct) => sectionOfCategory(map, p.category);
  return visibleSections(sections, products.map(sectionOf)).map((s) => ({
    id: s.id,
    name: s.name,
    categories: orderCategories(catOrder, products.filter((p) => sectionOf(p) === s.id).map((p) => p.category)),
  }));
}

/**
 * `mode: "draft"` es para el editor: usa el borrador si lo hay. La página pública siempre usa
 * "published". Si la base falla, lanza: así la página pública en caché se queda con la última
 * versión buena en vez de guardar un «no existe».
 */
export async function loadSite(
  where: { slug: string } | { tenantId: string },
  mode: "published" | "draft" = "published",
): Promise<SiteLoad> {
  {
    await connectToDatabase();
    const tenant = await Tenant.findOne("slug" in where ? { slug: where.slug } : { _id: where.tenantId })
      .select(TENANT_FIELDS)
      .lean<TenantLean>();
    if (!tenant) return { status: "missing" };
    if (tenant.status !== "active") return { status: "inactive", name: tenant.name };

    const tenantId = String(tenant._id);
    const [products, settings] = await Promise.all([
      loadProducts(tenantId),
      SiteSettings.findOne({ tenantId }).select("hero about site siteDraft").lean<Record<string, unknown>>(),
    ]);
    const published = readSite(settings?.site);
    const draft = readSite(settings?.siteDraft);
    const fallback = (): SiteConfig =>
      defaultSite({
        name: tenant.name,
        theme: tenant.theme,
        hero: settings?.hero as never,
        about: settings?.about as never,
      });
    const site = (mode === "draft" ? draft ?? published : published) ?? fallback();

    const business: SiteBusiness = {
      slug: tenant.slug,
      name: tenant.name,
      logoUrl: tenant.logoUrl ?? "",
      whatsapp: (tenant.whatsappNumber ?? "").replace(/\D/g, ""),
      instagram: link(tenant.instagram),
      facebook: link(tenant.facebook),
      tiktok: link(tenant.tiktok),
      youtube: link(tenant.youtube),
    };
    return {
      status: "ok",
      data: { business, site, products, groups: await buildGroups(tenant, products) },
      hasDraft: draft !== null,
      isPublished: published !== null,
    };
  }
}

/** Tras publicar: la página pública se sirve de caché, así que hay que avisarle que cambió. */
export function revalidateSite(slug: string, sites: (SiteConfig | null)[]): void {
  const base = `/${slug}`;
  const paths = new Set([base, `${base}/menu`]);
  for (const site of sites) for (const tab of site?.tabs ?? []) paths.add(tabHref(base, tab));
  for (const path of paths) revalidatePath(path);
}
