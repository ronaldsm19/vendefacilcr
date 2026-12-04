"use client";

import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { usePolling } from "@/hooks/usePolling";
import { getDevices, detectScale, type AgentDevice } from "@/lib/printBridge";
import { Printer, Scale, Cloud, Cpu, RefreshCw, Loader2 } from "lucide-react";

/** Semáforo de cada fila, según la lógica del contrato del agente (sección 5). */
function deviceBadge(d: AgentDevice): { cls: string; dot: string; label: string } {
  if (!d.configurado) return { cls: "bg-gray-100 text-gray-500", dot: "bg-gray-400", label: "No configurado" };
  if (!d.conectado) return { cls: "bg-red-50 text-red-600", dot: "bg-red-500", label: "Desconectado" };
  if (!d.accesible) return { cls: "bg-amber-50 text-amber-600", dot: "bg-amber-500", label: "Conectado pero no responde" };
  return { cls: "bg-emerald-50 text-emerald-600", dot: "bg-emerald-500", label: "Funcionando" };
}

function deviceIcon(tipo: string) {
  if (tipo === "impresora") return Printer;
  if (tipo === "bascula") return Scale;
  if (tipo === "nube") return Cloud;
  return Cpu;
}

export default function DevicesSection() {
  const [devices, setDevices] = useState<AgentDevice[] | null>(null);
  const [agentDown, setAgentDown] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [detectingKey, setDetectingKey] = useState<string | null>(null);
  const [detectMsg, setDetectMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const load = useCallback(async () => {
    const r = await getDevices();
    if ("devices" in r) {
      setDevices(r.devices.dispositivos ?? []);
      setAgentDown(false);
    } else {
      setDevices(null);
      setAgentDown(true);
    }
    setLoading(false);
  }, []);

  // Refresca al abrir y cada 15 s; usePolling se pausa con la pestaña escondida.
  usePolling(load, 15000, true);

  async function refresh() {
    setRefreshing(true);
    try { await load(); } finally { setRefreshing(false); }
  }

  async function detect(key: string) {
    setDetectingKey(key);
    setDetectMsg(null);
    try {
      const r = await detectScale();
      const ok = !!r.ok && r.encontrada !== false;
      setDetectMsg({ text: r.mensaje ?? (ok ? "Báscula detectada." : "No se encontró la báscula."), ok });
    } finally {
      setDetectingKey(null);
      await load();
    }
  }

  return (
    <section className="bg-white rounded-2xl border border-brand-muted p-4 sm:p-6 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-brand-dark text-lg">Dispositivos</h2>
          <p className="text-sm text-brand-dark/50 mt-0.5">
            Estado en vivo de los equipos conectados a esta computadora (impresoras, báscula y conexión a la nube).
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={refresh} disabled={refreshing || loading}>
          {refreshing ? <Loader2 className="w-4 h-4 animate-spin sm:mr-1" /> : <RefreshCw className="w-4 h-4 sm:mr-1" />}
          <span className="hidden sm:inline">Actualizar</span>
        </Button>
      </div>

      {loading ? (
        <p className="text-sm text-brand-dark/40 py-4">Cargando...</p>
      ) : agentDown ? (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-3 text-sm text-amber-700">
          No se detecta el agente de impresión en esta computadora. Verificá que esté abierto y volvé a intentar con
          <span className="font-medium"> Actualizar</span>.
        </div>
      ) : devices && devices.length > 0 ? (
        <div className="space-y-2">
          {devices.map((d) => {
            const badge = deviceBadge(d);
            const Icon = deviceIcon(d.tipo);
            const subtitle = d.nombreConfigurado || d.puerto || d.puertoConfigurado || "";
            const statusText = d.estado?.trim() || badge.label;
            return (
              <div key={d.clave} className="flex items-start justify-between gap-3 border border-brand-muted rounded-xl px-3 py-2.5">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 mt-0.5 text-brand-dark/40 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-brand-dark">{d.nombre}</p>
                    {subtitle && <p className="text-xs text-brand-dark/50 truncate">{subtitle}</p>}
                    {d.tipo === "nube" && typeof d.jobsProcesados === "number" && (
                      <p className="text-xs text-brand-dark/50">{d.jobsProcesados} comandas procesadas</p>
                    )}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  <span className={`flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium ${badge.cls}`}>
                    <span className={`w-2 h-2 rounded-full ${badge.dot}`} />
                    {statusText}
                  </span>
                  {d.accion === "detectar" && (
                    <button
                      type="button"
                      onClick={() => detect(d.clave)}
                      disabled={detectingKey !== null}
                      className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg border border-brand-muted hover:border-brand-pink text-brand-dark/70 disabled:opacity-50"
                    >
                      {detectingKey === d.clave && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Detectar báscula
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-brand-dark/40 py-4">El agente no reportó dispositivos.</p>
      )}

      {detectMsg && (
        <p className={`text-sm rounded-xl px-3 py-2 ${detectMsg.ok ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
          {detectMsg.text}
        </p>
      )}
    </section>
  );
}
