/** Status pill colours for a store's order groups (dashboard + orders page). */
export const ORDER_TONE: Record<string, string> = {
  pending: "bg-surface-tint text-action",
  preparing: "bg-warning-soft text-warning-strong",
  on_hold: "bg-warning-soft text-warning-strong",
  handed_to_carrier: "bg-info-soft text-info",
  out_for_delivery: "bg-info-soft text-info",
  delivered: "bg-success-soft text-success-strong",
  cancelled: "bg-surface-alt text-text-muted",
};
