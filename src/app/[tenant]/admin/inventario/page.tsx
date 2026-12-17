"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import StatsCard from "@/components/admin/StatsCard";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { STICKY_THEAD, TableScroll, TableToolbar } from "@/components/admin/TableToolbar";
import { distinctValues, matchesSearch } from "@/lib/tableSearch";
import { PURCHASE_MODES, PURCHASE_MODE_LABELS, purchaseModeLabel } from "@/lib/purchaseMode";
import { toMaterialUnits } from "@/lib/supplierDelivery";
import type { InventoryData, InventoryRow } from "@/server/services/inventory";
import type { TransferDTO } from "@/server/services/supplierDeliveries";
import { colones, crDateShort, crTimeShort, qtyText } from "@/components/admin/proveedores/deliveryText";
import { AlertTriangle, ArrowRightLeft, Check, HandCoins, History, Loader2, Package, TrendingUp, X } from "lucide-react";

const NONE = "__none__";
const LOW_STOCK = 3;

function stockLevel(stock: number): "sin" | "bajo" | "con" {
  if (stock <= 0) return "sin";
  return stock <= LOW_STOCK ? "bajo" : "con";
}

/**
 * Inventario: existencias de cada producto con lo que valen (venta y ganancia potencial), la última
 * entrega y lo que se le debe al proveedor, con búsqueda, filtros y encabezado fijo. Desde acá se
 * corrigen las existencias y se pasa mercadería de la venta a materia prima.
 */
