import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AlertIcon, ChevronDownIcon, PlusIcon, SearchIcon, TrashIcon } from "~/components/ui/icons";
import { Dialog } from "~/components/ui/Overlay";
import { MediaImage } from "~/features/media/components/media-ui";
import { newKey, type ChildDraft } from "./children";
import { swatchStyle } from "./color-picker";
import type { TemplateOption } from "./types";

/**
 * Shades editor (owner 2026-12-10, second pass). In a category that uses
 * colour shades the product's options are grouped by colour. Each colour is a
 * folding section: its header sums it up (shades, stock, warnings) and opens
 * or closes it; inside, every shade has its number, exact colour, price,
 * sale, stock and images (SKU behind "More"). The shade's name is the
 * colour's name — the seller never types it. "Add colour" opens a colour
 * chooser (search + grid); the new colour opens and the others fold.
 * Desktop: a header row + one line per shade. Phone: one card per shade.
 */

const INPUT = "h-10 w-full min-w-0 rounded-md border border-border bg-surface px-2.5 text-sm text-text placeholder:text-text-faint focus:border-action focus:outline-none disabled:bg-surface-alt";
/* one shade: colour | number | actions (phone) — colour | number | fields | actions (desktop) */
const LINE = "grid grid-cols-[44px_minmax(0,1fr)_auto] items-end gap-x-2 gap-y-2 sm:grid-cols-[44px_104px_minmax(0,1fr)_100px]";
const FIELDS = "col-span-3 grid grid-cols-2 gap-2 sm:col-span-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_84px_96px]";

