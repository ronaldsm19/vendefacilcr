"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ChevronDown, Loader2, PackagePlus, Pencil, Plus, Trash2 } from "lucide-react";
import { crDayKey, quantity as formatQuantity } from "@/lib/productReport";
import { purchaseModeLabel } from "@/lib/purchaseMode";

interface Supplier { _id: string; name: string; phone: string; email: string; notes: string; productCount: number }
interface ProductRow { _id: string; name: string; soldBy?: string; supplierId?: string; purchaseMode?: string }
interface Delivery { _id: string; supplierId: string; productId: string; productName: string; quantity: number; date: string; note: string; addedToStock: boolean }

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
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);

  const [editing, setEditing] = useState<{ id: string | null; form: typeof EMPTY } | null>(null);
  const [delivering, setDelivering] = useState<Supplier | null>(null);
  const [deliveryForm, setDeliveryForm] = useState({ productId: "", quantity: "", date: "", note: "", addToStock: true });
  const [confirmDelete, setConfirmDelete] = useState<Supplier | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  /** Entrega que espera el segundo toque para borrarse. */
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");

  const load = useCallback(async () => {
    try {
      const [s, p, d] = await Promise.all([
        fetch("/api/admin/suppliers"),
        fetch("/api/admin/products"),
        fetch("/api/admin/supplier-deliveries"),
      ]);
      if (!s.ok) throw new Error(await errorOf(s, "No se pudieron cargar los proveedores."));
      setSuppliers(((await s.json()).suppliers ?? []) as Supplier[]);
      setProducts(p.ok ? (((await p.json()).products ?? []) as ProductRow[]).map((x) => ({ ...x, _id: String(x._id) })) : []);
      setDeliveries(d.ok ? (((await d.json()).deliveries ?? []) as Delivery[]) : []);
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
    setDeliveryForm({ productId: own[0]?._id ?? "", quantity: "", date: crDayKey(new Date()), note: "", addToStock: true });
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
        body: JSON.stringify({ supplierId: delivering._id, ...deliveryForm, quantity: Number(deliveryForm.quantity) }),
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

  async function deleteDelivery(id: string) {
    // Dos toques: el primero pregunta, el segundo borra.
    if (pendingDelete !== id) {
      setPendingDelete(id);
      setDeleteError("");
      return;
    }
    setPendingDelete(null);
    const res = await fetch(`/api/admin/supplier-deliveries/${id}`, { method: "DELETE" });
    if (!res.ok) setDeleteError(await errorOf(res, "No se pudo borrar la entrega."));
    await load();
  }

  const deliveryProducts = delivering ? productsBySupplier.get(delivering._id) ?? [] : [];
  const deliveryProduct = deliveryProducts.find((p) => p._id === deliveryForm.productId);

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

      <div className="space-y-3">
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
                          const byWeight = products.find((p) => p._id === d.productId)?.soldBy === "kg";
                          return (
                            <li key={d._id} className="flex items-center gap-3">
                              <span className="w-20 shrink-0 tabular-nums text-brand-dark/60">{dayLabel(d.date)}</span>
                              <span className="min-w-0 flex-1 truncate text-brand-dark">{d.productName}{d.note ? ` · ${d.note}` : ""}</span>
                              <span className="shrink-0 font-semibold tabular-nums text-brand-dark">{formatQuantity(d.quantity)} {byWeight ? "kg" : "u"}</span>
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
                <div className="grid gap-4 sm:grid-cols-2">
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
                </div>
                <label className="block text-sm font-medium text-brand-dark">Nota <span className="font-normal text-brand-dark/60">· opcional</span>
                  <input className={`${inputClass} mt-1`} maxLength={200} value={deliveryForm.note} onChange={(e) => setDeliveryForm({ ...deliveryForm, note: e.target.value })} />
                </label>
                <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-brand-muted/60 p-3">
                  <input type="checkbox" checked={deliveryForm.addToStock} onChange={(e) => setDeliveryForm({ ...deliveryForm, addToStock: e.target.checked })} className="mt-0.5 h-5 w-5 accent-brand-pink" />
                  <span>
                    <span className="block text-sm font-semibold text-brand-dark">Sumar al inventario</span>
                    <span className="block text-xs text-brand-dark/60">Aumenta las existencias del producto en esta cantidad.</span>
                  </span>
                </label>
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

      {confirmDelete && (
        <Dialog open onOpenChange={(o) => { if (!o) setConfirmDelete(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>¿Borrar a {confirmDelete.name}?</DialogTitle>
              <DialogDescription>
                Sus productos quedan sin proveedor y se borran sus entregas anotadas. Las ventas no se tocan. No se puede deshacer.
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
