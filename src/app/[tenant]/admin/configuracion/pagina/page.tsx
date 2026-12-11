"use client";

import { useParams } from "next/navigation";
import SiteEditor from "@/components/admin/pagina/SiteEditor";

/** Configuración → Página: editor de la página pública del negocio, con vista previa. */
export default function PaginaPage() {
  const slug = String(useParams().tenant ?? "");
  return <SiteEditor slug={slug} />;
}
