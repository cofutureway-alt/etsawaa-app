import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { mediaUrl } from "~/components/catalog/MediaImg";
import { AlertIcon, CheckIcon } from "~/components/ui/icons";

export type StoreImageKind = "cover" | "logo";

/** Recommended and minimum sizes; the cover is shown at 4:1, the logo square. */
export const STORE_IMAGE_SPEC = {
  cover: { w: 1600, h: 400, minW: 1200, minH: 300 },
  logo: { w: 512, h: 512, minW: 256, minH: 256 },
} as const;

export type StoreImageVerdict = "ok" | "small" | "tall" | "wide";

/** Fit of an uploaded image: the ratio may be off by 10% before it counts. */
export function checkStoreImage(kind: StoreImageKind, w: number, h: number): StoreImageVerdict {
  const spec = STORE_IMAGE_SPEC[kind];
  if (!w || !h) return "ok";
  if (w < spec.minW || h < spec.minH) return "small";
  const target = spec.w / spec.h;
  const ratio = w / h;
  if (Math.abs(ratio - target) / target <= 0.1) return "ok";
  return ratio < target ? "tall" : "wide";
}

/** Reads an image's real pixel size in the browser (null until loaded). */
export function useImageSize(path: string | null | undefined) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    setSize(null);
    if (!path) return;
    const img = new Image();
    let live = true;
    img.onload = () => { if (live) setSize({ w: img.naturalWidth, h: img.naturalHeight }); };
    img.src = mediaUrl(path);
    return () => { live = false; };
  }, [path]);
  return size;
}

/** isolates "1600 × 400" so it never flips inside Arabic text */
export const px = (w: number, h: number) => `⁦${w} × ${h}⁩`;

/**
 * Upload guidance under the logo / cover pickers: the recommended size always,
 * then either "suitable size" or a small warning saying what will be cut.
 * Any size can still be saved — this only advises.
 */
export function StoreImageSize({ kind, path }: { kind: StoreImageKind; path: string | null | undefined }) {
  const { t } = useTranslation();
  const spec = STORE_IMAGE_SPEC[kind];
  const size = useImageSize(path);
  const verdict = size ? checkStoreImage(kind, size.w, size.h) : null;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs leading-relaxed text-text-muted">
        {t(`storeImg.hint.${kind}`, { best: px(spec.w, spec.h), min: px(spec.minW, spec.minH) })}
      </p>
      {size && verdict === "ok" ? (
        <p className="flex items-center gap-1.5 text-xs font-bold text-success-strong">
          <CheckIcon aria-hidden="true" className="size-4 shrink-0" />
          {t("storeImg.ok", { size: px(size.w, size.h) })}
        </p>
      ) : null}
      {size && verdict && verdict !== "ok" ? (
        <p role="status" className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-xs leading-relaxed text-text">
          <AlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning-strong" />
          <span>
            {t(`storeImg.warn.${kind}.${verdict}`, { size: px(size.w, size.h), best: px(spec.w, spec.h) })}
          </span>
        </p>
      ) : null}
    </div>
  );
}
