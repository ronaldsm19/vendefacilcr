import { Check, ChevronDown, Minus } from "lucide-react";
import { PLAN_LABELS, type PlanKey } from "@/lib/billing";
import { PLAN_CARDS, PLAN_MATRIX, type PlanCell } from "@/lib/planes";
import { colones, waLink } from "./shared";

// El landing de cafeterías muestra Pro, Premium y «Llave en mano». Emprende sigue existiendo en el
// sistema (PLAN_CARDS lo usan el panel y el superadmin), pero acá no se ofrece.

/** Premium con la puesta en marcha hecha por nosotros. Solo existe en el landing: no es un plan del sistema. */
const LLAVE_EN_MANO = {
  nombre: "Llave en mano",
  precio: 74_900,
  extras: [
    "Cargamos tu menú, tus recetas y tu inventario",
    "Revisión de tus números con vos, una vez al mes",
    "Soporte prioritario por WhatsApp",
  ],
};

/** Carga del menú por nuestra cuenta, para quien está en Pro o Premium y no quiere hacerla. */
const CONFIGURACION_UNICA = 19_900;

/** Debajo de este precio por día, el plan cuesta menos que un capuchino. */
const PRECIO_CAPUCHINO = 1_500;

interface Tarjeta {
  id: string;
  nombre: string;
  para: string;
  precio: number;
  /** Línea chica bajo el precio. */
  alDia: string;
  encabezado: string;
  incluye: string[];
  destacado?: boolean;
}

const incluye = (key: PlanKey) => PLAN_CARDS.find((c) => c.key === key)?.incluye ?? [];

const porDia = (precio: number) => Math.round(precio / 30);

function tarjetas(prices: Record<PlanKey, number>): Tarjeta[] {
  const premiumAlDia = porDia(prices.premium);
  return [
    {
      id: "pro",
      nombre: PLAN_LABELS.pro,
      para: "Para cafeterías que cobran en mostrador.",
      precio: prices.pro,
      alDia: `${colones(porDia(prices.pro))} al día`,
      encabezado: "Incluye:",
      incluye: ["Tienda en línea, menú digital y pedidos por WhatsApp", ...incluye("pro")],
    },
    {
      id: "premium",
      nombre: PLAN_LABELS.premium,
      para: "Para cafeterías con meseros, barra y cocina.",
      precio: prices.premium,
      alDia: `${colones(premiumAlDia)} al día${premiumAlDia < PRECIO_CAPUCHINO ? ": menos que un capuchino" : ""}`,
      encabezado: `Todo lo de ${PLAN_LABELS.pro}, más:`,
      incluye: incluye("premium"),
      destacado: true,
    },
    {
      id: "llave",
      nombre: LLAVE_EN_MANO.nombre,
      para: "Para quien quiere que se lo dejemos todo andando.",
      precio: LLAVE_EN_MANO.precio,
      alDia: `${colones(porDia(LLAVE_EN_MANO.precio))} al día · Cupos limitados cada mes`,
      encabezado: `Todo lo de ${PLAN_LABELS.premium}, más:`,
      incluye: LLAVE_EN_MANO.extras,
    },
  ];
}

// La tabla: Pro, Premium y Llave en mano (que trae lo mismo que Premium). PLAN_MATRIX viene en el
// orden Emprende, Pro, Premium; el acompañamiento se cuenta acá porque cambia con Llave en mano.
type Fila = { que: string; planes: [PlanCell, PlanCell, PlanCell] };

const COLUMNAS = [PLAN_LABELS.pro, PLAN_LABELS.premium, LLAVE_EN_MANO.nombre];

const ACOMPANAMIENTO: Fila[] = [
  { que: "Carga del menú", planes: ["Vos, desde Excel", "Vos, desde Excel", "La hacemos nosotros"] },
  { que: "Capacitación a tu equipo", planes: [true, true, true] },
  { que: "Videos de ayuda", planes: [true, true, true] },
  { que: "Revisión mensual de tus números", planes: [false, false, true] },
  { que: "Soporte por WhatsApp", planes: [true, true, "Prioritario"] },
];

