"use client";

import { useEffect } from "react";
import Script from "next/script";
import { META_PIXEL_ID } from "@/lib/metaPixel";

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
  }
}

// El código que entrega Meta, tal cual: carga fbevents.js, registra el píxel y cuenta la visita.
const PIXEL_SNIPPET = `!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}(window, document,'script',
'https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '${META_PIXEL_ID}');
fbq('track', 'PageView');`;

const WHATSAPP_LINK = 'a[href^="https://wa.me/"]';

/**
 * Píxel de Meta del landing. Cuenta la visita (PageView) y, como el landing no tiene formulario y todo
 * contacto es por WhatsApp, cuenta cada clic a WhatsApp como "Contact": es el evento con el que una
 * campaña puede buscar gente que escribe, no solo gente que entra.
 *
 * Quién decide si se carga es la página (metaPixelEnabled): acá ya se asume que sí.
 */
export default function MetaPixel() {
  useEffect(() => {
    // Un solo escucha para todos los botones de WhatsApp del landing. Se quita al salir de la página,
    // así los enlaces de WhatsApp de las tiendas de los negocios nunca cuentan como contacto de Ennea.
    const onClick = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target.closest(WHATSAPP_LINK) : null;
      if (target) window.fbq?.("track", "Contact");
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  return (
    <>
      <Script id="meta-pixel" strategy="afterInteractive">{PIXEL_SNIPPET}</Script>
      <noscript>
        {/* Respaldo de Meta para navegadores sin JavaScript: una imagen invisible de 1 px. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          height="1" width="1" alt="" style={{ display: "none" }}
          src={`https://www.facebook.com/tr?id=${META_PIXEL_ID}&ev=PageView&noscript=1`}
        />
      </noscript>
    </>
  );
}
