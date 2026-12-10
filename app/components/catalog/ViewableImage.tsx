import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { GalleryLightbox } from "./GalleryLightbox";

/**
 * Wraps a store logo or cover: a click opens it full screen in the gallery
 * viewer (zoom with wheel, pinch, double tap and the +/− buttons).
 * Without a path the children render as they are.
 */
export function ViewableImage({
  path,
  alt,
  label,
  className = "",
  children,
}: {
  path: string | null | undefined;
  alt: string;
  /** what the image is, e.g. "شعار المتجر" — used for the button and viewer labels */
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (!path) return <>{children}</>;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("storeImg.open", { label })}
        className={`cursor-zoom-in p-0 ${className}`}
      >
        {children}
      </button>
      {open ? (
        <GalleryLightbox
          open
          items={[{ id: path, path }]}
          index={0}
          alt={alt}
          label={label}
          onIndexChange={() => {}}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
