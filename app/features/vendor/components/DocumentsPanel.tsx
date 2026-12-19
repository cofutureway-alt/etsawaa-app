import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Button, useToast } from "~/components/ui";
import { FileIcon, PlusIcon, TrashIcon } from "~/components/ui/icons";
import { deleteVendorDocument, uploadVendorDocument } from "~/features/account/client";
import { DOCUMENT_TYPES, type DocumentType, type VendorConfig } from "~/features/vendor/config";
import type { VendorDocumentRow } from "~/features/vendor/api";
import { DOCUMENTS_BUCKET_MAX_MB } from "~/lib/media.shared";
import { DOCUMENT_ACCEPT, documentErrorKey } from "~/features/vendor/documents";
import { prepareVendorDocument, DocumentPreparationError } from "~/features/vendor/document-upload.client";
import { ID_SIDES, idSideOf, idSides, type IdSide } from "~/features/vendor/id-sides";

/**
 * Seller verification documents. The national ID is two fields, the front
 * and the back of the card (one image each, a new upload replaces the old
 * one). The commercial register and tax card are one section each holding
 * several images. Every image shows its review state; a rejected one shows
 * the reason and the admin's note and can be replaced on its own. Verified
 * images stay on file and can't be removed.
 */

export function DocumentsPanel({ config, documents, onChanged, readOnly = false, deadline, types = DOCUMENT_TYPES }: {
  config: VendorConfig;
  documents: VendorDocumentRow[];
  onChanged: () => void;
  readOnly?: boolean;
  deadline?: string;
  /** which document types to show (default: all) */
  types?: readonly DocumentType[];
}) {
  const maxMb = Math.min(config.max_document_mb, DOCUMENTS_BUCKET_MAX_MB);
  return (
    <div className="flex flex-col gap-4">
      {types.map((type) =>
        type === "national_id" ? (
          <IdCardSection key={type} docs={documents.filter((d) => d.type === type)}
            maxMb={maxMb} onChanged={onChanged} readOnly={readOnly} deadline={deadline} />
        ) : (
          <DocTypeSection key={type} type={type} docs={documents.filter((d) => d.type === type)}
            maxMb={maxMb} onChanged={onChanged} readOnly={readOnly} deadline={deadline} />
        ),
      )}
    </div>
  );
}

/** Upload one or more files of a type; returns whether at least one landed. */
function useDocumentUpload(maxMb: number) {
  const { t } = useTranslation();
  const toast = useToast();
  const [pct, setPct] = useState<number | null>(null);

  async function upload(files: File[], type: string, opts: { replaceId?: string; side?: IdSide } = {}): Promise<boolean> {
    let uploaded = false;
    let failed = false;
    setPct(0);
    try {
      for (const file of files) {
        try {
          const prepared = await prepareVendorDocument(file, maxMb);
          const res = await uploadVendorDocument(prepared, type, setPct, opts.replaceId, opts.side);
          if (!res.ok) { failed = true; toast.showToast("error", t(documentErrorKey(res.reason))); break; }
          uploaded = true;
        } catch (error) {
          failed = true;
          toast.showToast("error", t(documentErrorKey(error instanceof DocumentPreparationError ? error.message : "network")));
          break;
        }
      }
    } finally {
      setPct(null);
    }
    if (uploaded && !failed) toast.showToast("success", t("vendorOnboarding.docs.uploaded"));
    return uploaded;
  }

  async function remove(id: string): Promise<void> {
    const res = await deleteVendorDocument(id);
    if (!res.ok) toast.showToast("error", t(documentErrorKey(res.reason)));
  }

  return { pct, upload, remove };
}

function stateTone(state: "missing" | "rejected" | "verified" | "pending") {
  return ({ missing: "neutral", rejected: "danger", verified: "success", pending: "warning" } as const)[state];
}

function docUrl(d: VendorDocumentRow) {
  return `/api/document?path=${encodeURIComponent(d.path)}&redirect=1`;
}