const MATRIZ: { grupo: string; filas: Fila[] }[] = [
  ...PLAN_MATRIX.filter((g) => g.grupo !== "Acompañamiento").map((g) => ({
    grupo: g.grupo,
    filas: g.filas.map((f): Fila => ({ que: f.que, planes: [f.planes[1], f.planes[2], f.planes[2]] })),
  })),
  { grupo: "Acompañamiento", filas: ACOMPANAMIENTO },
];

function Celda({ value }: { value: PlanCell }) {
  if (value === true) return <><Check aria-hidden="true" /><span className="sr-only">Incluido</span></>;
  if (value === false) return <><Minus className="lp-no" aria-hidden="true" /><span className="sr-only">No incluido</span></>;
  return <b>{value}</b>;
}

export default function Pricing({ prices }: { prices: Record<PlanKey, number> }) {
  return (
    <section id="planes" className="lp-section lp-section--blue" aria-labelledby="lp-planes">
      <div className="lp-wrap">
        <div className="lp-head lp-head--center" data-reveal>
          <span className="lp-eyebrow">Planes</span>
          <h2 id="lp-planes" className="lp-h2">Un plan según cómo trabaja tu cafetería.</h2>
          <p className="lp-lead">Sin contratos: pagás mes a mes y cambiás de plan cuando tu cafetería lo pida.</p>
        </div>

        <div className="lp-plans" data-reveal>
          {tarjetas(prices).map((plan) => (
            <article key={plan.id} className="lp-plan" data-featured={plan.destacado ? "" : undefined}>
              {plan.destacado && <span className="lp-plan-tag">Recomendado para cafeterías con salón</span>}
              <h3 className="lp-plan-name">{plan.nombre}</h3>
              <p className="lp-plan-for">{plan.para}</p>
              <p className="lp-plan-price">
                <b>{colones(plan.precio)}</b>
                <span>al mes</span>
              </p>
              <p className="lp-plan-day">{plan.alDia}</p>
              <a
                className={`lp-btn lp-btn-block ${plan.destacado ? "lp-btn-primary" : "lp-btn-secondary"}`}
                href={waLink(`Hola, me interesa el plan ${plan.nombre} de Ennea.`)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Quiero el plan {plan.nombre}
              </a>
              <p className="lp-plan-more">{plan.encabezado}</p>
              <ul className="lp-plan-list">
                {plan.incluye.map((item) => (
                  <li key={item}><Check aria-hidden="true" /><span>{item}</span></li>
                ))}
              </ul>
            </article>
          ))}
        </div>

        <details className="lp-details" data-reveal>
          <summary>
            Comparar los planes punto por punto
            <ChevronDown aria-hidden="true" />
          </summary>
          <div className="lp-matrix-wrap">
            <table className="lp-matrix">
              <thead>
                <tr>
                  <th scope="col"><span className="sr-only">Función</span></th>
                  {COLUMNAS.map((c) => <th key={c} scope="col">{c}</th>)}
                </tr>
              </thead>
              <tbody>
                {MATRIZ.flatMap((g) => [
                  <tr key={g.grupo} className="lp-matrix-group"><th scope="colgroup" colSpan={4}>{g.grupo}</th></tr>,
                  ...g.filas.map((f) => (
                    <tr key={`${g.grupo}-${f.que}`}>
                      <th scope="row">{f.que}</th>
                      {f.planes.map((v, i) => <td key={COLUMNAS[i]}><Celda value={v} /></td>)}
                    </tr>
                  )),
                ])}
              </tbody>
            </table>
          </div>
        </details>

        <p className="lp-plans-note">
          En Pro y Premium cargás tu menú vos mismo desde un Excel, con la plantilla y los videos de ayuda. ¿Solo
          querés que lo carguemos nosotros? Configuración inicial única desde {colones(CONFIGURACION_UNICA)}.
        </p>
      </div>
    </section>
  );
}
