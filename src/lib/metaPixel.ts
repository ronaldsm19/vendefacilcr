/**
 * El píxel de Meta (Facebook e Instagram) de Ennea: mide las visitas al landing y los clics a WhatsApp
 * para que las campañas de anuncios sepan a quién le sirvió el anuncio. Solo va en el landing; las
 * tiendas de los negocios y los paneles no lo cargan.
 *
 * El identificador es público (viaja en la página). Va fijo acá para que haya un solo lugar donde
 * cambiarlo, igual que el WhatsApp en lib/contacto.
 */
export const META_PIXEL_ID = "3555585594618991";

type PixelEnv = { NODE_ENV?: string; VERCEL_ENV?: string; META_PIXEL?: string };

/**
 * El píxel solo se carga en el sitio publicado: ni `next dev` ni las vistas previas de Vercel mandan
 * visitas, para no ensuciar los números de las campañas con las pruebas. META_PIXEL=on lo enciende
 * en local para probarlo y META_PIXEL=off lo apaga en todo lado sin tocar el código.
 */
export function metaPixelEnabled(env: PixelEnv = process.env): boolean {
  if (env.META_PIXEL === "on") return true;
  if (env.META_PIXEL === "off") return false;
  return env.NODE_ENV === "production" && env.VERCEL_ENV !== "preview" && env.VERCEL_ENV !== "development";
}