function isImageDoc(d: VendorDocumentRow) {
  return d.mime.startsWith("image/");
}

function RejectNote({ doc }: { doc: VendorDocumentRow }) {
  const { t } = useTranslation();
  if (doc.status !== "rejected") return null;
  const reason = ["blurry", "unreadable", "expired", "mismatch", "incomplete", "wrong_document"].includes(doc.reject_reason ?? "")
    ? doc.reject_reason : "other";
  return (
    <div className="text-xs">
      <p className="font-extrabold text-danger">{t(`verify.reason.${reason}`)}</p>
      {doc.review_note ? <p className="mt-0.5 text-text"><bdi>{doc.review_note}</bdi></p> : null}
    </div>
  );
}

function Progress({ pct }: { pct: number | null }) {
  if (pct === null) return null;
  return (
    <div className="mt-2 flex items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-border"><div className="h-full bg-action" style={{ width: `${pct}%` }} /></div>
      <span className="num text-xs font-bold text-text-muted">{pct}%</span>
    </div>
  );
}

/* ------------------------------------------------------------ national ID */

function IdCardSection({ docs, maxMb, onChanged, readOnly, deadline }: {
  docs: VendorDocumentRow[]; maxMb: number; onChanged: () => void; readOnly: boolean; deadline?: string;
}) {
  const { t } = useTranslation();
  const sides = idSides(docs);
  const older = docs.filter((d) => idSideOf(d) === null);
  const done = sides.front && sides.back;
  return (
    <section className={`rounded-xl border bg-surface p-3 sm:p-4 ${docs.some((d) => d.status === "rejected") ? "border-danger/50" : "border-border"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-text">
          {t("verify.doc.national_id")}<span className="text-danger">*</span>
          <Badge tone={done ? "success" : "neutral"}>{t(done ? "vendorDocs.idComplete" : "vendorDocs.idIncomplete")}</Badge>
        </h3>
      </div>
      <p className="mt-1 text-xs text-text-muted">{t("vendorDocs.idHint")}</p>
      {deadline ? <p className="mt-2 text-sm font-bold text-text">{t("vendorDocs.requiredNow")}</p> : null}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {ID_SIDES.map((side) => (
          <IdSideSlot key={side} side={side} doc={latestOfSide(docs, side)} maxMb={maxMb}
            onChanged={onChanged} readOnly={readOnly} />
        ))}
      </div>

      {older.length ? (
        <div className="mt-3">
          <p className="text-xs font-bold text-text-muted">{t("vendorDocs.olderImages")}</p>
          <ul className="mt-1.5 grid gap-2 sm:grid-cols-2">
            {older.map((d, i) => (
              <OlderImage key={d.id} doc={d} n={i + 1} maxMb={maxMb} onChanged={onChanged} readOnly={readOnly} />
            ))}
          </ul>
        </div>
      ) : null}
      <p className="mt-2 text-2xs text-text-faint">{t("vendorOnboarding.docs.limits", { max: maxMb })}</p>
    </section>
  );
}

function latestOfSide(docs: VendorDocumentRow[], side: IdSide): VendorDocumentRow | undefined {
  const ofSide = docs.filter((d) => idSideOf(d) === side);
  return ofSide[ofSide.length - 1];
}

function IdSideSlot({ side, doc, maxMb, onChanged, readOnly }: {
  side: IdSide; doc?: VendorDocumentRow; maxMb: number; onChanged: () => void; readOnly: boolean;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const { pct, upload, remove } = useDocumentUpload(maxMb);
  const state = !doc ? "missing" : doc.status;
  const canChange = !readOnly && doc?.status !== "verified";
  const label = t(`vendorDocs.side.${side}`);

  return (
    <div className={`flex flex-col gap-2 rounded-lg border p-2.5 sm:p-3 ${doc?.status === "rejected" ? "border-danger/50 bg-danger-soft/40" : "border-border"}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-extrabold text-text">{label}<span className="text-danger"> *</span></p>
        <Badge tone={stateTone(state === "missing" ? "missing" : state)}>
          {t(state === "missing" ? "verify.docState.missing" : `vendorOnboarding.docs.status.${state}`)}
        </Badge>
      </div>

      {doc ? (
        <a href={docUrl(doc)} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-md border border-border bg-surface-tint">
          {isImageDoc(doc) ? (
            <img src={docUrl(doc)} alt={label} loading="lazy" className="aspect-[16/10] w-full object-contain" />
          ) : (
            <span className="flex aspect-[16/10] items-center justify-center gap-2 text-sm font-bold text-action"><FileIcon className="size-6" />PDF</span>
          )}
        </a>
      ) : (
        <button type="button" disabled={readOnly || pct !== null} onClick={() => input.current?.click()}
          className="flex aspect-[16/10] w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-border-strong bg-surface-alt text-sm font-bold text-text-muted transition-colors duration-150 hover:border-action hover:text-action disabled:cursor-not-allowed disabled:opacity-60">
          <PlusIcon className="size-6" />
          {t("vendorDocs.addSide", { side: label })}
        </button>
      )}

      {doc ? <RejectNote doc={doc} /> : null}

      {doc && canChange ? (
        <div className="flex gap-3">
          <button type="button" disabled={pct !== null} onClick={() => input.current?.click()}
            className="cursor-pointer text-xs font-bold text-action hover:underline disabled:opacity-60">{t("verify.replace")}</button>
          <button type="button" disabled={pct !== null}
            onClick={() => void remove(doc.id).then(onChanged)}
            className="inline-flex cursor-pointer items-center gap-1 text-xs font-bold text-text-muted hover:text-danger disabled:opacity-60">
            <TrashIcon className="size-3.5" />{t("common.remove")}
          </button>
        </div>
      ) : null}

      <Progress pct={pct} />
      <input ref={input} type="file" accept={DOCUMENT_ACCEPT} disabled={pct !== null} className="hidden"
        aria-label={label}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void upload([file], "national_id", { side }).then((ok) => { if (ok) onChanged(); });
        }} />
    </div>
  );
}

