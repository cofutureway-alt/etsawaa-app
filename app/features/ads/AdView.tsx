import type { ComponentProps } from "react";
import { sendAdEvent, useAdVisibility, type AdTracking } from "./ad-tracking";

export function AdView({ ad, enabled = true, children, ...props }: ComponentProps<"div"> & { ad?: AdTracking | null; enabled?: boolean }) {
  const ref = useAdVisibility<HTMLDivElement>(ad, enabled);
  return <div {...props} ref={ref}>{children}</div>;
}

// Same allowlist as the database ad-link guards: http(s) URLs or single-slash root-relative paths.
const SAFE_AD_LINK = /^(https?:\/\/[^\s]+|\/(?![/\\])[^\s]*)$/i;
export function safeAdLink(url: string | null | undefined): string | null {
  const value = (url ?? "").trim();
  return value && SAFE_AD_LINK.test(value) ? value : null;
}

export function AdLink({ campaign, placement, href, ...props }: ComponentProps<"a"> & { campaign: string; placement: string }) {
  const ref = useAdVisibility<HTMLAnchorElement>({ id: campaign, placement });
  return <a {...props} href={safeAdLink(href) ?? undefined} ref={ref} onClick={() => sendAdEvent(campaign, "click", placement)} />;
}
