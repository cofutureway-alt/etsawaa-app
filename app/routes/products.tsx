import type { Route } from "./+types/products";
import { useTranslation } from "react-i18next";
import { getI18n } from "~/lib/i18n/config";
import { requireLang } from "~/lib/lang.server";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { jsonLd, publicMeta, siteUrl } from "~/lib/seo";
import { loadListing } from "~/features/storefront/server-listing";
import { Listing } from "~/components/catalog/Listing";
import { ProductsSkeleton } from "~/skeletons/products";


/** /products — the all-products listing (S-03). */
export async function loader({ request, params }: Route.LoaderArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) return { lang, data: null };
  const data = await loadListing(request, client);
  return { lang, data };
}

export const meta = ({ data }: Route.MetaArgs) => {
  const lang = (data?.lang as "ar" | "en") ?? "ar";
  const t = getI18n(lang).t;
  return publicMeta({
    lang,
    path: "/products",
    title: `${t("nav.allProducts")} — ${t("app.name")}`,
    description: t("products.metaDescription"),
  });
};

export default function ProductsPage({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const { lang, data } = loaderData;
  if (!data) {
    return <p className="py-10 text-center text-sm font-bold text-text-muted">{t("errors.dataUnavailable")}</p>;
  }
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          "@context": "https://schema.org",
          "@type": "ItemList",
          itemListElement: data.result.items.slice(0, 20).map((item, index) => ({
            "@type": "ListItem",
            position: index + 1,
            name: lang === "ar" ? item.name_ar : item.name_en,
            url: `${siteUrl()}/${lang}/product/${encodeURIComponent(lang === "ar" ? item.slug_ar || item.slug_en : item.slug_en || item.slug_ar)}`,
          })),
        })}
      />
      <Listing
        lang={lang}
        result={data.result}
        defs={data.scope.defs}
        state={data.state}
        basePath={`/${lang}/products`}
        crumbs={[{ label: t("nav.home"), href: `/${lang}` }, { label: t("nav.allProducts") }]}
        title={t("nav.allProducts")}
        wishedIds={data.wishedIds}
      />
    </>
  );
}

/** H-24: shown while the client hydrates / while the loader streams — stable shapes, CLS 0. */
export function HydrateFallback() {
  return <ProductsSkeleton />;
}
