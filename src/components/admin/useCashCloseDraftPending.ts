"use client";

import { useEffect, useState } from "react";
import { CASH_CLOSE_DRAFT_EVENT, readCashCloseDraft } from "@/lib/cashCloseDraft";

/** Si en este navegador hay un cierre de caja a medio llenar (para marcarlo en el menú). */
export function useCashCloseDraftPending(tenant: string): boolean {
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const read = () => setPending(readCashCloseDraft(tenant) != null);
    read();
    window.addEventListener(CASH_CLOSE_DRAFT_EVENT, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(CASH_CLOSE_DRAFT_EVENT, read);
      window.removeEventListener("storage", read);
    };
  }, [tenant]);
  return pending;
}
