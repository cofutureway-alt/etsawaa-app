import { useEffect, useState, type ReactNode } from "react";
import { useFetcher } from "react-router";
import { useTranslation } from "react-i18next";
import { Badge, Button } from "~/components/ui";
import { FileIcon, ShieldIcon } from "~/components/ui/icons";
import { ID_SIDES } from "~/features/vendor/id-sides";
import { REGISTRATION_STEPS, addGraceDays, dateInputValue, storeDate, type StoreLang } from "~/features/admin/vendor-stores";
import type { StoreActionResult } from "~/features/admin/vendor-stores.server";
import { GraceMeter, ReminderButtons, ResultMessage, storeCard, storeInput, storeLink } from "./StoreReviewUI";

export interface StoreDocument {
  id: string; type: string; status: string; path: string; mime: string; position: number;
  created_at: string; review_note: string | null;
}

export interface RegistrationField {
  label: string;
  value?: ReactNode;
  complete?: boolean;
}

export function RegistrationPanel({ fields, step, lastSaved, submitted, lang, reminderId }: {
  fields: RegistrationField[][]; step: number; lastSaved: string; submitted: boolean; lang: StoreLang; reminderId?: string;
}) {
  const { t } = useTranslation();
  const all = fields.flat();
  const filled = all.filter((field) => field.complete ?? Boolean(field.value)).length;
  return <section id="registration" className={`${storeCard} grid scroll-mt-24 gap-3`}>
    <h2 className="flex items-center gap-2 text-lg font-extrabold"><FileIcon className="text-action" />{t("stores.registration")}</h2>
    <div className="flex flex-wrap justify-between gap-1 text-sm">
      <strong>{submitted ? t("stores.submitted") : t("stores.draftNote", { step: t(`vendorOnboarding.steps.${REGISTRATION_STEPS[step - 1]}`), current: step })}</strong>
      <span className="text-text-muted">{t("stores.autosave")} · {storeDate(lastSaved, lang, true)}</span>
    </div>
    <progress aria-label={t("stores.registrationSteps")}
      className="h-2 w-full appearance-none overflow-hidden rounded-full bg-surface-tint [&::-moz-progress-bar]:bg-action [&::-webkit-progress-bar]:bg-surface-tint [&::-webkit-progress-value]:bg-action"
      max={all.length} value={filled} />
    <div className="grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(175px,1fr))]">
      {fields.map((group, index) => {
        const key = REGISTRATION_STEPS[index];
        const current = !submitted && step === index + 1;
        const reached = submitted || step > index + 1;
        return <section key={key} className={`min-w-0 rounded-xl border p-3 ${current ? "border-warning bg-warning-soft/40" : reached ? "border-success/25 bg-success-soft/25" : "border-border bg-surface-alt"}`}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
            <h3 className="text-sm font-extrabold">{index + 1}. {t(`vendorOnboarding.steps.${key}`)}</h3>
            {current || !reached || key === "documents" && !group.some((field) => field.complete ?? Boolean(field.value)) ? <span className="text-xs font-bold text-text-muted">
              {t(current ? "stores.stopped" : !reached ? "stores.notReached" : "stores.skipped")}
            </span> : null}
          </div>
          <dl className="divide-y divide-border">
            {group.map((field) => {
              const complete = field.complete ?? Boolean(field.value);
              return <div key={field.label} className="grid gap-1 py-1.5 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="font-bold">{field.label}</dt>
                  <dd className={`shrink-0 text-xs font-bold ${complete ? "text-success-strong" : "text-danger"}`}>{t(complete ? "stores.complete" : "stores.missing")}</dd>
                </div>
                {field.value ? <dd className="min-w-0 break-words text-xs text-text-muted">{field.value}</dd> : null}
              </div>;
            })}
          </dl>
        </section>;
      })}
    </div>
    {reminderId ? <div className="rounded-xl border border-border bg-surface-alt p-3">
      <ReminderButtons vendorIds={[reminderId]} title={t("stores.remindCompletion")} />
    </div> : null}
  </section>;
}

function documentUrl(doc: StoreDocument) {
  return `/api/document?path=${encodeURIComponent(doc.path)}&redirect=1`;
}

