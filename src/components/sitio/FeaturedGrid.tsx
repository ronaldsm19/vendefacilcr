"use client";

import { useState } from "react";
import { colones, type SiteBusiness, type SiteProduct } from "@/lib/sitePage";
import ProductSheet, { trackProductClick } from "./ProductSheet";
import SiteImg from "./SiteImg";
import { useSitePreview } from "./TabLink";

/** Tarjetas de los productos destacados del inicio; al tocar una se abre la hoja del producto. */
export default function FeaturedGrid({
  products, business,
}: {
  products: SiteProduct[];
  business: Pick<SiteBusiness, "name" | "whatsapp">;
}) {
  const inPreview = useSitePreview() !== null;
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState<SiteProduct | null>(null);

  return (
    <div className="st-tarjetas" ref={setAnchor}>
      {products.map((p) => (
        <button
          key={p.id}
          type="button"
          className="st-tarjeta"
          onClick={() => { setOpen(p); if (!inPreview) trackProductClick(p.id); }}
        >
          {p.image
            ? <SiteImg src={p.image} alt="" sizes="(max-width: 760px) 50vw, 260px" />
            : <div className="st-foto st-vacia">{p.category}</div>}
          <div>
            <b>{p.name}</b>
            {p.description && <span>{p.description}</span>}
            <em>{colones(p.price)}{p.soldBy === "kg" ? " / kg" : ""}</em>
          </div>
        </button>
      ))}
      {open && <ProductSheet key={open.id} product={open} business={business} anchor={anchor} onClose={() => setOpen(null)} />}
    </div>
  );
}
