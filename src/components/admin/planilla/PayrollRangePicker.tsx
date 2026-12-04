"use client";

import PeriodPicker from "@/components/admin/jornada/PeriodPicker";
import { crMidnightUTC, resolvePeriod, type PeriodRange, type PeriodType } from "@/lib/workPeriod";

/**
 * Período de la planilla: quincena, mes o un rango libre de fechas (del día tal al día tal, ambos
 * incluidos). Devuelve siempre [from, to) en medianoches de Costa Rica.
 */

export type PayrollPeriodMode = PeriodType | "rango";

export interface PayrollPeriodState {
  mode: PayrollPeriodMode;
  /** Referencia de quincena/mes (campos UTC = calendario de Costa Rica). */
  refCR: Date;
  /** Rango libre, YYYY-MM-DD, ambos incluidos. */
  fromDay: string;
  toDay: string;
}

function dayToMidnight(day: string, plusDays = 0): Date {
  const [y, m, d] = day.split("-").map(Number);
  return crMidnightUTC(y, m - 1, d + plusDays);
}

/** [from, to) del período elegido. Un rango libre al revés se da vuelta. */
export function payrollRange(s: PayrollPeriodState): PeriodRange {
  if (s.mode !== "rango") return resolvePeriod(s.mode, s.refCR);
  const [a, b] = s.fromDay <= s.toDay ? [s.fromDay, s.toDay] : [s.toDay, s.fromDay];
  return { from: dayToMidnight(a), to: dayToMidnight(b, 1) };
}

const inputClass = "rounded-full border border-brand-muted bg-white px-3 py-1.5 text-sm focus:border-brand-pink focus:outline-none";

export default function PayrollRangePicker({
  value,
  onChange,
  today,
}: {
  value: PayrollPeriodState;
  onChange: (next: PayrollPeriodState) => void;
  /** Hoy en Costa Rica, YYYY-MM-DD: tope de las fechas. */
  today: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {value.mode === "rango" ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onChange({ ...value, mode: "quincena" })}
            className="cursor-pointer rounded-full bg-brand-muted/50 px-3 py-1.5 text-xs font-semibold text-brand-dark/60 hover:text-brand-dark"
          >
            Quincena / mes
          </button>
          <label className="flex items-center gap-1.5 text-sm text-brand-dark/60">
            Del
            <input type="date" className={inputClass} value={value.fromDay} max={today} onChange={(e) => e.target.value && onChange({ ...value, fromDay: e.target.value })} />
          </label>
          <label className="flex items-center gap-1.5 text-sm text-brand-dark/60">
            al
            <input type="date" className={inputClass} value={value.toDay} max={today} onChange={(e) => e.target.value && onChange({ ...value, toDay: e.target.value })} />
          </label>
        </div>
      ) : (
        <>
          <PeriodPicker
            type={value.mode}
            refCR={value.refCR}
            onTypeChange={(mode) => onChange({ ...value, mode })}
            onRefChange={(refCR) => onChange({ ...value, refCR })}
          />
          <button
            type="button"
            onClick={() => onChange({ ...value, mode: "rango" })}
            className="cursor-pointer rounded-full bg-brand-muted/50 px-3 py-1.5 text-xs font-semibold text-brand-dark/60 hover:text-brand-dark"
          >
            Otras fechas
          </button>
        </>
      )}
    </div>
  );
}
