import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { PlusIcon, TrashIcon } from "~/components/ui/icons";
import { SelectMenu } from "~/components/ui/SelectMenu";
import { MediaImage } from "~/features/media/components/media-ui";
import { newKey, type ChildDraft } from "./children";
import { swatchStyle } from "./color-picker";
import type { TemplateOption } from "./types";

/**
 * Shades editor (owner 2026-12-10, design mark 9/10): in a category that uses
 * colour shades, the options of a product are grouped by colour; under each
 * colour every shade has its number, names, exact colour, price, sale, stock,
 * SKU and images. One child product = one shade. Desktop shows a table, a
 * phone shows one card per shade (same markup, responsive grid).
 */

const ROW = "grid grid-cols-2 gap-2 sm:grid-cols-[40px_72px_minmax(0,1fr)_88px_88px_72px_112px_64px_36px] sm:items-start sm:gap-2";
const INPUT = "h-10 w-full min-w-0 rounded-md border border-border bg-surface px-2 text-sm text-text focus:border-action focus:outline-none";

export function ShadesEditor({
  childList, colors, isAr, editable, supabaseUrl, onChange, onPickImages, problemsOf, problemText,
}: {
  childList: ChildDraft[];
  colors: TemplateOption[];
  isAr: boolean;
  editable: boolean;
  supabaseUrl: string;
  onChange: (next: ChildDraft[]) => void;
  /** opens the media picker for one shade (owned by the children step) */
  onPickImages: (key: string) => void;
  problemsOf: (c: ChildDraft) => string[];
  problemText: (key: string) => string;
}) {
  const { t } = useTranslation();
  const colorOf = (id: string) => colors.find((c) => c.id === id);
  const colorName = (c: TemplateOption) => (isAr ? c.label_ar || c.label_en : c.label_en || c.label_ar);

  // colours in the order they first appear; shades without a colour come first
  const familyIds = [...new Set(childList.map((c) => c.color_option_id))].sort((a, b) => Number(Boolean(a)) - Number(Boolean(b)));
  const update = (key: string, patch: Partial<ChildDraft>) => onChange(childList.map((c) => (c.key === key ? { ...c, ...patch } : c)));
  const updateShade = (c: ChildDraft, patch: Partial<NonNullable<ChildDraft["shade"]>>) =>
    update(c.key, { shade: { code: "", name_ar: "", name_en: "", hex: "#000000", ...c.shade, ...patch } });
  const addShade = (colorId: string) => {
    const prev = [...childList].reverse().find((c) => c.color_option_id === colorId) ?? childList[childList.length - 1];
    const hex = colorOf(colorId)?.color_hex ?? prev?.shade?.hex ?? "#000000";
    const next: ChildDraft = {
      key: newKey(), id: null, color_option_id: colorId,
      sizes: [{ size_option_id: "", stock: "0", sku: null }],
      // a new shade starts at the previous shade's price (edit it if this one differs)
      price: prev?.price ?? "", sale_price: prev?.sale_price ?? "",
      sale_starts_at: prev?.sale_starts_at ?? "", sale_ends_at: prev?.sale_ends_at ?? "",
      images: [],
      shade: { code: "", name_ar: "", name_en: "", hex: hex.toUpperCase() },
    };
    onChange([...childList, next]);
  };
  const colorOptions = colors.map((c) => ({ value: c.id, label: colorName(c), swatch: c.color_hex }));

  return (
    <div className="flex flex-col gap-4">
      <p className="rounded-lg border border-accent-soft bg-surface-tint px-3 py-2 text-xs text-text">{t("children.shades.intro")}</p>

      {familyIds.map((familyId) => {
        const family = familyId ? colorOf(familyId) : undefined;
        const rows = childList.filter((c) => c.color_option_id === familyId);
        return (
          <section key={familyId || "none"} className="overflow-hidden rounded-xl border border-border bg-surface">
            <header className="flex flex-wrap items-center gap-2 border-b border-border bg-surface-alt px-3 py-2">
              {family ? (
                <>
                  <span aria-hidden="true" className="size-4 rounded-full border border-black/10" style={swatchStyle(family)} />
                  <b className="text-sm text-text">{colorName(family)}</b>
                  <span className="text-xs text-text-muted">· {t("children.shades.count", { count: rows.length })}</span>
                </>
              ) : (
                <div className="w-full sm:w-64">
                  {/* shades without a colour yet (e.g. right after switching from a simple product) */}
                  <SelectMenu
                    searchable
                    required
                    label={t("children.shades.pickColor")}
                    options={colorOptions}
                    value={null}
                    placeholder={t("children.shades.pickColor")}
                    onChange={(id) => { if (id) onChange(childList.map((c) => (c.color_option_id === "" ? { ...c, color_option_id: id } : c))); }}
                  />
                </div>
              )}
              {editable && familyId ? (
                <button type="button" onClick={() => addShade(familyId)}
                  className="ms-auto flex cursor-pointer items-center gap-1 text-xs font-extrabold text-action hover:underline">
                  <PlusIcon className="size-3.5" />{t("children.shades.addShade")}
                </button>
              ) : null}
            </header>

            <div className={`${ROW} hidden border-b border-border px-3 py-2 text-2xs font-extrabold text-text-muted sm:grid`} aria-hidden="true">
              <span>{t("children.shades.col.shade")}</span><span>{t("children.shades.col.code")}</span><span>{t("children.shades.col.name")}</span>
              <span>{t("children.price")}</span><span>{t("children.salePrice")}</span><span>{t("children.stock")}</span>
              <span>{t("children.sku")}</span><span>{t("children.shades.col.images")}</span><span />
            </div>

            <ul className="flex flex-col">
              {rows.map((c) => {
                const row = c.sizes[0] ?? { size_option_id: "", stock: "0", sku: null };
                const problems = problemsOf(c);
                const hex = c.shade?.hex || family?.color_hex || "#000000";
                return (
                  <li key={c.key} className="border-b border-border px-3 py-3 last:border-b-0">
                    <fieldset disabled={!editable} className={ROW}>
                      <label className="col-span-2 flex items-center gap-2 sm:col-span-1">
                        <span className="sr-only">{t("children.shades.col.shade")}</span>
                        <span className="relative size-10 shrink-0 overflow-hidden rounded-full border border-black/15" style={{ backgroundColor: hex }}>
                          <input type="color" value={hex.toLowerCase()} onChange={(e) => updateShade(c, { hex: e.target.value.toUpperCase() })}
                            aria-label={t("children.shades.col.shade")} className="absolute inset-0 size-full cursor-pointer opacity-0" />
                        </span>
                        <span className="text-xs text-text-muted sm:hidden">{t("children.shades.hexHint")}</span>
                      </label>
                      <Field label={t("children.shades.col.code")}>
                        <input className={INPUT} dir="ltr" inputMode="text" maxLength={20} placeholder="101"
                          value={c.shade?.code ?? ""} onChange={(e) => updateShade(c, { code: e.target.value })} />
                      </Field>
                      <Field label={t("children.shades.col.name")} wide>
                        <input className={INPUT} maxLength={60} placeholder={t("children.shades.namePlaceholder")}
                          value={c.shade?.name_ar ?? ""} onChange={(e) => updateShade(c, { name_ar: e.target.value })} />
                        <input className={`${INPUT} mt-1 h-8 text-xs`} dir="ltr" maxLength={60} placeholder={t("children.shades.nameEn")}
                          aria-label={t("children.shades.nameEn")}
                          value={c.shade?.name_en ?? ""} onChange={(e) => updateShade(c, { name_en: e.target.value })} />
                      </Field>
                      <Field label={t("children.price")}>
                        <input className={INPUT} type="number" min={0.01} step="0.01" inputMode="decimal" dir="ltr"
                          value={c.price} onChange={(e) => update(c.key, { price: e.target.value })} />
                      </Field>
                      <Field label={t("children.salePrice")}>
                        <input className={INPUT} type="number" min={0.01} step="0.01" inputMode="decimal" dir="ltr"
                          value={c.sale_price} onChange={(e) => update(c.key, { sale_price: e.target.value })} />
                      </Field>
                      <Field label={t("children.stock")}>
                        <input className={INPUT} type="number" min={0} step={1} inputMode="numeric" dir="ltr"
                          value={row.stock} onChange={(e) => update(c.key, { sizes: [{ ...row, stock: e.target.value }] })} />
                      </Field>
                      <Field label={t("children.sku")}>
                        <input className={INPUT} dir="ltr" maxLength={40} placeholder={t("children.skuAuto")}
                          value={row.sku ?? ""} onChange={(e) => update(c.key, { sizes: [{ ...row, sku: e.target.value, skuEdited: true }] })} />
                      </Field>
                      <Field label={t("children.shades.col.images")}>
                        <button type="button" onClick={() => onPickImages(c.key)}
                          className="flex h-10 w-full cursor-pointer items-center justify-center gap-1 overflow-hidden rounded-md border border-dashed border-border-strong text-xs font-bold text-action hover:border-action">
                          {c.images[0] ? (
                            <MediaImage path={c.images[0]} alt="" width={40} height={40} supabaseUrl={supabaseUrl} className="size-8 rounded object-cover" />
                          ) : <PlusIcon className="size-4" />}
                          <span>{c.images.length || ""}</span>
                        </button>
                      </Field>
                      <div className="flex items-end justify-end sm:items-start">
                        <button type="button" onClick={() => onChange(childList.filter((o) => o.key !== c.key))}
                          aria-label={t("children.remove")} title={t("children.remove")}
                          className="flex size-10 cursor-pointer items-center justify-center rounded-md text-text-muted hover:bg-danger-soft hover:text-danger">
                          <TrashIcon className="size-4" />
                        </button>
                      </div>
                    </fieldset>
                    {c.sale_price.trim() ? (
                      <div className="mt-2 grid gap-2 sm:grid-cols-2 sm:ps-[120px]">
                        <Field label={t("children.saleFrom")} visible>
                          <input className={INPUT} type="datetime-local" dir="ltr" disabled={!editable}
                            value={c.sale_starts_at} onChange={(e) => update(c.key, { sale_starts_at: e.target.value })} />
                        </Field>
                        <Field label={t("children.saleTo")} visible>
                          <input className={INPUT} type="datetime-local" dir="ltr" disabled={!editable}
                            value={c.sale_ends_at} onChange={(e) => update(c.key, { sale_ends_at: e.target.value })} />
                        </Field>
                      </div>
                    ) : null}
                    {problems.length ? (
                      <p className="mt-2 rounded-md bg-warning-soft px-2 py-1 text-xs font-bold text-warning-strong">{problems.map(problemText).join(" · ")}</p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {editable ? (
        <div className="w-full sm:w-72">
          <SelectMenu
            searchable
            label={t("children.shades.addColor")}
            options={colorOptions}
            value={null}
            placeholder={t("children.shades.pickColor")}
            onChange={(id) => { if (id) addShade(id); }}
          />
        </div>
      ) : null}
      <p className="text-2xs text-text-faint">{t("children.shades.hexHint")}</p>
    </div>
  );
}

/** A cell: visible label on phones, screen-reader label on the desktop table. */
function Field({ label, children, wide = false, visible = false }: { label: string; children: ReactNode; wide?: boolean; visible?: boolean }) {
  return (
    <label className={`flex min-w-0 flex-col gap-1 ${wide ? "col-span-2 sm:col-span-1" : ""}`}>
      <span className={`text-2xs font-bold text-text-muted ${visible ? "" : "sm:sr-only"}`}>{label}</span>
      {children}
    </label>
  );
}
