"use client";

import { useEffect, useState } from "react";

interface MaterialOption { _id: string; name: string; unit: string }

/**
 * "También se usa como materia prima": el material en el que se convierte el producto y cuánto
 * material es 1 unidad (o 1 kg) del producto. Con esto una entrega se puede repartir entre la venta
 * y la materia prima, y desde Inventario se pasa de una a otra. Si el plan no incluye materiales
 * (la lista responde 403), no se muestra nada.
 */
export default function MaterialLinkFields({
  rawMaterialId,
  materialFactor,
  byWeight,
  onChange,
}: {
  rawMaterialId: string;
  materialFactor: string;
  byWeight: boolean;
  onChange: (next: { rawMaterialId: string; materialFactor: string }) => void;
}) {
  const [materials, setMaterials] = useState<MaterialOption[] | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/admin/materials")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d) setMaterials(((d.materials ?? []) as MaterialOption[]).map((m) => ({ ...m, _id: String(m._id) }))); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);

  if (!materials) return null;
  const selected = materials.find((m) => m._id === rawMaterialId);

  return (
    <div className="space-y-3 rounded-xl border border-brand-muted p-3">
      <div>
        <label htmlFor="product-material" className="mb-1 block text-sm font-medium text-brand-dark">
          También se usa como materia prima <span className="font-normal text-brand-dark/60">· opcional</span>
        </label>
        <select
          id="product-material"
          value={rawMaterialId}
          onChange={(e) => onChange({ rawMaterialId: e.target.value, materialFactor })}
          className="w-full rounded-xl border border-brand-muted bg-white px-3 py-2 text-sm focus:border-brand-pink focus:outline-none"
        >
          <option value="">No, solo para la venta</option>
          {materials.map((m) => <option key={m._id} value={m._id}>{m.name} ({m.unit})</option>)}
        </select>
        <p className="mt-1 text-xs text-brand-dark/60">
          {materials.length === 0
            ? "Primero creá el material en Materiales (por ejemplo, Queso para cocina en kg)."
            : "Al anotar una entrega podés mandar una parte a materia prima, y desde Inventario pasar lo que haga falta."}
        </p>
      </div>
      {selected && (
        <label className="flex flex-wrap items-center gap-2 text-sm text-brand-dark">
          <span>1 {byWeight ? "kg" : "unidad"} del producto =</span>
          <input
            type="number"
            inputMode="decimal"
            min={0.000001}
            step="any"
            value={materialFactor}
            onChange={(e) => onChange({ rawMaterialId, materialFactor: e.target.value })}
            aria-label="Cuánto material es una unidad del producto"
            className="w-24 rounded-xl border border-brand-muted px-3 py-2 text-sm focus:border-brand-pink focus:outline-none"
          />
          <span>{selected.unit} de {selected.name}</span>
        </label>
      )}
    </div>
  );
}
