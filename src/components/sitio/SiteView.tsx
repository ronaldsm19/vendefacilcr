import type { CSSProperties, ReactNode } from "react";
import {
  formatWhatsapp, paragraphs, readableOn, visibleTabs, whatsappLink,
  type SiteData, type SitePage, type SiteTab,
} from "@/lib/sitePage";
import { siteHost } from "@/lib/site";
import { ENNEA_COLORS, EnneaMark } from "@/components/brand/EnneaMark";
import FeaturedGrid from "./FeaturedGrid";
import MenuView from "./MenuView";
import SiteImg from "./SiteImg";
import TabLink from "./TabLink";
import { fraunces } from "./fonts";
import "./sitio.css";

const MAX_FEATURED = 8;

/** Cuántas tarjetas mostrar para llenar filas de 4 (2 en celular) sin dejar una sola al final. */
export function fullRows(count: number, max: number): number {
  const n = Math.min(count, max);
  return n >= 4 ? n - (n % 4) : n;
}

/**
 * La página pública de un negocio, completa: cabecera con pestañas, la vista de la pestaña pedida
 * y el pie. Es la misma pieza para las rutas públicas y para la vista previa del editor.
 * `base` es `/<negocio>`; `tabId` debe ser una pestaña visible (si no, se muestra la primera).
 */
export default function SiteView({ data, tabId, base }: { data: SiteData; tabId: string; base: string }) {
  const { site, business } = data;
  const tabs = visibleTabs(site);
  const tab = tabs.find((t) => t.id === tabId) ?? tabs[0];
  const vars = {
    "--primary": site.primaryColor,
    "--accent": site.accentColor,
    "--on-primary": readableOn(site.primaryColor),
  } as CSSProperties;
  const contactMsg = `Hola! Vi la página de ${business.name} y quiero hacer una consulta.`;
  const socials = ([
    ["Instagram", business.instagram],
    ["Facebook", business.facebook],
    ["TikTok", business.tiktok],
    ["YouTube", business.youtube],
  ] as const).filter(([, href]) => href);

  return (
    <div className={`st-root e-${site.style} ${fraunces.variable}`} style={vars}>
      <div className="st-site">
        <header className="st-head">
          <div className="st-w">
            <TabLink base={base} tab={tabs[0]} className="st-name">
              {/* eslint-disable-next-line @next/next/no-img-element -- logo chico; no vale la pena optimizarlo */}
              {business.logoUrl && <img src={business.logoUrl} alt="" />}
              <span>{business.name}</span>
            </TabLink>
            {tabs.length > 1 && (
              <nav className="st-nav" aria-label="Secciones de la página">
                {tabs.map((t) => (
                  <TabLink key={t.id} base={base} tab={t} current={t.id === tab.id}>{t.name}</TabLink>
                ))}
              </nav>
            )}
            {business.whatsapp && (
              <a className="st-btn st-ch" href={whatsappLink(business.whatsapp, contactMsg)} target="_blank" rel="noopener noreferrer">
                WhatsApp
              </a>
            )}
          </div>
        </header>

        <main className="st-main">
          {tab.kind === "inicio" && <Home data={data} base={base} tabs={tabs} />}
          {tab.kind === "menu" && (
            <>
              <Band title={tab.name} />
              <MenuView products={data.products} groups={data.groups} business={business} intro={site.menu.intro} note={site.menu.note} />
            </>
          )}
          {(tab.kind === "historia" || tab.kind === "libre") && (
            <>
              <Band title={tab.name} />
              <PageBody page={site.pages[tab.id]} tab={tab} data={data} base={base} tabs={tabs} />
            </>
          )}
          {tab.kind === "contacto" && (
            <>
              <Band title={tab.name} />
              <Visit data={data} always />
            </>
          )}
        </main>

        <footer className="st-foot">
          <div className="st-w">
            <b>{business.name}</b>
            {socials.length > 0 && (
              <nav aria-label="Redes sociales">
                {socials.map(([label, href]) => (
                  <a key={label} href={href} target="_blank" rel="noopener noreferrer">{label}</a>
                ))}
              </nav>
            )}
          </div>
        </footer>

        {/* La firma de Ennea: una franja delgada con sus colores, aparte de los del negocio. */}
        <a className="st-ennea" href={`https://${siteHost()}`} target="_blank" rel="noopener noreferrer">
          <span>Página hecha con</span>
          <EnneaMark size={22} dome={ENNEA_COLORS.ivory} />
          <b>Ennea</b>
        </a>
      </div>
    </div>
  );
}

