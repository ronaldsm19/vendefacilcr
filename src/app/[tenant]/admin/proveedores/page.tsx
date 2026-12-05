"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ChevronDown, HandCoins, Loader2, PackagePlus, Pencil, Plus, Trash2 } from "lucide-react";
import { crDayKey, quantity as formatQuantity } from "@/lib/productReport";
import { purchaseModeLabel } from "@/lib/purchaseMode";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS, type PaymentMethod } from "@/lib/supplierDelivery";
import type { DeliveryDTO } from "@/server/services/supplierDeliveries";
import DeliveriesTable from "@/components/admin/proveedores/DeliveriesTable";
import DeliveryPaymentsDialog from "@/components/admin/proveedores/DeliveryPaymentsDialog";
import { colones, STATUS_CLASS } from "@/components/admin/proveedores/deliveryText";

interface Supplier { _id: string; name: string; phone: string; email: string; notes: string; productCount: number }
interface ProductRow { _id: string; name: string; soldBy?: string; cost?: number; supplierId?: string; purchaseMode?: string; rawMaterialId?: string; materialFactor?: number }
interface MaterialRow { _id: string; name: string; unit: string }
type Delivery = DeliveryDTO;

/** Hora actual de Costa Rica, HH:MM. */
function crNowTime(): string {
  return new Date().toLocaleTimeString("en-GB", { timeZone: "America/Costa_Rica", hour: "2-digit", minute: "2-digit", hour12: false });
}

const EMPTY_DELIVERY = { productId: "", quantity: "", materialQuantity: "", date: "", time: "", note: "", addToStock: true, paidNow: false, paymentMethod: "efectivo" as PaymentMethod, asExpense: false };

const EMPTY = { name: "", phone: "", email: "", notes: "" };
const inputClass = "w-full rounded-xl border border-brand-muted px-3 py-2.5 text-sm focus:border-brand-pink focus:outline-none";

async function errorOf(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => null) as { error?: string } | null;
  return data?.error ?? fallback;
}

function dayLabel(iso: string): string {
  const [y, m, d] = crDayKey(new Date(iso)).split("-");
  return `${d}/${m}/${y}`;
}

/**
 * Proveedores del negocio: quiénes son, qué productos les compra y la mercadería que dejan. Las
 * entregas alimentan la liquidación de consignación del reporte de ventas (Finanzas → Generar reporte).
 */
