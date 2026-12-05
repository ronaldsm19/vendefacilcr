"use client";

import { useMemo, useState } from "react";
import { Download, HandCoins, Loader2, Trash2 } from "lucide-react";
import { STICKY_THEAD, TableScroll, TableToolbar } from "@/components/admin/TableToolbar";
import { matchesSearch } from "@/lib/tableSearch";
import { PAYMENT_STATUS_LABELS, type PaymentStatus } from "@/lib/supplierDelivery";
import { PURCHASE_MODES, PURCHASE_MODE_LABELS, purchaseModeLabel } from "@/lib/purchaseMode";
import { downloadPdf } from "@/components/admin/downloadPdf";
import type { DeliveryDTO } from "@/server/services/supplierDeliveries";
import { colones, crDateShort, crTimeShort, qtyText, STATUS_CLASS } from "./deliveryText";

const STATUS_FILTER: PaymentStatus[] = ["pendiente", "parcial", "pagada"];
const NONE = "__none__";

/**
 * Todas las entregas de los proveedores en una tabla con búsqueda, filtros (proveedor, estado del
 * pago, forma de compra) y encabezado fijo. Cada fila tiene sus pagos, el comprobante en PDF y el
 * botón de borrar (solo si no tiene pagos).
 */
export default function DeliveriesTable({
  deliveries,
  supplierNames,
  byWeight,
  onPayments,
  onDelete,
}: {
  deliveries: DeliveryDTO[];
  supplierNames: Map<string, string>;
  /** Productos que se venden por kilo. */
  byWeight: (productId: string, quantity: number) => boolean;
  onPayments: (d: DeliveryDTO) => void;
  onDelete: (d: DeliveryDTO) => Promise<string | null>;
}) {
  const [search, setSearch] = useState("");
  const [supplier, setSupplier] = useState("");
  const [status, setStatus] = useState("");
  const [mode, setMode] = useState("");
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [busyPdf, setBusyPdf] = useState<string | null>(null);
  const [error, setError] = useState("");

  const supplierOptions = useMemo(() => {
    const ids = Array.from(new Set(deliveries.map((d) => d.supplierId)));
    return ids
      .map((id) => ({ value: id, label: supplierNames.get(id) ?? "Proveedor borrado" }))
      .sort((a, b) => a.label.localeCompare(b.label, "es"));
  }, [deliveries, supplierNames]);

  const shown = useMemo(() => deliveries.filter((d) => {
    if (supplier && d.supplierId !== supplier) return false;
    if (status && d.status !== status) return false;
    if (mode && (d.purchaseMode || NONE) !== mode) return false;
    return matchesSearch(search, d.productName, supplierNames.get(d.supplierId) ?? "", d.note, d.materialName, crDateShort(d.date));
  }), [deliveries, supplier, status, mode, search, supplierNames]);

  const totals = useMemo(() => shown.reduce(
    (t, d) => ({ total: t.total + d.total, paid: t.paid + d.paid, balance: t.balance + d.balance }),
    { total: 0, paid: 0, balance: 0 },
  ), [shown]);

  async function pdf(d: DeliveryDTO) {
    setBusyPdf(d._id);
    setError("");
    try {
      await downloadPdf(`/api/admin/supplier-deliveries/${d._id}/pdf`, "entrega.pdf");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo generar el PDF");
    } finally {
      setBusyPdf(null);
    }
  }

  async function remove(d: DeliveryDTO) {
    if (pendingDelete !== d._id) {
      setPendingDelete(d._id);
      setError("");
      return;
    }
    setPendingDelete(null);
    const failed = await onDelete(d);
    if (failed) setError(failed);
  }

  return (
    <div className="space-y-3">
      <TableToolbar
        search={search}
        onSearch={setSearch}
        placeholder="Buscar producto, proveedor o nota…"
        shown={shown.length}
        total={deliveries.length}
        filters={[
          { label: "Proveedor", value: supplier, onChange: setSupplier, options: supplierOptions, allLabel: "Todos los proveedores" },
          { label: "Pago", value: status, onChange: setStatus, options: STATUS_FILTER.map((s) => ({ value: s, label: PAYMENT_STATUS_LABELS[s] })), allLabel: "Pagadas y por pagar" },
          {
            label: "Forma de compra", value: mode, onChange: setMode, allLabel: "Toda forma de compra",
            options: [...PURCHASE_MODES.map((m) => ({ value: m, label: PURCHASE_MODE_LABELS[m] })), { value: NONE, label: "Sin definir" }],
          },
        ]}
      />
      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <div className="rounded-2xl bg-white card-shadow">
        <TableScroll>
          <table className="w-full min-w-[920px] text-sm">
            <thead className={STICKY_THEAD}>
              <tr className="text-xs uppercase tracking-wider text-brand-dark/50">
                <th className="px-4 py-3 text-left">Fecha</th>
                <th className="px-4 py-3 text-left">Proveedor</th>
                <th className="px-4 py-3 text-left">Producto</th>
                <th className="px-4 py-3 text-right">Cantidad</th>
                <th className="px-4 py-3 text-right">Costo unit.</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right">Pagado</th>
                <th className="px-4 py-3 text-right">Por pagar</th>
                <th className="px-4 py-3 text-left">Estado</th>
                <th className="px-4 py-3"><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((d) => {
                const kg = byWeight(d.productId, d.quantity);
                return (
                  <tr key={d._id} className="border-t border-brand-muted/60 align-top hover:bg-brand-muted/20">
                    <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                      {crDateShort(d.date)}
                      {d.timeSet && <span className="block text-xs text-brand-dark/50">{crTimeShort(d.date)}</span>}
                    </td>
                    <td className="px-4 py-3 text-brand-dark">{supplierNames.get(d.supplierId) ?? "Proveedor borrado"}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-brand-dark">{d.productName}</p>
                      <p className="text-xs text-brand-dark/50">
                        {[
                          purchaseModeLabel(d.purchaseMode),
                          d.materialQuantity > 0 ? `venta ${qtyText(d.saleQuantity, kg)} · materia prima ${qtyText(d.materialQuantity, kg)}` : "",
                          d.note,
                        ].filter(Boolean).join(" · ")}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{qtyText(d.quantity, kg)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-brand-dark/70">{colones(d.unitCost)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">{colones(d.total)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-brand-dark/70">{colones(d.paid)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">{d.balance > 0 ? colones(d.balance) : "—"}</td>
                    <td className="px-4 py-3">
                      <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_CLASS[d.status]}`}>{PAYMENT_STATUS_LABELS[d.status]}</span>
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => onPayments(d)}
                          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-semibold text-brand-dark hover:bg-brand-muted"
                        >
                          <HandCoins className="h-4 w-4" aria-hidden="true" /> {d.balance > 0 ? "Pagar" : "Pagos"}
                        </button>
                        <button
                          type="button"
                          onClick={() => pdf(d)}
                          disabled={busyPdf === d._id}
                          aria-label={`Comprobante en PDF de la entrega de ${d.productName} del ${crDateShort(d.date)}`}
                          className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-brand-dark/60 hover:bg-brand-muted hover:text-brand-dark disabled:opacity-50"
                        >
                          {busyPdf === d._id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
                        </button>
                        {pendingDelete === d._id ? (
                          <button
                            type="button"
                            onClick={() => remove(d)}
                            onBlur={() => setPendingDelete(null)}
                            className="h-8 cursor-pointer rounded-lg bg-red-600 px-2.5 text-xs font-semibold text-white hover:bg-red-700"
                          >
                            ¿Borrar?
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => remove(d)}
                            aria-label={`Borrar la entrega de ${d.productName} del ${crDateShort(d.date)}`}
                            className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-brand-dark/50 hover:bg-brand-muted hover:text-red-700"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {shown.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-brand-dark/50">
                    {deliveries.length === 0 ? "Todavía no hay entregas anotadas." : "Ninguna entrega coincide con la búsqueda."}
                  </td>
                </tr>
              )}
            </tbody>
            {shown.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-brand-muted font-semibold text-brand-dark">
                  <td className="px-4 py-3" colSpan={5}>Total {shown.length === deliveries.length ? "" : "de lo filtrado"}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{colones(totals.total)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{colones(totals.paid)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{colones(totals.balance)}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            )}
          </table>
        </TableScroll>
      </div>
    </div>
  );
}
