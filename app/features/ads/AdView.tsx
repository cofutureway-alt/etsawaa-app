import type { ComponentProps } from "react";
import { sendAdEvent, useAdVisibility, type AdTracking } from "./ad-tracking";

export function AdView({ ad, enabled = true, children, ...props }: ComponentProps<"div"> & { ad?: AdTracking | null; enabled?: boolean }) {
  const ref = useAdVisibility<HTMLDivElement>(ad, enabled);
  return <div {...props} ref={ref}>{children}</div>;
}

export function AdLink({ campaign, placement, ...props }: ComponentProps<"a"> & { campaign: string; placement: string }) {
  const ref = useAdVisibility<HTMLAnchorElement>({ id: campaign, placement });
  return <a {...props} ref={ref} onClick={() => sendAdEvent(campaign, "click", placement)} />;
}