function Band({ title }: { title: string }) {
  return <div className="st-banda"><div className="st-w"><h1>{title}</h1></div></div>;
}

function Home({ data, base, tabs }: { data: SiteData; base: string; tabs: SiteTab[] }) {
  const { site, business } = data;
  const menuTab = tabs.find((t) => t.kind === "menu");
  const highlight = tabs.find((t) => t.id === site.highlightTabId);
  const storyTab = highlight ?? tabs.find((t) => t.kind === "historia");
  const allFeatured = data.products.filter((p) => p.featured);
  const featured = allFeatured.slice(0, fullRows(allFeatured.length, MAX_FEATURED));
  const values = site.values.filter((v) => v.title);

  const blocks: Record<string, ReactNode> = {
    portada: (
      <section key="portada" className={`st-hero${site.hero.imageUrl ? "" : " st-sin-foto"}`}>
        <div className="st-w">
          <div>
            {site.hero.eyebrow && <div className="st-ceja">{site.hero.eyebrow}</div>}
            <h1>{site.hero.title || business.name}</h1>
            {site.hero.text && <p>{site.hero.text}</p>}
            {(menuTab || storyTab) && (
              <div className="st-acc">
                {menuTab && <TabLink base={base} tab={menuTab} className="st-btn">Ver el menú</TabLink>}
                {storyTab && <TabLink base={base} tab={storyTab} className="st-btn st-linea">{storyTab.name}</TabLink>}
              </div>
            )}
          </div>
          {site.hero.imageUrl && <SiteImg src={site.hero.imageUrl} alt={business.name} sizes="(max-width: 760px) 100vw, 520px" priority />}
        </div>
      </section>
    ),
    valores: values.length > 0 && (
      <section key="valores" className="st-valores">
        <div className="st-w">
          {values.map((v, i) => (
            <div key={i}>
              <h3>{v.title}</h3>
              {v.text && <p>{v.text}</p>}
            </div>
          ))}
        </div>
      </section>
    ),
    destacados: featured.length > 0 && (
      <section key="destacados" className="st-blo">
        <div className="st-w">
          <h2>{site.featuredTitle}</h2>
          <FeaturedGrid products={featured} business={business} />
          {menuTab && (
            <div style={{ marginTop: 26 }}>
              <TabLink base={base} tab={menuTab} className="st-btn st-linea st-ch">Ver todo el menú</TabLink>
            </div>
          )}
        </div>
      </section>
    ),
    pestana: highlight && <Highlight key="pestana" tab={highlight} page={site.pages[highlight.id]} base={base} />,
    visita: <Visit key="visita" data={data} />,
  };

  return <>{site.blocks.filter((b) => b.visible).map((b) => blocks[b.id])}</>;
}

