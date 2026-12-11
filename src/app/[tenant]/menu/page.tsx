import type { Metadata } from "next";
import { SiteRoute, siteMetadata } from "@/components/sitio/siteRoute";

// La página se guarda en caché y se rearma sola a lo sumo una vez por minuto; al publicar desde el
// editor se refresca de inmediato (revalidateSite). Sin lista de negocios al compilar: cada una se
// arma la primera vez que alguien la visita.
export const revalidate = 60;
export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ tenant: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return siteMetadata((await params).tenant, "menu");
}

/** Menú del negocio: todos sus productos, con buscador. */
export default async function TenantMenuPage({ params }: Props) {
  return <SiteRoute slug={(await params).tenant} tabId="menu" />;
}
