import type { Metadata } from "next";
import { SiteRoute, siteMetadata } from "@/components/sitio/siteRoute";

// La página se guarda en caché y se rearma sola a lo sumo una vez por minuto; al publicar desde el
// editor se refresca de inmediato (revalidateSite). Sin lista de negocios al compilar: cada una se
// arma la primera vez que alguien la visita.
export const revalidate = 60;
export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ tenant: string; pagina: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tenant, pagina } = await params;
  return siteMetadata(tenant, pagina);
}

/** «Nuestra historia», «Contacto» y las pestañas propias de cada negocio. */
export default async function TenantTabPage({ params }: Props) {
  const { tenant, pagina } = await params;
  return <SiteRoute slug={tenant} tabId={pagina} />;
}
