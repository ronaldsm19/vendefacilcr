"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { colones, type SiteBusiness, type SiteMenuGroup, type SiteProduct } from "@/lib/sitePage";
import ProductSheet, { trackProductClick } from "./ProductSheet";
import SiteImg from "./SiteImg";
import { useSitePreview } from "./TabLink";

/** Sin tildes ni mayúsculas, para que «cafe» encuentre «Café». */
function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

const PHOTO_GRID = 8;

/**
 * El menú del negocio: algunas fotos arriba y después todo en lista, agrupado por sección y
 * categoría, con buscador y accesos directos a cada categoría. La lista va en texto a propósito:
 * carga de una vez aunque el negocio tenga cientos de productos, y las fotos se piden solo al
 * abrir un producto.
 */
export default function MenuView({
  products, groups, business, intro, note,
}: {
  products: SiteProduct[];
  groups: SiteMenuGroup[];
  business: Pick<SiteBusiness, "name" | "whatsapp">;
  intro: string;
  note: string;
}) {
  const inPreview = useSitePreview() !== null;
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<SiteProduct | null>(null);

  // La barra de búsqueda se pega justo debajo de la cabecera, que cambia de alto entre celular y computadora.
  useEffect(() => {
    const root = anchor?.closest<HTMLElement>(".st-root");
    const head = root?.querySelector<HTMLElement>(".st-head");
    if (!root || !head) return;
    const sync = () => root.style.setProperty("--cab", `${head.offsetHeight}px`);
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(head);
    return () => observer.disconnect();
  }, [anchor]);

  const q = fold(query.trim());
  const byCategory = useMemo(() => {
    const map = new Map<string, SiteProduct[]>();
    for (const p of products) {
      if (q && !fold(`${p.name} ${p.description} ${p.category}`).includes(q)) continue;
      const list = map.get(p.category);
      if (list) list.push(p);
      else map.set(p.category, [p]);
    }
    return map;
  }, [products, q]);

  const shown = groups
    .map((g) => ({ ...g, categories: g.categories.filter((c) => byCategory.has(c)) }))
    .filter((g) => g.categories.length > 0);
  const categories = shown.flatMap((g) => g.categories);
  const photos = useMemo(() => {
    // Dos presentaciones del mismo producto suelen compartir foto: cada foto sale una sola vez.
    const seen = new Set<string>();
    const withPhoto = [...products.filter((p) => p.featured), ...products.filter((p) => !p.featured)]
      .filter((p) => p.image && !seen.has(p.image) && seen.add(p.image));
    const featured = withPhoto.filter((p) => p.featured);
    const list = featured.length >= 4 ? featured : withPhoto;
    const n = Math.min(list.length, PHOTO_GRID);
    return list.slice(0, n - (n % 4));
  }, [products]);

  const openProduct = useCallback((p: SiteProduct) => {
    setOpen(p);
    if (!inPreview) trackProductClick(p.id);
  }, [inPreview]);
  const catId = (c: string) => `cat-${categories.indexOf(c)}`;
  const goTo = (c: string) => anchor?.querySelector(`#${catId(c)}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

  if (products.length === 0) {
    return <div className="st-w" ref={setAnchor}><p className="st-vacio">Pronto vas a encontrar aquí nuestro menú.</p></div>;
  }

  return (
    <div ref={setAnchor}>
      {!q && (intro || photos.length >= 4) && (
        <section className="st-blo" style={{ paddingBottom: 30 }}>
          <div className="st-w">
            {intro && <p className="st-intro" style={{ marginTop: 0 }}>{intro}</p>}
            {photos.length >= 4 && (
              <>
                <h3 className="st-sub" style={intro ? undefined : { marginTop: 0 }}>Algunos de nuestros productos</h3>
                <div className="st-platos">
                  {photos.map((p) => (
                    <button key={p.id} type="button" className="st-plato" onClick={() => openProduct(p)}>
                      <SiteImg src={p.image} alt="" sizes="(max-width: 760px) 50vw, 250px" />
                      {p.name}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </section>
      )}

      <div className="st-filtro">
        <div className="st-w">
          <input
            className="st-buscar"
            type="search"
            placeholder="Buscar en el menú…"
            aria-label="Buscar en el menú"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {categories.length > 1 && (
            <div className="st-chips">
              {categories.map((c) => <button key={c} type="button" onClick={() => goTo(c)}>{c}</button>)}
            </div>
          )}
        </div>
      </div>

      {shown.length === 0 && <p className="st-vacio">No hay nada en el menú con «{query.trim()}».</p>}
      {shown.map((g, i) => (
        <section key={g.id} className={`st-grupo${i % 2 === 1 ? " st-papel" : ""}`}>
          <div className="st-w">
            {g.name && <h2 className="st-grupo-t">{g.name}</h2>}
            <div className="st-cols">
              {g.categories.map((c) => (
                <div key={c} className="st-cat" id={catId(c)}>
                  <h3>{c}</h3>
                  {(byCategory.get(c) ?? []).map((p) => (
                    <button key={p.id} type="button" className="st-it" onClick={() => openProduct(p)}>
                      <b>{p.name}</b>
                      <span className="st-pr">{colones(p.price)}{p.soldBy === "kg" ? " / kg" : ""}</span>
                      {p.description && <i>{p.description}</i>}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </section>
      ))}

      {note && <div className="st-w"><p className="st-nota">{note}</p></div>}
      {open && <ProductSheet key={open.id} product={open} business={business} anchor={anchor} onClose={() => setOpen(null)} />}
    </div>
  );
}
