"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowDown, ArrowLeft, ArrowUp, Check, ExternalLink, EyeOff, ImagePlus, Loader2, Monitor, Pencil, Plus, Smartphone, Trash2, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import SiteView from "@/components/sitio/SiteView";
import { SitePreviewContext } from "@/components/sitio/TabLink";
import {
  EMPTY_PAGE, SITE_BLOCK_NAMES, SITE_LIMITS, SITE_STYLES, SITE_STYLE_INFO, isFixedTab, tabIdFromName,
  type SiteButtonKind, type SiteConfig, type SiteData, type SitePage, type SiteTab,
} from "@/lib/sitePage";

/** Ancho con el que se pinta la vista «Computadora» antes de achicarla para que quepa en el panel. */
const DESKTOP_WIDTH = 1200;
const INPUT = "w-full border border-brand-muted rounded-xl px-3 py-2 text-sm text-brand-dark bg-white focus:outline-none focus:border-brand-pink";

interface Loaded {
  data: SiteData;
  hasDraft: boolean;
  isPublished: boolean;
}

async function uploadImage(file: File): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/api/admin/upload?folder=pagina", { method: "POST", body: form });
  const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !body.url) throw new Error(body.error || "No se pudo subir la foto");
  return body.url;
}

/**
 * Editor de la página pública del negocio (Configuración → Página): a la izquierda lo que se
 * cambia, a la derecha la página tal como va a quedar. Se trabaja sobre un borrador que solo ve el
 * dueño; la página pública cambia hasta que se toca «Publicar».
 */
