"use client";

import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Loader2, Search, X } from "lucide-react";
import {
  GROUP_BYS, GROUP_BY_LABELS, QUICK_RANGES, QUICK_RANGE_LABELS, crDayKey, isDayKey, marginLabel, quickRange,
  showsCost, showsProfit, showsRevenue, soldLabel, stockLabel,
  type GroupBy, type ModeFilter, type ProductReport, type QuickRange, type ReportFilters, type ReportShow, type SupplierAccount,
} from "@/lib/productReport";
import { PURCHASE_MODES, PURCHASE_MODE_LABELS, purchaseModeLabel } from "@/lib/purchaseMode";
import SendReportDialog from "./SendReportDialog";
import { colones, downloadBlob, fetchReportPdf } from "./reportClient";

type Scope = "todos" | "elegir" | "proveedor";

interface ProductOption { _id: string; name: string; barcode?: string }
interface SupplierOption { _id: string; name: string; productCount: number }

const SCOPES: { id: Scope; label: string }[] = [
  { id: "todos", label: "Todos" },
  { id: "elegir", label: "Elegir productos" },
  { id: "proveedor", label: "Por proveedor" },
];
const SHOWS: { id: ReportShow; label: string }[] = [
  { id: "todo", label: "Todo junto" },
  { id: "ventas", label: "Ventas" },
  { id: "ganancias", label: "Ganancias" },
  { id: "gastos", label: "Gastos" },
];
/** Cómo conviene agrupar cada atajo de fechas. */
const GROUP_FOR: Record<QuickRange, GroupBy> = { hoy: "day", ayer: "day", semana: "day", mes: "week", "mes-pasado": "week", anio: "month" };

function Chip({ active, onClick, children, className = "" }: { active: boolean; onClick: () => void; children: React.ReactNode; className?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`min-h-10 rounded-xl border px-3 text-sm font-semibold transition-colors cursor-pointer ${
        active
          ? "gradient-bg text-white border-transparent"
          : "bg-white text-brand-dark/70 border-brand-muted hover:border-brand-pink/40"
      } ${className}`}
    >
      {children}
    </button>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-bold text-brand-dark">{n} · {title}</h3>
      {children}
    </section>
  );
}

/**
 * Reporte de ventas por producto: filtros a la izquierda y vista previa a la derecha. Desde acá
 * se descarga el PDF o el Excel y se manda el reporte, o la liquidación de un proveedor.
 */
