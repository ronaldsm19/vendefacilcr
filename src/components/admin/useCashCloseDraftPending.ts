"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { CASH_CLOSE_DRAFT_EVENT } from "@/lib/cashCloseDraft";

/**
 * Si la caja abierta tiene un cierre a medio llenar (guardado en el servidor), para marcarlo en el
 * menú. Pregunta al entrar, al cambiar de sección, al volver a la pestaña y cuando el cierre avisa
 * que guardó; no consulta por reloj. Si el usuario no tiene el cierre de caja, deja de preguntar.
 */
// El menú lateral y el botón del menú del teléfono lo usan a la vez: una sola consulta para los dos.
let inflight: Promise<Response> | null = null;
function fetchDraftStatus(): Promise<Response> {
  if (!inflight) {
    inflight = fetch("/api/admin/cash-session/draft", { cache: "no-store" });
    const done = () => { setTimeout(() => { inflight = null; }, 300); };
    inflight.then(done, done);
  }
  return inflight.then((r) => r.clone());
}

export function useCashCloseDraftPending(): boolean {
  const pathname = usePathname();
  const [pending, setPending] = useState(false);
  const [allowed, setAllowed] = useState(true);

  useEffect(() => {
    if (!allowed || pathname.endsWith("/admin/login")) return;
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetchDraftStatus();
        if (cancelled) return;
        if (res.status === 401 || res.status === 402 || res.status === 403) { setAllowed(false); setPending(false); return; }
        if (!res.ok) return;
        const d = await res.json();
        if (!cancelled) setPending(Boolean(d.pending));
      } catch {
        // sin conexión: se deja lo último que se supo
      }
    };
    load();
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    window.addEventListener(CASH_CLOSE_DRAFT_EVENT, load);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.removeEventListener(CASH_CLOSE_DRAFT_EVENT, load);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [pathname, allowed]);

  return pending;
}
