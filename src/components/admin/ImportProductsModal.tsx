"use client";

import { useRef, useState } from "react";
import { Upload, FileText, CheckCircle, AlertCircle, AlertTriangle, Download, Loader2, FolderPlus, SearchCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { importTemplateSheets, rowLabel, type ImportReview, type ImportRowReport } from "@/lib/productImport";

interface ImportResult {
  imported: number;
  categoriesCreated: string[];
}

interface Props {
  onSuccess: () => void;
  onCancel: () => void;
}

const ACCEPTED = ["xlsx", "xls", "csv", "json"];

/** Plantilla de Excel con productos de ejemplo y una hoja de instrucciones. */
async function downloadTemplate() {
  const XLSX = await import("xlsx");
  const { productos, instrucciones } = importTemplateSheets();
  const wb = XLSX.utils.book_new();

  const products = XLSX.utils.aoa_to_sheet(productos);
  products["!cols"] = productos[0].map((_, col) => ({
    wch: Math.min(40, Math.max(...productos.map((r) => String(r[col] ?? "").length)) + 2),
  }));
  XLSX.utils.book_append_sheet(wb, products, "Productos");

  const help = XLSX.utils.aoa_to_sheet(instrucciones);
  help["!cols"] = [{ wch: 20 }, { wch: 14 }, { wch: 70 }, { wch: 90 }];
  XLSX.utils.book_append_sheet(wb, help, "Instrucciones");

  XLSX.writeFile(wb, "plantilla-productos-ennea.xlsx");
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Una fila del informe: «Fila 14, "Capuchino": falta el precio de venta», o la lista si son varios. */
function RowReport({ report, tone }: { report: ImportRowReport; tone: "error" | "aviso" }) {
  const color = tone === "error" ? "text-red-700" : "text-amber-700";
  const strong = tone === "error" ? "text-red-800" : "text-amber-800";
  if (report.messages.length === 1) {
    return (
      <li className={`text-sm ${color}`}>
        <span className={`font-semibold ${strong}`}>{rowLabel(report)}:</span> {report.messages[0]}
      </li>
    );
  }
  return (
    <li className={`text-sm ${color}`}>
      <span className={`font-semibold ${strong}`}>{rowLabel(report)}:</span>
      <ul className="mt-0.5 list-disc pl-5 space-y-0.5">
        {report.messages.map((m, i) => <li key={i}>{m}</li>)}
      </ul>
    </li>
  );
}

export default function ImportProductsModal({ onSuccess, onCancel }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState<"" | "revisar" | "cargar" | "plantilla">("");
  const [review, setReview] = useState<ImportReview | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  function handleFileChange(f: File | null) {
    if (!f) return;
    const ext = f.name.split(".").pop()?.toLowerCase();
    if (!ACCEPTED.includes(ext ?? "")) {
      setError("Ese tipo de archivo no sirve. Subí un Excel (.xlsx) o un CSV.");
      return;
    }
    setError("");
    setFile(f);
    setReview(null);
    setResult(null);
  }

  function reset() {
    setFile(null);
    setReview(null);
    setResult(null);
    setError("");
  }

  /** Manda el archivo a revisar o a cargar. La revisión no guarda nada. */
  async function send(action: "revisar" | "cargar") {
    if (!file) return;
    setBusy(action);
    setError("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("accion", action);
      const res = await fetch("/api/admin/products/import", { method: "POST", body: formData });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "No se pudo revisar el archivo. Intentá de nuevo.");
        return;
      }
      if (action === "revisar") {
        setReview(data.review);
      } else if (data.loaded) {
        setResult({ imported: data.imported, categoriesCreated: data.categoriesCreated ?? [] });
      } else {
        // El servidor volvió a revisar y encontró algo (cambió el archivo o el catálogo): no cargó nada.
        setReview(data.review);
        setError("El archivo ya no pasa la revisión. No se cargó ningún producto: mirá lo que cambió.");
      }
    } catch {
      setError("No se pudo enviar el archivo. Si lo cambiaste después de elegirlo, elegilo otra vez; si no, revisá tu conexión.");
    } finally {
      setBusy("");
    }
  }

  async function handleTemplate() {
    setBusy("plantilla");
    setError("");
    try {
      await downloadTemplate();
    } catch {
      setError("No se pudo generar la plantilla. Intentá de nuevo.");
    } finally {
      setBusy("");
    }
  }

  // ── Paso 3: cargado ──────────────────────────────────────────
  if (result) {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-3 p-4 rounded-xl bg-emerald-50 border border-emerald-200">
          <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-emerald-800">
              {result.imported === 1 ? "Se cargó 1 producto" : `Se cargaron ${result.imported} productos`}
            </p>
            {result.categoriesCreated.length > 0 && (
              <p className="text-sm text-emerald-700">
                {result.categoriesCreated.length === 1 ? "Se creó la categoría" : "Se crearon las categorías"}: {result.categoriesCreated.join(", ")}.
              </p>
            )}
            <p className="text-sm text-emerald-700">Las fotos se agregan después, desde cada producto.</p>
          </div>
        </div>
        <div className="flex gap-3 pt-1">
          <Button className="flex-1" onClick={onSuccess}>Listo</Button>
          <Button variant="secondary" onClick={reset}>Cargar otro archivo</Button>
        </div>
      </div>
    );
  }

  // ── Paso 2: informe de la revisión ───────────────────────────
  if (review && file) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-sm text-brand-dark/60 min-w-0">
          <FileText className="w-4 h-4 shrink-0 text-brand-pink" />
          <span className="truncate font-medium text-brand-dark">{file.name}</span>
        </div>

        {/* Resumen */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
            <p className="text-2xl font-bold text-emerald-700 leading-none">{review.ready}</p>
            <p className="text-sm text-emerald-700 mt-1">{review.ready === 1 ? "producto listo" : "productos listos"}</p>
          </div>
          <div className={`rounded-xl border px-4 py-3 ${review.withErrors > 0 ? "border-red-200 bg-red-50" : "border-brand-muted bg-white"}`}>
            <p className={`text-2xl font-bold leading-none ${review.withErrors > 0 ? "text-red-700" : "text-brand-dark/40"}`}>{review.withErrors}</p>
            <p className={`text-sm mt-1 ${review.withErrors > 0 ? "text-red-700" : "text-brand-dark/50"}`}>con errores</p>
          </div>
        </div>

        {review.ok && review.warnings.length > 0 ? (
          // Con nombres repetidos se puede cargar, pero no se invita: volver a subir el mismo archivo duplica todo.
          <div className="flex items-start gap-3 p-3 rounded-xl bg-amber-50 border border-amber-200">
            <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
            <p className="text-sm text-amber-800">
              <span className="font-semibold">Se puede cargar, pero leé los avisos primero.</span> Hay {plural(review.warnings.length, "producto", "productos")} con un nombre repetido: si tocás «Cargar», van a entrar otra vez. Todavía no se guardó nada.
            </p>
          </div>
        ) : review.ok ? (
          <div className="flex items-start gap-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200">
            <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <p className="text-sm text-emerald-800">
              <span className="font-semibold">El archivo está bien.</span> Todavía no se guardó nada: tocá «Cargar» para que entren los productos.
            </p>
          </div>
        ) : (
          <div className="flex items-start gap-3 p-3 rounded-xl bg-red-50 border border-red-200" role="alert">
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <p className="text-sm text-red-800">
              <span className="font-semibold">Todavía no se puede cargar.</span> Corregí en tu archivo lo que aparece abajo y volvé a subirlo. No se guardó ningún producto.
            </p>
          </div>
        )}

        {/* Problemas del archivo entero */}
        {review.fileErrors.length > 0 && (
          <ul className="space-y-1.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
            {review.fileErrors.map((m, i) => (
              <li key={i} className="text-sm text-red-700">{m}</li>
            ))}
          </ul>
        )}

        {/* Errores por fila: todos */}
        {review.errors.length > 0 && (
          <section>
            <h3 className="text-sm font-semibold text-brand-dark mb-1.5">
              {plural(review.errors.length, "fila con errores", "filas con errores")}
            </h3>
            <ul className="space-y-2 max-h-[38vh] overflow-y-auto rounded-xl border border-red-200 bg-red-50 px-4 py-3">
              {review.errors.map((r) => <RowReport key={r.row} report={r} tone="error" />)}
            </ul>
          </section>
        )}

        {/* Avisos: no frenan la carga */}
        {review.warnings.length > 0 && (
          <section>
            <h3 className="text-sm font-semibold text-brand-dark mb-1.5 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              {plural(review.warnings.length, "aviso", "avisos")}
              <span className="font-normal text-brand-dark/50">· no impiden cargar</span>
            </h3>
            <ul className="space-y-2 max-h-[26vh] overflow-y-auto rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
              {review.warnings.map((r) => <RowReport key={r.row} report={r} tone="aviso" />)}
            </ul>
          </section>
        )}

        {review.newCategories.length > 0 && (
          <section>
            <h3 className="text-sm font-semibold text-brand-dark mb-1.5 flex items-center gap-1.5">
              <FolderPlus className="w-4 h-4 text-brand-pink" />
              {review.newCategories.length === 1 ? "Se va a crear 1 categoría nueva" : `Se van a crear ${review.newCategories.length} categorías nuevas`}
            </h3>
            <ul className="flex flex-wrap gap-2">
              {review.newCategories.map((c) => (
                <li key={c.label} className="rounded-full border border-brand-muted bg-white px-3 py-1 text-sm text-brand-dark">
                  {c.label} <span className="text-brand-dark/45">· {plural(c.products, "producto", "productos")}</span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-brand-dark/50 mt-1.5">Si alguna ya existe con otro nombre, corregila en el archivo para que no quede doble.</p>
          </section>
        )}

        {review.ignoredColumns.length > 0 && (
          <p className="text-xs text-brand-dark/50">
            {review.ignoredColumns.length === 1 ? "No reconocimos esta columna y no se va a cargar" : "No reconocimos estas columnas y no se van a cargar"}: {review.ignoredColumns.join(", ")}.
          </p>
        )}

        {error && (
          <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2" role="alert">{error}</p>
        )}

        <div className="flex flex-col-reverse sm:flex-row gap-3 pt-1">
          <Button variant="secondary" onClick={reset} disabled={busy !== ""}>
            Elegir otro archivo
          </Button>
          <Button className="flex-1" onClick={() => send("cargar")} disabled={!review.ok || busy !== ""}>
            {busy === "cargar" ? (
              <><Loader2 className="w-4 h-4 animate-spin" /> Cargando...</>
            ) : (
              <><Upload className="w-4 h-4" /> {review.ok ? `Cargar ${plural(review.ready, "producto", "productos")}` : "Cargar productos"}</>
            )}
          </Button>
        </div>
      </div>
    );
  }

  // ── Paso 1: elegir el archivo ────────────────────────────────
  return (
    <div className="space-y-4">
      <div className="text-sm text-brand-dark/60 space-y-1">
        <p>Subí tu menú completo desde un Excel. Primero lo revisamos y te decimos si a algún producto le falta algo; no se guarda nada hasta que vos lo cargués.</p>
      </div>

      <button
        type="button"
        onClick={handleTemplate}
        disabled={busy !== ""}
        className="flex items-center gap-2 text-sm text-brand-pink hover:text-brand-orange font-medium transition-colors disabled:opacity-50"
      >
        {busy === "plantilla" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
        Descargar plantilla de Excel con ejemplos
      </button>

      {/* Drop zone */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); handleFileChange(e.dataTransfer.files[0] ?? null); }}
        onClick={() => inputRef.current?.click()}
        className={`border-2 border-dashed rounded-xl p-8 flex flex-col items-center gap-3 cursor-pointer transition-all ${
          dragging
            ? "border-brand-pink bg-brand-pink/5"
            : file
            ? "border-brand-pink/50 bg-brand-pink/5"
            : "border-brand-muted hover:border-brand-pink/40 hover:bg-brand-pink/5"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls,.csv,.json"
          className="hidden"
          onChange={(e) => {
            handleFileChange(e.target.files?.[0] ?? null);
            // Así se puede volver a elegir el mismo archivo después de corregirlo.
            e.target.value = "";
          }}
        />
        {file ? (
          <>
            <FileText className="w-8 h-8 text-brand-pink" />
            <div className="text-center">
              <p className="text-sm font-semibold text-brand-dark">{file.name}</p>
              <p className="text-xs text-brand-dark/40 mt-0.5">{(file.size / 1024).toFixed(1)} KB · Tocá para cambiarlo</p>
            </div>
          </>
        ) : (
          <>
            <Upload className="w-8 h-8 text-brand-dark/25" />
            <div className="text-center">
              <p className="text-sm text-brand-dark/50">Arrastrá tu archivo aquí o tocá para elegirlo</p>
              <p className="text-xs text-brand-dark/30 mt-1">Excel (.xlsx) o CSV</p>
            </div>
          </>
        )}
      </div>

      {error && (
        <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2" role="alert">{error}</p>
      )}

      <div className="flex gap-3 pt-1">
        <Button className="flex-1" onClick={() => send("revisar")} disabled={!file || busy !== ""}>
          {busy === "revisar" ? (
            <><Loader2 className="w-4 h-4 animate-spin" /> Revisando...</>
          ) : (
            <><SearchCheck className="w-4 h-4" /> Revisar archivo</>
          )}
        </Button>
        <Button variant="cancel" onClick={onCancel} disabled={busy !== ""}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}