function DocumentCard({ doc, label, lang, image }: { doc?: StoreDocument; label: string; lang: StoreLang; image?: boolean }) {
  const { t } = useTranslation();
  const url = doc ? documentUrl(doc) : null;
  return <div className="min-w-0 overflow-hidden rounded-xl border border-border">
    {image && doc && url ? <a href={url} target="_blank" rel="noreferrer" className="block bg-surface-alt" aria-label={`${t("stores.viewDocument")} · ${label}`}>
      {doc.mime.startsWith("image/") ? <img src={url} alt={label} loading="lazy" className="aspect-[1.6] w-full object-contain" />
        : <span className="grid aspect-[1.6] place-items-center text-action"><FileIcon className="size-6" /></span>}
    </a> : null}
    <div className="flex min-w-0 flex-wrap items-start justify-between gap-2 p-3">
      <div className="min-w-0">
        <h3 className="text-sm font-extrabold">{label}</h3>
        {doc ? <p className="text-xs text-text-muted">{t("stores.lastUpload", { date: storeDate(doc.created_at, lang, true) })}</p> : null}
      </div>
      {doc ? <Badge tone={doc.status === "verified" ? "success" : doc.status === "rejected" ? "danger" : "warning"}>
        {t(`vendorOnboarding.docs.status.${doc.status}`)}
      </Badge> : <span className="text-xs font-bold text-text-muted">{t("stores.noUpload")}</span>}
      {doc?.review_note ? <p className="w-full break-words text-xs text-text-muted"><bdi>{doc.review_note}</bdi></p> : null}
      {!image && url ? <a href={url} target="_blank" rel="noreferrer" className={storeLink}>{t("stores.viewDocument")}</a> : null}
    </div>
  </div>;
}

export function NationalIdPanel({ docs, lang, waiting, legacy, canReview, reason, owner }: {
  docs: Array<StoreDocument | undefined>; lang: StoreLang; waiting: boolean; legacy: boolean; canReview: boolean; reason: string | null;
  owner: string | null;
}) {
  const { t } = useTranslation();
  const fetcher = useFetcher<StoreActionResult>();
  const [decision, setDecision] = useState<"return" | "decline" | null>(null);
  const [note, setNote] = useState("");
  const [approvalNote, setApprovalNote] = useState("");
  const busy = fetcher.state !== "idle";
  const hasId = docs.some(Boolean);
  const docIds = docs.flatMap((doc) => doc ? [doc.id] : []);
  const submit = (value: string) => {
    const form = new FormData();
    form.set("intent", "review");
    form.set("decision", value);
    form.set("reason", value === "approve" ? approvalNote : note);
    docIds.forEach((id) => form.append("docIds", id));
    fetcher.submit(form, { method: "post" });
  };
  return <section id="id-review" className={`${storeCard} grid scroll-mt-24 gap-3 ${waiting ? "border-2 border-warning" : ""}`}>
    <h2 className="flex items-center gap-2 text-lg font-extrabold"><FileIcon className="text-action" />{t("stores.idPanel")}</h2>
    {legacy ? <p className="rounded-lg bg-warning-soft p-3 text-sm font-bold text-warning-strong">{t("stores.legacy")}</p> : null}
    {owner ? <p className="text-sm text-text-muted">{t("vd.ownerName")} · <strong className="text-text">{owner}</strong></p> : null}
    <div className="grid gap-2 min-[420px]:grid-cols-2">
      {ID_SIDES.map((side, index) => <DocumentCard key={side} doc={docs[index]} label={t(`vendorDocs.side.${side}`)} lang={lang} image />)}
    </div>
    {reason && !waiting ? <p className="rounded-lg bg-danger-soft p-3 text-sm text-danger">{reason}</p> : null}
    <ResultMessage result={busy ? undefined : fetcher.data} />
    {waiting && canReview ? <>
      {!hasId ? <p className="text-sm text-text-muted">{t("stores.idRequired")}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-10 bg-success-strong hover:bg-success-strong" disabled={!hasId || busy} onClick={() => submit("approve")}>{t("stores.idApprove")}</Button>
        <Button className="min-h-10" variant="outline" disabled={busy} aria-pressed={decision === "return"}
          onClick={() => { setNote(""); setDecision("return"); }}>{t("stores.idReturn")}</Button>
        <Button className="min-h-10" variant="outline" disabled={busy} aria-pressed={decision === "decline"}
          onClick={() => { setNote(""); setDecision("decline"); }}>{t("stores.idDecline")}</Button>
      </div>
      {hasId && !decision ? <details>
        <summary className="w-fit cursor-pointer text-sm font-bold text-text-muted">{t("stores.optionalNote")}</summary>
        <textarea aria-label={t("stores.optionalNote")} rows={2} maxLength={2000} value={approvalNote}
          onChange={(event) => setApprovalNote(event.target.value)} className={`mt-2 ${storeInput}`} />
      </details> : null}
      {decision ? <form onSubmit={(event) => { event.preventDefault(); submit(decision); }} className="grid gap-2 rounded-xl border border-warning bg-warning-soft/30 p-3">
        <div className="flex flex-wrap gap-2">
          {["reasonBlurry", "reasonName", "reasonExpired", "reasonIncomplete"].map((key) =>
            <button type="button" key={key} onClick={() => setNote(t(`stores.${key}`))} className={storeLink}>{t(`stores.${key}`)}</button>)}
        </div>
        <label className="grid gap-1 text-sm font-bold">{t("stores.reasonPrompt")}
          <textarea required rows={3} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} className={storeInput} />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={!note.trim()} loading={busy}>{t(decision === "return" ? "stores.idReturn" : "stores.idDecline")}</Button>
          <Button variant="ghost" onClick={() => setDecision(null)}>{t("common.cancel")}</Button>
        </div>
      </form> : null}
    </> : null}
  </section>;
}

