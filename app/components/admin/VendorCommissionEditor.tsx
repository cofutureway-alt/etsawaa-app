import { useEffect, useId, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { useTranslation } from "react-i18next";
import { Button, Card, CardBody, CardHeader, EmptyState, useToast } from "~/components/ui";
import { commissionErrorKey, parseCommissionPercent, type CommissionData } from "~/features/admin/commission.shared";

/** Per-category commission for one store. `bare` drops the outer card (the store page wraps it in its own). */
export function VendorCommissionEditor({ data, canEdit, bare = false }: { data: CommissionData; canEdit: boolean; bare?: boolean }) {
  const { t, i18n } = useTranslation();
  const en = i18n.language.startsWith("en");
  const toast = useToast();
  const fetcher = useFetcher<{ ok: boolean; reason?: string }>();
  const shown = useRef<unknown>(null);
  const hintId = useId();
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const submitted = useRef<Record<string, string>>({});
  const busy = fetcher.state !== "idle";
  const disabled = !canEdit || busy || !data.available;
  const name = (c: { name_ar: string; name_en: string }) => en ? c.name_en || c.name_ar : c.name_ar || c.name_en;
  const percent = (value: number | null) => value === null ? t("vendorCommission.noRate") : `${value}%`;

  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data || shown.current === fetcher.data) return;
    shown.current = fetcher.data;
    toast.showToast(fetcher.data.ok ? "success" : "error", fetcher.data.ok ? t("vendorCommission.saved") : t(commissionErrorKey(fetcher.data.reason)));
    if (fetcher.data.ok) setEdits((current) => Object.fromEntries(Object.entries(current).filter(([id, value]) => submitted.current[id] !== value)));
    setSaving(null);
  }, [fetcher.state, fetcher.data, t, toast]);

  function save(scope: "row" | "bulk", id?: string) {
    if (disabled) return;
    const values = scope === "row" && id ? { [id]: edits[id] ?? String(data.groups.flatMap((g) => g.rows).find((r) => r.id === id)?.override ?? "") } : edits;
    if (Object.values(values).some((v) => parseCommissionPercent(v) === undefined)) {
      toast.showToast("error", t("vendorCommission.badPercent")); return;
    }
    submitted.current = values;
    setSaving(scope === "row" ? id! : scope);
    fetcher.submit({ intent: "commission", scope, vendor_id: data.vendorId,
      overrides: JSON.stringify(Object.entries(values).map(([category_id, value]) => ({ category_id, percent: value }))) }, { method: "post" });
  }

  const body = (
      <>
        <p className="max-w-prose text-sm leading-relaxed text-text-muted">{t("vendorCommission.explanation")}</p>
        {data.reduction > 0 ? <p className="text-sm leading-relaxed text-text-muted">{t("vendorCommission.reductionHint", { reduction: data.reduction })}</p> : null}
        {!data.available ? <p role="alert" className="text-sm font-bold text-danger">{t("vendorCommission.loadFailed")}</p> : null}
        {!canEdit ? <p className="text-sm text-text-muted">{t("vendorCommission.readOnly")}</p> : null}
        {data.groups.length === 0 ? <EmptyState title={t("vendorCommission.empty")} body={t("vendorCommission.emptyBody")} /> : (
          <form noValidate onSubmit={(e) => { e.preventDefault(); save("bulk"); }} className="flex min-w-0 flex-col gap-4">
            <p id={hintId} className="text-xs leading-relaxed text-text-muted">{t("vendorCommission.descendantHint")}</p>
            <div className="max-w-full overflow-x-auto rounded-md border border-border" role="region" aria-label={t("vendorCommission.title")} tabIndex={0}>
              <table className="block w-full text-start text-sm sm:table sm:min-w-[640px]">
                <thead className="hidden bg-surface-tint text-xs text-text-muted sm:table-header-group"><tr>
                  <th scope="col" className="px-3 py-3 text-start">{t("vendorCommission.category")}</th>
                  <th scope="col" className="px-3 py-3 text-start">{t("vendorCommission.categoryRate")}</th>
                  <th scope="col" className="px-3 py-3 text-start">{t("vendorCommission.storeRate")}</th>
                  <th scope="col" className="px-3 py-3 text-start">{t("vendorCommission.effectiveRate")}</th>
                </tr></thead>
                {data.groups.map((group) => (
                  <tbody key={group.root.id} className="block sm:table-row-group">
                    <tr className="block border-t border-border bg-surface-tint first:border-t-0 sm:table-row sm:first:border-t"><th scope="rowgroup" colSpan={4} className="block px-3 py-3 text-start font-extrabold text-text sm:table-cell">{name(group.root)}</th></tr>
                    {group.rows.map((row) => (
                      <tr key={row.id} className="grid grid-cols-2 gap-x-3 gap-y-2 border-t border-border px-3 py-3 sm:table-row sm:p-0">
                        <th scope="row" className={`col-span-2 text-start text-text sm:table-cell sm:py-3 sm:pe-3 ${row.depth === 3 ? "ps-4 font-normal sm:ps-11" : "font-bold sm:ps-7"}`}>{name(row)}</th>
                        <td className="tabular-nums text-text-muted sm:table-cell sm:px-3 sm:py-3"><span className="block text-2xs sm:hidden">{t("vendorCommission.categoryRate")}</span>{percent(row.category_rate)}</td>
                        <td className="col-span-2 sm:table-cell sm:px-3 sm:py-3"><span className="mb-1 block text-2xs text-text-muted sm:hidden">{t("vendorCommission.storeRate")}</span><div className="flex items-center gap-2"><input type="number" min="0" max="100" step="0.01" inputMode="decimal" dir="ltr" aria-label={t("vendorCommission.rateFor", { name: name(row) })} aria-describedby={hintId} disabled={disabled}
                          value={edits[row.id] ?? String(row.override ?? "")} onChange={(e) => setEdits((current) => ({ ...current, [row.id]: e.target.value }))}
                          placeholder={t("vendorCommission.optional")} className="w-28 rounded-md border border-border bg-surface px-2 py-2 text-sm text-text placeholder:text-text-muted focus-visible:outline-2 focus-visible:outline-action" />
                          <Button type="button" size="sm" variant="outline" loading={busy && saving === row.id} disabled={disabled} onClick={() => save("row", row.id)}>{t("ve.save")}</Button>
                        </div></td>
                        <td className="row-start-2 col-start-2 font-extrabold tabular-nums text-text sm:table-cell sm:px-3 sm:py-3"><span className="block text-2xs font-normal text-text-muted sm:hidden">{t("vendorCommission.effectiveRate")}</span><span data-rate>{percent(row.effective)}</span></td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            </div>
            <div className="flex justify-end border-t border-border pt-4">
              <Button type="submit" loading={busy && saving === "bulk"} disabled={disabled || Object.keys(edits).length === 0}>{t("vendorCommission.saveAll")}</Button>
            </div>
          </form>
        )}
      </>
  );
  if (bare) return <div className="flex min-w-0 flex-col gap-5">{body}</div>;
  return (
    <Card className="min-w-0 max-w-full">
      <CardHeader title={t("vendorCommission.title")} />
      <CardBody className="flex min-w-0 flex-col gap-5">{body}</CardBody>
    </Card>
  );
}