export default function SiteEditor({ slug }: { slug: string }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [site, setSite] = useState<SiteConfig | null>(null);
  /** Lo último guardado o publicado, para saber si hay cambios sin guardar. */
  const [savedJson, setSavedJson] = useState("");
  const [loadError, setLoadError] = useState("");
  const [tabId, setTabId] = useState("inicio");
  const [device, setDevice] = useState<"cel" | "pc">("cel");
  const [mobilePane, setMobilePane] = useState<"editar" | "ver">("editar");
  const [busy, setBusy] = useState<"" | "draft" | "publish" | "discard">("");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [newTab, setNewTab] = useState("");
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/admin/site")
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!alive) return;
        if (!res.ok) return setLoadError(body.error || "No se pudo cargar la página");
        const next = body as Loaded;
        setLoaded(next);
        setSite(next.data.site);
        setSavedJson(JSON.stringify(next.data.site));
      })
      .catch(() => alive && setLoadError("No se pudo cargar la página"));
    return () => { alive = false; };
  }, []);

  const dirty = site !== null && JSON.stringify(site) !== savedJson;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // En la vista previa la pestaña que se está editando se ve siempre, aunque esté oculta para el público.
  const previewData = useMemo<SiteData | null>(() => {
    if (!loaded || !site) return null;
    return { ...loaded.data, site: { ...site, tabs: site.tabs.map((t) => (t.id === tabId ? { ...t, visible: true } : t)) } };
  }, [loaded, site, tabId]);

  if (loadError) return <p className="p-8 text-sm text-red-600">{loadError}</p>;
  if (!loaded || !site || !previewData) {
    return <div className="flex items-center justify-center h-64"><Loader2 className="w-6 h-6 animate-spin text-brand-pink" /></div>;
  }

  const patch = (fn: (s: SiteConfig) => SiteConfig) => setSite((prev) => (prev ? fn(prev) : prev));
  const tab = site.tabs.find((t) => t.id === tabId) ?? site.tabs[0];
  const customCount = site.tabs.filter((t) => t.kind === "libre").length;
  const featuredCount = loaded.data.products.filter((p) => p.featured).length;

  async function save(publish: boolean) {
    if (!site) return;
    setBusy(publish ? "publish" : "draft");
    setNotice(null);
    try {
      const res = await fetch("/api/admin/site", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ site, publish }),
      });
      const body = (await res.json().catch(() => ({}))) as { site?: SiteConfig; error?: string };
      if (!res.ok || !body.site) throw new Error(body.error || "No se pudo guardar");
      // El servidor devuelve la versión ya validada (textos recortados, direcciones revisadas).
      setSite(body.site);
      setSavedJson(JSON.stringify(body.site));
      setLoaded((prev) => prev && { ...prev, hasDraft: !publish, isPublished: publish || prev.isPublished });
      setNotice({ ok: true, text: publish ? "Publicada. Ya la ven tus clientes." : "Borrador guardado. Tus clientes siguen viendo la versión publicada." });
    } catch (error) {
      setNotice({ ok: false, text: error instanceof Error ? error.message : "No se pudo guardar" });
    } finally {
      setBusy("");
    }
  }

  async function discard() {
    setBusy("discard");
    setNotice(null);
    try {
      const res = await fetch("/api/admin/site", { method: "DELETE" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "No se pudo descartar");
      const next = body as Loaded;
      setLoaded(next);
      setSite(next.data.site);
      setSavedJson(JSON.stringify(next.data.site));
      setTabId("inicio");
      setNotice({ ok: true, text: "Listo: volviste a la versión publicada." });
    } catch (error) {
      setNotice({ ok: false, text: error instanceof Error ? error.message : "No se pudo descartar" });
    } finally {
      setBusy("");
      setConfirmDiscard(false);
    }
  }

  function editTab(id: string) {
    setTabId(id);
    requestAnimationFrame(() => contentRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  function addTab() {
    const name = newTab.trim().slice(0, SITE_LIMITS.tabName);
    if (!name || customCount >= SITE_LIMITS.customTabs) return;
    const id = tabIdFromName(name, site!.tabs.map((t) => t.id));
    patch((s) => ({
      ...s,
      tabs: [...s.tabs, { id, kind: "libre", name, visible: true }],
      pages: { ...s.pages, [id]: { ...EMPTY_PAGE } },
    }));
    setNewTab("");
    editTab(id);
  }

  function removeTab(id: string) {
    patch((s) => {
      const pages = { ...s.pages };
      delete pages[id];
      return { ...s, tabs: s.tabs.filter((t) => t.id !== id), pages, highlightTabId: s.highlightTabId === id ? "" : s.highlightTabId };
    });
    if (tabId === id) setTabId("inicio");
  }

  /** «Inicio» va siempre de primera: las demás se mueven entre sí. */
  function moveTab(index: number, delta: number) {
    const to = index + delta;
    if (index < 1 || to < 1 || to >= site!.tabs.length) return;
    patch((s) => {
      const tabs = [...s.tabs];
      [tabs[index], tabs[to]] = [tabs[to], tabs[index]];
      return { ...s, tabs };
    });
  }

  function moveBlock(index: number, delta: number) {
    const to = index + delta;
    if (to < 0 || to >= site!.blocks.length) return;
    patch((s) => {
      const blocks = [...s.blocks];
      [blocks[index], blocks[to]] = [blocks[to], blocks[index]];
      return { ...s, blocks };
    });
  }

  const setTab = (id: string, change: Partial<SiteTab>) =>
    patch((s) => ({ ...s, tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...change } : t)) }));
  const setPage = (id: string, change: Partial<SitePage>) =>
    patch((s) => ({ ...s, pages: { ...s.pages, [id]: { ...(s.pages[id] ?? EMPTY_PAGE), ...change } } }));

  const status = dirty
    ? "Tenés cambios sin guardar"
    : loaded.hasDraft
      ? "Borrador guardado, sin publicar"
      : "Al día con lo publicado";

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* ── Barra de arriba ── */}
      <div className="shrink-0 bg-white border-b border-brand-muted px-4 lg:px-6 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Link href={`/${slug}/admin/configuracion`} className="text-brand-dark/50 hover:text-brand-dark" aria-label="Volver a Configuración">
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div className="mr-auto min-w-0">
          <h1 className="font-brand text-lg font-bold text-brand-dark leading-tight">Página del negocio</h1>
          <p className={`text-xs ${dirty || loaded.hasDraft ? "text-amber-700" : "text-brand-dark/50"}`}>{status}</p>
        </div>
        <a href={`/${slug}`} target="_blank" rel="noopener noreferrer" className="hidden sm:inline-flex items-center gap-1.5 text-sm font-medium text-brand-dark/60 hover:text-brand-dark">
          Ver la publicada <ExternalLink className="w-3.5 h-3.5" />
        </a>
        {(dirty || loaded.hasDraft) && (
          <Button type="button" variant="ghost" size="sm" disabled={busy !== ""} onClick={() => setConfirmDiscard(true)}>Descartar</Button>
        )}
        <Button type="button" variant="outline" size="sm" disabled={!dirty || busy !== ""} onClick={() => save(false)}>
          {busy === "draft" && <Loader2 className="w-4 h-4 animate-spin" />} Guardar borrador
        </Button>
        <Button type="button" size="sm" disabled={(!dirty && !loaded.hasDraft) || busy !== ""} onClick={() => save(true)}>
          {busy === "publish" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Publicar
        </Button>
      </div>
      {notice && (
        <div className={`shrink-0 px-4 lg:px-6 py-2 text-sm flex items-center gap-2 ${notice.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`} role="status">
          <span className="mr-auto">{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Cerrar aviso"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* En celular se ve una cosa a la vez */}
      <div className="lg:hidden shrink-0 flex border-b border-brand-muted bg-white text-sm font-medium">
        {(["editar", "ver"] as const).map((pane) => (
          <button
            key={pane}
            type="button"
            onClick={() => setMobilePane(pane)}
            className={`flex-1 py-2.5 border-b-2 ${mobilePane === pane ? "border-brand-pink text-brand-pink" : "border-transparent text-brand-dark/50"}`}
          >
            {pane === "editar" ? "Editar" : "Cómo va quedando"}
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-0 flex">
        {/* ── Lo que se cambia ── */}
        <div className={`${mobilePane === "editar" ? "block" : "hidden"} lg:block w-full lg:w-[420px] shrink-0 overflow-y-auto border-r border-brand-muted bg-white px-4 lg:px-5 py-5 space-y-5`}>
          <Card title="Estilo" hint="Cambia los fondos y la letra de toda la página.">
            <div className="grid grid-cols-3 gap-2">
              {SITE_STYLES.map((id) => {
                const info = SITE_STYLE_INFO[id];
                return (
                  <button
                    key={id}
                    type="button"
                    title={info.desc}
                    aria-pressed={site.style === id}
                    onClick={() => patch((s) => ({ ...s, style: id }))}
                    className={`rounded-xl border-2 p-2 text-xs font-semibold text-brand-dark ${site.style === id ? "border-brand-dark" : "border-brand-muted"}`}
                  >
                    <span className="flex h-6 rounded-md overflow-hidden mb-1.5 border border-black/5">
                      {info.swatch.map((c) => <span key={c} className="flex-1" style={{ background: c }} />)}
                    </span>
                    {info.name}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <ColorField label="Color principal" value={site.primaryColor} onChange={(v) => patch((s) => ({ ...s, primaryColor: v }))} />
              <ColorField label="Color de detalle" value={site.accentColor} onChange={(v) => patch((s) => ({ ...s, accentColor: v }))} />
            </div>
            <p className="text-xs text-brand-dark/50">El principal va en los botones; el de detalle, en las líneas y los textos pequeños. Si elegís un color muy claro, los precios y esos textos salen en un tono más profundo del mismo color para que se lean bien.</p>
          </Card>

          <Card title="Pestañas" hint="Apagá las que no usés, cambiales el nombre o agregá las tuyas (un tour, talleres, pizzas…).">
            <ul className="divide-y divide-brand-muted">
              {site.tabs.map((t, i) => (
                <li key={t.id} className={`flex items-center gap-2 py-2 ${t.id === tabId ? "bg-brand-muted/30 -mx-2 px-2 rounded-lg" : ""}`}>
                  <Toggle
                    checked={t.visible}
                    disabled={t.kind === "inicio"}
                    label={`Mostrar la pestaña ${t.name}`}
                    onChange={(v) => setTab(t.id, { visible: v })}
                  />
                  <input
                    className="flex-1 min-w-0 bg-transparent border border-transparent hover:border-brand-muted focus:border-brand-pink rounded-lg px-2 py-1 text-sm font-medium text-brand-dark focus:outline-none"
                    value={t.name}
                    maxLength={SITE_LIMITS.tabName}
                    aria-label="Nombre de la pestaña"
                    onChange={(e) => setTab(t.id, { name: e.target.value })}
                  />
                  {i > 0 && <MoveButtons onUp={i > 1 ? () => moveTab(i, -1) : undefined} onDown={i < site.tabs.length - 1 ? () => moveTab(i, 1) : undefined} />}
                  <IconButton label={`Editar el contenido de ${t.name}`} onClick={() => editTab(t.id)}><Pencil className="w-3.5 h-3.5" /></IconButton>
                  {!isFixedTab(t.id) && (
                    <IconButton label={`Quitar la pestaña ${t.name}`} onClick={() => removeTab(t.id)}><Trash2 className="w-3.5 h-3.5" /></IconButton>
                  )}
                </li>
              ))}
            </ul>
            {customCount < SITE_LIMITS.customTabs ? (
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); addTab(); }}>
                <input className={INPUT} placeholder="Nombre de la pestaña nueva" value={newTab} maxLength={SITE_LIMITS.tabName} onChange={(e) => setNewTab(e.target.value)} />
                <Button type="submit" variant="outline" size="sm" disabled={!newTab.trim()} className="shrink-0"><Plus className="w-4 h-4" /> Agregar</Button>
              </form>
            ) : (
              <p className="text-xs text-brand-dark/50">Llegaste al máximo de {SITE_LIMITS.customTabs} pestañas propias.</p>
            )}
          </Card>

          <div ref={contentRef} className="scroll-mt-4">
            <Card title={`Contenido de «${tab.name}»`} hint="Tocá el lápiz de otra pestaña para editarla.">
              {!tab.visible && (
                <p className="flex items-center gap-2 text-xs text-amber-800 bg-amber-50 rounded-lg px-3 py-2">
                  <EyeOff className="w-3.5 h-3.5 shrink-0" /> Esta pestaña está apagada: tus clientes no la ven.
                </p>
              )}

              {tab.kind === "inicio" && (
                <>
                  <Sub title="Portada">
                    <Field label="Texto pequeño de arriba" value={site.hero.eyebrow} max={SITE_LIMITS.eyebrow} placeholder="Ej.: San Isidro de El General" onChange={(v) => patch((s) => ({ ...s, hero: { ...s.hero, eyebrow: v } }))} />
                    <Field label="Título" value={site.hero.title} max={SITE_LIMITS.title} placeholder={loaded.data.business.name} onChange={(v) => patch((s) => ({ ...s, hero: { ...s.hero, title: v } }))} />
                    <Field label="Texto" area value={site.hero.text} max={SITE_LIMITS.heroText} onChange={(v) => patch((s) => ({ ...s, hero: { ...s.hero, text: v } }))} />
                    <PhotoList label="Foto de portada" urls={site.hero.imageUrl ? [site.hero.imageUrl] : []} max={1} onChange={(urls) => patch((s) => ({ ...s, hero: { ...s.hero, imageUrl: urls[0] ?? "" } }))} />
                  </Sub>
                  <Sub title="Tres frases del negocio" hint="Lo que los hace distintos. Las que queden sin título no se muestran.">
                    {site.values.map((v, i) => (
                      <div key={i} className="grid gap-1.5">
                        <input className={INPUT} placeholder={`Frase ${i + 1} (título)`} value={v.title} maxLength={SITE_LIMITS.valueTitle} onChange={(e) => patch((s) => ({ ...s, values: s.values.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) }))} />
                        <input className={INPUT} placeholder="Una línea que la explique" value={v.text} maxLength={SITE_LIMITS.valueText} onChange={(e) => patch((s) => ({ ...s, values: s.values.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) }))} />
                      </div>
                    ))}
                  </Sub>
                  <Sub title="Productos destacados" hint={featuredCount > 0 ? `Se muestran los ${featuredCount} productos que marcaste como destacados en Productos.` : "Todavía no hay productos destacados: mientras tanto salen algunos con foto, con el título «Algunos de nuestros productos». Marcá los tuyos en Productos para elegir cuáles van aquí."}>
                    <Field label="Título del bloque" value={site.featuredTitle} max={SITE_LIMITS.valueTitle} onChange={(v) => patch((s) => ({ ...s, featuredTitle: v }))} />
                  </Sub>
                  <Sub title="Destacar una pestaña" hint="Un bloque con foto que invita a entrar a esa pestaña.">
                    <select className={INPUT} value={site.highlightTabId} onChange={(e) => patch((s) => ({ ...s, highlightTabId: e.target.value }))}>
                      <option value="">Ninguna</option>
                      {site.tabs.filter((t) => t.kind === "historia" || t.kind === "libre").map((t) => (
                        <option key={t.id} value={t.id}>{t.name}{t.visible ? "" : " (apagada)"}</option>
                      ))}
                    </select>
                  </Sub>
                  <Sub title="Bloques del inicio" hint="Apagá los que no querás y acomodalos con las flechas.">
                    <ul className="divide-y divide-brand-muted">
                      {site.blocks.map((b, i) => (
                        <li key={b.id} className="flex items-center gap-2 py-2">
                          <Toggle checked={b.visible} label={`Mostrar ${SITE_BLOCK_NAMES[b.id]}`} onChange={(v) => patch((s) => ({ ...s, blocks: s.blocks.map((x) => (x.id === b.id ? { ...x, visible: v } : x)) }))} />
                          <span className="flex-1 text-sm font-medium text-brand-dark">{SITE_BLOCK_NAMES[b.id]}</span>
                          <MoveButtons onUp={i > 0 ? () => moveBlock(i, -1) : undefined} onDown={i < site.blocks.length - 1 ? () => moveBlock(i, 1) : undefined} />
                        </li>
                      ))}
                    </ul>
                  </Sub>
                </>
              )}

              {tab.kind === "menu" && (
                <>
                  <p className="text-xs text-brand-dark/60">
                    El menú se arma solo con tus productos, en el orden de tus categorías. Los productos se cambian en{" "}
                    <Link className="underline" href={`/${slug}/admin/productos`}>Productos</Link> y el orden en Configuración → Productos.
                  </p>
                  <Field label="Texto de entrada" area value={site.menu.intro} max={SITE_LIMITS.menuIntro} placeholder="Ej.: Todo se prepara al momento." onChange={(v) => patch((s) => ({ ...s, menu: { ...s.menu, intro: v } }))} />
                  <Field label="Nota al pie" area value={site.menu.note} max={SITE_LIMITS.note} placeholder="Ej.: Precios con impuestos incluidos. En el salón se suma el 10 % de servicio." onChange={(v) => patch((s) => ({ ...s, menu: { ...s.menu, note: v } }))} />
                </>
              )}

              {(tab.kind === "historia" || tab.kind === "libre") && (
                <PageForm page={site.pages[tab.id] ?? EMPTY_PAGE} hasWhatsapp={Boolean(loaded.data.business.whatsapp)} onChange={(change) => setPage(tab.id, change)} />
              )}

              {tab.kind === "contacto" && (
                <>
                  <Field label="Dirección" area value={site.contact.address} max={SITE_LIMITS.address} placeholder="Ej.: 75 m al sur del parque central" onChange={(v) => patch((s) => ({ ...s, contact: { ...s.contact, address: v } }))} />
                  <Field label="Enlace de Google Maps o Waze" value={site.contact.mapsUrl} max={SITE_LIMITS.url} placeholder="https://maps.app.goo.gl/…" onChange={(v) => patch((s) => ({ ...s, contact: { ...s.contact, mapsUrl: v } }))} />
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Teléfono" value={site.contact.phone} max={SITE_LIMITS.phone} onChange={(v) => patch((s) => ({ ...s, contact: { ...s.contact, phone: v } }))} />
                    <Field label="Correo" value={site.contact.email} max={SITE_LIMITS.email} onChange={(v) => patch((s) => ({ ...s, contact: { ...s.contact, email: v } }))} />
                  </div>
                  <Sub title="Horario">
                    <PairRows
                      rows={site.contact.hours.map((h) => [h.days, h.hours])}
                      max={SITE_LIMITS.hours}
                      placeholders={["Lunes a viernes", "7:00 a. m. – 6:00 p. m."]}
                      lengths={[SITE_LIMITS.hoursText, SITE_LIMITS.hoursText]}
                      addLabel="Agregar renglón"
                      onChange={(rows) => patch((s) => ({ ...s, contact: { ...s.contact, hours: rows.map(([days, hours]) => ({ days, hours })) } }))}
                    />
                    <Field label="Nota del horario" value={site.contact.note} max={SITE_LIMITS.note} placeholder="Ej.: Feriados cerramos a mediodía." onChange={(v) => patch((s) => ({ ...s, contact: { ...s.contact, note: v } }))} />
                  </Sub>
                  <p className="text-xs text-brand-dark/60">
                    El WhatsApp y las redes sociales se cambian en{" "}
                    <Link className="underline" href={`/${slug}/admin/configuracion?tab=portada`}>Configuración → Contacto y redes</Link>.
                  </p>
                </>
              )}
            </Card>
          </div>
        </div>

        {/* ── Cómo va quedando ── */}
        <div className={`${mobilePane === "ver" ? "flex" : "hidden"} lg:flex flex-1 min-w-0 flex-col items-center bg-[#F0F2F5] p-3 lg:p-4`}>
          <div className="shrink-0 flex bg-white rounded-full p-1 mb-3 border border-brand-muted text-xs font-semibold">
            {([["cel", "Celular", Smartphone], ["pc", "Computadora", Monitor]] as const).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                aria-pressed={device === id}
                onClick={() => setDevice(id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full ${device === id ? "bg-brand-dark text-white" : "text-brand-dark/60"}`}
              >
                <Icon className="w-3.5 h-3.5" /> {label}
              </button>
            ))}
          </div>
          <SitePreviewContext.Provider value={setTabId}>
            <PreviewFrame device={device}>
              <SiteView data={previewData} tabId={tabId} base={`/${slug}`} />
            </PreviewFrame>
          </SitePreviewContext.Provider>
        </div>
      </div>

      <Dialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>¿Descartar los cambios?</DialogTitle>
            <DialogDescription>
              Se borra el borrador y el editor vuelve a la versión que ven tus clientes. Esto no se puede deshacer.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy !== ""} onClick={() => setConfirmDiscard(false)}>Seguir editando</Button>
            <Button type="button" disabled={busy !== ""} onClick={discard}>
              {busy === "discard" && <Loader2 className="w-4 h-4 animate-spin" />} Descartar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Piezas del formulario ──────────────────────────────────────────────────────────────────────

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-brand-muted p-4 space-y-3">
      <div>
        <h2 className="font-semibold text-brand-dark">{title}</h2>
        {hint && <p className="text-xs text-brand-dark/50 mt-0.5">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Sub({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="pt-3 border-t border-brand-muted space-y-2.5">
      <div>
        <h3 className="text-sm font-semibold text-brand-dark">{title}</h3>
        {hint && <p className="text-xs text-brand-dark/50 mt-0.5">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

function Field({
  label, value, onChange, max, placeholder, area = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  max: number;
  placeholder?: string;
  area?: boolean;
}) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-brand-dark/70 mb-1">{label}</span>
      {area ? (
        <textarea className={`${INPUT} resize-y`} rows={3} value={value} maxLength={max} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input className={INPUT} type="text" value={value} maxLength={max} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs font-medium text-brand-dark/70">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="w-9 h-8 rounded-lg border border-brand-muted bg-white p-0.5 cursor-pointer" />
      {label}
    </label>
  );
}

function Toggle({ checked, onChange, label, disabled = false }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors disabled:opacity-40 ${checked ? "bg-emerald-600" : "bg-brand-dark/20"}`}
    >
      <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-5" : "translate-x-1"}`} />
    </button>
  );
}

function IconButton({ label, onClick, children, disabled = false }: { label: string; onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="w-7 h-7 shrink-0 grid place-items-center rounded-lg bg-brand-muted/60 text-brand-dark/70 hover:bg-brand-muted hover:text-brand-dark disabled:opacity-30"
    >
      {children}
    </button>
  );
}

function MoveButtons({ onUp, onDown }: { onUp?: () => void; onDown?: () => void }) {
  return (
    <>
      <IconButton label="Subir" disabled={!onUp} onClick={() => onUp?.()}><ArrowUp className="w-3.5 h-3.5" /></IconButton>
      <IconButton label="Bajar" disabled={!onDown} onClick={() => onDown?.()}><ArrowDown className="w-3.5 h-3.5" /></IconButton>
    </>
  );
}

/** Fotos en miniatura con su botón de quitar y, si cabe otra, el de subir. */
function PhotoList({ label, urls, max, onChange }: { label: string; urls: string[]; max: number; onChange: (urls: string[]) => void }) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      onChange([...urls, await uploadImage(file)].slice(0, max));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo subir la foto");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div>
      <span className="block text-xs font-medium text-brand-dark/70 mb-1">{label}</span>
      <div className="flex flex-wrap gap-2">
        {urls.map((src, i) => (
          <div key={src + i} className="relative w-20 h-20 rounded-xl overflow-hidden border border-brand-muted bg-brand-muted/40">
            {/* eslint-disable-next-line @next/next/no-img-element -- miniatura dentro del editor */}
            <img src={src} alt="" className="w-full h-full object-cover" />
            <button
              type="button"
              aria-label="Quitar la foto"
              onClick={() => onChange(urls.filter((_, j) => j !== i))}
              className="absolute top-1 right-1 w-5 h-5 grid place-items-center rounded-full bg-white/90 text-brand-dark shadow"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        ))}
        {urls.length < max && (
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="w-20 h-20 rounded-xl border-2 border-dashed border-brand-dark/20 text-brand-dark/50 hover:border-brand-pink hover:text-brand-pink grid place-items-center text-[11px] font-medium"
          >
            {uploading ? <Loader2 className="w-5 h-5 animate-spin" /> : <span className="grid place-items-center gap-1"><ImagePlus className="w-5 h-5" />Subir</span>}
          </button>
        )}
      </div>
      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      {error && <p className="text-xs text-red-600 mt-1">{error}</p>}
    </div>
  );
}

/** Renglones de dos casillas (días y horas, o nombre y precio). */
function PairRows({
  rows, onChange, max, placeholders, lengths, addLabel,
}: {
  rows: string[][];
  onChange: (rows: [string, string][]) => void;
  max: number;
  placeholders: [string, string];
  lengths: [number, number];
  addLabel: string;
}) {
  const list = rows.map((r) => [r[0] ?? "", r[1] ?? ""] as [string, string]);
  const set = (i: number, j: 0 | 1, v: string) => onChange(list.map((r, k) => (k === i ? (j === 0 ? [v, r[1]] : [r[0], v]) : r)));
  return (
    <div className="space-y-2">
      {list.map((r, i) => (
        <div key={i} className="flex gap-2">
          <input className={INPUT} value={r[0]} maxLength={lengths[0]} placeholder={placeholders[0]} onChange={(e) => set(i, 0, e.target.value)} />
          <input className={`${INPUT} max-w-[44%]`} value={r[1]} maxLength={lengths[1]} placeholder={placeholders[1]} onChange={(e) => set(i, 1, e.target.value)} />
          <IconButton label="Quitar renglón" onClick={() => onChange(list.filter((_, k) => k !== i))}><Trash2 className="w-3.5 h-3.5" /></IconButton>
        </div>
      ))}
      {list.length < max && (
        <button type="button" onClick={() => onChange([...list, ["", ""]])} className="text-xs font-semibold text-brand-dark/70 hover:text-brand-dark inline-flex items-center gap-1">
          <Plus className="w-3.5 h-3.5" /> {addLabel}
        </button>
      )}
    </div>
  );
}

function PageForm({ page, hasWhatsapp, onChange }: { page: SitePage; hasWhatsapp: boolean; onChange: (change: Partial<SitePage>) => void }) {
  return (
    <>
      <Field label="Texto pequeño de arriba" value={page.eyebrow} max={SITE_LIMITS.eyebrow} placeholder="Ej.: Sábados, con reserva" onChange={(v) => onChange({ eyebrow: v })} />
      <Field label="Título" value={page.title} max={SITE_LIMITS.title} onChange={(v) => onChange({ title: v })} />
      <label className="block">
        <span className="block text-xs font-medium text-brand-dark/70 mb-1">Texto</span>
        <textarea className={`${INPUT} resize-y`} rows={7} value={page.text} maxLength={SITE_LIMITS.text} placeholder="Dejá un renglón en blanco entre párrafos." onChange={(e) => onChange({ text: e.target.value })} />
      </label>
      <PhotoList label={`Fotos (hasta ${SITE_LIMITS.images})`} urls={page.images} max={SITE_LIMITS.images} onChange={(images) => onChange({ images })} />
      <Sub title="Lista con precios" hint="Opcional: un tour, un taller, tamaños… El precio es texto libre.">
        <PairRows
          rows={page.rows.map((r) => [r.name, r.price])}
          max={SITE_LIMITS.rows}
          placeholders={["Taller de café (2 h)", "₡12 000"]}
          lengths={[SITE_LIMITS.rowName, SITE_LIMITS.rowPrice]}
          addLabel="Agregar renglón"
          onChange={(rows) => onChange({ rows: rows.map(([name, price]) => ({ name, price })) })}
        />
      </Sub>
      <Sub title="Botón">
        <select className={INPUT} value={page.buttonKind} onChange={(e) => onChange({ buttonKind: e.target.value as SiteButtonKind })}>
          <option value="none">Sin botón</option>
          <option value="whatsapp">Escribir por WhatsApp</option>
          <option value="menu">Ir al menú</option>
        </select>
        {page.buttonKind !== "none" && (
          <Field label="Texto del botón" value={page.buttonLabel} max={SITE_LIMITS.buttonLabel} placeholder={page.buttonKind === "whatsapp" ? "Reservar por WhatsApp" : "Ver el menú"} onChange={(v) => onChange({ buttonLabel: v })} />
        )}
        {page.buttonKind === "whatsapp" && (
          <>
            <Field label="Mensaje que se abre en WhatsApp" value={page.buttonMessage} max={SITE_LIMITS.buttonMessage} placeholder="Hola! Quiero reservar un taller." onChange={(v) => onChange({ buttonMessage: v })} />
            {!hasWhatsapp && <p className="text-xs text-amber-700">Tu negocio no tiene WhatsApp configurado: el botón no se va a mostrar.</p>}
          </>
        )}
      </Sub>
    </>
  );
}

/**
 * Marco de la vista previa. «Celular» es un marco angosto; «Computadora» pinta la página con su
 * ancho real y la achica para que quepa, así se ve la versión de escritorio y no la de celular.
 */
function PreviewFrame({ device, children }: { device: "cel" | "pc"; children: ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const scale = device === "pc" && box.w > 0 ? Math.min(1, box.w / DESKTOP_WIDTH) : 1;
  const style = device === "pc"
    ? { width: DESKTOP_WIDTH, height: box.h / scale, transform: `scale(${scale})`, transformOrigin: "top left" as const }
    : { height: Math.min(box.h, 820) };

  return (
    <div ref={boxRef} className="flex-1 min-h-0 w-full flex justify-center overflow-hidden">
      {box.h > 0 && (
        <div style={device === "pc" ? { width: DESKTOP_WIDTH * scale, height: box.h } : undefined}>
          <div className={`st-device${device === "cel" ? " st-cel" : ""}`} style={style}>
            <div className="st-scroll">{children}</div>
          </div>
        </div>
      )}
    </div>
  );
}
