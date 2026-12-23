"use client";

import { useEffect } from "react";
import { replacePushSubscription } from "@/app/(app)/configuracoes/push-actions";
import { repairStaleSubscription } from "@/lib/push-client";

const DONE_KEY = "meumix:push-key";

/**
 * Invisível: se este aparelho se inscreveu nos avisos com uma chave antiga (a Apple e o
 * Google recusam esses avisos), inscreve de novo com a chave atual, sem perguntar nada.
 * Roda uma vez por chave em cada aparelho.
 */
export function PushRepair({ publicKey }: { publicKey: string }) {
  useEffect(() => {
    try {
      if (localStorage.getItem(DONE_KEY) === publicKey) return;
    } catch {}
    repairStaleSubscription(publicKey, (sub, oldEndpoint) =>
      replacePushSubscription(sub as Parameters<typeof replacePushSubscription>[0], oldEndpoint),
    )
      .then(() => {
        try {
          localStorage.setItem(DONE_KEY, publicKey);
        } catch {}
      })
      .catch(() => {});
  }, [publicKey]);
  return null;
}
