import { useEffect, useState } from "react";
import type { Route } from "./+types/verify";
import { Form, Link, data, redirect, useActionData, useFetcher, useNavigate, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { otpCodeSchema } from "~/features/auth/schemas";
import { rememberLocale } from "~/lib/locale-preference.server";
import { getSiteUrl } from "~/lib/env.server";
import { CODE_LENGTH, resendSecondsLeft } from "~/features/auth/otp";
import { Button, Card, CardBody, AlertIcon } from "~/components/ui";
import { requireLang } from "~/lib/lang.server";
import { safeNext } from "~/lib/auth/next";
import { clientKey, rateLimit } from "~/lib/rate-limit.server";
import { sameOriginRequest } from "~/lib/locale-preference.server";
import { finishVerifiedSignup } from "~/features/auth/verified-signup.server";
import { CodeCells } from "~/components/phone/CodeCells";
import { VerifySkeleton } from "~/skeletons/auth/verify";


type LinkType = "signup" | "email_change" | "magiclink";

function emailLink(tokenHash: string, type: string): { tokenHash: string; type: LinkType } | null {
  if (!/^[\w-]{16,512}$/.test(tokenHash)) return null;
  return type === "signup" || type === "email_change" || type === "magiclink" ? { tokenHash, type } : null;
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const lang = requireLang(params);
  // Email-link path: Supabase appends token_hash&type=signup to redirectTo.
  // A GET must never consume the token (mail scanners and cross-site pages
  // would confirm the account or sign the opener in): it only shows a
  // confirmation button, and the POST action below verifies the token.
  const url = new URL(request.url);
  const link = emailLink(url.searchParams.get("token_hash") ?? "", url.searchParams.get("type") ?? "");
  // email-change OTP mode: the profile flow sends a 6-digit code to the NEW
  // address and lands here for code entry (AGENT §30 — OTP, not inline edit)
  const emailChangeMode = url.searchParams.get("type") === "email_change";
  const emailChangeEmail = url.searchParams.get("email") ?? "";
  const next = url.searchParams.get("next") ?? "";
  return data(
    { lang, emailChangeMode, emailChangeEmail, link, next },
    link ? { headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } } : undefined,
  );
}

type VerifyActionData =
  | { ok: true; redirectTo: string }
  | { ok: false; reason: "wrong_code" | "expired" | "too_many" | "db_not_connected"; attempts?: number };

/**
 * POST /auth/verify (F-09): real `verifyOtp(type: "signup")`. On success the
 * user IS signed in (session cookies set server-side) and returns to their
 * intent. A welcome email is sent through the real provider (F-18).
 */