export default function AdminInventarioPage() {
  const [data, setData] = useState<InventoryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [editError, setEditError] = useState("");
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [supplier, setSupplier] = useState("");
  const [mode, setMode] = useState("");
  const [level, setLevel] = useState("");
  const [debtOnly, setDebtOnly] = useState("");

  const [transferring, setTransferring] = useState<InventoryRow | null>(null);
  const [transferForm, setTransferForm] = useState({ quantity: "", note: "" });
  const [transferError, setTransferError] = useState("");
  const [history, setHistory] = useState<TransferDTO[] | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/inventory");
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "No se pudo cargar el inventario.");
      setData(d as InventoryData);
      setLoadError("");
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "No se pudo cargar el inventario.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (editingId && inputRef.current) inputRef.current.focus();
  }, [editingId]);

  const rows = useMemo(() => data?.rows ?? [], [data]);
  const supply = data?.supply ?? false;
  const canTransfer = data?.materials ?? false;

  const shown = useMemo(() => rows.filter((p) => {
    if (category && p.category !== category) return false;
    if (supplier && (p.supplierId || NONE) !== supplier) return false;
    if (mode && (p.purchaseMode || NONE) !== mode) return false;
    if (level && stockLevel(p.stock) !== level) return false;
    if (debtOnly && p.debt <= 0) return false;
    return matchesSearch(search, p.name, p.category, p.supplierName, p.material?.name ?? "");
  }), [rows, category, supplier, mode, level, debtOnly, search]);

  const totals = useMemo(() => shown.reduce((t, p) => ({
    units: t.units + (p.soldBy === "kg" ? 0 : Math.max(0, p.stock)),
    kg: t.kg + (p.soldBy === "kg" ? Math.max(0, p.stock) : 0),
    stockCost: t.stockCost + p.stockCost,
    potentialSale: t.potentialSale + p.potentialSale,
    potentialProfit: t.potentialProfit + p.potentialProfit,
    debt: t.debt + p.debt,
  }), { units: 0, kg: 0, stockCost: 0, potentialSale: 0, potentialProfit: 0, debt: 0 }), [shown]);
  const lowStock = shown.filter((p) => stockLevel(p.stock) === "bajo").length;
  const outOfStock = shown.filter((p) => stockLevel(p.stock) === "sin").length;

  const supplierOptions = useMemo(() => {
    const names = new Map<string, string>();
    for (const p of rows) if (p.supplierId) names.set(p.supplierId, p.supplierName || "Proveedor");
    return [
      ...Array.from(names, ([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, "es")),
      { value: NONE, label: "Sin proveedor" },
    ];
  }, [rows]);

  function startEdit(p: InventoryRow) {
    setEditingId(p._id);
    setEditValue(String(p.stock ?? 0));
    setEditError("");
  }

  function cancelEdit() {
    setEditingId(null);
    setEditValue("");
    setEditError("");
  }

  async function handleStockSave(p: InventoryRow) {
    // Los de kilo aceptan decimales (11,5 kg); los de unidad, enteros.
    const value = Number(editValue.replace(",", "."));
    if (!Number.isFinite(value) || value < 0) { setEditError("Escribí un número de 0 o más."); return; }
    if (p.soldBy !== "kg" && !Number.isInteger(value)) { setEditError("Este producto va por unidad: usá un número entero."); return; }
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/products/${p._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stock: Math.round(value * 1000) / 1000 }),
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "No se pudo guardar.");
      await load();
      setEditingId(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  }

  function openTransfer(p: InventoryRow) {
    setTransferForm({ quantity: "", note: "" });
    setTransferError("");
    setTransferring(p);
  }

  async function saveTransfer() {
    if (!transferring) return;
    setSaving(true);
    setTransferError("");
    try {
      const res = await fetch("/api/admin/inventory/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: transferring._id, quantity: Number(transferForm.quantity.replace(",", ".")), note: transferForm.note }),
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "No se pudo pasar a materia prima.");
      setTransferring(null);
      await load();
    } catch (err) {
      setTransferError(err instanceof Error ? err.message : "No se pudo pasar a materia prima.");
    } finally {
      setSaving(false);
    }
  }

  async function openHistory() {
    setHistory([]);
    const res = await fetch("/api/admin/inventory/transfers");
    const d = await res.json().catch(() => null) as { transfers?: TransferDTO[] } | null;
    setHistory(d?.transfers ?? []);
  }

  const transferQty = Number(transferForm.quantity.replace(",", ".")) || 0;
  const colCount = 8 + (supply ? 2 : 0);

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div>
        <h1 className="font-brand text-2xl md:text-3xl font-bold text-brand-dark">Inventario</h1>
        <p className="text-brand-dark/50 text-sm mt-1">{rows.length} productos en catálogo</p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatsCard
          label="En existencias"
          value={[totals.units > 0 || totals.kg === 0 ? `${totals.units.toLocaleString("es-CR")} u` : "", totals.kg > 0 ? `${totals.kg.toLocaleString("es-CR", { maximumFractionDigits: 3 })} kg` : ""].filter(Boolean).join(" · ")}
          icon={Package}
          color="pink"
          sub={`${outOfStock} sin existencias · ${lowStock} con poco`}
        />
        <StatsCard label="Venta potencial" value={colones(totals.potentialSale)} icon={TrendingUp} color="green" sub="Si se vende todo al precio actual" />
        <StatsCard label="Ganancia potencial" value={colones(totals.potentialProfit)} icon={TrendingUp} color="green" sub={`Costo de lo que hay: ${colones(totals.stockCost)}`} />
        {supply ? (
          <StatsCard label="Debés a proveedores" value={colones(totals.debt)} icon={HandCoins} color="orange" sub="Entregado menos lo pagado" />
        ) : (
          <StatsCard label="Poco en existencias" value={lowStock} icon={AlertTriangle} color="orange" sub={`Productos con 1 a ${LOW_STOCK}`} />
        )}
      </div>

      {loadError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{loadError}</p>}

      {loading ? (
        <div className="text-brand-dark/40 text-sm">Cargando...</div>
      ) : (
        <div className="space-y-3">
          <TableToolbar
            search={search}
            onSearch={setSearch}
            placeholder="Buscar producto, categoría o proveedor…"
            shown={shown.length}
            total={rows.length}
            filters={[
              { label: "Categoría", value: category, onChange: setCategory, options: distinctValues(rows.map((p) => p.category)).map((c) => ({ value: c, label: c })), allLabel: "Todas las categorías" },
              ...(supply ? [{ label: "Proveedor", value: supplier, onChange: setSupplier, options: supplierOptions, allLabel: "Todos los proveedores" }] : []),
              {
                label: "Forma de compra", value: mode, onChange: setMode, allLabel: "Toda forma de compra",
                options: [...PURCHASE_MODES.map((m) => ({ value: m, label: PURCHASE_MODE_LABELS[m] })), { value: NONE, label: "Sin definir" }],
              },
              {
                label: "Existencias", value: level, onChange: setLevel, allLabel: "Todas las existencias",
                options: [{ value: "sin", label: "Sin existencias" }, { value: "bajo", label: `Poco (1 a ${LOW_STOCK})` }, { value: "con", label: "Con existencias" }],
              },
              ...(supply ? [{ label: "Deuda", value: debtOnly, onChange: setDebtOnly, options: [{ value: "si", label: "Con deuda al proveedor" }], allLabel: "Con y sin deuda" }] : []),
            ]}
          >
            {canTransfer && (
              <Button type="button" variant="secondary" size="sm" onClick={openHistory}>
                <History className="mr-1.5 h-4 w-4" aria-hidden="true" /> Pasado a materia prima
              </Button>
            )}
          </TableToolbar>

          <div className="bg-white rounded-2xl card-shadow">
            <TableScroll>
              <table className="w-full text-sm min-w-[900px] xl:[&_td]:px-3 xl:[&_th]:px-3">
                <thead className={STICKY_THEAD}>
                  <tr className="text-brand-dark/50 text-xs uppercase tracking-wider">
                    <th className="text-left px-4 py-3">Producto</th>
                    <th className="text-right px-4 py-3">Precio</th>
                    <th className="text-right px-4 py-3">Costo</th>
                    <th className="text-left px-4 py-3">Existencias</th>
                    <th className="text-right px-4 py-3">Vendidos</th>
                    <th className="text-right px-4 py-3">Venta potencial</th>
                    <th className="text-right px-4 py-3">Ganancia potencial</th>
                    {supply && <th className="text-left px-4 py-3">Última entrega</th>}
                    {supply && <th className="text-right px-4 py-3">Debe al proveedor</th>}
                    <th className="px-4 py-3"><span className="sr-only">Acciones</span></th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((p) => {
                    const kg = p.soldBy === "kg";
                    const lvl = stockLevel(p.stock);
                    return (
                      <tr key={p._id} className="border-t border-brand-muted/50 align-top hover:bg-brand-muted/20 transition-colors">
                        <td className="px-4 py-3">
                          <p className="font-medium text-brand-dark">{p.name}</p>
                          <p className="text-xs text-brand-dark/50">
                            {[p.category, p.supplierName, purchaseModeLabel(p.purchaseMode), p.available ? "" : "No disponible"].filter(Boolean).join(" · ")}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-brand-dark tabular-nums">
                          {colones(p.price)}{kg && <span className="text-xs font-normal text-brand-dark/50">/kg</span>}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right text-brand-dark/60 tabular-nums">{p.cost > 0 ? colones(p.cost) : "—"}</td>
                        <td className="px-4 py-3">
                          {editingId === p._id ? (
                            <div>
                              <div className="flex items-center gap-1.5">
                                <input
                                  ref={inputRef}
                                  type="number"
                                  min={0}
                                  step={kg ? 0.001 : 1}
                                  inputMode={kg ? "decimal" : "numeric"}
                                  value={editValue}
                                  onChange={(e) => setEditValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") handleStockSave(p);
                                    if (e.key === "Escape") cancelEdit();
                                  }}
                                  aria-label={`Existencias de ${p.name}`}
                                  className="w-24 border border-brand-pink rounded-lg px-2 py-1 text-sm focus:outline-none"
                                />
                                <button onClick={() => handleStockSave(p)} disabled={saving} aria-label="Guardar" className="p-1 rounded-lg text-emerald-600 hover:bg-emerald-50 transition-colors cursor-pointer disabled:opacity-40">
                                  <Check className="w-4 h-4" />
                                </button>
                                <button onClick={cancelEdit} aria-label="Cancelar" className="p-1 rounded-lg text-brand-dark/40 hover:bg-brand-muted transition-colors cursor-pointer">
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                              {editError && <p role="alert" className="mt-1 text-xs text-red-700">{editError}</p>}
                            </div>
                          ) : (
                            <button
                              onClick={() => startEdit(p)}
                              title="Corregir existencias"
                              className={`whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-semibold cursor-pointer transition-opacity hover:opacity-70 ${
                                lvl === "sin" ? "bg-red-50 text-red-500" : lvl === "bajo" ? "bg-yellow-50 text-amber-600" : "bg-emerald-50 text-emerald-600"
                              }`}
                            >
                              {qtyText(p.stock, kg)}
                            </button>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right text-brand-dark/70 tabular-nums">{p.sold.toLocaleString("es-CR", { maximumFractionDigits: 3 })}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-right text-brand-dark tabular-nums">{p.potentialSale > 0 ? colones(p.potentialSale) : "—"}</td>
                        <td className={`whitespace-nowrap px-4 py-3 text-right tabular-nums ${p.potentialProfit < 0 ? "text-red-700" : "text-brand-dark/70"}`}>
                          {p.potentialSale > 0 && p.cost > 0 ? colones(p.potentialProfit) : "—"}
                        </td>
                        {supply && (
                          <td className="whitespace-nowrap px-4 py-3 text-brand-dark/70 tabular-nums">
                            {p.lastDelivery ? <>{crDateShort(p.lastDelivery)}<span className="block text-xs text-brand-dark/40">{crTimeShort(p.lastDelivery)}</span></> : "—"}
                          </td>
                        )}
                        {supply && (
                          <td className={`whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums ${p.debt > 0 ? "text-red-700" : "text-brand-dark/40"}`}>
                            {p.debt > 0 ? colones(p.debt) : "—"}
                          </td>
                        )}
                        <td className="px-4 py-2 text-right">
                          {canTransfer && p.material && (
                            <button
                              type="button"
                              onClick={() => openTransfer(p)}
                              disabled={p.stock <= 0}
                              title={`Pasar a ${p.material.name}`}
                              className="inline-flex h-8 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg px-2 text-xs font-semibold text-brand-dark hover:bg-brand-muted disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <ArrowRightLeft className="h-4 w-4" aria-hidden="true" /> Materia prima
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {shown.length === 0 && (
                    <tr>
                      <td colSpan={colCount} className="px-4 py-8 text-center text-brand-dark/40">
                        {rows.length === 0 ? "No hay productos en el catálogo." : "Ningún producto coincide con la búsqueda."}
                      </td>
                    </tr>
                  )}
                </tbody>
                {shown.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-brand-muted font-semibold text-brand-dark">
                      <td className="px-4 py-3" colSpan={5}>Total {shown.length === rows.length ? "" : "de lo filtrado"}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{colones(totals.potentialSale)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{colones(totals.potentialProfit)}</td>
                      {supply && <td />}
                      {supply && <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{colones(totals.debt)}</td>}
                      <td />
                    </tr>
                  </tfoot>
                )}
              </table>
            </TableScroll>
          </div>
        </div>
      )}

      {transferring?.material && (
        <Dialog open onOpenChange={(o) => { if (!o) setTransferring(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Pasar a materia prima</DialogTitle>
              <DialogDescription>
                De {transferring.name} ({qtyText(transferring.stock, transferring.soldBy === "kg")} para la venta) a {transferring.material.name}.
              </DialogDescription>
            </DialogHeader>
            <form className="px-6 pb-6 pt-2 space-y-4" onSubmit={(e) => { e.preventDefault(); saveTransfer(); }}>
              <label className="block text-sm font-medium text-brand-dark">{transferring.soldBy === "kg" ? "Kilos" : "Unidades"} a pasar
                <input
                  className="mt-1 w-full rounded-xl border border-brand-muted px-3 py-2.5 text-sm focus:border-brand-pink focus:outline-none"
                  type="number" required inputMode="decimal" autoFocus
                  min={transferring.soldBy === "kg" ? 0.001 : 1} max={transferring.stock} step={transferring.soldBy === "kg" ? 0.001 : 1}
                  value={transferForm.quantity} onChange={(e) => setTransferForm({ ...transferForm, quantity: e.target.value })}
                />
              </label>
              {transferQty > 0 && (
                <p className="rounded-xl bg-brand-muted/40 px-3 py-2 text-sm text-brand-dark/80">
                  {transferring.name} baja a <b>{qtyText(Math.max(0, Math.round((transferring.stock - transferQty) * 1000) / 1000), transferring.soldBy === "kg")}</b> y{" "}
                  {transferring.material.name} sube <b>{toMaterialUnits(transferQty, transferring.material.factor).toLocaleString("es-CR", { maximumFractionDigits: 3 })} {transferring.material.unit}</b>.
                  {transferring.purchaseMode === "consignacion" && <span className="block text-xs text-brand-dark/60">Es de consignación: cuenta como usado, igual que lo vendido.</span>}
                </p>
              )}
              <label className="block text-sm font-medium text-brand-dark">Nota <span className="font-normal text-brand-dark/60">· opcional</span>
                <input
                  className="mt-1 w-full rounded-xl border border-brand-muted px-3 py-2.5 text-sm focus:border-brand-pink focus:outline-none"
                  maxLength={200} value={transferForm.note} onChange={(e) => setTransferForm({ ...transferForm, note: e.target.value })}
                  placeholder="Para qué se usó, quién lo pidió…"
                />
              </label>
              {transferError && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{transferError}</p>}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="cancel" onClick={() => setTransferring(null)}>Cancelar</Button>
                <Button type="submit" disabled={saving || transferQty <= 0}>
                  {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                  Pasar a materia prima
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {history && (
        <Dialog open onOpenChange={(o) => { if (!o) setHistory(null); }}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>Pasado a materia prima</DialogTitle>
              <DialogDescription>Lo que salió de la venta para usarse como materia prima, lo más nuevo primero.</DialogDescription>
            </DialogHeader>
            <div className="px-6 pb-6 pt-2 space-y-4">
              {history.length === 0 ? (
                <p className="rounded-xl bg-brand-muted/50 px-4 py-3 text-sm text-brand-dark/70">Todavía no se ha pasado nada a materia prima.</p>
              ) : (
                <div className="rounded-xl border border-brand-muted">
                  <TableScroll contained className="max-h-[50dvh]">
                    <table className="w-full min-w-[520px] text-sm">
                      <thead className={STICKY_THEAD}>
                        <tr className="text-xs uppercase text-brand-dark/50">
                          <th className="px-3 py-2 text-left">Fecha</th>
                          <th className="px-3 py-2 text-left">Producto</th>
                          <th className="px-3 py-2 text-right">Cantidad</th>
                          <th className="px-3 py-2 text-left">Material</th>
                          <th className="px-3 py-2 text-left">Quién</th>
                        </tr>
                      </thead>
                      <tbody>
                        {history.map((t) => (
                          <tr key={t._id} className="border-t border-brand-muted/60 align-top">
                            <td className="whitespace-nowrap px-3 py-2 tabular-nums">{crDateShort(t.date)} <span className="text-xs text-brand-dark/50">{crTimeShort(t.date)}</span></td>
                            <td className="px-3 py-2">{t.productName}{t.note && <span className="block text-xs text-brand-dark/50">{t.note}</span>}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{t.quantity.toLocaleString("es-CR", { maximumFractionDigits: 3 })}</td>
                            <td className="px-3 py-2">+{t.materialQuantity.toLocaleString("es-CR", { maximumFractionDigits: 3 })} {t.materialUnit} {t.materialName}</td>
                            <td className="px-3 py-2 text-brand-dark/60">{t.createdByName}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableScroll>
                </div>
              )}
              <div className="flex justify-end">
                <Button type="button" variant="cancel" onClick={() => setHistory(null)}>Cerrar</Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