/** An ID image uploaded before the front/back fields existed. */
function OlderImage({ doc, n, maxMb, onChanged, readOnly }: {
  doc: VendorDocumentRow; n: number; maxMb: number; onChanged: () => void; readOnly: boolean;
}) {
  const { t } = useTranslation();
  const { remove } = useDocumentUpload(maxMb);
  return (
    <li className={`flex flex-col gap-1.5 rounded-lg border p-2.5 ${doc.status === "rejected" ? "border-danger/50 bg-danger-soft/40" : "border-border"}`}>
      <div className="flex items-center gap-2">
        <FileIcon className="size-5 shrink-0 text-text-muted" />
        <a href={docUrl(doc)} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-sm font-bold text-action hover:underline">
          {t("verify.imageN", { n })} · {doc.original_name || doc.mime}
        </a>
        <Badge tone={doc.status === "verified" ? "success" : doc.status === "rejected" ? "danger" : "warning"}>{t(`vendorOnboarding.docs.status.${doc.status}`)}</Badge>
      </div>
      <RejectNote doc={doc} />
      {!readOnly && doc.status !== "verified" ? (
        <button type="button" onClick={() => void remove(doc.id).then(onChanged)}
          className="inline-flex w-fit cursor-pointer items-center gap-1 text-xs font-bold text-text-muted hover:text-danger">
          <TrashIcon className="size-3.5" />{t("common.remove")}
        </button>
      ) : null}
    </li>
  );
}

/* -------------------------------------------- register, tax card (several) */

