"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import ProductForm from "@/components/admin/ProductForm";
import Pagination from "@/components/admin/Pagination";
import { IProduct } from "@/models/Product";
import { Plus, Pencil, Trash2, Upload, UtensilsCrossed, Loader2, Barcode, AlertCircle } from "lucide-react";
import ImportProductsModal from "@/components/admin/ImportProductsModal";
import BarcodeAssignDialog from "@/components/admin/BarcodeAssignDialog";
import LabelEditor from "@/components/admin/LabelEditor";
import type { ProductLabelFormat } from "@/lib/productLabel";
import { catalogPriceLabel } from "@/lib/soldBy";
import { nextInternalCode } from "@/lib/barcode";
import { useAdminSession } from "@/components/admin/SessionContext";
import { can, productLimit } from "@/lib/permissions";
import { STATIONS, STATION_LABELS, effectiveStation, type ProductStation } from "@/lib/station";
import { orderCategories, type CategoryOrderEntry } from "@/lib/categories";
import { TableToolbar, TableScroll, STICKY_THEAD, type TableFilter } from "@/components/admin/TableToolbar";
import { matchesSearch } from "@/lib/tableSearch";
import { PURCHASE_MODES, PURCHASE_MODE_LABELS } from "@/lib/purchaseMode";

type ProductRow = IProduct & { _id: string; stationAssigned?: boolean };

/** Valor de los filtros de proveedor y forma de compra para los productos que no lo tienen. */
const NONE = "__none__";

const catLabel: Record<string, string> = {
  gelatina: "Gelatina",
  apretado: "Apretado",
  especial: "Especial",
};

const STATION_BADGE: Record<ProductStation, string> = {
  cocina: "bg-orange-50 text-orange-600",
  bebidas: "bg-blue-50 text-blue-600",
  ninguna: "bg-brand-muted text-brand-dark/50",
};

