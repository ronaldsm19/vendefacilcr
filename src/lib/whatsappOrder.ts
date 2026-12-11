import { colones, whatsappLink, type SiteProduct } from "@/lib/sitePage";

/** Lo que el cliente armó en la hoja del producto. */
export interface ProductOrder {
  product: Pick<SiteProduct, "name" | "price" | "soldBy" | "offers">;
  quantity: number;
  extras: { name: string; price: number }[];
  /** Total de la línea calculado con offerLineTotal (src/lib/pricing.ts). */
  total: number;
}

/** Enlace de WhatsApp con el pedido de un producto ya escrito, hacia el número del negocio. */
export function productOrderLink(order: ProductOrder, whatsapp: string, businessName: string): string {
  const { product, quantity, extras, total } = order;
  const offer = product.offers.find((o) => o.qty === quantity);
  const name = businessName.trim();
  const lines = [
    name ? `Hola! Me interesa hacer un pedido de *${name}*` : `Hola! Me interesa hacer un pedido`,
    ``,
    `*Producto:* ${product.name}`,
    `*Cantidad:* ${quantity}${product.soldBy === "kg" ? " kg" : ""}${offer ? ` · Oferta ${offer.qty}×${colones(offer.price)}` : ""}`,
    ...(extras.length > 0
      ? [
          quantity > 1 ? `*Extras (en cada unidad):*` : `*Extras:*`,
          ...extras.map((e) => `• ${e.name} ${e.price > 0 ? `+${colones(e.price)}` : "(sin costo)"}`),
        ]
      : []),
    product.soldBy === "kg"
      ? `*Total aprox.:* ${colones(total)} (${colones(product.price)}/kg, se cobra según el peso exacto)`
      : `*Total:* ${colones(total)}`,
    ``,
    `¿Podría confirmar disponibilidad? Gracias!`,
  ];
  return whatsappLink(whatsapp, lines.join("\n"));
}