export async function action({ request, params }: Route.ActionArgs) {
  const lang = requireLang(params);
  const { client, headers } = createSupabaseServerClient(request);
  if (!client) return data<VerifyActionData>({ ok: false, reason: "db_not_connected" }, { status: 503 });
  if (!sameOriginRequest(request)) return data<VerifyActionData>({ ok: false, reason: "wrong_code" }, { status: 403 });
  const form = await request.formData();
  const ip = clientKey(request);

  // Email link branch: the confirmation button of the emailed link (POST only).
  if (String(form.get("intent") ?? "") === "confirm_link") {
    const link = emailLink(String(form.get("token_hash") ?? ""), String(form.get("type") ?? ""));
    if (!link) return data<VerifyActionData>({ ok: false, reason: "expired" }, { status: 400 });
    if (ip && !rateLimit(`otp-link:ip:${ip}`, 30, 15 * 60_000)) {
      return data<VerifyActionData>({ ok: false, reason: "too_many" }, { status: 429 });
    }
    const { error: linkError } = await client.auth.verifyOtp({ token_hash: link.tokenHash, type: link.type });
    if (linkError) return data<VerifyActionData>({ ok: false, reason: "expired" }, { status: 400 });
    const linkNext = String(form.get("next") ?? "") || null;
    const target = link.type === "signup"
      ? await finishVerifiedSignup(client, lang, request.url, linkNext)
      : link.type === "email_change" ? `/${lang}/account/profile?email=changed` : safeNext(linkNext, `/${lang}/account`);
    if (link.type !== "signup") await rememberLocale(client, lang);
    throw redirect(target, { headers });
  }

  // Resend branch: real Supabase resend; the server enforces the 60s throttle.
  if (String(form.get("intent") ?? "") === "resend") {
    const email = String(form.get("email") ?? "");
    if (!email) return data<ResendActionData>({ ok: false, reason: "failed" });
    // App-level cap — the UI countdown is client-side only, so without this a
    // scripted caller could resend at full speed (app/lib/rate-limit.server.ts).
    // Keyed by the target address (what gets mail-bombed) and, when a trusted
    // proxy supplies it, by client IP.
    if (
      !rateLimit(`otp-resend:email:${email.trim().toLowerCase()}`, 3, 5 * 60_000) ||
      (ip && !rateLimit(`otp-resend:ip:${ip}`, 20, 5 * 60_000))
    ) {
      return data<ResendActionData>({ ok: false, reason: "rate_limited" });
    }
    const { error } = await client.auth.resend({ type: "signup", email, options: { emailRedirectTo: `${getSiteUrl(request.url)}/${lang}/auth/verify` } });
    // L97: the app-level caps above are the only visible limits; GoTrue's
    // answer (unknown/already-confirmed/rate-limited) must not reveal whether
    // an account exists, so log it server-side and return the same success.
    if (error) console.error("[verify] resend failed", { status: error.status, message: error.message });
    return data<ResendActionData>({ ok: true });
  }

  const email = String(form.get("email") ?? "");
  const token = String(form.get("token") ?? "");
  const parsed = otpCodeSchema.safeParse(token);
  if (!parsed.success || !email) {
    return data<VerifyActionData>({ ok: false, reason: "wrong_code" });
  }
  // OTP type: signup codes and email-change codes share this endpoint
  const otpTypeRaw = String(form.get("otp_type") ?? "signup");
  const otpType = otpTypeRaw === "email_change" ? "email_change" : "signup";
  // App-level attempt cap per address (and per client IP when a trusted proxy
  // supplies it): a 6-digit code must not be guessable by many sources.
  if (
    !rateLimit(`otp-verify:email:${email.trim().toLowerCase()}`, 10, 15 * 60_000) ||
    (ip && !rateLimit(`otp-verify:ip:${ip}`, 30, 15 * 60_000))
  ) {
    return data<VerifyActionData>({ ok: false, reason: "too_many" }, { status: 429 });
  }
  const { error } = await client.auth.verifyOtp({ email, token: parsed.data, type: otpType });
  if (error) {
    if (/confirmed/i.test(error.message)) return data<VerifyActionData>({ ok: false, reason: "expired" });
    if (/rate|too many/i.test(error.message)) return data<VerifyActionData>({ ok: false, reason: "too_many" });
    return data<VerifyActionData>({ ok: false, reason: "wrong_code", attempts: 5 });
  }

  const url = new URL(request.url);
  const next = url.searchParams.get("next");
  if (otpType === "email_change") {
    await rememberLocale(client, lang);
    // the OLD address is now replaced — back to the profile with the receipt
    const redirectToChange = `/${lang}/account/profile?email=changed`;
    if (request.headers.get("sec-fetch-mode") === "navigate") {
      throw redirect(redirectToChange, { headers });
    }
    return data<VerifyActionData>({ ok: true, redirectTo: redirectToChange }, { headers });
  }

  const redirectTo = await finishVerifiedSignup(client, lang, request.url, next);
  if (request.headers.get("sec-fetch-mode") === "navigate") {
    throw redirect(redirectTo, { headers });
  }
  return data<VerifyActionData>({ ok: true, redirectTo }, { headers });
}