export default function ProductReportDialog({ onClose }: { onClose: () => void }) {
  const today = useMemo(() => crDayKey(new Date()), []);
  const [scope, setScope] = useState<Scope>("todos");
  const [productIds, setProductIds] = useState<string[]>([]);
  const [supplierIds, setSupplierIds] = useState<string[]>([]);
  const [quick, setQuick] = useState<QuickRange | "otras">("mes");
  const [range, setRange] = useState(() => quickRange("mes", today));
  const [groupBy, setGroupBy] = useState<GroupBy>("week");
  const [show, setShow] = useState<ReportShow>("todo");
  const [mode, setMode] = useState<ModeFilter>("todos");
  const [includeSuppliers, setIncludeSuppliers] = useState(true);
  const [search, setSearch] = useState("");

  const [products, setProducts] = useState<ProductOption[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [report, setReport] = useState<ProductReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"" | "pdf" | "excel">("");
  const [actionError, setActionError] = useState("");
  const [sendTo, setSendTo] = useState<{ account: SupplierAccount | null } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    Promise.all([
      fetch("/api/admin/products").then((r) => (r.ok ? r.json() : { products: [] })),
      fetch("/api/admin/suppliers").then((r) => (r.ok ? r.json() : { suppliers: [] })),
    ]).then(([p, s]) => {
      if (!alive) return;
      setProducts(((p.products ?? []) as ProductOption[]).map((x) => ({ _id: String(x._id), name: x.name, barcode: x.barcode })).sort((a, b) => a.name.localeCompare(b.name, "es")));
      setSuppliers((s.suppliers ?? []) as SupplierOption[]);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, []);

  const datesOk = isDayKey(range.from) && isDayKey(range.to) && range.from <= range.to;
  const missing = scope === "elegir" && productIds.length === 0
    ? "Elegí al menos un producto."
    : scope === "proveedor" && supplierIds.length === 0
      ? "Elegí al menos un proveedor."
      : !datesOk
        ? "Revisá las fechas: la inicial no puede ser posterior a la final."
        : "";

  const filters: ReportFilters = useMemo(() => ({
    from: range.from,
    to: range.to,
    groupBy,
    productIds: scope === "elegir" ? productIds : [],
    supplierIds: scope === "proveedor" ? supplierIds : [],
    mode,
    show,
  }), [range, groupBy, scope, productIds, supplierIds, mode, show]);
  const filtersKey = JSON.stringify(filters);

  useEffect(() => {
    if (missing) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const res = await fetch("/api/admin/reports/products", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: filtersKey,
          signal: controller.signal,
        });
        const data = await res.json().catch(() => null) as { report?: ProductReport; error?: string } | null;
        if (!res.ok || !data?.report) throw new Error(data?.error ?? "No se pudo armar el reporte.");
        setReport(data.report);
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "No se pudo armar el reporte.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [filtersKey, missing, reloadKey]);

  function pickQuick(kind: QuickRange) {
    setQuick(kind);
    setRange(quickRange(kind, today));
    setGroupBy(GROUP_FOR[kind]);
  }

  function toggle(list: string[], id: string): string[] {
    return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  }

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return products.filter((p) => !productIds.includes(p._id) && (p.name.toLowerCase().includes(q) || (p.barcode ?? "").includes(q))).slice(0, 6);
  }, [search, products, productIds]);
  const nameOf = (id: string) => products.find((p) => p._id === id)?.name ?? "Producto";

  const shown = missing ? null : report;
  const rev = showsRevenue(show);
  const cost = showsCost(show);
  const profit = showsProfit(show);
  const moneyCols = (rev ? 1 : 0) + (cost ? 1 : 0) + (profit ? 1 : 0);
  const ready = !!shown && !loading && !error && shown.rows.length > 0;

  async function downloadPdf() {
    if (!shown) return;
    setBusy("pdf");
    setActionError("");
    try {
      const { blob, filename } = await fetchReportPdf({ filters: shown.filters, includeSuppliers });
      downloadBlob(blob, filename);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "No se pudo generar el PDF.");
    } finally {
      setBusy("");
    }
  }

  async function downloadExcel() {
    if (!shown) return;
    setBusy("excel");
    setActionError("");
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.utils.book_new();
      const rows = shown.rows.map((r) => ({
        Producto: r.name,
        Proveedor: r.supplierName,
        "Forma de compra": purchaseModeLabel(r.mode),
        Unidades: r.units,
        Kilos: r.kg,
        Ventas: r.revenue,
        Gastos: r.cost,
        Ganancia: r.profit,
        "Margen %": r.margin ?? "",
      }));
      rows.push({
        Producto: "Total", Proveedor: "", "Forma de compra": "", Unidades: shown.totals.units, Kilos: shown.totals.kg,
        Ventas: shown.totals.revenue, Gastos: shown.totals.cost, Ganancia: shown.totals.profit, "Margen %": shown.totals.margin ?? "",
      });
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Productos");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(shown.periods.map((p) => ({
        [GROUP_BY_LABELS[shown.filters.groupBy]]: p.label, Unidades: p.units, Kilos: p.kg, Ventas: p.revenue, Gastos: p.cost, Ganancia: p.profit,
      }))), "Por período");
      if (shown.suppliers.length > 0) {
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(shown.suppliers.flatMap((s) => s.items.map((i) => ({
          Proveedor: s.name,
          Producto: i.name,
          "Forma de compra": purchaseModeLabel(i.mode),
          Entregado: i.delivered ?? "",
          Vendido: i.sold,
          Queda: i.remaining ?? "",
          "Precio acordado": i.unitCost,
          "A pagar": i.mode === "consignacion" ? i.soldCost : "",
        })))), "Proveedores");
      }
      XLSX.writeFile(wb, `reporte-ventas-${shown.filters.from}-a-${shown.filters.to}.xlsx`);
    } catch {
      setActionError("No se pudo generar el Excel.");
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
        <DialogContent className="max-w-6xl">
          <DialogHeader>
            <DialogTitle>Generar reporte</DialogTitle>
            <DialogDescription>Elegí qué querés ver. La vista previa cambia con cada filtro.</DialogDescription>
          </DialogHeader>

          <div className="px-6 pb-6 pt-2 space-y-5">
            <div className="grid gap-6 lg:grid-cols-[minmax(0,27rem)_minmax(0,1fr)]">
              {/* Filtros */}
              <div className="space-y-5">
                <Step n={1} title="Productos">
                  <div className="flex flex-wrap gap-2">
                    {SCOPES.map((s) => (
                      <Chip key={s.id} active={scope === s.id} onClick={() => setScope(s.id)}>{s.label}</Chip>
                    ))}
                  </div>
                  {scope === "todos" && <p className="text-xs text-brand-dark/60">Todos los productos que tuvieron ventas en estas fechas.</p>}
                  {scope === "elegir" && (
                    <div className="space-y-2">
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-dark/40" aria-hidden="true" />
                        <input
                          type="search"
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                          placeholder="Buscar por nombre o código de barras"
                          aria-label="Buscar producto"
                          className="w-full rounded-xl border border-brand-muted py-2.5 pl-9 pr-3 text-sm focus:border-brand-pink focus:outline-none"
                        />
                      </div>
                      {matches.length > 0 && (
                        <ul className="overflow-hidden rounded-xl border border-brand-muted">
                          {matches.map((p) => (
                            <li key={p._id}>
                              <button
                                type="button"
                                onClick={() => { setProductIds((ids) => [...ids, p._id]); setSearch(""); }}
                                className="block w-full cursor-pointer px-3 py-2.5 text-left text-sm text-brand-dark hover:bg-brand-muted"
                              >
                                {p.name}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      {search.trim() !== "" && matches.length === 0 && <p className="text-xs text-brand-dark/60">Ningún producto coincide.</p>}
                      {productIds.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2">
                          {productIds.map((id) => (
                            <span key={id} className="inline-flex items-center gap-1 rounded-lg bg-brand-muted py-1 pl-2.5 pr-1 text-sm text-brand-dark">
                              {nameOf(id)}
                              <button
                                type="button"
                                onClick={() => setProductIds((ids) => ids.filter((x) => x !== id))}
                                aria-label={`Quitar ${nameOf(id)}`}
                                className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-brand-dark/60 hover:bg-white hover:text-brand-dark"
                              >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {scope === "proveedor" && (
                    suppliers.length === 0
                      ? <p className="text-xs text-brand-dark/60">Todavía no hay proveedores. Agregalos en Finanzas → Proveedores y asignalos en la ficha de cada producto.</p>
                      : (
                        <div className="flex flex-wrap gap-2">
                          {suppliers.map((s) => (
                            <Chip key={s._id} active={supplierIds.includes(s._id)} onClick={() => setSupplierIds((ids) => toggle(ids, s._id))}>
                              {s.name} · {s.productCount}
                            </Chip>
                          ))}
                        </div>
                      )
                  )}
                </Step>

                <Step n={2} title="Fechas">
                  <div className="flex flex-wrap gap-2">
                    {QUICK_RANGES.map((k) => (
                      <Chip key={k} active={quick === k} onClick={() => pickQuick(k)}>{QUICK_RANGE_LABELS[k]}</Chip>
                    ))}
                    <Chip active={quick === "otras"} onClick={() => setQuick("otras")}>Otras fechas</Chip>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <label className="block text-xs text-brand-dark/60">Desde
                      <input
                        type="date" value={range.from} max={today}
                        onChange={(e) => { setQuick("otras"); setRange((r) => ({ ...r, from: e.target.value })); }}
                        className="mt-1 w-full rounded-xl border border-brand-muted px-3 py-2.5 text-sm text-brand-dark focus:border-brand-pink focus:outline-none"
                      />
                    </label>
                    <label className="block text-xs text-brand-dark/60">Hasta
                      <input
                        type="date" value={range.to} max={today}
                        onChange={(e) => { setQuick("otras"); setRange((r) => ({ ...r, to: e.target.value })); }}
                        className="mt-1 w-full rounded-xl border border-brand-muted px-3 py-2.5 text-sm text-brand-dark focus:border-brand-pink focus:outline-none"
                      />
                    </label>
                    <label className="col-span-2 block text-xs text-brand-dark/60 sm:col-span-1">Agrupar por
                      <select
                        value={groupBy}
                        onChange={(e) => setGroupBy(e.target.value as GroupBy)}
                        className="mt-1 w-full rounded-xl border border-brand-muted bg-white px-3 py-2.5 text-sm text-brand-dark focus:border-brand-pink focus:outline-none"
                      >
                        {GROUP_BYS.map((g) => <option key={g} value={g}>{GROUP_BY_LABELS[g]}</option>)}
                      </select>
                    </label>
                  </div>
                </Step>

                <Step n={3} title="Qué mostrar">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {SHOWS.map((s) => (
                      <Chip key={s.id} active={show === s.id} onClick={() => setShow(s.id)} className="px-2">{s.label}</Chip>
                    ))}
                  </div>
                  <p className="text-xs leading-relaxed text-brand-dark/60">Ventas es lo que cobraste. Gastos es lo que te costó cada producto vendido. Ganancia es la diferencia.</p>
                </Step>

                <Step n={4} title="Cómo le comprás al proveedor">
                  <div className="grid grid-cols-2 gap-2">
                    <Chip active={mode === "todos"} onClick={() => setMode("todos")}>Todos</Chip>
                    {PURCHASE_MODES.map((m) => (
                      <Chip key={m} active={mode === m} onClick={() => setMode(m)}>{PURCHASE_MODE_LABELS[m]}</Chip>
                    ))}
                  </div>
                  <p className="text-xs leading-relaxed text-brand-dark/60">En consignación solo le pagás al proveedor lo que se vendió. La forma de compra se define en la ficha de cada producto.</p>
                </Step>

                <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-brand-muted/60 p-3">
                  <input type="checkbox" checked={includeSuppliers} onChange={(e) => setIncludeSuppliers(e.target.checked)} className="mt-0.5 h-5 w-5 accent-brand-pink" />
                  <span>
                    <span className="block text-sm font-semibold text-brand-dark">Agregar la cuenta por proveedor</span>
                    <span className="block text-xs text-brand-dark/60">Cuánto le debés a cada uno según lo vendido.</span>
                  </span>
                </label>
              </div>

              {/* Vista previa */}
              <div className="min-w-0 space-y-3 rounded-2xl bg-brand-muted/50 p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h3 className="text-sm font-bold text-brand-dark">Vista previa</h3>
                  <p className="flex items-center gap-2 text-xs text-brand-dark/60">
                    {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                    {shown ? `${shown.rangeLabel} · por ${GROUP_BY_LABELS[shown.filters.groupBy].toLowerCase()}` : ""}
                  </p>
                </div>

                {missing && <p className="rounded-xl bg-white p-6 text-center text-sm text-brand-dark/60">{missing}</p>}
                {!missing && error && (
                  <div role="alert" className="rounded-xl bg-white p-6 text-center text-sm text-red-700">
                    <p>{error}</p>
                    <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="mt-2 cursor-pointer font-semibold underline">Probar de nuevo</button>
                  </div>
                )}
                {!missing && !error && !shown && <p className="rounded-xl bg-white p-6 text-center text-sm text-brand-dark/60">Armando el reporte…</p>}

                {shown && !error && (
                  <>
                    <div className={`grid gap-2 ${moneyCols === 3 ? "sm:grid-cols-3" : moneyCols === 2 ? "sm:grid-cols-2" : ""}`}>
                      {rev && (
                        <div className="rounded-xl bg-white p-3">
                          <p className="text-xs text-brand-dark/60">Ventas</p>
                          <p className="font-brand text-xl font-bold text-brand-dark">{colones(shown.totals.revenue)}</p>
                          <p className="text-xs text-brand-dark/60">{soldLabel(shown.totals.units, shown.totals.kg)}</p>
                        </div>
                      )}
                      {cost && (
                        <div className="rounded-xl bg-white p-3">
                          <p className="text-xs text-brand-dark/60">Gastos</p>
                          <p className="font-brand text-xl font-bold text-brand-dark">{colones(shown.totals.cost)}</p>
                          <p className="text-xs text-brand-dark/60">costo de lo vendido</p>
                        </div>
                      )}
                      {profit && (
                        <div className="rounded-xl bg-brand-dark p-3 text-white">
                          <p className="text-xs text-white/75">Ganancia</p>
                          <p className="font-brand text-xl font-bold">{colones(shown.totals.profit)}</p>
                          <p className="text-xs text-white/75">{shown.totals.margin === null ? "sin ventas" : `${marginLabel(shown.totals.margin)} de margen`}</p>
                        </div>
                      )}
                    </div>

                    {shown.rows.length === 0 ? (
                      <p className="rounded-xl bg-white p-6 text-center text-sm text-brand-dark/60">No hubo ventas con estos filtros. Probá con otras fechas u otra combinación.</p>
                    ) : (
                      <div className="max-h-80 overflow-auto rounded-xl bg-white">
                        <table className="w-full min-w-[30rem] text-sm">
                          <thead className="sticky top-0 bg-white text-xs text-brand-dark/60">
                            <tr className="border-b border-brand-dark/80">
                              <th className="px-3 py-2 text-left font-semibold">Producto</th>
                              <th className="px-3 py-2 text-right font-semibold">Vendido</th>
                              {rev && <th className="px-3 py-2 text-right font-semibold">Ventas</th>}
                              {cost && <th className="px-3 py-2 text-right font-semibold">Gastos</th>}
                              {profit && <th className="px-3 py-2 text-right font-semibold">Ganancia</th>}
                            </tr>
                          </thead>
                          <tbody className="tabular-nums">
                            {shown.rows.map((r) => (
                              <tr key={r.key} className="border-b border-brand-muted last:border-0">
                                <td className="px-3 py-2">
                                  <p className="font-semibold text-brand-dark">{r.name}</p>
                                  {(r.supplierName || r.mode) && (
                                    <p className="text-xs text-brand-dark/60">{[r.supplierName, purchaseModeLabel(r.mode)].filter(Boolean).join(" · ")}</p>
                                  )}
                                </td>
                                <td className="whitespace-nowrap px-3 py-2 text-right">{soldLabel(r.units, r.kg)}</td>
                                {rev && <td className="whitespace-nowrap px-3 py-2 text-right">{colones(r.revenue)}</td>}
                                {cost && <td className="whitespace-nowrap px-3 py-2 text-right">{colones(r.cost)}{r.estimatedCost ? " *" : ""}</td>}
                                {profit && <td className={`whitespace-nowrap px-3 py-2 text-right font-semibold ${r.profit < 0 ? "text-red-700" : "text-green-800"}`}>{colones(r.profit)}</td>}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {shown.estimatedCost && shown.rows.length > 0 && (cost || profit) && (
                      <p className="text-xs text-brand-dark/60">* Algunas ventas de estas fechas no guardaban el costo del día: para esas se usó el costo que el producto tiene hoy.</p>
                    )}

                    {includeSuppliers && shown.suppliers.length > 0 && (
                      <div className="space-y-2 rounded-xl bg-white p-3">
                        <h4 className="text-sm font-bold text-brand-dark">Cuenta por proveedor</h4>
                        {shown.suppliers.map((s) => (
                          <div key={s.supplierId} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-brand-muted pt-2 first:border-0 first:pt-0">
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-brand-dark">{s.name}</p>
                              <p className="text-xs text-brand-dark/60">
                                {s.items.map((i) => `${i.name}: ${stockLabel(i.sold, i.byWeight)}`).slice(0, 3).join(" · ")}
                                {s.items.length > 3 ? ` · y ${s.items.length - 3} más` : ""}
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="text-xs text-brand-dark/60">{s.hasConsignment ? "A pagar" : "Ya pagado"}</p>
                              <p className="font-brand text-lg font-bold text-brand-dark">{colones(s.hasConsignment ? s.payable : s.directCost)}</p>
                            </div>
                            <Button type="button" variant="secondary" size="sm" onClick={() => setSendTo({ account: s })}>Enviarle</Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            {actionError && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{actionError}</p>}

            <div className="flex flex-col gap-3 border-t border-brand-muted pt-4 sm:flex-row sm:items-center">
              <p className="flex-1 text-xs text-brand-dark/60">El PDF sale con tu logo y los datos del negocio.</p>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button type="button" variant="cancel" onClick={downloadExcel} disabled={!ready || busy !== ""}>
                  {busy === "excel" && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                  Descargar Excel
                </Button>
                <Button type="button" variant="secondary" onClick={() => setSendTo({ account: null })} disabled={!ready || busy !== ""}>Enviar por correo</Button>
                <Button type="button" onClick={downloadPdf} disabled={!ready || busy !== ""}>
                  {busy === "pdf" && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                  Generar PDF
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {sendTo && shown && (
        <SendReportDialog
          report={shown}
          account={sendTo.account}
          includeSuppliers={includeSuppliers}
          onClose={() => setSendTo(null)}
          onSent={() => setReloadKey((k) => k + 1)}
        />
      )}
    </>
  );
}
