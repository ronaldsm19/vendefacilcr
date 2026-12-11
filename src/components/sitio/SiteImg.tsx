import Image from "next/image";

/** Los mismos orígenes que next.config.ts deja optimizar; cualquier otra foto se muestra tal cual. */
const OPTIMIZABLE = /^https:\/\/(images\.unsplash\.com|[a-z0-9-]+\.supabase\.co)\//;

/** Foto dentro de un marco con proporción fija (la proporción la pone la clase del lugar donde va). */
export default function SiteImg({
  src, alt, sizes, priority = false, className = "",
}: {
  src: string;
  alt: string;
  /** Ancho que ocupa en pantalla, para que el navegador pida el tamaño justo. */
  sizes: string;
  priority?: boolean;
  className?: string;
}) {
  return (
    <div className={`st-foto ${className}`}>
      {OPTIMIZABLE.test(src) ? (
        <Image src={src} alt={alt} fill sizes={sizes} priority={priority} />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- foto de un origen que next/image no tiene permitido
        <img src={src} alt={alt} loading={priority ? "eager" : "lazy"} decoding="async" />
      )}
    </div>
  );
}
