"use client";

import { useEffect } from "react";

/**
 * Registra la visita a la página del negocio (la ve el superadmin en Actividad). La página se sirve
 * de caché y por eso ya no puede anotarla el servidor al pintarla: lo avisa el navegador al cargar.
 */
export default function VisitBeacon({ slug, path }: { slug: string; path: string }) {
  useEffect(() => {
    const body = JSON.stringify({ slug, path });
    try {
      if (navigator.sendBeacon?.("/api/public/visit", new Blob([body], { type: "application/json" }))) return;
    } catch {
      // Sin sendBeacon se intenta con fetch.
    }
    fetch("/api/public/visit", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
  }, [slug, path]);
  return null;
}