export default function AdminSuppliersPage() {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [materials, setMaterials] = useState<MaterialRow[]>([]);
  const [tab, setTab] = useState<"proveedores" | "entregas">("proveedores");
  const [paying, setPaying] = useState<Delivery | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);

  const [editing, setEditing] = useState<{ id: string | null; form: typeof EMPTY } | null>(null);
  const [delivering, setDelivering] = useState<Supplier | null>(null);
  const [deliveryForm, setDeliveryForm] = useState(EMPTY_DELIVERY);
  const [confirmDelete, setConfirmDelete] = useState<Supplier | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  /** Entrega que espera el segundo toque para borrarse. */
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");

  const load = useCallback(async () => {
    try {
      const [s, p, d, m] = await Promise.all([
        fetch("/api/admin/suppliers"),
        fetch("/api/admin/products"),
        fetch("/api/admin/supplier-deliveries"),
        fetch("/api/admin/materials"),
      ]);
      if (!s.ok) throw new Error(await errorOf(s, "No se pudieron cargar los proveedores."));
      setSuppliers(((await s.json()).suppliers ?? []) as Supplier[]);
      setProducts(p.ok ? (((await p.json()).products ?? []) as ProductRow[]).map((x) => ({ ...x, _id: String(x._id) })) : []);
      setDeliveries(d.ok ? (((await d.json()).deliveries ?? []) as Delivery[]) : []);
      setMaterials(m.ok ? (((await m.json()).materials ?? []) as MaterialRow[]).map((x) => ({ ...x, _id: String(x._id) })) : []);
      setLoadError("");
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "No se pudieron cargar los proveedores.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const productsBySupplier = useMemo(() => {
    const map = new Map<string, ProductRow[]>();
    for (const p of products) {
      if (!p.supplierId) continue;
      map.set(p.supplierId, [...(map.get(p.supplierId) ?? []), p]);
    }
    return map;
  }, [products]);

  const supplierNames = useMemo(() => new Map(suppliers.map((s) => [s._id, s.name])), [suppliers]);
  const debtBySupplier = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of deliveries) map.set(d.supplierId, (map.get(d.supplierId) ?? 0) + d.balance);
    return map;
  }, [deliveries]);
  const totalDebt = useMemo(() => deliveries.reduce((sum, d) => sum + d.balance, 0), [deliveries]);
  const kgProducts = useMemo(() => new Set(products.filter((p) => p.soldBy === "kg").map((p) => p._id)), [products]);
  /** Si el producto ya no existe, una cantidad con decimales delata que iba por kilo. */
  const isByWeight = useCallback(
    (productId: string, quantity: number) => kgProducts.has(productId) || (!products.some((p) => p._id === productId) && !Number.isInteger(quantity)),
    [kgProducts, products],
  );

  function replaceDelivery(next: Delivery) {
    setDeliveries((list) => list.map((d) => (d._id === next._id ? next : d)));
    setPaying((cur) => (cur && cur._id === next._id ? next : cur));
  }

  async function saveSupplier() {
    if (!editing) return;
    setSaving(true);
    setFormError("");
    try {
      const res = await fetch(editing.id ? `/api/admin/suppliers/${editing.id}` : "/api/admin/suppliers", {
        method: editing.id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing.form),
      });
      if (!res.ok) throw new Error(await errorOf(res, "No se pudo guardar el proveedor."));
      setEditing(null);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "No se pudo guardar el proveedor.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteSupplier() {
    if (!confirmDelete) return;
    setSaving(true);
    setFormError("");
    try {
      const res = await fetch(`/api/admin/suppliers/${confirmDelete._id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await errorOf(res, "No se pudo borrar el proveedor."));
      setConfirmDelete(null);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "No se pudo borrar el proveedor.");
    } finally {
      setSaving(false);
    }
  }

  function openDelivery(s: Supplier) {
    const own = productsBySupplier.get(s._id) ?? [];
    setDeliveryForm({ ...EMPTY_DELIVERY, productId: own[0]?._id ?? "", date: crDayKey(new Date()), time: crNowTime() });
    setFormError("");
    setDelivering(s);
  }

  async function saveDelivery() {
    if (!delivering) return;
    setSaving(true);
    setFormError("");
    try {
      const res = await fetch("/api/admin/supplier-deliveries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          supplierId: delivering._id,
          ...deliveryForm,
          quantity: Number(deliveryForm.quantity),
          materialQuantity: deliveryMaterial ? Number(deliveryForm.materialQuantity || 0) : 0,
        }),
      });
      if (!res.ok) throw new Error(await errorOf(res, "No se pudo anotar la entrega."));
      setExpanded(delivering._id);
      setDelivering(null);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "No se pudo anotar la entrega.");
    } finally {
      setSaving(false);
    }
  }

  /** Borra la entrega; devuelve el motivo si no se pudo. */
  async function removeDelivery(id: string): Promise<string | null> {
    const res = await fetch(`/api/admin/supplier-deliveries/${id}`, { method: "DELETE" });
    const failed = res.ok ? null : await errorOf(res, "No se pudo borrar la entrega.");
    await load();
    return failed;
  }

  async function deleteDelivery(id: string) {
    // Dos toques: el primero pregunta, el segundo borra.
    if (pendingDelete !== id) {
      setPendingDelete(id);
      setDeleteError("");
      return;
    }
    setPendingDelete(null);
    setDeleteError((await removeDelivery(id)) ?? "");
  }

  const deliveryProducts = delivering ? productsBySupplier.get(delivering._id) ?? [] : [];
  const deliveryProduct = deliveryProducts.find((p) => p._id === deliveryForm.productId);
  const deliveryMaterial = deliveryProduct?.rawMaterialId ? materials.find((m) => m._id === deliveryProduct.rawMaterialId) : undefined;
  const deliveryKg = deliveryProduct?.soldBy === "kg";
  const deliveryQty = Number(deliveryForm.quantity) || 0;
  const deliveryTotalPreview = Math.round(deliveryQty * (deliveryProduct?.cost ?? 0));
  const materialQty = Number(deliveryForm.materialQuantity) || 0;

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-brand text-2xl md:text-3xl font-bold text-brand-dark">Proveedores</h1>
          <p className="mt-1 text-sm text-brand-dark/60">A quién le comprás, lo que te deja cada uno y sus datos para mandarle el reporte.</p>
        </div>
        <Button type="button" onClick={() => { setFormError(""); setEditing({ id: null, form: EMPTY }); }}>
          <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
          Nuevo proveedor
        </Button>
      </div>

      {!loading && !loadError && suppliers.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <div role="tablist" aria-label="Vista" className="inline-flex rounded-full bg-brand-muted/60 p-1">
            {([["proveedores", "Proveedores"], ["entregas", `Entregas (${deliveries.length})`]] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={`cursor-pointer rounded-full px-4 py-1.5 text-sm font-semibold ${tab === key ? "bg-white text-brand-dark shadow-sm" : "text-brand-dark/60 hover:text-brand-dark"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {totalDebt > 0 && (
            <p className="text-sm text-brand-dark/70">Les debés en total <b className="text-brand-dark">{colones(totalDebt)}</b></p>
          )}
        </div>
      )}

      {loading && <p className="text-sm text-brand-dark/60">Cargando proveedores…</p>}
      {loadError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{loadError}</p>}

      {!loading && !loadError && suppliers.length === 0 && (
        <div className="rounded-2xl bg-white p-8 text-center card-shadow">
          <p className="font-semibold text-brand-dark">Todavía no tenés proveedores.</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-brand-dark/60">
            Agregá el primero y después elegilo en la ficha de cada producto. Con eso el reporte de Finanzas te dice cuánto se vendió de cada proveedor y cuánto le debés.
          </p>
        </div>
      )}

      {tab === "entregas" && !loading && !loadError && suppliers.length > 0 && (
        <DeliveriesTable
          deliveries={deliveries}
          supplierNames={supplierNames}
          byWeight={isByWeight}
          onPayments={setPaying}
          onDelete={(d) => removeDelivery(d._id)}
        />
      )}

      <div className={`space-y-3 ${tab === "entregas" ? "hidden" : ""}`}>
        {suppliers.map((s) => {
          const own = productsBySupplier.get(s._id) ?? [];
          const mine = deliveries.filter((d) => d.supplierId === s._id);
          const open = expanded === s._id;
          return (
            <div key={s._id} className="rounded-2xl bg-white card-shadow">
              <div className="flex flex-wrap items-center gap-3 p-4">
                <button
                  type="button"
                  onClick={() => setExpanded(open ? null : s._id)}
                  aria-expanded={open}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                >
                  <ChevronDown className={`h-5 w-5 shrink-0 text-brand-dark/50 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-brand-dark">{s.name}</span>
                    <span className="block truncate text-xs text-brand-dark/60">
                      {[`${own.length} ${own.length === 1 ? "producto" : "productos"}`, s.phone, s.email].filter(Boolean).join(" · ")}
                    </span>
                    {(debtBySupplier.get(s._id) ?? 0) > 0 && (
                      <span className="mt-0.5 block text-xs font-semibold text-red-700">Le debés {colones(debtBySupplier.get(s._id) ?? 0)}</span>
                    )}
                  </span>
                </button>
                <div className="flex gap-2">
                  <Button type="button" variant="secondary" size="sm" onClick={() => openDelivery(s)}>
                    <PackagePlus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Anotar entrega
                  </Button>
                  <Button type="button" variant="ghost" size="icon" aria-label={`Editar ${s.name}`} onClick={() => { setFormError(""); setEditing({ id: s._id, form: { name: s.name, phone: s.phone, email: s.email, notes: s.notes } }); }}>
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <Button type="button" variant="ghost" size="icon" aria-label={`Borrar ${s.name}`} onClick={() => { setFormError(""); setConfirmDelete(s); }}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>

              {open && (
                <div className="grid gap-6 border-t border-brand-muted p-4 md:grid-cols-2">
                  <div>
                    <h2 className="mb-2 text-sm font-bold text-brand-dark">Sus productos</h2>
                    {own.length === 0 ? (
                      <p className="text-sm text-brand-dark/60">Ninguno todavía. Elegí este proveedor en la ficha del producto (Productos → Editar).</p>
                    ) : (
                      <ul className="space-y-1.5 text-sm">
                        {own.map((p) => (
                          <li key={p._id} className="flex justify-between gap-3">
                            <span className="text-brand-dark">{p.name}</span>
                            <span className="shrink-0 text-brand-dark/60">{purchaseModeLabel(p.purchaseMode) || "Sin definir"}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {s.notes && <p className="mt-3 text-sm text-brand-dark/70">{s.notes}</p>}
                  </div>
                  <div>
                    <h2 className="mb-2 text-sm font-bold text-brand-dark">Últimas entregas</h2>
                    {mine.length === 0 ? (
                      <p className="text-sm text-brand-dark/60">Sin entregas anotadas. Anotalas para que la liquidación diga cuánto queda.</p>
                    ) : (
                      <ul className="space-y-1.5 text-sm">
                        {mine.slice(0, 12).map((d) => {
                          const byWeight = isByWeight(d.productId, d.quantity);
                          return (
                            <li key={d._id} className="flex items-center gap-3">
                              <span className="w-20 shrink-0 tabular-nums text-brand-dark/60">{dayLabel(d.date)}</span>
                              <span className="min-w-0 flex-1 truncate text-brand-dark">{d.productName}{d.note ? ` · ${d.note}` : ""}</span>
                              <span className="shrink-0 font-semibold tabular-nums text-brand-dark">{formatQuantity(d.quantity)} {byWeight ? "kg" : "u"}</span>
                              <button
                                type="button"
                                onClick={() => setPaying(d)}
                                title={d.balance > 0 ? `Debe ${colones(d.balance)}` : PAYMENT_STATUS_LABELS[d.status]}
                                className={`hidden shrink-0 cursor-pointer rounded-full px-2 py-0.5 text-xs font-semibold sm:inline-flex ${STATUS_CLASS[d.status]}`}
                              >
                                {d.balance > 0 ? colones(d.balance) : PAYMENT_STATUS_LABELS[d.status]}
                              </button>
                              <button
                                type="button"
                                onClick={() => setPaying(d)}
                                aria-label={`Pagos de la entrega de ${d.productName} del ${dayLabel(d.date)}`}
                                className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg text-brand-dark/50 hover:bg-brand-muted hover:text-brand-dark sm:hidden"
                              >
                                <HandCoins className="h-4 w-4" aria-hidden="true" />
                              </button>
                              {pendingDelete === d._id ? (
                                <button
                                  type="button"
                                  onClick={() => deleteDelivery(d._id)}
                                  onBlur={() => setPendingDelete(null)}
                                  className="h-8 shrink-0 cursor-pointer rounded-lg bg-red-600 px-2.5 text-xs font-semibold text-white hover:bg-red-700"
                                >
                                  ¿Borrar?
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => deleteDelivery(d._id)}
                                  aria-label={`Borrar la entrega de ${d.productName} del ${dayLabel(d.date)}`}
                                  className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg text-brand-dark/50 hover:bg-brand-muted hover:text-red-700"
                                >
                                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                                </button>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {mine.length > 12 && (
                      <button type="button" onClick={() => setTab("entregas")} className="mt-2 cursor-pointer text-xs font-semibold text-brand-dark/70 underline">
                        Ver las {mine.length} entregas
                      </button>
                    )}
                    {deleteError && <p role="alert" className="mt-2 text-xs text-red-700">{deleteError}</p>}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {editing && (
        <Dialog open onOpenChange={(o) => { if (!o) setEditing(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{editing.id ? "Editar proveedor" : "Nuevo proveedor"}</DialogTitle>
              <DialogDescription>Solo el nombre es obligatorio. El correo sirve para mandarle su reporte.</DialogDescription>
            </DialogHeader>
            <form className="px-6 pb-6 pt-2 space-y-4" onSubmit={(e) => { e.preventDefault(); saveSupplier(); }}>
              <label className="block text-sm font-medium text-brand-dark">Nombre
                <input className={`${inputClass} mt-1`} required maxLength={80} value={editing.form.name} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, name: e.target.value } })} />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium text-brand-dark">Teléfono
                  <input className={`${inputClass} mt-1`} type="tel" maxLength={30} value={editing.form.phone} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, phone: e.target.value } })} />
                </label>
                <label className="block text-sm font-medium text-brand-dark">Correo
                  <input className={`${inputClass} mt-1`} type="email" maxLength={120} value={editing.form.email} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, email: e.target.value } })} />
                </label>
              </div>
              <label className="block text-sm font-medium text-brand-dark">Notas
                <textarea className={`${inputClass} mt-1 resize-none`} rows={3} maxLength={500} value={editing.form.notes} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, notes: e.target.value } })} />
              </label>
              {formError && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="cancel" onClick={() => setEditing(null)}>Cancelar</Button>
                <Button type="submit" disabled={saving || !editing.form.name.trim()}>
                  {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                  Guardar
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {delivering && (
        <Dialog open onOpenChange={(o) => { if (!o) setDelivering(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Anotar entrega</DialogTitle>
              <DialogDescription>Lo que te dejó {delivering.name}. Con esto la liquidación dice cuánto entregó y cuánto queda.</DialogDescription>
            </DialogHeader>
            {deliveryProducts.length === 0 ? (
              <div className="px-6 pb-6 pt-2 space-y-4">
                <p className="text-sm text-brand-dark/70">Este proveedor todavía no tiene productos. Elegilo primero en la ficha del producto (Productos → Editar → Proveedor).</p>
                <div className="flex justify-end">
                  <Button type="button" variant="cancel" onClick={() => setDelivering(null)}>Cerrar</Button>
                </div>
              </div>
            ) : (
              <form className="px-6 pb-6 pt-2 space-y-4" onSubmit={(e) => { e.preventDefault(); saveDelivery(); }}>
                <label className="block text-sm font-medium text-brand-dark">Producto
                  <select className={`${inputClass} mt-1 bg-white`} value={deliveryForm.productId} onChange={(e) => setDeliveryForm({ ...deliveryForm, productId: e.target.value })}>
                    {deliveryProducts.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                  </select>
                </label>
                <div className="grid gap-4 sm:grid-cols-3">
                  <label className="block text-sm font-medium text-brand-dark">{deliveryProduct?.soldBy === "kg" ? "Kilos" : "Unidades"}
                    <input
                      className={`${inputClass} mt-1`} type="number" required inputMode="decimal"
                      min={deliveryProduct?.soldBy === "kg" ? 0.001 : 1} step={deliveryProduct?.soldBy === "kg" ? 0.001 : 1}
                      value={deliveryForm.quantity} onChange={(e) => setDeliveryForm({ ...deliveryForm, quantity: e.target.value })}
                    />
                  </label>
                  <label className="block text-sm font-medium text-brand-dark">Fecha
                    <input className={`${inputClass} mt-1`} type="date" required max={crDayKey(new Date())} value={deliveryForm.date} onChange={(e) => setDeliveryForm({ ...deliveryForm, date: e.target.value })} />
                  </label>
                  <label className="block text-sm font-medium text-brand-dark">Hora
                    <input className={`${inputClass} mt-1`} type="time" value={deliveryForm.time} onChange={(e) => setDeliveryForm({ ...deliveryForm, time: e.target.value })} />
                  </label>
                </div>
                {deliveryQty > 0 && (deliveryProduct?.cost ?? 0) > 0 && (
                  <p className="rounded-xl bg-brand-muted/40 px-3 py-2 text-sm text-brand-dark/80">
                    {formatQuantity(deliveryQty)} {deliveryKg ? "kg" : "u"} × {colones(deliveryProduct?.cost ?? 0)} = <b className="text-brand-dark">{colones(deliveryTotalPreview)}</b>
                    <span className="block text-xs text-brand-dark/60">{purchaseModeLabel(deliveryProduct?.purchaseMode) || "Forma de compra sin definir"} · el costo sale de la ficha del producto.</span>
                  </p>
                )}
                {deliveryMaterial && (
                  <div className="rounded-xl border border-brand-muted p-3">
                    <label className="block text-sm font-medium text-brand-dark">De esto, para materia prima ({deliveryMaterial.name})
                      <input
                        className={`${inputClass} mt-1`} type="number" inputMode="decimal" min={0}
                        max={deliveryQty || undefined} step={deliveryKg ? 0.001 : 1} placeholder="0"
                        value={deliveryForm.materialQuantity} onChange={(e) => setDeliveryForm({ ...deliveryForm, materialQuantity: e.target.value })}
                      />
                    </label>
                    <p className="mt-1 text-xs text-brand-dark/60">
                      {deliveryQty > 0
                        ? `Para la venta ${formatQuantity(Math.max(0, Math.round((deliveryQty - materialQty) * 1000) / 1000))} ${deliveryKg ? "kg" : "u"} · para materia prima ${formatQuantity(materialQty)} ${deliveryKg ? "kg" : "u"}.`
                        : "Lo que no vaya a materia prima queda para la venta."}
                    </p>
                  </div>
                )}
                <label className="block text-sm font-medium text-brand-dark">Nota <span className="font-normal text-brand-dark/60">· opcional</span>
                  <input className={`${inputClass} mt-1`} maxLength={200} value={deliveryForm.note} onChange={(e) => setDeliveryForm({ ...deliveryForm, note: e.target.value })} />
                </label>
                <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-brand-muted/60 p-3">
                  <input type="checkbox" checked={deliveryForm.addToStock} onChange={(e) => setDeliveryForm({ ...deliveryForm, addToStock: e.target.checked })} className="mt-0.5 h-5 w-5 accent-brand-pink" />
                  <span>
                    <span className="block text-sm font-semibold text-brand-dark">Sumar al inventario</span>
                    <span className="block text-xs text-brand-dark/60">
                      {deliveryMaterial ? "Lo de la venta suma al producto y lo de materia prima al material." : "Aumenta las existencias del producto en esta cantidad."}
                    </span>
                  </span>
                </label>
                {deliveryTotalPreview > 0 && (
                  <div className="space-y-3 rounded-xl bg-brand-muted/60 p-3">
                    <label className="flex cursor-pointer items-start gap-3">
                      <input type="checkbox" checked={deliveryForm.paidNow} onChange={(e) => setDeliveryForm({ ...deliveryForm, paidNow: e.target.checked })} className="mt-0.5 h-5 w-5 accent-brand-pink" />
                      <span>
                        <span className="block text-sm font-semibold text-brand-dark">Ya se la pagué completa ({colones(deliveryTotalPreview)})</span>
                        <span className="block text-xs text-brand-dark/60">Si no, queda por pagar y la pagás después desde la entrega.</span>
                      </span>
                    </label>
                    {deliveryForm.paidNow && (
                      <div className="grid gap-3 pl-8 sm:grid-cols-2">
                        <select aria-label="Forma de pago" className={`${inputClass} bg-white`} value={deliveryForm.paymentMethod} onChange={(e) => setDeliveryForm({ ...deliveryForm, paymentMethod: e.target.value as PaymentMethod })}>
                          {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
                        </select>
                        <label className="flex cursor-pointer items-center gap-2 text-sm text-brand-dark">
                          <input type="checkbox" checked={deliveryForm.asExpense} onChange={(e) => setDeliveryForm({ ...deliveryForm, asExpense: e.target.checked })} className="h-4 w-4 accent-brand-pink" />
                          Anotarlo también como gasto
                        </label>
                      </div>
                    )}
                  </div>
                )}
                {formError && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button type="button" variant="cancel" onClick={() => setDelivering(null)}>Cancelar</Button>
                  <Button type="submit" disabled={saving || !deliveryForm.quantity}>
                    {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                    Anotar
                  </Button>
                </div>
              </form>
            )}
          </DialogContent>
        </Dialog>
      )}

      {paying && (
        <DeliveryPaymentsDialog
          delivery={paying}
          supplierName={supplierNames.get(paying.supplierId) ?? "Proveedor"}
          byWeight={isByWeight(paying.productId, paying.quantity)}
          onChanged={replaceDelivery}
          onClose={() => setPaying(null)}
        />
      )}

      {confirmDelete && (
        <Dialog open onOpenChange={(o) => { if (!o) setConfirmDelete(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>¿Borrar a {confirmDelete.name}?</DialogTitle>
              <DialogDescription>
                Sus productos quedan sin proveedor y se borran sus entregas anotadas y sus pagos (los gastos que ya anotaste se quedan en Gastos). Las ventas no se tocan. No se puede deshacer.
              </DialogDescription>
            </DialogHeader>
            <div className="px-6 pb-6 pt-2 space-y-4">
              {formError && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="cancel" onClick={() => setConfirmDelete(null)}>Cancelar</Button>
                <Button type="button" variant="destructive" onClick={deleteSupplier} disabled={saving}>Borrar proveedor</Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
