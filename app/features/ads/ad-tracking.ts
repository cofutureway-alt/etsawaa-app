import { useEffect, useRef } from "react";
import { observeAdVisibility } from "./visibility";

export interface AdTracking { id: string; placement: string }

/** Send an ad impression / click (best effort, never blocks the page). */
export function sendAdEvent(id: string, kind: "view" | "click", placement: string) {
  try {
    try {
      const key = `ad-event:${id}:${kind}`;
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch { /* server still deduplicates without browser storage */ }
    const body = JSON.stringify({ id, kind, placement });
    if (kind === "click" && typeof navigator !== "undefined" && navigator.sendBeacon) {
      if (navigator.sendBeacon("/api/ad-event", new Blob([body], { type: "application/json" }))) return;
    }
    void fetch("/api/ad-event", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => undefined);
  } catch { /* ignore */ }
}

/** Observe the actual element; offscreen and inactive slides never qualify. */
export function useAdVisibility<T extends HTMLElement>(ad?: AdTracking | null, enabled = true) {
  const ref = useRef<T>(null);
  const id = ad?.id, placement = ad?.placement;
  useEffect(() => {
    if (!ref.current || !id || !placement || !enabled || typeof IntersectionObserver === "undefined") return;
    return observeAdVisibility(ref.current, () => sendAdEvent(id, "view", placement), {
      document,
      observe(callback, element) {
        const observer = new IntersectionObserver(([entry]) => callback(entry?.isIntersecting ? entry.intersectionRatio : 0), { threshold: [0, 0.5, 1] });
        observer.observe(element);
        return () => observer.disconnect();
      },
      setTimer: (callback, ms) => window.setTimeout(callback, ms),
      clearTimer: (timer) => window.clearTimeout(timer),
    });
  }, [id, placement, enabled]);
  return ref;
}