function BusinessDocument({ docs, type, lang, canVerify }: { docs: StoreDocument[]; type: string; lang: StoreLang; canVerify: boolean }) {
  const { t } = useTranslation();
  const fetcher = useFetcher<StoreActionResult>();
  const [reject, setReject] = useState<string | null>(null);
  const busy = fetcher.state !== "idle";
  useEffect(() => {
    if (!busy && fetcher.data?.ok) setReject(null);
  }, [busy, fetcher.data]);
  const title = t(`verify.doc.${type}`);
  if (!docs.length) return <DocumentCard label={title} lang={lang} />;
  return <div className="grid min-w-0 content-start gap-2">
    {docs.map((doc, index) => <div key={doc.id} className="grid gap-2">
      <DocumentCard label={index === 0 ? title : `${title} · ${t("verify.imageN", { n: index + 1 })}`} lang={lang} doc={doc} />
      {canVerify ? <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={busy || doc.status === "verified"} onClick={() => fetcher.submit({
          intent: "document", docId: doc.id, decision: "verified",
        }, { method: "post" })}>{t("adminVerify.approve")}</Button>
        <Button size="sm" variant="ghost" disabled={busy || doc.status === "rejected"} onClick={() => setReject(doc.id)}>{t("adminVerify.reject")}</Button>
      </div> : null}
      {reject === doc.id ? <fetcher.Form method="post" className="grid gap-2 rounded-lg border border-border p-2">
        <input type="hidden" name="intent" value="document" />
        <input type="hidden" name="docId" value={doc.id} />
        <input type="hidden" name="decision" value="rejected" />
        <label className="grid gap-1 text-sm">{t("stores.reasonPrompt")}<textarea className={storeInput} name="reason" rows={2} required maxLength={2000} /></label>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" loading={busy}>{t("adminVerify.reject")}</Button>
          <Button variant="ghost" size="sm" onClick={() => setReject(null)}>{t("common.cancel")}</Button>
        </div>
      </fetcher.Form> : null}
    </div>)}
    <ResultMessage result={busy ? undefined : fetcher.data} />
  </div>;
}

