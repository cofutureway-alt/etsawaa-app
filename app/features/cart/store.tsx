import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  apiAdd, apiMergeCart, apiRemove, apiSetQty, fetchCart, peekLines,
  type CartLine, type CartLineInput,
} from "./api";

/**
 * Cart state (S-09 / JOURNEYS §5):
 * - guest → localStorage, live display data via the `peek` endpoint
 * - signed-in → DB cart via RPCs (stock-capped, authoritative)
 * - sign-in merges the guest lines into the DB cart once (US-11)
 */

const GUEST_KEY = "etsawaa.cart.v1";
const RECENT_KEY = "etsawaa.recent.v1";
const WISH_KEY = "etsawaa.wish.pending.v1";

function readGuestLines(): CartLineInput[] {
  try {
    const raw = localStorage.getItem(GUEST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CartLineInput[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((l) => typeof l?.variant_id === "string" && typeof l?.qty === "number")
      .map((l) => ({ variant_id: l.variant_id, product_id: l.product_id ?? "", qty: Math.min(Math.max(1, Math.round(l.qty)), 99) }));
  } catch {
    return [];
  }
}

function writeGuestLines(lines: CartLineInput[]): void {
  try {
    localStorage.setItem(GUEST_KEY, JSON.stringify(lines));
  } catch { /* storage full/unavailable — cart stays in memory */ }
}

export interface CartContextValue {
  lines: CartLine[];
  /** false until the initial source (localStorage / DB) has loaded */
  ready: boolean;
  count: number;
  drawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  add: (variantId: string, productId: string, qty: number) => Promise<{ ok: boolean; capped?: boolean; reason?: string }>;
  setQty: (variantId: string, qty: number) => Promise<void>;
  remove: (variantId: string) => Promise<void>;
  /** quantity in the cart (including adds still being saved), 0 when absent */
  qtyOf: (variantId: string) => number;
  /** variants just added whose line details are still on their way */
  pendingIds: string[];
  clearLocal: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart outside CartProvider");
  return ctx;
}

export function CartProvider({
  viewerId,
  children,
  onMerged,
}: {
  /** signed-in user id or null (guest) */
  viewerId: string | null;
  children: ReactNode;
  /** called once after the guest data (cart/recents/wishlist) merges */
  onMerged?: (notices: Array<{ variant_id: string; key: string }>) => void;
}) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [ready, setReady] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const viewerRef = useRef<string | null>(viewerId);
  const mergedRef = useRef(false);

  const refresh = useCallback(async () => {
    if (viewerId) {
      const dbLines = await fetchCart().catch(() => []);
      setLines(dbLines);
    } else {
      const guest = readGuestLines();
      setLines(guest.map((g) => ({ ...g })));
    }
    setReady(true);
  }, [viewerId]);

  // initial load + reload whenever the viewer identity changes
  useEffect(() => {
    const identityChanged = viewerRef.current !== viewerId;
    viewerRef.current = viewerId;
    if (viewerId) {
      if (!mergedRef.current || identityChanged) {
        mergedRef.current = true;
        const guest = readGuestLines();
        void (async () => {
          let notices: Awaited<ReturnType<typeof apiMergeCart>>["notices"] = [];
          if (guest.length > 0) {
            const res = await apiMergeCart(guest).catch(() => ({ lines: [] as CartLine[], notices: [] }));
            notices = res.notices;
            writeGuestLines([]);
            setLines(res.lines);
          } else {
            await refresh();
          }
          // guest recently-viewed + the pending wishlist heart merge on every
          // sign-in, whether or not the guest cart had lines
          {
            try {
              const rawRecent = localStorage.getItem(RECENT_KEY);
              const items = rawRecent ? (JSON.parse(rawRecent) as Array<{ id: string; at: number }>) : [];
              if (items.length > 0) {
                await fetch("/api/recent", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ intent: "merge", items: items.map((i) => ({ product_id: i.id, viewed_at: new Date(i.at).toISOString() })) }),
                });
                localStorage.removeItem(RECENT_KEY);
              }
            } catch { /* non-critical */ }
            // pending wishlist item saved after sign-in (US-12)
            try {
              const pending = localStorage.getItem(WISH_KEY);
              if (pending) {
                localStorage.removeItem(WISH_KEY);
                await fetch("/api/wishlist", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  // "add" never toggles an already-saved product back off
                  body: JSON.stringify({ intent: "add", product_id: pending }),
                });
              }
            } catch { /* non-critical */ }
          }
          if (guest.length > 0) onMerged?.(notices);
          setReady(true);
        })();
        return;
      }
    }
    void refresh();
  }, [viewerId, refresh, onMerged]);

  // Signed-in mutations update the screen at once (optimistic) and only the
  // reply to the LATEST request may replace the lines, so a slow reply never
  // undoes a newer change. `pending` holds new lines that are still on their
  // way to the server, so buttons and the badge react immediately.
  const linesRef = useRef<CartLine[]>(lines);
  linesRef.current = lines;
  const seqRef = useRef(0);
  const [pending, setPending] = useState<Record<string, number>>({});
  const settle = useCallback((seq: number, next: CartLine[] | undefined, fallback: CartLine[]) => {
    if (seq !== seqRef.current) return; // a newer change is in flight
    setLines(next ?? fallback);
  }, []);

  const add = useCallback(
    async (variantId: string, productId: string, qty: number): Promise<{ ok: boolean; capped?: boolean; reason?: string }> => {
      if (viewerId) {
        const before = linesRef.current;
        const seq = ++seqRef.current;
        const existing = before.some((l) => l.variant_id === variantId);
        if (existing) {
          setLines((cur) => cur.map((l) => (l.variant_id === variantId ? { ...l, qty: Math.min(l.qty + qty, 99) } : l)));
        } else {
          setPending((p) => ({ ...p, [variantId]: Math.min((p[variantId] ?? 0) + qty, 99) }));
        }
        const res = await apiAdd(variantId, productId, qty).catch(() => ({ ok: false, reason: "network", lines: undefined, capped: undefined }));
        if (res.ok) settle(seq, res.lines, linesRef.current);
        else settle(seq, undefined, before);
        setPending((p) => {
          if (!(variantId in p)) return p;
          const { [variantId]: _drop, ...rest } = p;
          return rest;
        });
        return { ok: res.ok, capped: res.capped, reason: res.reason };
      }
      const guest = readGuestLines();
      const found = guest.find((l) => l.variant_id === variantId);
      if (found) found.qty = Math.min(found.qty + qty, 99);
      else guest.push({ variant_id: variantId, product_id: productId, qty });
      writeGuestLines(guest);
      // display data resolves lazily; keep the line minimal until peek
      setLines((cur) => guest.map((g) => {
        const known = cur.find((l) => l.variant_id === g.variant_id);
        return known ? { ...known, qty: g.qty } : { ...g };
      }));
      return { ok: true };
    },
    [viewerId, settle],
  );

  const setQty = useCallback(
    async (variantId: string, qty: number) => {
      if (viewerId) {
        // optimistic: show the new quantity now; the server's (stock-capped)
        // lines replace it, or the previous lines come back on failure
        const before = linesRef.current;
        const seq = ++seqRef.current;
        setLines((cur) => (qty < 1
          ? cur.filter((l) => l.variant_id !== variantId)
          : cur.map((l) => (l.variant_id === variantId ? { ...l, qty: Math.min(qty, 99) } : l))));
        const res = await apiSetQty(variantId, qty).catch(() => ({ ok: false, lines: undefined }));
        settle(seq, res.ok ? res.lines : undefined, res.ok ? linesRef.current : before);
        return;
      }
      const guest = readGuestLines();
      const line = guest.find((l) => l.variant_id === variantId);
      if (!line) return;
      if (qty < 1) {
        const next = guest.filter((l) => l.variant_id !== variantId);
        writeGuestLines(next);
        setLines((cur) => cur.filter((l) => l.variant_id !== variantId));
      } else {
        line.qty = Math.min(qty, 99);
        writeGuestLines(guest);
        setLines((cur) => cur.map((l) => (l.variant_id === variantId ? { ...l, qty: line.qty } : l)));
      }
    },
    [viewerId, settle],
  );

  const remove = useCallback(
    async (variantId: string) => {
      if (viewerId) {
        // optimistic removal of THIS line only; restored if the server refuses
        const before = linesRef.current;
        const seq = ++seqRef.current;
        setLines((cur) => cur.filter((l) => l.variant_id !== variantId));
        const res = await apiRemove(variantId).catch(() => ({ ok: false, lines: undefined }));
        settle(seq, res.ok ? res.lines : undefined, res.ok ? linesRef.current : before);
        return;
      }
      const next = readGuestLines().filter((l) => l.variant_id !== variantId);
      writeGuestLines(next);
      setLines((cur) => cur.filter((l) => l.variant_id !== variantId));
    },
    [viewerId, settle],
  );

  /** quantity of a variant in the cart, counting adds still on their way */
  const qtyOf = useCallback(
    (variantId: string) => lines.find((l) => l.variant_id === variantId)?.qty ?? pending[variantId] ?? 0,
    [lines, pending],
  );

  const clearLocal = useCallback(() => {
    writeGuestLines([]);
    setLines([]);
  }, []);

  const pendingIds = useMemo(() => Object.keys(pending), [pending]);
  const count = useMemo(
    () => lines.reduce((sum, l) => sum + l.qty, 0) + Object.values(pending).reduce((a, b) => a + b, 0),
    [lines, pending],
  );

  const value = useMemo<CartContextValue>(
    () => ({
      lines,
      ready,
      count,
      drawerOpen,
      openDrawer: () => setDrawerOpen(true),
      closeDrawer: () => setDrawerOpen(false),
      add,
      setQty,
      remove,
      qtyOf,
      pendingIds,
      clearLocal,
    }),
    [lines, ready, count, drawerOpen, add, setQty, remove, qtyOf, pendingIds, clearLocal],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

/** Guest cart lines get live display data (name/price/image/stock) on demand. */
export async function ensureGuestDetails(lines: CartLine[]): Promise<CartLine[]> {
  const missing = lines.filter((l) => !l.name_ar);
  if (missing.length === 0) return lines;
  const { lines: detailed, unavailable } = await peekLines(
    missing.map((l) => ({ variant_id: l.variant_id, product_id: l.product_id, qty: l.qty })),
  );
  const byId = new Map(detailed.map((d) => [d.variant_id, d]));
  const dead = new Set(unavailable);
  return lines
    .filter((l) => !dead.has(l.variant_id))
    .map((l) => byId.get(l.variant_id) ?? l);
}