export default function AdminProductsPage() {
  const session = useAdminSession();
  const canEdit = can(session, "productos:editar");
  // La caja puede ajustar precio y extras de lo que ya existe, pero no crear ni borrar.
  const canAdjust = can(session, "productos:ajustar");
  const isPremium = session.isPremium;
  // Tope de productos del plan (Emprende con límites); null = sin tope.
  const limit = productLimit(session);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [saveError, setSaveError] = useState("");
  const [categoryOrder, setCategoryOrder] = useState<CategoryOrderEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterCategory, setFilterCategory] = useState("");
  const [filterAvailable, setFilterAvailable] = useState("");
  const [filterSupplier, setFilterSupplier] = useState("");
  const [filterMode, setFilterMode] = useState("");
  // Proveedores para el filtro; vacío si el plan no tiene finanzas (la consulta da 403).
  const [suppliers, setSuppliers] = useState<{ _id: string; name: string }[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<ProductRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [showBarcodes, setShowBarcodes] = useState(false);
  const [labelProduct, setLabelProduct] = useState<ProductRow | null>(null);
  const [showStationDialog, setShowStationDialog] = useState(false);
  const [stationCategory, setStationCategory] = useState("");
  const [stationValue, setStationValue] = useState<ProductStation>("cocina");
  const [applyingStation, setApplyingStation] = useState(false);
  const [stationResult, setStationResult] = useState("");
  const [migrating, setMigrating] = useState(false);
  const [migrateResult, setMigrateResult] = useState("");

  async function load() {
    const [r, catsRes] = await Promise.all([
      fetch("/api/admin/products"),
      fetch("/api/admin/categories").catch(() => null),
    ]);
    const d = await r.json();
    setProducts(d.products ?? []);
    if (catsRes) {
      const catsData = await catsRes.json().catch(() => ({}));
      setCategoryOrder(catsData.categories ?? []);
    }
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/suppliers")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled && Array.isArray(d?.suppliers)) setSuppliers(d.suppliers); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  async function handleSave(data: Partial<IProduct>) {
    setSaving(true);
    setSaveError("");
    try {
      const res = await fetch(editing ? `/api/admin/products/${editing._id}` : "/api/admin/products", {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      // El tope del plan y el código repetido se revisan en el servidor. El formulario queda
      // abierto con el motivo, para corregirlo sin volver a llenar todo.
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setSaveError(body.error ?? (editing ? "No se pudo guardar el producto" : "No se pudo crear el producto"));
        return;
      }
      setShowForm(false);
      setEditing(null);
      await load();
    } finally {
      setSaving(false);
    }
  }

  function handleBarcodeAssigned(productId: string, barcode: string) {
    setProducts((prev) => prev.map((p) => (p._id === productId ? { ...p, barcode } : p)));
  }

  function handleLabelSaved(productId: string, changes: { label?: ProductLabelFormat; barcode?: string }) {
    setProducts((prev) => prev.map((p) => (p._id === productId ? { ...p, ...changes } : p)));
    setLabelProduct((prev) => (prev && prev._id === productId ? { ...prev, ...changes } : prev));
  }

  async function handleDelete(id: string) {
    await fetch(`/api/admin/products/${id}`, { method: "DELETE" });
    setConfirmDelete(null);
    await load();
  }

  function openCreate() { setEditing(null); setSaveError(""); setShowForm(true); }
  function openEdit(p: ProductRow) { setEditing(p); setSaveError(""); setShowForm(true); }
  const suggestedBarcode = nextInternalCode(products.map((p) => p.barcode));

  const atLimit = limit !== null && products.length >= limit;
  const categories = orderCategories(categoryOrder, products.map((p) => p.category));
  const unassignedCount = products.filter((p) => p.stationAssigned === false).length;

  // Cualquier cambio de búsqueda o filtro vuelve a la primera página.
  function withPageReset<T>(set: (v: T) => void) {
    return (v: T) => { set(v); setPage(1); };
  }
  const filters: TableFilter[] = [
    {
      label: "Categoría",
      allLabel: "Todas las categorías",
      value: filterCategory,
      onChange: withPageReset(setFilterCategory),
      options: categories.map((c) => ({ value: c, label: catLabel[c] ?? c })),
    },
    {
      label: "Disponibilidad",
      allLabel: "Disponibles y no",
      value: filterAvailable,
      onChange: withPageReset(setFilterAvailable),
      options: [
        { value: "si", label: "Disponible" },
        { value: "no", label: "No disponible" },
      ],
    },
    ...(suppliers.length > 0
      ? [{
          label: "Proveedor",
          allLabel: "Todos los proveedores",
          value: filterSupplier,
          onChange: withPageReset(setFilterSupplier),
          options: [
            ...suppliers.map((s) => ({ value: s._id, label: s.name })),
            { value: NONE, label: "Sin proveedor" },
          ],
        }]
      : []),
    {
      label: "Forma de compra",
      allLabel: "Toda forma de compra",
      value: filterMode,
      onChange: withPageReset(setFilterMode),
      options: [
        ...PURCHASE_MODES.map((m) => ({ value: m, label: PURCHASE_MODE_LABELS[m] })),
        { value: NONE, label: "Sin definir" },
      ],
    },
  ];
  const filtersActive = search.trim() !== "" || filters.some((f) => f.value !== "");

  async function applyStationByCategory() {
    if (!stationCategory) return;
    setApplyingStation(true);
    setStationResult("");
    try {
      const res = await fetch("/api/admin/products/bulk-station", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: stationCategory, station: stationValue }),
      });
      const data = await res.json();
      if (res.ok) {
        setStationResult(`${data.modified} productos actualizados`);
        await load();
      } else {
        setStationResult(data.error ?? "No se pudo aplicar");
      }
    } finally {
      setApplyingStation(false);
    }
  }

  async function runMigrateStations() {
    setMigrating(true);
    setMigrateResult("");
    try {
      const res = await fetch("/api/admin/products/migrate-stations", { method: "POST" });
      const data = await res.json();
      if (res.ok) {
        setMigrateResult(`Cocina: ${data.updated.cocina} · Bebidas: ${data.updated.bebidas}`);
        await load();
      } else {
        setMigrateResult(data.error ?? "No se pudo migrar");
      }
    } finally {
      setMigrating(false);
    }
  }

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex-1">
          <h1 className="font-brand text-2xl md:text-3xl font-bold text-brand-dark">Productos</h1>
          <p className="text-brand-dark/50 text-sm mt-1">
            {limit !== null ? `${products.length} de ${limit} productos de tu plan` : `${products.length} productos en catálogo`}{!canAdjust && " · Solo lectura"}{canAdjust && !canEdit && " · Podés ajustar precios, extras y disponibilidad"}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {canEdit && isPremium && (
            <Button variant="secondary" size="sm" onClick={() => { setShowStationDialog(true); setStationResult(""); }} className="shrink-0">
              <UtensilsCrossed className="w-4 h-4" /> Estación por categoría
            </Button>
          )}
          {canEdit && (
            <>
              <Button variant="secondary" size="sm" onClick={() => setShowBarcodes(true)} disabled={products.length === 0} className="shrink-0">
                <Barcode className="w-4 h-4" /> Códigos
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setShowImport(true)} disabled={atLimit} className="shrink-0">
                <Upload className="w-4 h-4" /> Importar
              </Button>
              <Button onClick={openCreate} disabled={atLimit} className="shrink-0">
                <Plus className="w-4 h-4 mr-1" /> Nuevo
              </Button>
            </>
          )}
        </div>
      </div>

      {canEdit && (atLimit || saveError) && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-4 py-3 text-sm" role="status">
          {saveError || `Llegaste a los ${limit} productos de tu plan Emprende. Para agregar más, pasá al plan Pro, que no tiene límite.`}
        </div>
      )}

      {canEdit && isPremium && unassignedCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 text-amber-700 rounded-xl px-4 py-3 text-sm flex flex-wrap items-center justify-between gap-2">
          <span>
            Hay {unassignedCount} producto{unassignedCount !== 1 ? "s" : ""} sin estación asignada. Se tratan como Cocina
            (o Bebidas si están en la sección Bebidas del menú).
            {migrateResult && <span className="block font-medium mt-1">{migrateResult}</span>}
          </span>
          <Button size="sm" disabled={migrating} onClick={runMigrateStations}>
            {migrating ? <Loader2 className="w-4 h-4 animate-spin" /> : "Asignar ahora"}
          </Button>
        </div>
      )}

      {loading ? (
        <div className="text-brand-dark/40 text-sm">Cargando...</div>
      ) : (
        (() => {
          const filtered = products.filter(p => {
            if (filterCategory && p.category !== filterCategory) return false;
            if (filterAvailable && (filterAvailable === "si") !== !!p.available) return false;
            if (filterSupplier && (p.supplierId || NONE) !== filterSupplier) return false;
            if (filterMode && (p.purchaseMode || NONE) !== filterMode) return false;
            return matchesSearch(search, p.name, p.category, catLabel[p.category], p.barcode, p.description);
          });
          const totalPagesP = Math.max(1, Math.ceil(filtered.length / pageSize));
          const safePg      = Math.min(page, totalPagesP);
          const pageItems   = filtered.slice((safePg - 1) * pageSize, safePg * pageSize);

          return (
        <div className="space-y-3">
        <TableToolbar
          search={search}
          onSearch={withPageReset(setSearch)}
          placeholder="Buscá por nombre, categoría o código"
          filters={filters}
          shown={filtered.length}
          total={products.length}
        />
        <div className="bg-white rounded-2xl card-shadow overflow-hidden">
          <TableScroll>
          <table className="w-full text-sm min-w-[480px]">
            <thead className={STICKY_THEAD}>
              <tr className="border-b border-brand-muted text-brand-dark/50 text-xs uppercase tracking-wider">
                <th className="text-left px-4 py-3">Producto</th>
                <th className="text-left px-4 py-3 hidden md:table-cell">Categoría</th>
                {isPremium && <th className="text-left px-4 py-3 hidden md:table-cell">Estación</th>}
                <th className="text-left px-4 py-3">Precio</th>
                <th className="text-left px-4 py-3 hidden sm:table-cell">Stock</th>
                <th className="text-left px-4 py-3 hidden sm:table-cell">Estado</th>
                {(canEdit || canAdjust) && <th className="text-right px-4 py-3">Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {pageItems.map((p) => (
                <tr key={p._id} className="border-b border-brand-muted/50 hover:bg-brand-muted/20 transition-colors">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-brand-muted flex items-center justify-center">
                        {p.image ? (
                          <Image
                            src={p.image}
                            alt={p.name}
                            width={40} height={40}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-lg">🍽️</span>
                        )}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="font-medium text-brand-dark">{p.name}</p>
                          {p.featured && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-brand-orange/10 text-brand-orange font-semibold shrink-0">
                              🔥 Destacado
                            </span>
                          )}
                        </div>
                        {p.barcode && (
                          <p className="flex items-center gap-1 text-xs text-brand-dark/50 font-mono">
                            <Barcode className="w-3 h-3 shrink-0" aria-hidden /> {p.barcode}
                          </p>
                        )}
                        <p className="text-xs text-brand-dark/40 line-clamp-1">{p.description}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 hidden md:table-cell">
                    <span className="px-2 py-0.5 rounded-full bg-brand-muted text-brand-dark/60 text-xs">
                      {catLabel[p.category] ?? p.category}
                    </span>
                  </td>
                  {isPremium && (
                    <td className="px-4 py-3 hidden md:table-cell">
                      <span className={`px-2 py-0.5 rounded-full text-xs ${STATION_BADGE[effectiveStation(p)]}`}>
                        {STATION_LABELS[effectiveStation(p)]}
                      </span>
                    </td>
                  )}
                  <td className="px-4 py-3 font-semibold text-brand-dark">
                    {catalogPriceLabel(p.price, p.soldBy)}
                  </td>
                  <td className="px-4 py-3 hidden sm:table-cell">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                      (p.stock ?? 0) === 0 ? "bg-red-50 text-red-500"
                      : (p.stock ?? 0) <= 3 ? "bg-yellow-50 text-amber-600"
                      : "bg-emerald-50 text-emerald-600"
                    }`}>
                      {p.stock ?? 0}
                    </span>
                  </td>
                  <td className="px-4 py-3 hidden sm:table-cell">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                      p.available ? "bg-emerald-50 text-emerald-600" : "bg-red-50 text-red-500"
                    }`}>
                      {p.available ? "Disponible" : "No disponible"}
                    </span>
                  </td>
                  {(canEdit || canAdjust) && (
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => setLabelProduct(p)}
                          title="Imprimir etiqueta"
                          aria-label={`Imprimir etiqueta de ${p.name}`}
                          className="p-1.5 rounded-lg hover:bg-brand-muted text-brand-dark/50 hover:text-brand-pink transition-colors cursor-pointer"
                        >
                          <Barcode className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => openEdit(p)}
                          title={canEdit ? "Editar producto" : "Ajustar precio, extras y disponibilidad"}
                          aria-label={canEdit ? "Editar producto" : "Ajustar precio, extras y disponibilidad"}
                          className="p-1.5 rounded-lg hover:bg-brand-muted text-brand-dark/50 hover:text-brand-pink transition-colors cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        {canEdit && (
                          <Button
                            size="icon-sm"
                            variant="destructive"
                            title="Eliminar producto"
                            aria-label="Eliminar producto"
                            onClick={() => setConfirmDelete(p._id)}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
              {pageItems.length === 0 && (
                <tr>
                  <td colSpan={5 + (isPremium ? 1 : 0) + (canEdit || canAdjust ? 1 : 0)} className="px-4 py-8 text-center text-brand-dark/40">
                    {filtersActive ? "Nada coincide con la búsqueda." : "No hay productos. Crea el primero."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          </TableScroll>
          <Pagination
            page={safePg}
            totalPages={totalPagesP}
            onPage={setPage}
            pageSize={pageSize}
            onPageSize={s => { setPageSize(s); setPage(1); }}
            totalItems={filtered.length}
          />
        </div>
        </div>
          );
        })()
      )}

      {/* Form Dialog */}
      <Dialog open={showForm} onOpenChange={(v) => { if (!v) { setShowForm(false); setEditing(null); } }}>
        <DialogContent className="max-w-lg lg:max-w-4xl">
          <DialogHeader className="pb-4">
            <DialogTitle>{!editing ? "Nuevo producto" : canEdit ? "Editar producto" : "Ajustar producto"}</DialogTitle>
          </DialogHeader>
          <div className="px-6 pb-6 space-y-4">
            {saveError && (
              <div
                // El motivo queda arriba del formulario y quien guardó suele estar abajo: se trae a la vista.
                ref={(el) => el?.scrollIntoView({ block: "nearest", behavior: "smooth" })}
                className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600"
                role="alert"
              >
                <AlertCircle className="w-4 h-4 shrink-0" /> {saveError}
              </div>
            )}
            <ProductForm
              initial={editing ?? undefined}
              onSave={handleSave}
              onCancel={() => { setShowForm(false); setEditing(null); setSaveError(""); }}
              saving={saving}
              showStation={isPremium}
              scope={canEdit ? "full" : "ajustes"}
              suggestedBarcode={suggestedBarcode}
            />
          </div>
        </DialogContent>
      </Dialog>

      {/* Confirm Delete */}
      <Dialog open={!!confirmDelete} onOpenChange={() => setConfirmDelete(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader className="pb-2">
            <DialogTitle>¿Eliminar producto?</DialogTitle>
          </DialogHeader>
          <div className="px-6 pb-6 space-y-4">
            <p className="text-sm text-brand-dark/60">Esta acción no se puede deshacer.</p>
            <div className="flex gap-3">
              <Button
                variant="destructive"
                className="flex-1"
                onClick={() => confirmDelete && handleDelete(confirmDelete)}
              >
                Eliminar
              </Button>
              <Button variant="cancel" className="flex-1" onClick={() => setConfirmDelete(null)}>
                Cancelar
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Estación por categoría */}
      <Dialog open={showStationDialog} onOpenChange={(v) => { if (!v) setShowStationDialog(false); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Asignar estación por categoría</DialogTitle>
          </DialogHeader>
          <div className="px-6 pb-6 pt-2 space-y-4">
            <div>
              <label className="block text-sm font-medium text-brand-dark mb-1">Categoría</label>
              <select
                value={stationCategory}
                onChange={(e) => setStationCategory(e.target.value)}
                className="w-full border border-brand-muted rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-brand-pink"
              >
                <option value="">Seleccioná una categoría</option>
                {categories.map((c) => (
                  <option key={c} value={c}>{catLabel[c] ?? c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-brand-dark mb-2">Estación</label>
              <div className="flex gap-2">
                {STATIONS.map((st) => (
                  <button key={st} type="button" onClick={() => setStationValue(st)}
                    className={`flex-1 py-2 rounded-xl text-sm font-semibold border-2 transition-all ${
                      stationValue === st ? "border-brand-pink bg-brand-pink/10 text-brand-pink" : "border-brand-muted text-brand-dark/50"
                    }`}>
                    {STATION_LABELS[st]}
                  </button>
                ))}
              </div>
            </div>
            {stationResult && (
              <p className="text-sm text-emerald-600 bg-emerald-50 rounded-xl px-3 py-2">{stationResult}</p>
            )}
            <Button className="w-full" disabled={!stationCategory || applyingStation} onClick={applyStationByCategory}>
              {applyingStation ? <Loader2 className="w-4 h-4 animate-spin" /> : "Aplicar"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Asignar códigos de barras */}
      <Dialog open={showBarcodes} onOpenChange={(v) => { if (!v) setShowBarcodes(false); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Códigos de barras</DialogTitle>
          </DialogHeader>
          <div className="px-6 pb-6 pt-2">
            {showBarcodes && <BarcodeAssignDialog products={products} onAssigned={handleBarcodeAssigned} />}
          </div>
        </DialogContent>
      </Dialog>

      {/* Etiqueta adhesiva de un producto */}
      <Dialog open={!!labelProduct} onOpenChange={(v) => { if (!v) setLabelProduct(null); }}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>Etiqueta · {labelProduct?.name}</DialogTitle>
          </DialogHeader>
          <div className="px-6 pb-6 pt-2">
            {labelProduct && (
              <LabelEditor
                key={labelProduct._id}
                product={labelProduct}
                canSave={canEdit}
                suggestedCode={suggestedBarcode}
                onSaved={handleLabelSaved}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Import dialog */}
      <Dialog open={showImport} onOpenChange={(v) => { if (!v) setShowImport(false); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Importar productos</DialogTitle>
          </DialogHeader>
          <div className="px-6 pb-6 pt-2">
            <ImportProductsModal
              onSuccess={() => { setShowImport(false); load(); }}
              onCancel={() => setShowImport(false)}
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
