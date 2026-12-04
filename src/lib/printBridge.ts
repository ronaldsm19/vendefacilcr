/**
 * printBridge.ts — cliente HTTP para vfprintagent (http://localhost:9100).
 *
 * IMPORTANTE: solo debe importarse desde componentes "use client".
 * Vercel/servidor no puede alcanzar la impresora local; toda llamada
 * ocurre en el navegador de la portátil que tiene la impresora conectada.
 *
 * Endpoints del agente (v1.1):
 *   GET  /health   — no requiere auth
 *   POST /imprimir — venta (auth opcional via Bearer / X-Agent-Token)
 *   POST /cierre   — reporte de cierre   (TODO: migrar buildCashClosePayload aquí)
 *   POST /cajon    — abrir cajón sin imprimir (TODO: migrar openCashDrawer aquí)
 *
 * Para ventas mandamos el SaleTicketData COMPLETO: el agente reproduce la misma
 * distribución que el PDF. El cajón se abre con openDrawer:true en el payload.
 */

import { ticketItemRows, type SaleTicketData, type CashCloseTicketData, type TicketConfigData } from "./ticket";

// ── Configuración (variables de entorno NEXT_PUBLIC_) ────────────────────────

const AGENT_URL = process.env.NEXT_PUBLIC_PRINT_AGENT_URL ?? "http://localhost:9100";
const AGENT_TOKEN = process.env.NEXT_PUBLIC_PRINT_AGENT_TOKEN ?? "";

/**
 * fetch al agente. Desde Chrome 142 una página de internet necesita el permiso "Acceso a la red
 * local" para hablarle a la propia compu (localhost): Chrome lo pide la primera vez y, mientras no se
 * conteste, la llamada queda esperando. targetAddressSpace le dice a Chrome que es a esta misma compu
 * (los navegadores que no lo conocen lo ignoran).
 */