export function VerificationPanel({ id, documents, start, end, verification, note, lang, now, canVerify, canSetGrace, canRemind }: {
  id: string; documents: StoreDocument[]; start: string | null; end: string | null; verification: string; note: string | null;
  lang: StoreLang; now: number; canVerify: boolean; canSetGrace: boolean; canRemind: boolean;
}) {
  const { t } = useTranslation();
  const fetcher = useFetcher<StoreActionResult>();
  const verificationFetcher = useFetcher<StoreActionResult>();
  const [until, setUntil] = useState(end ? dateInputValue(end) : "");
  const [reject, setReject] = useState(false);
  useEffect(() => setUntil(end ? dateInputValue(end) : ""), [end]);
  useEffect(() => {
    if (verificationFetcher.state === "idle" && verificationFetcher.data?.ok) setReject(false);
  }, [verificationFetcher.state, verificationFetcher.data]);
  const types = ["commercial_register", "tax_card"];
  const approved = types.every((type) => documents.find((doc) => doc.type === type)?.status === "verified");
  const verified = verification === "verified";
  return <section id="verification" className={`${storeCard} grid scroll-mt-24 gap-3`}>
    <h2 className="flex flex-wrap items-center gap-2 text-lg font-extrabold"><ShieldIcon className="text-action" />{t("stores.phaseTwo")}
      <Badge tone={verified ? "success" : verification === "grace_expired" ? "danger" : "neutral"}>{t(`stores.verification.${verification}`)}</Badge>
    </h2>
    <div className="grid items-start gap-3 sm:grid-cols-2">
      {types.map((type) => <BusinessDocument key={type} type={type} docs={documents.filter((doc) => doc.type === type)}
        lang={lang} canVerify={canVerify} />)}
    </div>
    {note ? <p className="break-words text-sm text-text-muted"><bdi>{note}</bdi></p> : null}
    {canVerify ? <div className="flex flex-wrap gap-2">
      <Button size="sm" disabled={!approved || verified || verificationFetcher.state !== "idle"}
        onClick={() => verificationFetcher.submit({ intent: "verify", decision: "approve" }, { method: "post" })}>{t("adminVerify.markVerified")}</Button>
      <Button size="sm" variant="outline" disabled={verificationFetcher.state !== "idle"}
        onClick={() => setReject(!reject)}>{t("adminVerify.reject")}</Button>
    </div> : null}
    {reject ? <verificationFetcher.Form method="post" className="grid gap-2 rounded-xl border border-border p-3">
      <input type="hidden" name="intent" value="verify" />
      <input type="hidden" name="decision" value="reject" />
      <label className="grid gap-1 text-sm">{t("stores.reasonPrompt")}<textarea name="reason" className={storeInput} required maxLength={2000} /></label>
      <Button type="submit" className="w-fit" loading={verificationFetcher.state !== "idle"}>{t("adminVerify.reject")}</Button>
    </verificationFetcher.Form> : null}
    <ResultMessage result={verificationFetcher.state === "idle" ? verificationFetcher.data : undefined} />
    <div className={`grid gap-3 rounded-xl border p-3 ${verified ? "border-border bg-surface-alt" : "border-warning/50 bg-warning-soft/40"}`}>
      {start ? <p className="text-xs font-bold text-text-muted">{t("stores.graceStart")} · {storeDate(start, lang)}</p> : null}
      {end && !verified ? <GraceMeter start={start} end={end} now={now} lang={lang} /> : null}
      {!end && !verified ? <p className="text-sm text-text-muted">{t(canSetGrace ? "stores.graceUnavailable" : "stores.graceWaiting")}</p> : null}
      {end && verified ? <p className="text-xs text-text-muted">{t("stores.deadline", { date: storeDate(end, lang) })}</p> : null}
      {canSetGrace ? <fetcher.Form method="post" className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="intent" value="grace" />
        <label className="grid gap-1 text-xs font-bold">{t("stores.graceEnd")}
          <input name="until" type="date" value={until} onChange={(event) => setUntil(event.target.value)} className={storeInput} required />
        </label>
        {[30, 90].map((days) => <Button key={days} variant="outline" size="sm" className="min-h-10"
          onClick={() => setUntil(addGraceDays(until && until > dateInputValue(new Date(now).toISOString()) ? until : dateInputValue(new Date(now).toISOString()), days))}>{t(`stores.extend${days}`)}</Button>)}
        <Button type="submit" size="sm" className="min-h-10" loading={fetcher.state !== "idle"}>{t("stores.saveDate")}</Button>
      </fetcher.Form> : null}
      <ResultMessage result={fetcher.state === "idle" ? fetcher.data : undefined} />
      {end && !verified ? <p className="text-xs text-warning-strong">{t("stores.graceEffect")}</p> : null}
    </div>
    {canRemind ? <ReminderButtons vendorIds={[id]} title={t("stores.remindVerification")} /> : null}
  </section>;
}
