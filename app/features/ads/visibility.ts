/** A view needs a continuous second at >=50%, in a visible document. */
export function observeAdVisibility(
  element: Element, onSeen: () => void,
  environment: {
    document: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
    observe: (callback: (ratio: number) => void, element: Element) => () => void;
    setTimer: (callback: () => void, ms: number) => number;
    clearTimer: (id: number) => void;
  },
): () => void {
  let ratio = 0, timer: number | null = null, seen = false;
  const cancel = () => { if (timer !== null) environment.clearTimer(timer); timer = null; };
  const sync = () => {
    if (seen || ratio < 0.5 || environment.document.visibilityState !== "visible") { cancel(); return; }
    if (timer !== null) return;
    timer = environment.setTimer(() => {
      timer = null;
      if (ratio >= 0.5 && environment.document.visibilityState === "visible" && !seen) {
        seen = true; onSeen();
      }
    }, 1000);
  };
  const disconnect = environment.observe((value) => { ratio = value; sync(); }, element);
  environment.document.addEventListener("visibilitychange", sync);
  return () => { cancel(); disconnect(); environment.document.removeEventListener("visibilitychange", sync); };
}
