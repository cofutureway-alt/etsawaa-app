import { useEffect } from "react";
import { useRevalidator } from "react-router";
import type { KashierOrderKind } from "./kashier.server";

export interface PaymentRefresh {
  status: string;
  payment_status: string;
  changed: boolean;
}

export async function refreshKashierPayment(kind: KashierOrderKind, number: string, signal?: AbortSignal): Promise<PaymentRefresh | null> {
  const response = await fetch("/api/order-status", {
    method: "POST",
    body: new URLSearchParams({ kind, number }),
    signal,
  });
  return response.ok ? (await response.json()) as PaymentRefresh : null;
}

export function usePaymentRefreshOnReturn(kind: KashierOrderKind, number: string | null) {
  const { revalidate } = useRevalidator();
  useEffect(() => {
    if (!number) return;
    const controller = new AbortController();
    void refreshKashierPayment(kind, number, controller.signal).then(result => {
      if (result?.changed && !controller.signal.aborted) void revalidate();
    }).catch(() => undefined);
    return () => controller.abort();
  }, [kind, number, revalidate]);
}