export default function VerifyPage(props: Route.ComponentProps) {
  return props.loaderData.link ? <ConfirmLinkCard {...props} /> : <VerifyCodePage {...props} />;
}

/** The emailed link only opens this page; the POST below does the verifying. */
function ConfirmLinkCard({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const actionData = useActionData<typeof action>();
  const failed = actionData && !actionData.ok ? actionData : null;
  const link = loaderData.link!;
  return (
    <Card className="w-full max-w-md">
      <CardBody className="flex flex-col gap-4 p-6">
        <div>
          <h1 className="text-lg font-extrabold text-text">{t("auth.verify.confirmLinkTitle")}</h1>
          <p className="text-sm text-text-muted">{t("auth.verify.confirmLinkText")}</p>
        </div>
        {failed ? (
          <div role="alert" className="flex items-start gap-1.5 rounded-md border border-danger/40 bg-danger-soft p-3 text-sm text-danger">
            <AlertIcon aria-hidden="true" className="mt-0.5 shrink-0" />
            <span className="font-bold">{failed.reason === "too_many" ? t("auth.verify.tooMany") : t("auth.verify.expired")}</span>
          </div>
        ) : null}
        <Form method="post" className="flex flex-col gap-4">
          <input type="hidden" name="intent" value="confirm_link" />
          <input type="hidden" name="token_hash" value={link.tokenHash} />
          <input type="hidden" name="type" value={link.type} />
          <input type="hidden" name="next" value={loaderData.next} />
          <Button type="submit" size="lg" block>
            {t("auth.verify.confirmLinkButton")}
          </Button>
        </Form>
      </CardBody>
    </Card>
  );
}

function VerifyCodePage({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const lang = loaderData.lang;
  const [searchParams] = useSearchParams();
  const email = loaderData.emailChangeMode ? loaderData.emailChangeEmail : (searchParams.get("email") ?? "");
  const otpType = loaderData.emailChangeMode ? "email_change" : "signup";
  const fetcher = useFetcher<VerifyActionData>();
  const resendFetcher = useFetcher<ResendActionData>();
  const actionData = useActionData<typeof action>();
  const navigate = useNavigate();

  const [token, setToken] = useState("");
  // Resend countdown survives a refresh: it starts when the code was really
  // sent (`sent` from register, or the last resend, kept in localStorage per
  // address) instead of at every page load.
  const cooldownKey = `etsawaa:otp-sent:${loaderData.emailChangeMode ? "email_change" : "signup"}:${email.toLowerCase()}`;
  const [cooldownStart, setCooldownStart] = useState(() => {
    const sent = Number(searchParams.get("sent"));
    return Number.isFinite(sent) && sent > 0 && sent <= Date.now() ? sent : Date.now();
  });
  useEffect(() => {
    try {
      const stored = Number(window.localStorage.getItem(cooldownKey));
      if (Number.isFinite(stored) && stored > cooldownStart && stored <= Date.now()) setCooldownStart(stored);
      else window.localStorage.setItem(cooldownKey, String(cooldownStart));
    } catch {
      // storage blocked (private mode): the countdown still runs for this view
    }
    // run once per address
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cooldownKey]);
  const [secondsLeft, setSecondsLeft] = useState(() => resendSecondsLeft(cooldownStart, Date.now()));

  useEffect(() => {
    const timer = window.setInterval(() => setSecondsLeft(resendSecondsLeft(cooldownStart, Date.now())), 500);
    return () => window.clearInterval(timer);
  }, [cooldownStart]);

  // Re-arm the 60s throttle after a successful resend. Previously the start
  // time was fixed at mount, so once it hit 0 the button stayed enabled forever
  // and only Supabase's rate limiter stood in the way.
  useEffect(() => {
    if (resendFetcher.state === "idle" && resendFetcher.data && "ok" in resendFetcher.data && resendFetcher.data.ok) {
      const now = Date.now();
      setCooldownStart(now);
      try { window.localStorage.setItem(cooldownKey, String(now)); } catch { /* storage blocked */ }
    }
  }, [resendFetcher.state, resendFetcher.data, cooldownKey]);

  const canSubmit = token.length === CODE_LENGTH;

  const result = (fetcher.data ?? actionData) as VerifyActionData | ResendActionData | undefined;
  const failure = result && !result.ok ? result : null;

  useEffect(() => {
    if (result && result.ok && "redirectTo" in result) navigate(result.redirectTo, { replace: true });
  }, [result, navigate]);

  return (
    <Card className="w-full max-w-md">
      <CardBody className="flex flex-col gap-4 p-6">
        <div>
          <h1 className="text-lg font-extrabold text-text">
            {otpType === "email_change" ? t("auth.verify.emailChangeTitle") : t("auth.verify.title")}
          </h1>
          <p className="text-sm text-text-muted">
            {otpType === "email_change" ? t("auth.verify.emailChangeSubtitle") : t("auth.verify.subtitle")}
            {" "}
            <span className="num font-bold text-text">{email}</span>
          </p>
        </div>

        {failure ? (
          <div role="alert" className="flex items-start gap-1.5 rounded-md border border-danger/40 bg-danger-soft p-3 text-sm text-danger">
            <AlertIcon aria-hidden="true" className="mt-0.5 shrink-0" />
            <span className="font-bold">
              {failure.reason === "too_many"
                ? t("auth.verify.tooMany")
                : failure.reason === "expired"
                  ? t("auth.verify.expired")
                  : failure.reason === "db_not_connected"
                    ? t("auth.errors.generic")
                    : t("auth.verify.wrongCode", {
                        attempts: ("attempts" in failure ? failure.attempts : undefined) ?? 5,
                      })}
            </span>
          </div>
        ) : null}

        <fetcher.Form method="post" className="flex flex-col gap-4">
          <input type="hidden" name="email" value={email} />
          <input type="hidden" name="token" value={token} />
          <input type="hidden" name="otp_type" value={otpType} />
          <fieldset>
            <legend className="mb-2 text-sm font-bold text-text">{t("auth.verify.code")}</legend>
            <CodeCells value={token} onChange={setToken} invalid={Boolean(failure)} label={t("auth.verify.code")} />
          </fieldset>
          <Button type="submit" size="lg" block loading={fetcher.state !== "idle"} disabled={!canSubmit}>
            {t("auth.verify.submit")}
          </Button>
        </fetcher.Form>

        <div className="flex flex-col items-center gap-2 text-sm">
          {secondsLeft > 0 ? (
            <span className="text-text-muted">{t("auth.verify.resendIn", { seconds: secondsLeft })}</span>
          ) : (
            <resendFetcher.Form method="post">
              <input type="hidden" name="intent" value="resend" />
              <input type="hidden" name="email" value={email} />
              <Button type="submit" variant="ghost" size="sm" loading={resendFetcher.state !== "idle"}>
                {t("auth.verify.resend")}
              </Button>
            </resendFetcher.Form>
          )}
          {resendFetcher.data && !resendFetcher.data.ok ? (
            <span role="alert" className="font-bold text-danger">
              {resendFetcher.data.reason === "rate_limited" ? t("auth.verify.resendIn", { seconds: 60 }) : t("auth.errors.generic")}
            </span>
          ) : null}
          <Link to={`/${lang}/auth/register`} className="text-text-muted hover:text-action">
            {t("auth.verify.changeEmail")}
          </Link>
        </div>
      </CardBody>
    </Card>
  );
}

type ResendActionData = { ok: true } | { ok: false; reason: "rate_limited" | "failed" };

/** H-24: shown while the client hydrates / while the loader streams — stable shapes, CLS 0. */
export function HydrateFallback() {
  return <VerifySkeleton />;
}
