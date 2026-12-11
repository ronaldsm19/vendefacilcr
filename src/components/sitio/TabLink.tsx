"use client";

import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import { tabHref, type SiteTab } from "@/lib/sitePage";

/**
 * En la página pública no existe (null) y las pestañas son enlaces normales. El editor del panel lo
 * provee para que, en la vista previa, tocar una pestaña cambie de vista sin salir del editor.
 */
export const SitePreviewContext = createContext<((tabId: string) => void) | null>(null);

export function useSitePreview() {
  return useContext(SitePreviewContext);
}

export default function TabLink({
  base, tab, className, current, children,
}: {
  base: string;
  tab: Pick<SiteTab, "id" | "kind">;
  className?: string;
  current?: boolean;
  children: ReactNode;
}) {
  const go = useSitePreview();
  const ref = useRef<HTMLAnchorElement>(null);
  const href = tabHref(base, tab);
  const aria = current ? ("page" as const) : undefined;

  // En celular las pestañas se deslizan de lado: la activa se deja a la vista.
  useEffect(() => {
    const el = ref.current;
    const nav = el?.parentElement;
    if (!current || !el || !nav || nav.scrollWidth <= nav.clientWidth) return;
    const left = el.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft;
    nav.scrollLeft = left - (nav.clientWidth - el.offsetWidth) / 2;
  }, [current]);

  if (go) {
    return (
      <a ref={ref} href={href} className={className} aria-current={aria} onClick={(e) => { e.preventDefault(); go(tab.id); }}>
        {children}
      </a>
    );
  }
  return <Link ref={ref} href={href} className={className} aria-current={aria}>{children}</Link>;
}
