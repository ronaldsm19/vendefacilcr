"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { offerLineTotal } from "@/lib/pricing";
import { colones, type SiteBusiness, type SiteProduct } from "@/lib/sitePage";
import { productOrderLink } from "@/lib/whatsappOrder";
import SiteImg from "./SiteImg";
import { useSitePreview } from "./TabLink";

/**
 * Hoja con el detalle de un producto: fotos, descripción, extras y cantidad, y el botón para
 * pedirlo por WhatsApp. Se monta dentro de .st-root (y no donde se abrió) para heredar los colores
 * del negocio sin quedar atrapada en el contenedor que mide el ancho de la página.
 */
export default function ProductSheet({
  product, business, anchor, onClose,
}: {
  product: SiteProduct;
  business: Pick<SiteBusiness, "name" | "whatsapp">;
  /** Cualquier elemento de la página: sirve para encontrar el .st-root donde se monta la hoja. */
  anchor: HTMLElement | null;
  onClose: () => void;
}) {
  const inPreview = useSitePreview() !== null;
  const [quantity, setQuantity] = useState(1);
  const [chosen, setChosen] = useState<string[]>([]);
  const closeRef = useRef<HTMLButtonElement>(null);
  const root = anchor?.closest<HTMLElement>(".st-root") ?? null;

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    // En la vista previa del editor la hoja vive dentro del marco: la página de atrás no se bloquea.
    const prev = document.body.style.overflow;
    if (!inPreview) document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      if (!inPreview) document.body.style.overflow = prev;
    };
  }, [onClose, inPreview]);

  if (!root) return null;

  const photos = [product.image, ...product.images].filter(Boolean);
  const extras = product.extras.filter((e) => chosen.includes(e.name));
  const total = offerLineTotal({ unitPrice: product.price, quantity, extras }, product.offers);
  const offers = [...product.offers].sort((a, b) => a.qty - b.qty);
  const unit = product.soldBy === "kg" ? " kg" : "";
  const toggle = (name: string) =>
    setChosen((list) => (list.includes(name) ? list.filter((n) => n !== name) : [...list, name]));

  return createPortal(
    <div className="st-velo" onClick={onClose}>
      <div className="st-hoja" role="dialog" aria-modal="true" aria-label={product.name} onClick={(e) => e.stopPropagation()}>
        <button ref={closeRef} type="button" className="st-cerrar" aria-label="Cerrar" onClick={onClose}>×</button>
        {photos.length > 0 && (
          <div className="st-carrete">
            {photos.map((src, i) => (
              <SiteImg key={src + i} src={src} alt={i === 0 ? product.name : ""} sizes="(max-width: 560px) 100vw, 520px" priority={i === 0} />
            ))}
          </div>
        )}
        <div className="st-cu">
          <h3>{product.name}</h3>
          {product.description && <p className="st-de">{product.description}</p>}
          <p className="st-precio">{colones(product.price)}{product.soldBy === "kg" ? " el kilo" : ""}</p>

          {offers.length > 0 && (
            <>
              <h4>Ofertas</h4>
              <div className="st-acc" style={{ marginTop: 0 }}>
                {offers.map((o) => (
                  <button
                    key={o.qty}
                    type="button"
                    className={`st-btn st-ch${quantity === o.qty ? "" : " st-linea"}`}
                    onClick={() => setQuantity(o.qty)}
                  >
                    {o.qty} por {colones(o.price)}
                  </button>
                ))}
              </div>
            </>
          )}

          {product.extras.length > 0 && (
            <>
              <h4>Extras</h4>
              {product.extras.map((e) => (
                <label key={e.name} className="st-extra">
                  <input type="checkbox" checked={chosen.includes(e.name)} onChange={() => toggle(e.name)} />
                  {e.name}
                  <span>{e.price > 0 ? `+${colones(e.price)}` : "Sin costo"}</span>
                </label>
              ))}
            </>
          )}

          {product.delivery && (
            <p className="st-aviso">
              <b>Con envío.</b>{product.deliveryNote ? ` ${product.deliveryNote}` : ""}
            </p>
          )}

          <div className="st-fila">
            <div className="st-cant">
              <button type="button" aria-label="Quitar uno" onClick={() => setQuantity((q) => Math.max(1, q - 1))}>−</button>
              <b>{quantity}{unit}</b>
              <button type="button" aria-label="Agregar uno" onClick={() => setQuantity((q) => Math.min(99, q + 1))}>+</button>
            </div>
            {business.whatsapp ? (
              <a
                className="st-btn"
                href={productOrderLink({ product, quantity, extras, total }, business.whatsapp, business.name)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span>Pedir por WhatsApp</span><span>{colones(total)}</span>
              </a>
            ) : (
              <b style={{ marginLeft: "auto" }}>{colones(total)}</b>
            )}
          </div>
          {product.soldBy === "kg" && <p className="st-chica">El total es aproximado: se cobra según el peso exacto.</p>}
        </div>
      </div>
    </div>,
    root,
  );
}

/** Avisa al sistema que alguien abrió un producto (alimenta «productos más vistos» del panel). */
export function trackProductClick(productId: string) {
  fetch(`/api/products/${productId}/click`, { method: "POST" }).catch(() => {});
}
