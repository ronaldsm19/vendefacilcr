import { ArrowRight } from "lucide-react";
import { DemoButton } from "./shared";

// Lo que ve el dueño al cerrar el día: cuánto quedó, qué se vendió y si la caja cuadró.
const MAS_VENDIDO = [
  { nombre: "Capuchino", cantidad: 42 },
  { nombre: "Latte", cantidad: 31 },
  { nombre: "Queque de zanahoria", cantidad: 18 },
];

function Escena() {
  return (
    <div className="lp-scene" aria-hidden="true">
      <div className="lp-tablet">
        <div className="lp-ui">
          <div className="lp-ui-bar">
            <div>
              <div className="lp-ui-title">Hoy</div>
              <div className="lp-ui-sub">Sábado · al cierre</div>
            </div>
          </div>
          <div className="lp-ui-body lp-hero-today">
            <div className="lp-stats">
              <div><div className="lp-ui-label">Ingresos</div><div className="lp-ui-value">₡384&nbsp;500</div></div>
              <div><div className="lp-ui-label">Gastos</div><div className="lp-ui-value">₡269&nbsp;100</div></div>
              <div><div className="lp-ui-label">Ganancia de hoy</div><div className="lp-ui-value lp-ok-text">₡115&nbsp;400</div></div>
              <div><div className="lp-ui-label">Margen</div><div className="lp-ui-value">30%</div></div>
            </div>
            <div className="lp-top">
              <div className="lp-ui-label">Lo más vendido hoy</div>
              <ol>
                {MAS_VENDIDO.map((p) => (
                  <li key={p.nombre}><span>{p.nombre}</span><b>{p.cantidad}</b></li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </div>

      <div className="lp-today lp-ui">
        <div className="lp-ui-label">Cierre de caja</div>
        <dl className="lp-count">
          <div><dt>Contado</dt><dd>₡142&nbsp;500</dd></div>
          <div><dt>Se esperaban</dt><dd>₡144&nbsp;500</dd></div>
        </dl>
        <span className="lp-chip lp-chip-danger">Faltan ₡2&nbsp;000 en efectivo</span>
      </div>

      <div className="lp-ticket-wrap">
        <div className="lp-ticket">
          <div className="lp-ticket-head"><span>BEBIDAS</span><span>#128</span></div>
          <div>Mesa 4 · Luis</div>
          <div>Sáb 9:41 a. m.</div>
          <hr />
          <ul>
            <li><span>2</span><span>Capuchino</span><span className="lp-ticket-note">uno con leche de almendra</span></li>
            <li><span>1</span><span>Latte</span></li>
            <li><span>1</span><span>Chocolate caliente</span></li>
          </ul>
        </div>
      </div>
    </div>
  );
}

export default function Hero() {
  return (
    <section id="inicio" className="lp-hero">
      <div className="lp-wrap lp-hero-grid">
        <div className="lp-hero-copy">
          <span className="lp-eyebrow">Para dueños de cafeterías en Costa Rica</span>
          <h1 className="lp-h1">
            Sabé cuánto ganás <span className="lp-mark-word">cada día</span>.
          </h1>
          <p className="lp-lead">
            Desde la primera noche cerrás caja sabiendo cuánto faltó y dónde. A los 30 días tenés la ganancia del
            mes en pantalla: sin cuadernos, sin Excel y sin tener que estar en el local todo el día. Ennea junta
            las comandas, la caja, el inventario y los gastos de tu cafetería en un solo sistema.
          </p>
          <div className="lp-hero-actions">
            <DemoButton />
            <a className="lp-link" href="#como-funciona">Ver cómo funciona <ArrowRight aria-hidden="true" /></a>
          </div>
          <p className="lp-hero-note">Te lo mostramos por WhatsApp o videollamada. Sin contratos.</p>
        </div>
        <Escena />
      </div>
    </section>
  );
}
