/**
 * Lo común de las tres rutas públicas de la página de un negocio (`/<negocio>`, `/<negocio>/menu`
 * y `/<negocio>/p/<pestaña>`): cargar los datos una sola vez por pedido, armar el título para el
 * navegador y para cuando se comparte el enlace, y pintar la pestaña.
 */
import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import StoreUnavailable from "@/components/StoreUnavailable";
import { loadSite } from "@/server/services/sitePage";
import { visibleTabs } from "@/lib/sitePage";
import SiteView from "./SiteView";
import VisitBeacon from "./VisitBeacon";

const loadPublicSite = cache((slug: string) => loadSite({ slug }));

/** `tabId` nulo = la pestaña de inicio. Devuelve null si esa pestaña no existe o está oculta. */
async function resolve(slug: string, tabId: string | null) {
  const load = await loadPublicSite(slug);
  if (load.status !== "ok") return { load, tab: null };
  const tabs = visibleTabs(load.data.site);
  const tab = tabId === null ? tabs[0] : tabs.find((t) => t.id === tabId && t.kind !== "inicio");
  return { load, tab: tab ?? null };
}

export async function siteMetadata(slug: string, tabId: string | null): Promise<Metadata> {
  const { load, tab } = await resolve(slug, tabId);
  if (load.status !== "ok" || !tab) return {};
  const { business, site } = load.data;
  const title = tab.kind === "inicio" ? business.name : `${tab.name} · ${business.name}`;
  const description = site.hero.text || `${business.name}: menú, horario y contacto.`;
  return {
    title,
    description,
    openGraph: { title, description, ...(site.hero.imageUrl ? { images: [site.hero.imageUrl] } : {}) },
  };
}

export async function SiteRoute({ slug, tabId }: { slug: string; tabId: string | null }) {
  const { load, tab } = await resolve(slug, tabId);
  if (load.status === "missing") notFound();
  if (load.status === "inactive") return <StoreUnavailable name={load.name} />;
  if (!tab) notFound();
  const base = `/${slug}`;
  return (
    <>
      <SiteView data={load.data} tabId={tab.id} base={base} />
      <VisitBeacon slug={slug} path={tab.kind === "inicio" ? base : tab.kind === "menu" ? `${base}/menu` : `${base}/p/${tab.id}`} />
    </>
  );
}