function DocTypeSection({ type, docs, maxMb, onChanged, readOnly, deadline }: {
  type: string; docs: VendorDocumentRow[]; maxMb: number; onChanged: () => void; readOnly: boolean;
  deadline?: string;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [replacing, setReplacing] = useState<string | null>(null);
  const { pct, upload, remove } = useDocumentUpload(maxMb);
  const rejected = docs.filter((d) => d.status === "rejected");
  const state = docs.length === 0 ? "missing" : rejected.length ? "rejected" : docs.every((d) => d.status === "verified") ? "verified" : "pending";

  return (
    <section className={`rounded-xl border bg-surface p-3 sm:p-4 ${state === "rejected" ? "border-danger/50" : "border-border"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-text">
          {t(`verify.doc.${type}`)}
          <Badge tone={stateTone(state)}>{t(`verify.docState.${state}`)}</Badge>
        </h3>
        {!readOnly ? (
          <Button type="button" size="sm" variant="outline" disabled={pct !== null} onClick={() => { setReplacing(null); input.current?.click(); }}>
            <PlusIcon className="size-4" />{t("verify.addImages")}
          </Button>
        ) : null}
      </div>
      <p className="mt-1 text-xs text-text-muted">{t(`verify.docHint.${type}`)}</p>
      {deadline ? <p className="mt-2 text-sm font-bold text-text">{t("vendorDocs.optionalUntil", { date: deadline })}</p> : null}

      {docs.length ? (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {docs.map((d, i) => (
            <li key={d.id} className={`flex flex-col gap-1.5 rounded-lg border p-2.5 ${d.status === "rejected" ? "border-danger/50 bg-danger-soft/40" : "border-border"}`}>
              <div className="flex items-center gap-2">
                <FileIcon className="size-5 shrink-0 text-text-muted" />
                <a href={docUrl(d)} target="_blank" rel="noreferrer"
                  className="min-w-0 flex-1 truncate text-sm font-bold text-action hover:underline">
                  {t("verify.imageN", { n: i + 1 })} · {d.original_name || d.mime}
                </a>
                <Badge tone={d.status === "verified" ? "success" : d.status === "rejected" ? "danger" : "warning"}>{t(`vendorOnboarding.docs.status.${d.status}`)}</Badge>
              </div>
              <RejectNote doc={d} />
              {!readOnly && d.status !== "verified" ? (
                <div className="flex gap-2">
                  {d.status === "rejected" ? (
                    <button type="button" onClick={() => { setReplacing(d.id); input.current?.click(); }}
                      className="cursor-pointer text-xs font-bold text-action hover:underline">{t("verify.replace")}</button>
                  ) : null}
                  <button type="button" onClick={() => void remove(d.id).then(onChanged)}
                    className="inline-flex cursor-pointer items-center gap-1 text-xs font-bold text-text-muted hover:text-danger">
                    <TrashIcon className="size-3.5" />{t("common.remove")}
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 rounded-md border border-dashed border-border px-3 py-3 text-xs text-text-muted">{t("verify.noImages")}</p>
      )}

      <Progress pct={pct} />
      <input ref={input} type="file" multiple={!replacing} accept={DOCUMENT_ACCEPT} disabled={pct !== null} className="hidden"
        onChange={(e) => {
          // copy first: clearing the input empties its live FileList
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (!files.length) return;
          const replaceId = replacing ?? undefined;
          setReplacing(null);
          void upload(files, type, { replaceId }).then((ok) => { if (ok) onChanged(); });
        }} />
      <p className="mt-2 text-2xs text-text-faint">{t("vendorOnboarding.docs.limits", { max: maxMb })}</p>
    </section>
  );
}

/* ------------------------------------------- verification page: one row each */

type RowState = "missing" | "pending" | "verified" | "rejected";

/** State of every required document row: ID front, ID back, register, tax card. */
export function documentRowStates(documents: VendorDocumentRow[]): RowState[] {
  const id = documents.filter((d) => d.type === "national_id");
  const ofType = (type: string) => documents.filter((d) => d.type === type);
  const many = (docs: VendorDocumentRow[]): RowState =>
    docs.length === 0 ? "missing" : docs.some((d) => d.status === "rejected") ? "rejected"
      : docs.every((d) => d.status === "verified") ? "verified" : "pending";
  return [
    ...ID_SIDES.map((side) => { const d = latestOfSide(id, side); return (d ? d.status : "missing") as RowState; }),
    many(ofType("commercial_register")), many(ofType("tax_card")),
  ];
}

const ROW_TONE: Record<RowState, string> = {
  missing: "bg-surface-alt text-text-muted",
  pending: "bg-warning-soft text-warning-strong",
  verified: "bg-success-soft text-success-strong",
  rejected: "bg-danger-soft text-danger",
};

/**
 * The verification page list: the ID front and the ID back are two separate
 * rows (each its own image, state and upload), then the commercial register
 * and the tax card. Every row shows its state and its own upload button.
 */
export function DocumentRows({ config, documents, onChanged, readOnly = false }: {
  config: VendorConfig; documents: VendorDocumentRow[]; onChanged: () => void; readOnly?: boolean;
}) {
  const { t } = useTranslation();
  const maxMb = Math.min(config.max_document_mb, DOCUMENTS_BUCKET_MAX_MB);
  const id = documents.filter((d) => d.type === "national_id");
  const older = id.filter((d) => idSideOf(d) === null);
  return (
    <div className="flex flex-col">
      {ID_SIDES.map((side) => (
        <IdSideRow key={side} side={side} doc={latestOfSide(id, side)} maxMb={maxMb} onChanged={onChanged} readOnly={readOnly} />
      ))}
      {older.length ? (
        <ul className="grid gap-2 border-t border-border px-4 py-3 sm:grid-cols-2">
          {older.map((d, i) => <OlderImage key={d.id} doc={d} n={i + 1} maxMb={maxMb} onChanged={onChanged} readOnly={readOnly} />)}
        </ul>
      ) : null}
      {(["commercial_register", "tax_card"] as const).map((type) => (
        <ManyImagesRow key={type} type={type} docs={documents.filter((d) => d.type === type)} maxMb={maxMb} onChanged={onChanged} readOnly={readOnly} />
      ))}
      <p className="border-t border-border px-4 py-2.5 text-2xs text-text-faint">{t("vendorOnboarding.docs.limits", { max: maxMb })}</p>
    </div>
  );
}

function RowShell({ state, title, sub, children, below }: {
  state: RowState; title: string; sub: ReactNode; children?: ReactNode; below?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className={`border-t border-border px-4 py-3.5 ${state === "rejected" ? "bg-danger-soft/30" : ""}`}>
      <div className="flex flex-wrap items-center gap-3">
        <span aria-hidden="true" className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${ROW_TONE[state]}`}>
          {state === "verified" ? <CheckGlyph /> : <UploadGlyph />}
        </span>
        <div className="flex min-w-48 flex-1 flex-col gap-0.5">
          <p className="text-sm font-extrabold text-text">{title}<span aria-hidden="true" className="ms-0.5 text-danger">*</span></p>
          <div className="text-xs text-text-muted">{sub}</div>
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${ROW_TONE[state]}`}>{t(`verify.docState.${state}`)}</span>
        {children}
      </div>
      {below}
    </div>
  );
}

function IdSideRow({ side, doc, maxMb, onChanged, readOnly }: {
  side: IdSide; doc?: VendorDocumentRow; maxMb: number; onChanged: () => void; readOnly: boolean;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const { pct, upload } = useDocumentUpload(maxMb);
  const state: RowState = doc ? (doc.status as RowState) : "missing";
  const label = t(`vendorDocs.side.${side}`);
  const canChange = !readOnly && state !== "verified" && state !== "pending";
  return (
    <RowShell state={state} title={label}
      sub={doc?.status === "rejected" ? <RejectNote doc={doc} /> : t("vendorDocs.idHint")}
      below={<Progress pct={pct} />}>
      {doc ? (
        <a href={docUrl(doc)} target="_blank" rel="noreferrer" className="block size-12 shrink-0 overflow-hidden rounded-lg border border-border bg-surface-tint" aria-label={label}>
          {isImageDoc(doc) ? <img src={docUrl(doc)} alt="" loading="lazy" className="size-full object-cover" /> : <FileIcon className="m-auto mt-3 size-5 text-action" />}
        </a>
      ) : null}
      {canChange ? (
        <Button type="button" size="sm" variant={state === "rejected" ? "primary" : "outline"} disabled={pct !== null} onClick={() => input.current?.click()}>
          {t(doc ? "verify.uploadNew" : "verify.uploadSide", { side: label })}
        </Button>
      ) : null}
      <input ref={input} type="file" accept={DOCUMENT_ACCEPT} disabled={pct !== null} className="hidden" aria-label={label}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void upload([file], "national_id", { side }).then((ok) => { if (ok) onChanged(); });
        }} />
    </RowShell>
  );
}

function ManyImagesRow({ type, docs, maxMb, onChanged, readOnly }: {
  type: "commercial_register" | "tax_card"; docs: VendorDocumentRow[]; maxMb: number; onChanged: () => void; readOnly: boolean;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [replacing, setReplacing] = useState<string | null>(null);
  const { pct, upload, remove } = useDocumentUpload(maxMb);
  const state: RowState = docs.length === 0 ? "missing" : docs.some((d) => d.status === "rejected") ? "rejected"
    : docs.every((d) => d.status === "verified") ? "verified" : "pending";
  return (
    <RowShell state={state} title={t(`verify.doc.${type}`)} sub={t(`verify.docHint.${type}`)}
      below={<>
        {docs.length ? (
          <ul className="mt-2.5 flex flex-col gap-1.5 ps-[3.25rem]">
            {docs.map((d, i) => (
              <li key={d.id} className="flex flex-wrap items-center gap-2 text-xs">
                <a href={docUrl(d)} target="_blank" rel="noreferrer" className="font-bold text-action hover:underline">{t("verify.imageN", { n: i + 1 })}</a>
                <span className={`rounded-full px-2 py-px font-extrabold ${ROW_TONE[d.status as RowState] ?? ROW_TONE.pending}`}>{t(`vendorOnboarding.docs.status.${d.status}`)}</span>
                {d.status === "rejected" ? <span className="w-full"><RejectNote doc={d} /></span> : null}
                {!readOnly && d.status === "rejected" ? (
                  <button type="button" onClick={() => { setReplacing(d.id); input.current?.click(); }} className="cursor-pointer font-bold text-action hover:underline">{t("verify.replace")}</button>
                ) : null}
                {!readOnly && d.status !== "verified" ? (
                  <button type="button" onClick={() => void remove(d.id).then(onChanged)} className="inline-flex cursor-pointer items-center gap-1 font-bold text-text-muted hover:text-danger">
                    <TrashIcon className="size-3.5" />{t("common.remove")}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        <Progress pct={pct} />
      </>}>
      {!readOnly && state !== "verified" ? (
        <Button type="button" size="sm" variant={state === "missing" ? "outline" : "ghost"} disabled={pct !== null} onClick={() => { setReplacing(null); input.current?.click(); }}>
          <PlusIcon className="size-4" />{t(docs.length ? "verify.addImages" : "verify.uploadDoc")}
        </Button>
      ) : null}
      <input ref={input} type="file" multiple={!replacing} accept={DOCUMENT_ACCEPT} disabled={pct !== null} className="hidden"
        aria-label={t(`verify.doc.${type}`)}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (!files.length) return;
          const replaceId = replacing ?? undefined;
          setReplacing(null);
          void upload(files, type, { replaceId }).then((ok) => { if (ok) onChanged(); });
        }} />
    </RowShell>
  );
}

function CheckGlyph() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="size-5"><path d="M5 12l5 5 9-10" /></svg>;
}
function UploadGlyph() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-5"><path d="M12 16V4M7 9l5-5 5 5M4 20h16" /></svg>;
}
