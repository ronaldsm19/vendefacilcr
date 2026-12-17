"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Search, X } from "lucide-react";

/**
 * Barra de búsqueda y filtros de las tablas largas del panel, y el contenedor que deja fijo el
 * encabezado de la tabla al bajar.
 *
 * El encabezado fijo necesita que la tabla tenga su propio scroll: el `overflow-x-auto` de siempre
 * vuelve a la caja un contenedor de scroll y `sticky` deja de pegarse a la página. Por eso
 * `TableScroll` le da un alto máximo y scroll en los dos sentidos; en el teléfono también.
 */

export interface TableFilter {
  /** Texto del filtro para lectores de pantalla y para la opción "todos". */
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Sin la opción "todos": va sola, con value "". */
  options: { value: string; label: string }[];
  /** Texto de la opción que no filtra; por defecto "Todos: <label>". */
  allLabel?: string;
}

export function TableToolbar({
  search,
  onSearch,
  placeholder = "Buscar…",
  filters = [],
  shown,
  total,
  children,
}: {
  search: string;
  onSearch: (value: string) => void;
  placeholder?: string;
  filters?: TableFilter[];
  /** Cuántas filas quedan después de buscar y filtrar, y cuántas hay. */
  shown?: number;
  total?: number;
  /** Botones o controles extra, a la derecha. */
  children?: ReactNode;
}) {
  const active = search.trim() !== "" || filters.some((f) => f.value !== "");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-0 flex-1 basis-56 sm:max-w-xs">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-dark/35" aria-hidden="true" />
        <input
          type="search"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
          className="w-full rounded-full border border-brand-muted bg-white py-2 pl-9 pr-3 text-sm focus:border-brand-pink focus:outline-none"
        />
      </div>
      {filters.map((f) => (
        <select
          key={f.label}
          value={f.value}
          onChange={(e) => f.onChange(e.target.value)}
          aria-label={f.label}
          className={`max-w-[15rem] cursor-pointer rounded-full border bg-white py-2 pl-3 pr-8 text-sm focus:border-brand-pink focus:outline-none ${
            f.value ? "border-brand-pink text-brand-dark" : "border-brand-muted text-brand-dark/70"
          }`}
        >
          <option value="">{f.allLabel ?? `${f.label}: todos`}</option>
          {f.options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      ))}
      {active && (
        <button
          type="button"
          onClick={() => { onSearch(""); filters.forEach((f) => f.onChange("")); }}
          className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-full px-3 text-sm text-brand-dark/60 hover:bg-brand-muted hover:text-brand-dark"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" /> Limpiar
        </button>
      )}
      {shown !== undefined && total !== undefined && (
        <span className="text-xs text-brand-dark/50" aria-live="polite">
          {shown === total ? `${total} en total` : `${shown} de ${total}`}
        </span>
      )}
      {children && <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

/** Clases del `<thead>` fijo. Fondo blanco para que las filas no se vean por debajo. */
export const STICKY_THEAD = "sticky top-0 z-10 bg-white shadow-[inset_0_-1px_0_var(--color-brand-muted)]";

/**
 * Caja con scroll propio para que el encabezado de la tabla quede fijo al bajar.
 *
 * En pantallas anchas (xl) la tabla de una página no lleva scroll propio cuando cabe de ancho: así
 * no quedan dos barras de scroll, la de la página y la de la tabla. El encabezado se pega igual, al
 * scroll del panel, siempre que las cajas de alrededor usen `overflow-clip` y no `overflow-hidden`.
 * Si la tabla no cabe de ancho, vuelve a su scroll propio para no cortar columnas. Dentro de un
 * modal va `contained`, que deja siempre el scroll propio.
 */
export function TableScroll({
  children,
  className = "",
  contained = false,
}: {
  children: ReactNode;
  className?: string;
  contained?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);

  useEffect(() => {
    const box = ref.current;
    if (contained || !box) return;
    // Se mide con el ancho de la caja por fuera (con barra incluida), que no cambia entre los dos
    // modos: así no salta de uno a otro.
    const check = () => {
      const table = box.firstElementChild as HTMLElement | null;
      if (!table) return;
      setWide(table.getBoundingClientRect().width > box.getBoundingClientRect().width + 1);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(box);
    if (box.firstElementChild) ro.observe(box.firstElementChild);
    return () => ro.disconnect();
  }, [contained]);

  const fit = contained || wide ? "" : "xl:max-h-none xl:overflow-visible";
  return <div ref={ref} className={`max-h-[75dvh] overflow-auto ${fit} ${className}`}>{children}</div>;
}
