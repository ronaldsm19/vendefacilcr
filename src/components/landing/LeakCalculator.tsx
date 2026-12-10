"use client";

import { useState, type CSSProperties } from "react";
import { colones } from "./shared";

interface Campo { id: string; label: string; min: number; max: number; step: number; minLabel: string; maxLabel: string }

const FALTANTE: Campo = { id: "lp-faltante", label: "Faltante de caja en un día cualquiera", min: 0, max: 10_000, step: 500, minLabel: "₡0", maxLabel: "₡10 000" };
const SIN_COBRAR: Campo = { id: "lp-sin-cobrar", label: "Productos que se van sin cobrar al día", min: 0, max: 10, step: 1, minLabel: "0", maxLabel: "10" };
const PRECIO: Campo = { id: "lp-precio", label: "Precio promedio de un producto", min: 1_000, max: 5_000, step: 100, minLabel: "₡1 000", maxLabel: "₡5 000" };
const DIAS: Campo = { id: "lp-dias", label: "Días que abrís al mes", min: 12, max: 31, step: 1, minLabel: "12", maxLabel: "31" };

function Deslizador({ campo, value, texto, onChange }: { campo: Campo; value: number; texto: string; onChange: (v: number) => void }) {
  const fill = ((value - campo.min) / (campo.max - campo.min)) * 100;
  return (
    <div className="lp-calc-field">
      <label htmlFor={campo.id}>
        <span>{campo.label}</span>
        <output htmlFor={campo.id}>{texto}</output>
      </label>
      <input
        id={campo.id}
        className="lp-range"
        type="range"
        min={campo.min}
        max={campo.max}
        step={campo.step}
        value={value}
        aria-valuetext={texto}
        style={{ "--fill": `${fill}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <div className="lp-calc-scale" aria-hidden="true"><span>{campo.minLabel}</span><span>{campo.maxLabel}</span></div>
    </div>
  );
}

const dias = (n: number) => `${n} ${n === 1 ? "día" : "días"}`;

/**
 * Suma lo que se va en un mes entre faltantes de caja y productos que nadie cobró, y lo compara con
 * lo que cuesta el plan Premium. Es una cuenta con los números de quien la usa, no una promesa.
 */
export default function LeakCalculator({ premiumPrice }: { premiumPrice: number }) {
  const [faltante, setFaltante] = useState(2_000);
  const [sinCobrar, setSinCobrar] = useState(2);
  const [precio, setPrecio] = useState(2_000);
  const [abre, setAbre] = useState(26);

  const porDia = faltante + sinCobrar * precio;
  const enFaltantes = abre * faltante;
  const enSinCobrar = abre * sinCobrar * precio;
  const total = abre * porDia;
  const diasParaPagar = porDia > 0 ? Math.ceil(premiumPrice / porDia) : null;

  return (
    <div className="lp-calc">
      <div className="lp-calc-fields">
        <Deslizador campo={FALTANTE} value={faltante} texto={colones(faltante)} onChange={setFaltante} />
        <Deslizador campo={SIN_COBRAR} value={sinCobrar} texto={String(sinCobrar)} onChange={setSinCobrar} />
        <Deslizador campo={PRECIO} value={precio} texto={colones(precio)} onChange={setPrecio} />
        <Deslizador campo={DIAS} value={abre} texto={dias(abre)} onChange={setAbre} />
      </div>

      <div className="lp-calc-result" aria-live="polite">
        <span className="lp-ui-label" style={{ fontSize: "0.95rem" }}>Se te pueden estar yendo, cada mes</span>
        <p className="lp-calc-big">{colones(total)}</p>
        <ul className="lp-calc-list">
          <li><span>En faltantes de caja</span><b>{colones(enFaltantes)}</b></li>
          <li><span>En productos sin cobrar</span><b>{colones(enSinCobrar)}</b></li>
          <li><span>Ennea Premium cuesta</span><b>{colones(premiumPrice)} al mes</b></li>
          {diasParaPagar !== null && (
            <li><span>Premium se paga con</span><b className="lp-ok-text">{dias(diasParaPagar)} de esas fugas</b></li>
          )}
        </ul>
        <p className="lp-calc-foot">
          Es una cuenta con tus números, no una promesa. Ennea te muestra cada noche lo contado contra lo vendido
          y deja cada anulación con nombre, hora y motivo.
        </p>
      </div>
    </div>
  );
}
