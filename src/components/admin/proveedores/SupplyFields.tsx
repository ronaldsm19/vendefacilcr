"use client";

import { useEffect, useState } from "react";
import { PURCHASE_MODES, type PurchaseMode } from "@/lib/purchaseMode";

interface SupplierOption { _id: string; name: string }

const MODE_TEXT: Record<PurchaseMode, { title: string; hint: string }> = {
  directa: { title: "Compra directa", hint: "Le pagás todo al recibirlo, se venda o no." },
  consignacion: { title: "Consignación", hint: "Te lo deja y solo le pagás lo que se vendió. El reporte calcula cuánto le debés." },
  propia: { title: "Lo hacés vos", hint: "No hay proveedor a quien pagarle." },
};

/**
 * Proveedor y forma de compra de un producto, dentro de su ficha. Los dos son opcionales. Si el
 * plan del negocio no incluye proveedores (la lista responde 403), no se muestra nada.
 */
export default function SupplyFields({
  supplierId,
  purchaseMode,
  onChange,
}: {
  supplierId: string;
  purchaseMode: PurchaseMode | "";
  onChange: (next: { supplierId: string; purchaseMode: PurchaseMode | "" }) => void;
}) {
  const [suppliers, setSuppliers] = useState<SupplierOption[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    fetch("/api/admin/suppliers")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d) setSuppliers((d.suppliers ?? []) as SupplierOption[]); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);

  if (!suppliers) return null;

  async function addSupplier() {
    if (!name.trim() || saving) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/admin/suppliers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json().catch(() => null) as { supplier?: SupplierOption; error?: string } | null;
      if (!res.ok || !data?.supplier) throw new Error(data?.error ?? "No se pudo agregar el proveedor.");
      const created = data.supplier;
      setSuppliers((list) => [...(list ?? []), created].sort((a, b) => a.name.localeCompare(b.name, "es")));
      onChange({ supplierId: created._id, purchaseMode });
      setName("");
      setAdding(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo agregar el proveedor.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-brand-muted p-3">
      <div>
        <label htmlFor="product-supplier" className="mb-1 block text-sm font-medium text-brand-dark">
          Proveedor <span className="font-normal text-brand-dark/60">· opcional</span>
        </label>
        <div className="flex gap-2">
          <select
            id="product-supplier"
            value={supplierId}
            onChange={(e) => onChange({ supplierId: e.target.value, purchaseMode })}
            className="min-w-0 flex-1 rounded-xl border border-brand-muted bg-white px-3 py-2 text-sm focus:border-brand-pink focus:outline-none"
          >
            <option value="">Sin proveedor</option>
            {suppliers.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
          </select>
          <button
            type="button"
            onClick={() => { setAdding((v) => !v); setError(""); }}
            className="shrink-0 cursor-pointer rounded-xl border border-brand-muted px-3 text-sm font-medium text-brand-dark hover:border-brand-pink/40"
          >
            {adding ? "Cancelar" : "Nuevo proveedor"}
          </button>
        </div>
        {adding && (
          <div className="mt-2 flex gap-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addSupplier(); } }}
              placeholder="Nombre del proveedor"
              aria-label="Nombre del proveedor nuevo"
              maxLength={80}
              className="min-w-0 flex-1 rounded-xl border border-brand-muted px-3 py-2 text-sm focus:border-brand-pink focus:outline-none"
            />
            <button
              type="button"
              onClick={addSupplier}
              disabled={!name.trim() || saving}
              className="shrink-0 cursor-pointer rounded-xl bg-brand-dark px-3 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? "Guardando…" : "Agregar"}
            </button>
          </div>
        )}
        {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
        <p className="mt-1 text-xs text-brand-dark/60">Sirve para sacar reportes por proveedor y saber a quién se le compra.</p>
      </div>

      <fieldset>
        <legend className="mb-1 block text-sm font-medium text-brand-dark">
          Cómo se lo comprás <span className="font-normal text-brand-dark/60">· opcional</span>
        </legend>
        <div className="space-y-2">
          {PURCHASE_MODES.map((m) => (
            <label
              key={m}
              className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${purchaseMode === m ? "border-brand-pink bg-brand-muted/60" : "border-brand-muted"}`}
            >
              <input
                type="radio"
                name="product-purchase-mode"
                checked={purchaseMode === m}
                onChange={() => onChange({ supplierId, purchaseMode: m })}
                className="mt-0.5 h-4 w-4 accent-brand-pink"
              />
              <span>
                <span className="block text-sm font-medium text-brand-dark">{MODE_TEXT[m].title}</span>
                <span className="block text-xs text-brand-dark/60">{MODE_TEXT[m].hint}</span>
              </span>
            </label>
          ))}
        </div>
        {purchaseMode !== "" && (
          <button
            type="button"
            onClick={() => onChange({ supplierId, purchaseMode: "" })}
            className="mt-2 cursor-pointer text-xs font-medium text-brand-dark/70 underline"
          >
            Dejar sin definir
          </button>
        )}
      </fieldset>
    </div>
  );
}
