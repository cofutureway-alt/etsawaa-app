import { SkeletonProductCard } from "~/components/ui/Skeleton";
import type { ProductCard as ProductCardRow } from "~/features/storefront/api";
import { ProductCard } from "./ProductCard";

/**
 * Responsive card grid (S-17): 2/3/4/4 columns across the breakpoints,
 * with skeleton placeholders of the exact same cell shape — no layout jump.
 */
export function ProductGrid({
  cards,
  lang,
  wishedIds = new Set<string>(),
  eagerFirst = 0,
  adCampaigns,
}: {
  cards: ProductCardRow[];
  lang: string;
  wishedIds?: Set<string>;
  eagerFirst?: number;
  adCampaigns?: Record<string, import("~/features/ads/ad-tracking").AdTracking>;
}) {
  return (
    <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4" aria-busy="false">
      {cards.map((card, index) => (
        <li key={card.id} className="min-w-0">
          <ProductCard card={card} lang={lang} wished={wishedIds.has(card.id)} eager={index < eagerFirst} ad={adCampaigns?.[card.id]} />
        </li>
      ))}
    </ul>
  );
}

/** Skeleton twin of the grid — same cells, same gaps, same card boxes. */
export function ProductGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4" aria-busy="true">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="min-w-0">
          <SkeletonProductCard />
        </li>
      ))}
    </ul>
  );
}
