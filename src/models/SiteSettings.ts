import mongoose, { Schema } from "mongoose";

export interface ISiteSettings {
  tenantId: string;
  /** Portada y «Nosotros» de la tienda anterior: ya no se editan; solo arman la página inicial de quien no ha publicado la suya. */
  hero: {
    tagline: string;
    subtagline: string;
    badge: string;
  };
  about: {
    title: string;
    paragraph1: string;
    paragraph2: string;
    images: string[];
  };
  /** La página pública publicada (src/lib/sitePage.ts). Sin guardar = se arma con hero/about y los colores de la marca. */
  site?: unknown;
  /** Borrador de la página: lo que el dueño va guardando en el editor antes de publicar. */
  siteDraft?: unknown;
}

const SiteSettingsSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: "Tenant", immutable: true, required: false, index: true },
    hero: {
      tagline:    { type: String, default: "" },
      subtagline: { type: String, default: "" },
      badge:      { type: String, default: "" },
    },
    about: {
      title:      { type: String, default: "" },
      paragraph1: { type: String, default: "" },
      paragraph2: { type: String, default: "" },
      images:     { type: [String], default: [] },
    },
    // Se guardan ya validados por readSite (src/lib/sitePage.ts), que es quien conoce la forma.
    site:      { type: Schema.Types.Mixed, default: undefined },
    siteDraft: { type: Schema.Types.Mixed, default: undefined },
  },
  { timestamps: true }
);

export const SiteSettings =
  mongoose.models.SiteSettings || mongoose.model("SiteSettings", SiteSettingsSchema);
