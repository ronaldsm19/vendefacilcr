// Comportamiento esperado del agente (vfprintagent, prompt 04b — NO se modifica ese repo
// desde acá, solo se documenta el contrato que consume): ante 401 o 403 el agente NO deja
// de hacer polling: fija el intervalo en 30 s y registra el motivo una sola vez por racha
// ("la nube rechazó el token: revisá cloudToken" / "plan no premium"), así se recupera solo
// cuando el admin regenera el token o reactiva Premium, sin reiniciar el .exe de la PC. Ante
// error de red o 5xx reintenta con backoff exponencial hasta 30 s y vuelve al intervalo base
// (pollIntervalMs) en el primer poll exitoso.

import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { authenticateAgent } from "@/lib/agentAuth";
import { PrintJob } from "@/models/PrintJob";
import { PRINT_JOB_LEASE_MS, PRINT_JOB_MAX_ATTEMPTS } from "@/lib/printQueue";

export const dynamic = "force-dynamic";

/**
 * Espera larga: si no hay nada que imprimir, la respuesta se sostiene hasta HOLD_MS revisando la
 * cola cada CHECK_MS, en vez de contestar "vacío" al instante. El agente vuelve a preguntar 2,5 s
 * después de cada respuesta, así que sin esto eran ~35 mil llamadas al día por PC. Esperar (sleep)
 * no gasta CPU, pero CADA chequeo a la base SÍ gasta "Active CPU" de Fluid. Con CHECK_MS de 1 s
 * una llamada vacía hacía 7 consultas y el Active CPU por llamada se triplicó (reventó el límite de
 * 4 h del plan gratis el 1-dic-2026). A 3 s son ~3 consultas por llamada: baja el Active CPU ~55 %
 * y una comanda nueva sale, como mucho, 3 s después (imperceptible en cocina). Todas las versiones
 * del agente cortan la llamada a los 10 s, por eso HOLD_MS queda en 6 s con margen para la red.
 */
const HOLD_MS = 6000;
const CHECK_MS = 3000;

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
  });
}

export async function GET(request: NextRequest) {
  const auth = await authenticateAgent(request);
  if (!auth.ok) return auth.response;

  await connectToDatabase();
  const tenantId = auth.tenant._id;

  let limit = parseInt(request.nextUrl.searchParams.get("limit") ?? "5", 10);
  if (!Number.isFinite(limit) || limit < 1) limit = 5;
  if (limit > 20) limit = 20;

  const holdUntil = Date.now() + HOLD_MS;
  for (;;) {
    const cutoff = new Date(Date.now() - PRINT_JOB_LEASE_MS);
    const hasWork = await PrintJob.exists({
      tenantId,
      $or: [{ status: "pending" }, { status: "printing", claimedAt: { $lte: cutoff } }],
    });
    if (hasWork || request.signal.aborted || Date.now() + CHECK_MS > holdUntil) break;
    await sleep(CHECK_MS, request.signal);
  }
  // El agente ya cortó la llamada: no reclamar trabajos que nadie va a recibir (quedarían
  // "imprimiendo" hasta que venza el plazo de 2 min).
  if (request.signal.aborted) return new NextResponse(null, { status: 204 });

  const now = new Date();
  const leaseCutoff = new Date(now.getTime() - PRINT_JOB_LEASE_MS);

  await PrintJob.updateMany(
    {
      tenantId,
      status: "printing",
      claimedAt: { $lte: leaseCutoff },
      attempts: { $gte: PRINT_JOB_MAX_ATTEMPTS },
    },
    { $set: { status: "failed", lastError: "Sin confirmación del agente tras 5 intentos", claimedAt: null } }
  );

  const claimed: { _id: unknown; type: string; payload: Record<string, unknown>; createdAt: Date }[] = [];
  for (let i = 0; i < limit; i++) {
    const job = await PrintJob.findOneAndUpdate(
      {
        tenantId,
        $or: [
          { status: "pending" },
          { status: "printing", claimedAt: { $lte: leaseCutoff }, attempts: { $lt: PRINT_JOB_MAX_ATTEMPTS } },
        ],
      },
      { $set: { status: "printing", claimedAt: now }, $inc: { attempts: 1 } },
      { sort: { createdAt: 1, _id: 1 }, new: true }
    ).lean() as { _id: unknown; type: string; payload: Record<string, unknown>; createdAt: Date } | null;
    if (!job) break;
    claimed.push(job);
  }

  const response = NextResponse.json({
    jobs: claimed.map((j) => ({
      id: String(j._id),
      type: j.type,
      payload: j.payload,
      createdAt: new Date(j.createdAt).toISOString(),
    })),
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