function agentFetch(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${AGENT_URL}${path}`, AGENT_SPACE ? ({ ...init, targetAddressSpace: AGENT_SPACE } as RequestInit) : init);
}

/** "loopback" si el agente está en esta misma compu, "local" si está en otra de la red. */
const AGENT_SPACE = (() => {
  try {
    const host = new URL(AGENT_URL).hostname;
    if (host === "localhost" || host === "[::1]" || /^127\./.test(host)) return "loopback";
    if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return "local";
  } catch {
    // URL mal escrita: que el navegador decida.
  }
  return null;
})();

/**
 * Estado del permiso de red local de Chrome para esta página ("unknown" si el navegador no lo tiene).
 * Chrome lo llamó primero "local-network-access" y después lo partió en "loopback-network".
 */
export async function localNetworkPermission(): Promise<"granted" | "denied" | "prompt" | "unknown"> {
  for (const name of ["loopback-network", "local-network-access"]) {
    try {
      const st = await navigator.permissions.query({ name } as unknown as PermissionDescriptor);
      return st.state;
    } catch {
      // Este navegador no conoce ese nombre: probar el otro.
    }
  }
  return "unknown";
}

function authHeaders(): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (AGENT_TOKEN) h["Authorization"] = `Bearer ${AGENT_TOKEN}`;
  return h;
}

// ── Tipos del agente (coinciden exactamente con el esquema de vfprintagent) ──

export interface AgentHealth {
  ok: true;
  servicio: string;
  version: string;
  estado: "activo";
  plataforma: string;
  transporte: string;
  modoPrueba: boolean;
  impresoraConfigurada: string | null;
  impresoraDisponible: boolean;
  estadoImpresora: string | null;
  anchoCaracteres: number;
  characterSet: string;
  autenticacion: boolean;
  impresoras: string[];
  hora: string;
  /** Impresora de etiquetas (desde la 1.4.0). */
  etiqueta?: { configurada?: string | null; disponible: boolean; estado?: string | null };
  /** Báscula serial (desde la 1.4.0). */
  bascula?: { conectado: boolean };
}

export interface AgentError {
  ok: false;
  codigo: string;
  mensaje: string;
  detalles?: { errores: string[] };
}

export type AgentPrintResult =
  | { ok: true; mensaje: string; bytes: number; transporte: string; modoPrueba: boolean }
  | AgentError;

/** Payload exacto que acepta POST /imprimir en vfprintagent. */
export interface PrintItem {
  nombre: string;
  cantidad: number;        // > 0
  precioUnitario: number;  // >= 0
  subtotal?: number;       // opcional — si se omite, se calcula como cantidad * precioUnitario
}

export interface PrintReceiptPayload {
  negocio: {
    nombre: string;           // REQUERIDO — non-empty
    cedulaJuridica?: string;
    direccion?: string;
    telefono?: string;
  };
  items: PrintItem[];         // REQUERIDO — al menos 1 elemento
  totales: {
    total: number;            // REQUERIDO — finite numeric (puede ser negativo)
    subtotal?: number;
    impuestos?: number;       // solo se imprime si > 0
  };
  pago: {
    metodo: string;           // REQUERIDO — non-empty
    recibido?: number;
    vuelto?: number;          // si se omite y recibido está presente, se calcula
  };
  numeroRecibo?: string | number;
  fecha?: string;             // ISO 8601; si se omite usa now
  piePagina?: string;
  qr?: string;
  abrirGaveta?: boolean;      // debe ser boolean, no string
  openDrawer?: boolean;       // alias canónico de abrirGaveta en el agente v1.1
}

/**
 * Payload en formato ticket.ts: el SaleTicketData COMPLETO + el TicketConfigData
 * en `config`. El agente v1.1 lo detecta y lo mapea, reproduciendo la misma
 * distribución que el PDF (Encargado, Cliente, Mesa, desglose de impuestos, etc.).
 */
export type SaleAgentPayload = SaleTicketData & {
  config: TicketConfigData;
  openDrawer?: boolean;
};

/**
 * Payload de cierre que acepta POST /cierre (CashCloseTicketData + config). El
 * `arqueo` incluye las denominaciones contadas (que el tipo base no lleva).
 */
export type CashCloseAgentPayload = Omit<CashCloseTicketData, "arqueo"> & {
  docType: "cierre";
  config: TicketConfigData;
  arqueo?: {
    totalContado: number;
    totalEsperado: number;
    diferencia: number;
    denominaciones?: { valor: number; cantidad: number; subtotal: number }[];
  };
};

/** Cualquier payload que acepta el agente (schema v1, venta ticket.ts, o cierre). */
export type AgentPayload = PrintReceiptPayload | SaleAgentPayload | CashCloseAgentPayload;

// ── Funciones de API ─────────────────────────────────────────────────────────

/**
 * Verifica que el agente esté corriendo. Retorna null si no responde.
 * Timeout amplio (12s): /health enumera las impresoras del sistema con
 * PowerShell y en equipos lentos puede tardar varios segundos; un timeout
 * corto daba falsos "agente no activo" aunque el agente sí estuviera corriendo.
 */
export async function checkAgent(): Promise<AgentHealth | null> {
  const r = await checkAgentDetailed();
  return "health" in r ? r.health : null;
}

/** Como checkAgent, pero dice por qué no hubo respuesta: no contestó a tiempo o la llamada falló. */
export async function checkAgentDetailed(): Promise<{ health: AgentHealth } | { failure: "timeout" | "network" | "bad_response" }> {
  try {
    const res = await agentFetch(`/health`, {
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return { failure: "bad_response" };
    const data = await res.json();
    return data.ok ? { health: data as AgentHealth } : { failure: "bad_response" };
  } catch (e) {
    return { failure: e instanceof DOMException && e.name === "TimeoutError" ? "timeout" : "network" };
  }
}

/** Envía un recibo a la impresora térmica via POST /imprimir. */
export async function printReceipt(payload: AgentPayload): Promise<AgentPrintResult> {
  const res = await agentFetch(`/imprimir`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
  });
  return res.json() as Promise<AgentPrintResult>;
}

/** Imprime el reporte de cierre de caja via POST /cierre (reporte formateado por el agente). */
export async function printCierre(payload: AgentPayload): Promise<AgentPrintResult> {
  const res = await agentFetch(`/cierre`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
  });
  return res.json() as Promise<AgentPrintResult>;
}

/** Abre el cajón monedero SIN imprimir, via POST /cajon. */
export async function printCajon(): Promise<AgentPrintResult> {
  const res = await agentFetch(`/cajon`, {
    method: "POST",
    headers: authHeaders(),
    signal: AbortSignal.timeout(10000),
  });
  return res.json() as Promise<AgentPrintResult>;
}

/** Lectura de la báscula serial que hace el agente (GET /peso, desde la 1.4.0). */
export type AgentScaleReading =
  | { ok: true; disponible: true; pesoKg: number; estable: boolean | null; edadMs?: number }
  | { ok: true; disponible: false; motivo?: string }
  | AgentError;

/** Último peso que leyó el agente de la báscula. */
export async function readScale(): Promise<AgentScaleReading> {
  const res = await agentFetch(`/peso`, {
    headers: authHeaders(),
    signal: AbortSignal.timeout(3000),
  });
  return res.json() as Promise<AgentScaleReading>;
}

// ── Panel de dispositivos (GET /dispositivos, POST /bascula/detectar, desde la 1.5.0) ──

/** Un dispositivo del local tal como lo normaliza el agente (recibos, etiquetas, báscula, nube). */
export interface AgentDevice {
  clave: string;                       // "recibos" | "etiquetas" | "bascula" | "nube" | ...
  nombre: string;                      // nombre legible ("Impresora de recibos")
  tipo: "impresora" | "bascula" | "nube" | string;
  configurado: boolean;                // tiene nombre/puerto asignado
  conectado: boolean;                  // existe/está presente (cola creada, puerto abierto)
  accesible: boolean;                  // se puede usar AHORA (este es el "✓ listo")
  estado: string;                      // texto corto en español para pintar
  nombreConfigurado?: string | null;   // impresoras
  puerto?: string | null;              // báscula: puerto en uso
  puertoConfigurado?: string | null;   // báscula: puerto asignado
  autoDetectar?: boolean;              // báscula
  pesoKg?: number;                     // báscula: última lectura
  jobsProcesados?: number;             // nube: comandas procesadas
  accion?: string;                     // pista de acción ("detectar" para la báscula)
}

export interface AgentDevices {
  ok: true;
  dispositivos: AgentDevice[];
  impresorasDisponibles?: string[];
  puertosDisponibles?: { puerto: string; descripcion?: string; usbSerial?: boolean }[];
}

/** Resultado de GET /dispositivos: los datos, o por qué no respondió el agente. */
export type AgentDevicesResult =
  | { devices: AgentDevices }
  | { failure: "timeout" | "network" | "bad_response" };

/**
 * Estado en vivo de los dispositivos del local. Timeout amplio (12 s): como /health, el agente
 * enumera impresoras/puertos del sistema y en equipos lentos tarda varios segundos.
 */
export async function getDevices(): Promise<AgentDevicesResult> {
  try {
    const res = await agentFetch(`/dispositivos`, {
      headers: authHeaders(),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return { failure: "bad_response" };
    const data = await res.json();
    return data.ok ? { devices: data as AgentDevices } : { failure: "bad_response" };
  } catch (e) {
    return { failure: e instanceof DOMException && e.name === "TimeoutError" ? "timeout" : "network" };
  }
}

/** Respuesta de POST /bascula/detectar (el `mensaje` ya viene en español, listo para mostrar). */
export interface AgentDetectScaleResult {
  ok: boolean;
  encontrada?: boolean;
  puerto?: string;
  puertoAnterior?: string;
  pesoKg?: number;
  mensaje?: string;
  codigo?: string;   // presente solo si ok === false
}

/**
 * Fuerza la auto-detección de la báscula: libera el puerto, escanea y se cambia al que responda.
 * Tarda unos segundos (escanea puertos), por eso el timeout es largo.
 */
export async function detectScale(): Promise<AgentDetectScaleResult> {
  try {
    const res = await agentFetch(`/bascula/detectar`, {
      method: "POST",
      headers: authHeaders(),
      signal: AbortSignal.timeout(30000),
    });
    return (await res.json()) as AgentDetectScaleResult;
  } catch (e) {
    const timeout = e instanceof DOMException && e.name === "TimeoutError";
    return { ok: false, mensaje: timeout ? "La detección tardó demasiado. Probá de nuevo." : "No se pudo contactar al agente." };
  }
}

/** Copias que acepta el agente en un solo POST /etiqueta. */
export const AGENT_MAX_LABEL_COPIES = 100;

export type AgentLabelResult =
  | { ok: true; mensaje: string; copias: number; modo?: string; transporte?: string; modoPrueba?: boolean }
  | AgentError;

/**
 * Imprime una etiqueta ya dibujada (PNG blanco y negro de 480 × 320 px, 60 × 40 mm a 203 dpi) en
 * la impresora de etiquetas del agente, sin ventana de impresión (POST /etiqueta, desde la 1.4.0).
 */
export async function printLabelPng(pngBase64: string, copias: number): Promise<AgentLabelResult> {
  const res = await agentFetch(`/etiqueta`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ copias, pngBase64 }),
    signal: AbortSignal.timeout(45000),
  });
  return res.json() as Promise<AgentLabelResult>;
}

/** Alias retro-compatible: abre el cajón (ahora via el endpoint real /cajon). */
export async function openCashDrawer(): Promise<AgentPrintResult> {
  return printCajon();
}

// ── Constructores de payload ──────────────────────────────────────────────────

/**
 * Construye el payload de venta para POST /imprimir (formato ticket.ts completo).
 * @param openDrawer  true → abre el cajón junto con la impresión
 */
export function buildSalePayload(
  sale: SaleTicketData,
  cfg: TicketConfigData,
  openDrawer = false,
): SaleAgentPayload {
  // Mandamos el SaleTicketData COMPLETO + config: el agente v1.1 lo acepta y
  // reproduce la MISMA distribución que el PDF (Encargado, Cliente, Mesa,
  // desglose de impuestos, pie, etc.). No recortamos campos.
  //
  // El agente exige un businessName no vacío y lo toma de config.businessName
  // con prioridad (su helper `primero` no salta cadenas vacías). Si el negocio
  // no configuró el ticket, ese campo viene "", así que garantizamos un valor
  // en AMBOS lugares tomando el nombre del ticket (o un genérico de respaldo).
  const businessName = cfg.businessName || sale.businessName || "Mi negocio";
  // El agente imprime una fila por ítem (Uds | Descripción | P.U. | Total). Cada extra viaja como
  // fila propia "+ Nombre" con su precio justo debajo de su producto, igual que en el PDF; las filas
  // suman el total de la línea. El agente recorta espacios, por eso la marca es el "+".
  const items = ticketItemRows(sale.items).map((r) => ({
    productName: r.isExtra ? `+ ${r.name}` : r.name,
    quantity: r.quantity,
    unitPrice: r.unitPrice,
    lineTotal: r.total,
  }));
  return {
    ...sale,
    items,
    businessName,
    config: { ...cfg, businessName },
    // Booleano explícito: `openDrawer || undefined` mandaba `undefined` cuando se
    // pedía `false`, y el agente caía en su propia configuración por defecto (que
    // en un negocio puede ser "abrir siempre"), abriendo la gaveta aunque el
    // llamador hubiera pedido lo contrario.
    openDrawer,
  };
}

/**
 * Construye el payload de cierre para POST /cierre: el CashCloseTicketData
 * COMPLETO + config, con las denominaciones contadas dentro de `arqueo`. El
 * agente lo formatea igual que el PDF (buildCashCloseRows) + el desglose de
 * denominaciones bajo "Contado".
 * @param denominaciones  conteos físicos de billetes/monedas (del arqueo actual)
 */
export function buildCashClosePayload(
  data: CashCloseTicketData,
  cfg: TicketConfigData,
  denominaciones?: { valor: number; cantidad: number; subtotal: number }[],
): CashCloseAgentPayload {
  const denoms = denominaciones?.filter((d) => d.cantidad > 0);
  let arqueo: CashCloseAgentPayload["arqueo"];
  if (data.arqueo) {
    arqueo = { ...data.arqueo, denominaciones: denoms };
  } else if (denoms && denoms.length) {
    arqueo = {
      totalContado: denoms.reduce((s, d) => s + d.subtotal, 0),
      totalEsperado: 0,
      diferencia: 0,
      denominaciones: denoms,
    };
  }
  return { docType: "cierre", ...data, config: cfg, arqueo };
}

/** Imprime el cierre de caja en la térmica, via el endpoint real POST /cierre. */
export async function printCashClose(
  data: CashCloseTicketData,
  cfg: TicketConfigData,
  denominaciones?: { valor: number; cantidad: number; subtotal: number }[],
): Promise<AgentPrintResult> {
  return printCierre(buildCashClosePayload(data, cfg, denominaciones));
}