/** Bloque del inicio que invita a entrar a una pestaña (la historia, el tour, los talleres…). */
function Highlight({ tab, page, base }: { tab: SiteTab; page: SitePage | undefined; base: string }) {
  if (!page) return null;
  const [first] = paragraphs(page.text);
  const photo = page.images[0];
  return (
    <section className="st-blo st-papel">
      <div className={`st-w${photo ? " st-dos" : ""}`}>
        {photo && <SiteImg src={photo} alt="" sizes="(max-width: 760px) 100vw, 480px" />}
        <div>
          {page.eyebrow && <div className="st-ceja">{page.eyebrow}</div>}
          <h2 style={page.eyebrow ? { marginTop: 10 } : undefined}>{page.title || tab.name}</h2>
          {first && <p className="st-intro">{first}</p>}
          {page.rows.length > 0 && (
            <ul className="st-lista">{page.rows.slice(0, 3).map((r, i) => <li key={i}>{r.name}</li>)}</ul>
          )}
          <div style={{ marginTop: 22 }}>
            <TabLink base={base} tab={tab} className="st-btn st-ch">Conocer más</TabLink>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Contenido de «Nuestra historia» y de las pestañas propias. */
function PageBody({ page, tab, data, base, tabs }: { page: SitePage | undefined; tab: SiteTab; data: SiteData; base: string; tabs: SiteTab[] }) {
  const { business } = data;
  const menuTab = tabs.find((t) => t.kind === "menu");
  const paras = paragraphs(page?.text ?? "");
  if (!page || (!page.title && paras.length === 0 && page.images.length === 0 && page.rows.length === 0)) {
    return <section className="st-blo"><div className="st-w"><p className="st-intro" style={{ marginTop: 0 }}>Pronto vas a encontrar aquí más información.</p></div></section>;
  }
  const message = page.buttonMessage || `Hola! Quiero información sobre ${tab.name.toLowerCase()} en ${business.name}.`;
  const side = page.images.length === 1;

  const text = (
    <div className={side ? undefined : "st-prosa"}>
      {page.eyebrow && <div className="st-ceja">{page.eyebrow}</div>}
      {page.title && <h2 style={{ fontSize: 27, marginTop: page.eyebrow ? 10 : 0 }}>{page.title}</h2>}
      {paras.map((p, i) => <p key={i} style={{ marginTop: 16, fontSize: 16.5 }}>{p}</p>)}
      {page.rows.length > 0 && (
        <table className="st-horas" style={{ marginTop: 22 }}>
          <tbody>
            {page.rows.map((r, i) => <tr key={i}><td>{r.name}</td><td>{r.price}</td></tr>)}
          </tbody>
        </table>
      )}
      {page.buttonKind === "whatsapp" && business.whatsapp && (
        <div style={{ marginTop: 24 }}>
          <a className="st-btn" href={whatsappLink(business.whatsapp, message)} target="_blank" rel="noopener noreferrer">
            {page.buttonLabel || "Escribir por WhatsApp"}
          </a>
        </div>
      )}
      {page.buttonKind === "menu" && menuTab && (
        <div style={{ marginTop: 24 }}>
          <TabLink base={base} tab={menuTab} className="st-btn">{page.buttonLabel || "Ver el menú"}</TabLink>
        </div>
      )}
    </div>
  );

  return (
    <section className="st-blo">
      <div className={`st-w${side ? " st-dos" : ""}`}>
        {text}
        {side && <SiteImg src={page.images[0]} alt="" sizes="(max-width: 760px) 100vw, 520px" />}
        {page.images.length > 1 && (
          <div className="st-galeria">
            {page.images.map((src, i) => <SiteImg key={src + i} src={src} alt="" sizes="(max-width: 760px) 50vw, 340px" />)}
          </div>
        )}
      </div>
    </section>
  );
}

/** Dirección, contacto y horario. En el inicio se omite si el negocio no ha puesto nada. */
function Visit({ data, always = false }: { data: SiteData; always?: boolean }) {
  const { business } = data;
  const c = data.site.contact;
  const hasInfo = Boolean(c.address || c.phone || c.email || c.mapsUrl || c.hours.length);
  if (!hasInfo && !always) return null;
  const message = `Hola! Vi la página de ${business.name} y quiero hacer una consulta.`;
  return (
    <section className="st-blo">
      <div className={`st-w${c.hours.length ? " st-visita" : ""}`}>
        <div>
          <h2>Visitanos</h2>
          {c.address && <p className="st-intro">{c.address}</p>}
          {!hasInfo && <p className="st-intro">Escribinos y con gusto te atendemos.</p>}
          {business.whatsapp && (
            <div className="st-dato"><small>WhatsApp</small>{formatWhatsapp(business.whatsapp)}</div>
          )}
          {c.phone && (
            <div className="st-dato"><small>Teléfono</small><a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`}>{c.phone}</a></div>
          )}
          {c.email && (
            <div className="st-dato"><small>Correo</small><a href={`mailto:${c.email}`}>{c.email}</a></div>
          )}
          {(c.mapsUrl || business.whatsapp) && (
            <div className="st-acc" style={{ marginTop: 22 }}>
              {c.mapsUrl && <a className="st-btn st-ch" href={c.mapsUrl} target="_blank" rel="noopener noreferrer">Cómo llegar</a>}
              {business.whatsapp && (
                <a className={`st-btn st-ch${c.mapsUrl ? " st-linea" : ""}`} href={whatsappLink(business.whatsapp, message)} target="_blank" rel="noopener noreferrer">
                  Escribir por WhatsApp
                </a>
              )}
            </div>
          )}
        </div>
        {c.hours.length > 0 && (
          <div>
            <h2>Horario</h2>
            <table className="st-horas">
              <tbody>
                {c.hours.map((h, i) => <tr key={i}><td>{h.days}</td><td>{h.hours}</td></tr>)}
              </tbody>
            </table>
            {c.note && <p className="st-intro" style={{ fontSize: 13.5 }}>{c.note}</p>}
          </div>
        )}
      </div>
    </section>
  );
}
