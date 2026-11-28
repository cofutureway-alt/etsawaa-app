import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { useTranslation } from "react-i18next";
import { Button, Card, CardBody, CardHeader, EmptyState, Input, useToast } from "~/components/ui";
import { commissionErrorKey, parseCommissionPercent, type CommissionData, type CommissionMode } from "~/features/admin/commission.shared";

export function VendorCommissionEditor({ data, canEdit }: { data: CommissionData; canEdit: boolean }) {
  const { t, i18n } = useTranslation();
  const en = i18n.language.startsWith("en");
  const toast = useToast();
  const fetcher = useFetcher<{ ok: boolean; reason?: string }>();
  const shown = useRef<unknown>(null);
  const [mode, setMode] = useState<CommissionMode>(data.mode);
  const [fixed, setFixed] = useState(String(data.fixed ?? ""));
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

  function save(scope: "mode" | "row" | "bulk", id?: string) {
    if (disabled) return;
    const values = scope === "row" && id ? { [id]: edits[id] ?? String(data.groups.flatMap((g) => g.rows).find((r) => r.id === id)?.override ?? "") } : edits;
    if ((scope === "mode" && mode === "fixed" && (parseCommissionPercent(fixed) === undefined || parseCommissionPercent(fixed) === null)) ||
      (scope !== "mode" && Object.values(values).some((v) => parseCommissionPercent(v) === undefined))) {
      toast.showToast("error", t("vendorCommission.badPercent")); return;
    }
    submitted.current = scope === "mode" ? {} : values;
    setSaving(scope === "row" ? id! : scope);
    fetcher.submit({ intent: "commission", scope, vendor_id: data.vendorId, mode, fixed_percent: fixed,
      overrides: JSON.stringify(Object.entries(values).map(([category_id, value]) => ({ category_id, percent: value }))) }, { method: "post" });
  }

  return (
    <Card className="min-w-0 max-w-full">
      <CardHeader title={t("vendorCommission.title")} />
      <CardBody className="flex min-w-0 flex-col gap-5">
        <p className="max-w-prose text-sm leading-relaxed text-text-muted">{t("vendorCommission.explanation", { reduction: data.reduction })}</p>
        {!data.available ? <p role="alert" className="text-sm font-bold text-danger">{t("vendorCommission.loadFailed")}</p> : null}
        {!canEdit ? <p className="text-sm text-text-muted">{t("vendorCommission.readOnly")}</p> : null}
        <form onSubmit={(e) => { e.preventDefault(); save("mode"); }} className="flex flex-col gap-4 border-b border-border pb-5">
          <fieldset disabled={disabled} className="min-w-0">
            <legend className="mb-2 text-sm font-extrabold text-text">{t("vendorCommission.mode")}</legend>
            <div className="grid gap-2 lg:grid-cols-3">
              {(["inherit", "fixed", "category"] as const).map((choice) => (
                <label key={choice} className={`flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm font-bold ${mode === choice ? "border-action bg-surface-tint text-text" : "border-border text-text-muted"}`}>
                  <input type="radio" name="commission-mode" value={choice} checked={mode === choice} onChange={() => setMode(choice)} className="mt-0.5 accent-action" />
                  {t(`vendorCommission.mode.${choice}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap items-end gap-3">
            {mode === "fixed" ? <div className="w-48 max-w-full"><Input label={t("vendorCommission.fixed")} type="number" min="0" max="100" step="0.01" inputMode="decimal" dir="ltr" required value={fixed} onChange={(e) => setFixed(e.target.value)} disabled={disabled} /></div> : null}
            <Button type="submit" variant="outline" loading={busy && saving === "mode"} disabled={disabled}>{t("vendorCommission.saveMode")}</Button>
          </div>
          <p className="text-xs text-text-muted">{t("vendorCommission.savedRates")}</p>
        </form>
        {data.groups.length === 0 ? <EmptyState title={t("vendorCommission.empty")} body={t("vendorCommission.emptyBody")} /> : (
          <form onSubmit={(e) => { e.preventDefault(); save("bulk"); }} className="flex min-w-0 flex-col gap-5">
            {data.groups.map((group) => (
              <section key={group.root.id} className="min-w-0" aria-label={name(group.root)}>
                <h3 className="mb-2 text-base font-extrabold text-text">{name(group.root)}</h3>
                <div className="max-w-full overflow-x-auto rounded-md border border-border" role="region" aria-label={name(group.root)} tabIndex={0}>
                  <table className="w-full min-w-[640px] text-start text-sm">
                    <thead className="bg-surface-tint text-xs text-text-muted"><tr>
                      <th className="px-3 py-3 text-start">{t("users.category")}</th>
                      <th className="px-3 py-3 text-start">{t("users.categoryRate")}</th>
                      <th className="px-3 py-3 text-start">{t("users.storeRate")}</th>
                      <th className="px-3 py-3 text-start">{t("users.effectiveRate")}</th>
                      <th className="px-3 py-3 text-start">{t("vendorCommission.actions")}</th>
                    </tr></thead>
                    <tbody>{group.rows.map((row) => (
                      <tr key={row.id} className="border-t border-border">
                        <th scope="row" className={`py-3 pe-3 text-start text-text ${row.depth === 3 ? "ps-7 font-normal" : "ps-3 font-bold"}`}>{name(row)}</th>
                        <td className="px-3 py-3 tabular-nums text-text-muted">{percent(row.category_rate)}</td>
                        <td className="px-3 py-3"><input type="number" min="0" max="100" step="0.01" inputMode="decimal" dir="ltr" aria-label={t("vendorCommission.rateFor", { name: name(row) })} disabled={disabled}
                          value={edits[row.id] ?? String(row.override ?? "")} onChange={(e) => setEdits((current) => ({ ...current, [row.id]: e.target.value }))}
                          placeholder={t("users.inherit")} className="w-28 rounded-md border border-border bg-surface px-2 py-2 text-sm text-text focus-visible:outline-2 focus-visible:outline-action" /></td>
                        <td className="px-3 py-3 font-extrabold tabular-nums text-text">{percent(row.effective)}</td>
                        <td className="px-3 py-3"><Button type="button" size="sm" variant="outline" loading={busy && saving === row.id} disabled={disabled} onClick={() => save("row", row.id)}>{t("ve.save")}</Button></td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </section>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <p className="text-xs text-text-muted">{t("vendorCommission.inheritHint")}</p>
              <Button type="submit" loading={busy && saving === "bulk"} disabled={disabled || Object.keys(edits).length === 0}>{t("vendorCommission.saveAll")}</Button>
            </div>
          </form>
        )}
      </CardBody>
    </Card>
  );
}