const fold = (s: string) => s.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").trim();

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

  // colours in the order they first appear; shades still without a colour come first
  const familyIds = [...new Set(childList.map((c) => c.color_option_id))].sort((a, b) => Number(Boolean(a)) - Number(Boolean(b)));
  const [open, setOpen] = useState<Set<string>>(() => new Set(familyIds.slice(0, 1)));
  const [chooser, setChooser] = useState<null | "add" | "assign">(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [moreKey, setMoreKey] = useState<string | null>(null);
  // a shade just added is not flagged until the seller has typed its number
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  const problemsShown = (c: ChildDraft) => (fresh.has(c.key) && !(c.shade?.code ?? "").trim() ? [] : problemsOf(c));

  const toggle = (id: string) => setOpen((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  // the shade's name is its colour's name
  const named = (colorId: string) => {
    const c = colorOf(colorId);
    return { name_ar: c?.label_ar || c?.label_en || "", name_en: c?.label_en || "" };
  };
  const update = (key: string, patch: Partial<ChildDraft>) => onChange(childList.map((c) => (c.key === key ? { ...c, ...patch } : c)));
  const updateShade = (c: ChildDraft, patch: Partial<NonNullable<ChildDraft["shade"]>>) =>
    update(c.key, { shade: { code: "", ...named(c.color_option_id), hex: "#000000", ...c.shade, ...patch } });

  const newShade = (colorId: string): ChildDraft => {
    const prev = [...childList].reverse().find((c) => c.color_option_id === colorId) ?? childList[childList.length - 1];
    const hex = colorOf(colorId)?.color_hex ?? prev?.shade?.hex ?? "#000000";
    return {
      key: newKey(), id: null, color_option_id: colorId,
      sizes: [{ size_option_id: "", stock: "0", sku: null }],
      // a new shade starts at the previous shade's price (edit it if this one differs)
      price: prev?.price ?? "", sale_price: prev?.sale_price ?? "",
      sale_starts_at: prev?.sale_starts_at ?? "", sale_ends_at: prev?.sale_ends_at ?? "",
      images: [],
      shade: { code: "", ...named(colorId), hex: hex.toUpperCase() },
    };
  };
  const addShade = (colorId: string) => {
    const next = newShade(colorId);
    onChange([...childList, next]);
    setFocusKey(next.key);
    setFresh((cur) => new Set(cur).add(next.key));
  };
  const addColor = (colorId: string) => {
    setChooser(null);
    addShade(colorId);
    setOpen(new Set([colorId])); // the new colour opens, the others fold
  };
  const assignColor = (colorId: string) => {
    setChooser(null);
    onChange(childList.map((c) => (c.color_option_id === ""
      ? { ...c, color_option_id: colorId, shade: { code: "", hex: (colorOf(colorId)?.color_hex ?? "#000000").toUpperCase(), ...c.shade, ...named(colorId) } }
      : c)));
    setOpen(new Set([colorId]));
  };
  const removeColor = (colorId: string) => onChange(childList.filter((c) => c.color_option_id !== colorId));

  const usedIds = useMemo(() => new Set(childList.map((c) => c.color_option_id).filter(Boolean)), [childList]);

  return (
    <div className="flex flex-col gap-3">
      <p className="rounded-lg border border-accent-soft bg-surface-tint px-3 py-2 text-xs leading-6 text-text">{t("children.shades.intro")}</p>

      {familyIds.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border-strong px-4 py-8 text-center">
          <p className="text-sm text-text-muted">{t("children.shades.empty")}</p>
          {editable ? (
            <button type="button" onClick={() => setChooser("add")}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md bg-action px-5 text-sm font-extrabold text-on-action hover:bg-action-hover">
              <PlusIcon className="size-4" />{t("children.shades.addFirstColor")}
            </button>
          ) : null}
        </div>
      ) : null}

      {familyIds.map((familyId) => {
        const family = familyId ? colorOf(familyId) : undefined;
        const rows = childList.filter((c) => c.color_option_id === familyId);
        const isOpen = open.has(familyId);
        const stock = rows.reduce((sum, c) => sum + Math.max(0, Number(c.sizes[0]?.stock) || 0), 0);
        const flagged = rows.some((c) => problemsShown(c).length > 0);
        const panelId = `shades-${familyId || "none"}`;
        return (
          <section key={familyId || "none"} className={`overflow-hidden rounded-xl border bg-surface transition-colors ${isOpen ? "border-border-strong" : "border-border"}`}>
            {family ? (
              <button type="button" onClick={() => toggle(familyId)} aria-expanded={isOpen} aria-controls={panelId}
                className="flex min-h-14 w-full cursor-pointer items-center gap-3 px-3 py-2 text-start hover:bg-surface-tint">
                <span aria-hidden="true" className="size-7 shrink-0 rounded-full border border-black/10" style={swatchStyle(family)} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <b className="truncate text-sm text-text">{colorName(family)}</b>
                  <span className="text-2xs text-text-muted">
                    {t("children.shades.count", { count: rows.length })} · {t("children.shades.stockSum", { count: stock })}
                  </span>
                </span>
                {/* the shades of this colour at a glance */}
                <span aria-hidden="true" className="hidden items-center sm:flex">
                  {rows.slice(0, 6).map((c) => (
                    <span key={c.key} className="-ms-1.5 size-5 rounded-full border-2 border-surface first:ms-0" style={{ backgroundColor: c.shade?.hex || family.color_hex || "#000" }} />
                  ))}
                </span>
                {flagged ? (
                  <span className="flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-2xs font-extrabold text-warning-strong">
                    <AlertIcon className="size-3.5" />{t("children.shades.needsReview")}
                  </span>
                ) : null}
                <ChevronDownIcon aria-hidden="true" className={`size-5 shrink-0 text-text-muted transition-transform ${isOpen ? "rotate-180" : ""}`} />
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-3 bg-warning-soft px-3 py-3">
                <AlertIcon className="size-5 text-warning-strong" />
                <span className="flex-1 text-sm font-bold text-text">{t("children.shades.noColorYet", { count: rows.length })}</span>
                {editable ? (
                  <button type="button" onClick={() => setChooser("assign")}
                    className="min-h-10 cursor-pointer rounded-md border border-action bg-surface px-4 text-xs font-extrabold text-action hover:bg-action hover:text-on-action">
                    {t("children.shades.pickColor")}
                  </button>
                ) : null}
              </div>
            )}

            {isOpen || !family ? (
              <div id={panelId} className="border-t border-border">
                <div className={`${LINE} hidden border-b border-border bg-surface-alt px-3 py-2 text-2xs font-extrabold text-text-muted sm:grid`} aria-hidden="true">
                  <span>{t("children.shades.col.shade")}</span>
                  <span>{t("children.shades.col.code")}</span>
                  <span className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_84px_96px] gap-2">
                    <span>{t("children.price")}</span><span>{t("children.salePrice")}</span><span>{t("children.stock")}</span><span>{t("children.shades.col.images")}</span>
                  </span>
                  <span />
                </div>

                <ul className="flex flex-col">
                  {rows.map((c) => (
                    <ShadeLine
                      key={c.key}
                      c={c}
                      hexFallback={family?.color_hex ?? "#000000"}
                      editable={editable}
                      supabaseUrl={supabaseUrl}
                      autoFocus={focusKey === c.key}
                      more={moreKey === c.key}
                      onMore={() => setMoreKey(moreKey === c.key ? null : c.key)}
                      problems={problemsShown(c).map(problemText)}
                      onUpdate={(patch) => update(c.key, patch)}
                      onShade={(patch) => updateShade(c, patch)}
                      onImages={() => onPickImages(c.key)}
                      onRemove={() => onChange(childList.filter((o) => o.key !== c.key))}
                    />
                  ))}
                </ul>

                {editable && family ? (
                  <div className="flex flex-wrap items-center gap-2 border-t border-border bg-surface-alt px-3 py-2">
                    <button type="button" onClick={() => addShade(familyId)}
                      className="flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md border border-dashed border-action bg-surface px-3 text-xs font-extrabold text-action hover:bg-primary-soft">
                      <PlusIcon className="size-4" />{t("children.shades.addShade", { color: colorName(family) })}
                    </button>
                    <button type="button" onClick={() => removeColor(familyId)}
                      className="ms-auto min-h-10 cursor-pointer rounded-md px-2 text-2xs font-bold text-text-muted hover:text-danger">
                      {t("children.shades.removeColor")}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>
        );
      })}

      {editable && familyIds.length > 0 ? (
        <button type="button" onClick={() => setChooser("add")}
          className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border-strong text-sm font-extrabold text-text hover:border-action hover:text-action">
          <PlusIcon className="size-4" />{t("children.shades.addColor")}
        </button>
      ) : null}

      <ColorChooser
        open={chooser !== null}
        onClose={() => setChooser(null)}
        colors={colors}
        used={chooser === "add" ? usedIds : new Set()}
        isAr={isAr}
        onPick={(id) => (chooser === "assign" ? assignColor(id) : addColor(id))}
      />
    </div>
  );
}

/** One shade: a line on the desktop, a card on a phone. */
function ShadeLine({
  c, hexFallback, editable, supabaseUrl, autoFocus, more, onMore, problems, onUpdate, onShade, onImages, onRemove,
}: {
  c: ChildDraft;
  hexFallback: string;
  editable: boolean;
  supabaseUrl: string;
  autoFocus: boolean;
  more: boolean;
  onMore: () => void;
  problems: string[];
  onUpdate: (patch: Partial<ChildDraft>) => void;
  onShade: (patch: Partial<NonNullable<ChildDraft["shade"]>>) => void;
  onImages: () => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const codeRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (autoFocus) codeRef.current?.focus(); }, [autoFocus]);
  const row = c.sizes[0] ?? { size_option_id: "", stock: "0", sku: null };
  const hex = c.shade?.hex || hexFallback;
  const hasSale = c.sale_price.trim() !== "";

  return (
    <li className={`border-b border-border px-3 py-3 last:border-b-0 ${problems.length ? "bg-warning-soft/40" : ""}`}>
      <fieldset disabled={!editable} className={LINE}>
        <label className="relative flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-black/15 shadow-[inset_0_0_0_2px_var(--color-surface)]"
          style={{ backgroundColor: hex }} title={t("children.shades.hexHint")}>
          <span className="sr-only">{t("children.shades.hexHint")}</span>
          <input type="color" value={hex.toLowerCase()} onChange={(e) => onShade({ hex: e.target.value.toUpperCase() })}
            className="absolute inset-0 size-full cursor-pointer opacity-0" />
        </label>
        <Field label={t("children.shades.col.code")}>
          <input ref={codeRef} className={`${INPUT} num font-extrabold`} dir="ltr" maxLength={20} placeholder="101"
            value={c.shade?.code ?? ""} onChange={(e) => onShade({ code: e.target.value })} />
        </Field>
        <div className="flex items-end justify-end gap-1 sm:order-last">
          <button type="button" onClick={onMore} aria-expanded={more}
            className={`flex h-10 cursor-pointer items-center gap-0.5 rounded-md px-1.5 text-2xs font-bold hover:bg-surface-tint ${more ? "text-action" : "text-text-muted"}`}>
            {t("children.shades.more")}<ChevronDownIcon aria-hidden="true" className={`size-3.5 transition-transform ${more ? "rotate-180" : ""}`} />
          </button>
          <button type="button" onClick={onRemove} aria-label={t("children.remove")} title={t("children.remove")}
            className="flex size-10 cursor-pointer items-center justify-center rounded-md text-text-muted hover:bg-danger-soft hover:text-danger">
            <TrashIcon className="size-4" />
          </button>
        </div>
        <div className={FIELDS}>
          <Field label={t("children.price")}>
            <input className={INPUT} type="number" min={0.01} step="0.01" inputMode="decimal" dir="ltr"
              value={c.price} onChange={(e) => onUpdate({ price: e.target.value })} />
          </Field>
          <Field label={t("children.salePrice")}>
            <input className={INPUT} type="number" min={0.01} step="0.01" inputMode="decimal" dir="ltr" placeholder="—"
              value={c.sale_price} onChange={(e) => onUpdate({ sale_price: e.target.value })} />
          </Field>
          <Field label={t("children.stock")}>
            <input className={INPUT} type="number" min={0} step={1} inputMode="numeric" dir="ltr"
              value={row.stock} onChange={(e) => onUpdate({ sizes: [{ ...row, stock: e.target.value }] })} />
          </Field>
          <Field label={t("children.shades.col.images")}>
            <button type="button" onClick={onImages}
              className="flex h-10 w-full cursor-pointer items-center justify-center gap-1.5 overflow-hidden rounded-md border border-dashed border-border-strong text-xs font-bold text-action hover:border-action">
              {c.images[0] ? (
                <MediaImage path={c.images[0]} alt="" width={40} height={40} supabaseUrl={supabaseUrl} className="size-8 rounded object-cover" />
              ) : <PlusIcon className="size-4" />}
              <span className="num">{c.images.length ? c.images.length : t("children.shades.addImages")}</span>
            </button>
          </Field>
        </div>
      </fieldset>

      {hasSale || more ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-3 sm:ps-[160px]">
          {hasSale ? (
            <>
              <Field label={t("children.saleFrom")} visible>
                <input className={INPUT} type="datetime-local" dir="ltr" disabled={!editable}
                  value={c.sale_starts_at} onChange={(e) => onUpdate({ sale_starts_at: e.target.value })} />
              </Field>
              <Field label={t("children.saleTo")} visible>
                <input className={INPUT} type="datetime-local" dir="ltr" disabled={!editable}
                  value={c.sale_ends_at} onChange={(e) => onUpdate({ sale_ends_at: e.target.value })} />
              </Field>
            </>
          ) : null}
          {more ? (
            <Field label={t("children.sku")} visible>
              <input className={INPUT} dir="ltr" maxLength={40} placeholder={t("children.skuAuto")} disabled={!editable}
                value={row.sku ?? ""} onChange={(e) => onUpdate({ sizes: [{ ...row, sku: e.target.value, skuEdited: true }] })} />
            </Field>
          ) : null}
        </div>
      ) : null}

      {problems.length ? (
        <p className="mt-2 flex items-start gap-1.5 text-xs font-bold text-warning-strong">
          <AlertIcon className="mt-0.5 size-3.5 shrink-0" />{problems.join(" · ")}
        </p>
      ) : null}
    </li>
  );
}

/** "Add colour": a searchable grid of the colour system's colours. */
function ColorChooser({ open, onClose, colors, used, isAr, onPick }: {
  open: boolean;
  onClose: () => void;
  colors: TemplateOption[];
  used: Set<string>;
  isAr: boolean;
  onPick: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [q, setQ] = useState("");
  useEffect(() => { if (open) setQ(""); }, [open]);
  const name = (c: TemplateOption) => (isAr ? c.label_ar || c.label_en : c.label_en || c.label_ar);
  const needle = fold(q);
  // colours already on the product go last
  const shown = colors.filter((c) => !needle || fold(`${c.label_ar} ${c.label_en}`).includes(needle))
    .sort((a, b) => Number(used.has(a.id)) - Number(used.has(b.id)));

  return (
    <Dialog open={open} onClose={onClose} title={t("children.shades.chooseColor")}>
      <div className="flex flex-col gap-3">
        <label className="relative block">
          <span className="sr-only">{t("children.shades.searchColor")}</span>
          <SearchIcon aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-text-muted" />
          <input className={`${INPUT} ps-9`} placeholder={t("children.shades.searchColor")} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        {shown.length === 0 ? (
          <p className="py-6 text-center text-sm text-text-muted">{t("children.shades.noColorMatch")}</p>
        ) : (
          <ul className="grid max-h-[55vh] grid-cols-2 gap-2 overflow-y-auto p-0.5 sm:grid-cols-3">
            {shown.map((c) => {
              const taken = used.has(c.id);
              return (
                <li key={c.id}>
                  <button type="button" disabled={taken} onClick={() => onPick(c.id)}
                    className="flex min-h-12 w-full cursor-pointer items-center gap-2.5 rounded-lg border border-border px-2.5 text-start text-sm font-bold text-text hover:border-action hover:bg-surface-tint disabled:cursor-not-allowed disabled:opacity-50">
                    <span aria-hidden="true" className="size-7 shrink-0 rounded-full border border-black/10" style={swatchStyle(c)} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate">{name(c)}</span>
                      {taken ? <span className="text-2xs font-bold text-text-muted">{t("children.shades.colorAdded")}</span> : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

/** A cell: visible label on phones, screen-reader label under the desktop header row. */
function Field({ label, children, visible = false }: { label: string; children: ReactNode; visible?: boolean }) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className={`text-2xs font-bold text-text-muted ${visible ? "" : "sm:sr-only"}`}>{label}</span>
      {children}
    </label>
  );
}
