import { useEffect, useState } from "react";
import type { Route } from "./+types/forgot";
import { data, Link, redirect, useActionData, useFetcher, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { supabaseFetch } from "~/lib/supabase/fetch.server";
import { getSupabaseEnv } from "~/lib/env.server";
import type { z } from "zod";
import { forgotSchema, resetPasswordSchema, otpCodeSchema } from "~/features/auth/schemas";
import { looksLikeEmail, normalizeEgyptianPhone } from "~/lib/phone";
import { resolveEmailFromPhone } from "~/features/auth/phone-email.server";
import { Button, Card, CardBody, Input, AlertIcon } from "~/components/ui";
import { requireLang } from "~/lib/lang.server";
import { PhoneInput } from "~/components/phone/PhoneInput";
import { CodeCells } from "~/components/phone/CodeCells";
import { getSupabaseAdminClient } from "~/lib/supabase/admin";
import { checkPhoneCode, codesAvailable, sendPhoneCode } from "~/lib/messaging/otp.server";
import { clientKey, rateLimit } from "~/lib/rate-limit.server";
import { sameOriginRequest } from "~/lib/locale-preference.server";
import { verifyRobotCheck } from "~/lib/robot-check.server";
import { RobotCheck } from "~/components/auth/RobotCheck";
import { ForgotSkeleton } from "~/skeletons/auth/forgot";


/** Typed code+password schema for the manual-OTP reset path. */
const resetCodeSchema = resetPasswordSchema.extend({ token: otpCodeSchema });

export const headers: Route.HeadersFunction = ({ parentHeaders }) => {
  const response = new Headers(parentHeaders);
  response.set("Cache-Control", "private, no-store");
  response.set("Referrer-Policy", "no-referrer");
  return response;
};

function recoveryLink(tokenHash: string, type: string): { token_hash: string; type: "invite" | "recovery" } | null {
  if (!/^[\w-]{16,512}$/.test(tokenHash) || (type !== "invite" && type !== "recovery")) return null;
  return { token_hash: tokenHash, type };
}

export function loader({ request, params }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get("token_hash") ?? "";
  const link = recoveryLink(tokenHash, url.searchParams.get("type") ?? "recovery");
  return data({ lang: requireLang(params), link, recoveryError: tokenHash && !link ? "recovery_failed" : null }, {
    headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
}

type ForgotActionData =
  | { ok: true; identifier: string; via: "email" | "phone" }
  | { ok: true; done: true }
  | { ok: false; formError: string; fieldErrors?: Record<string, string> };

const RECOVERY_WINDOW_MS = 10 * 60_000;

async function phoneRecoveryUser(admin: NonNullable<ReturnType<typeof getSupabaseAdminClient>>, phone: string) {
  const { data } = await admin.from("profiles").select("id").eq("phone", phone)
    .eq("status", "active").not("phone_verified_at", "is", null).maybeSingle();
  return typeof data?.id === "string" ? data.id : null;
}

/**
 * Auth actions for the forgot-password flow (F-11):
 *  - default (send): email/phone → RPC resolve → resetPasswordForEmail
 *  - reset_code: typed 6-digit code + new password → verifyOtp(recovery) → updateUser
 *  - reset_new: verify the recovery or invite link and update its new session.
 * Old password is invalid after reset; OTP expiry enforced by Supabase.
 */
export async function action({ request, params }: Route.ActionArgs) {
  const lang = requireLang(params);
  const isDocumentPost = request.headers.get("sec-fetch-mode") === "navigate";
  if (!sameOriginRequest(request)) return data<ForgotActionData>({ ok: false, formError: "generic" }, { status: 403 });
  const { client, headers } = createSupabaseServerClient(request);
  headers.set("Cache-Control", "private, no-store");
  headers.set("Referrer-Policy", "no-referrer");
  if (!client) return data<ForgotActionData>({ ok: false, formError: "db_not_connected" }, { status: 503, headers });

  const form = await request.formData();
  const intent = String(form.get("intent") ?? "send");
  // Reset links are built only from the canonical SITE_URL in production; the
  // request Host is never trusted there (it could point the link elsewhere).
  const siteUrl = process.env.SITE_URL?.replace(/\/$/, "")
    || (process.env.NODE_ENV === "production" ? null : new URL(request.url).origin);

  if (intent === "reset_code" || intent === "reset_new") {
    const parsedBody = resetPasswordSchema.safeParse({
      password: String(form.get("password") ?? ""),
      confirmPassword: String(form.get("confirmPassword") ?? ""),
    });
    if (!parsedBody.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsedBody.error.issues) {
        const key = issue.path[0];
        if (typeof key === "string" && !fieldErrors[key]) fieldErrors[key] = issue.message;
      }
      return data<ForgotActionData>({ ok: false, formError: "generic", fieldErrors }, { headers });
    }
    if (intent === "reset_new") {
      // Consume the link when the password is submitted. The GET is safe for
      // mail previews and a regular login session cannot complete this action.
      const link = recoveryLink(String(form.get("token_hash") ?? ""), String(form.get("type") ?? ""));
      if (!link) return data<ForgotActionData>({ ok: false, formError: "recovery_failed" }, { status: 400, headers });
      const { data: verified, error } = await client.auth.verifyOtp(link);
      if (error || !verified.session) return data<ForgotActionData>({ ok: false, formError: "recovery_failed" }, { status: 400, headers });
    } else {
      const identifier = String(form.get("identifier") ?? "").trim();
      const phone = normalizeEgyptianPhone(identifier);
      const token = String(form.get("token") ?? "");
      const viaPhone = form.get("via") === "phone";
      const badCode = data<ForgotActionData>({ ok: false, formError: "bad_code" }, { status: 400, headers });
      if ((!phone.ok && !looksLikeEmail(identifier)) || identifier.length > 254 || !/^\d{6}$/.test(token)) return badCode;
      const ip = clientKey(request);
      // Per-IP cap only with a trusted proxy IP; never a shared "anon" bucket.
      if (ip && !rateLimit(`reset-code-ip:${ip}`, 30, RECOVERY_WINDOW_MS)) {
        return data<ForgotActionData>({ ok: false, formError: "code_tries" }, { status: 429, headers });
      }
      // Bound the phone → email lookup itself before calling the service-role RPC.
      if (phone.ok && !rateLimit(`reset-code-phone:${phone.e164}`, 10, RECOVERY_WINDOW_MS)) {
        return data<ForgotActionData>({ ok: false, formError: "code_tries" }, { status: 429, headers });
      }
      // L23/L25: resolve phone → account email first and key the attempt cap on
      // the account, not the submitted alias or client IP, so rotating IPs or
      // switching between email and phone cannot reset the guess budget.
      const accountEmail = phone.ok ? await resolveEmailFromPhone(phone.e164) : identifier;
      if (!accountEmail && !viaPhone) return badCode;
      const accountKey = (accountEmail ?? (phone.ok ? phone.e164 : "")).trim().toLowerCase();
      if (!accountKey || !rateLimit(`reset-code:${accountKey}`, 10, RECOVERY_WINDOW_MS)) {
        return data<ForgotActionData>({ ok: false, formError: "code_tries" }, { status: 429, headers });
      }
      if (viaPhone) {
        const admin = getSupabaseAdminClient();
        if (!admin || !phone.ok || !(await codesAvailable(admin, "reset"))) return badCode;
        const userId = await phoneRecoveryUser(admin, phone.e164);
        if (!userId) return badCode;
        const checked = await checkPhoneCode(admin, { phone: phone.e164, purpose: "reset", code: token, userId });
        if (!checked.ok || checked.userId !== userId) return badCode;

        const { data: updated, error } = await admin.auth.admin.updateUserById(userId, { password: parsedBody.data.password });
        if (error) return data<ForgotActionData>({ ok: false, formError: "generic" }, { status: 400, headers });
        if (updated.user?.email) {
          const { error: signInError } = await client.auth.signInWithPassword({ email: updated.user.email, password: parsedBody.data.password });
          // F-3eb5831279: end every other session of this account; keep this new one.
          if (!signInError) await client.auth.signOut({ scope: "others" });
        }
        if (isDocumentPost) throw redirect(`/${lang}/account`, { headers });
        return data<ForgotActionData>({ ok: true, done: true }, { headers });
      }
      // A phone entered while SMS recovery is disabled only routes delivery to the registered email.
      const email = phone.ok ? accountEmail : identifier;
      if (!email) return badCode;
      const { data: verified, error } = await client.auth.verifyOtp({ email, token, type: "recovery" });
      if (error || !verified.session) return badCode;
    }
    const { error } = await client.auth.updateUser({ password: parsedBody.data.password });
    if (error) {
      await client.auth.signOut({ scope: "local" });
      return data<ForgotActionData>({ ok: false, formError: "recovery_failed" }, { status: 400, headers });
    }
    // F-3eb5831279: a reset must end every other session (stolen refresh tokens).
    await client.auth.signOut({ scope: "others" });
    if (isDocumentPost) throw redirect(`/${lang}/account`, { headers });
    return data<ForgotActionData>({ ok: true, done: true }, { headers });
  }

  const parsed = forgotSchema.safeParse({ identifier: String(form.get("identifier") ?? "") });
  if (!parsed.success) {
    return data<ForgotActionData>({ ok: false, formError: "identifier_invalid" }, { status: 400, headers });
  }
  const identifier = parsed.data.identifier;

  const phone = normalizeEgyptianPhone(identifier);
  if ((!phone.ok && !looksLikeEmail(identifier)) || identifier.length > 254) {
    return data<ForgotActionData>({ ok: false, formError: "identifier_invalid" }, { status: 400, headers });
  }
  // #85: every message costs the sender a solved one-time check, so a script
  // cannot cheaply flood someone with codes or use up their send quota.
  if (!verifyRobotCheck(String(form.get("robot") ?? ""))) {
    return data<ForgotActionData>({ ok: false, formError: "robot" }, { status: 400, headers });
  }
  const ip = clientKey(request);
  // Hard send cap keyed on the trusted client IP only (skipped when no proxy).
  if (ip && !rateLimit(`reset-ip:${ip}`, 10, RECOVERY_WINDOW_MS)) {
    return data<ForgotActionData>({ ok: false, formError: "too_many" }, { status: 429, headers });
  }
  const identity = phone.ok ? phone.e164 : identifier.trim().toLowerCase();
  // L24: per-alias and per-account send caps are soft — once exhausted the
  // normal success reply is returned without sending, so a third party cannot
  // lock the owner out with "too_many"; the code already sent in the window
  // stays usable. The per-alias check also runs before the account lookup.
  const aliasOk = rateLimit(`reset-send-id:${identity}`, 3, RECOVERY_WINDOW_MS);
  const admin = getSupabaseAdminClient();
  if (phone.ok && admin && (await codesAvailable(admin, "reset"))) {
    if (aliasOk) {
      // L25: resolve the account so the phone alias shares one send quota with
      // the account email.
      const accountKey = ((await resolveEmailFromPhone(phone.e164)) ?? phone.e164).trim().toLowerCase();
      if (rateLimit(`reset-send:${accountKey}`, 3, RECOVERY_WINDOW_MS)) {
        const userId = await phoneRecoveryUser(admin, phone.e164);
        if (userId) await sendPhoneCode(admin, { phone: phone.e164, purpose: "reset", userId, locale: lang, ip });
      }
    }
    return data<ForgotActionData>({ ok: true, identifier: phone.e164, via: "phone" }, { headers });
  }

  let email: string | null = null;
  let canSend = false;
  if (aliasOk) {
    email = phone.ok ? await resolveEmailFromPhone(phone.e164) : identifier;
    const accountKey = (email ?? (phone.ok ? phone.e164 : identity)).trim().toLowerCase();
    canSend = rateLimit(`reset-send:${accountKey}`, 3, RECOVERY_WINDOW_MS);
  }
  const env = getSupabaseEnv();
  if (email && env && !siteUrl) console.error("[auth] SITE_URL is not set: password reset mail not sent");
  if (email && env && siteUrl && canSend) {
    // Recovery verifies a token hash or emailed code on POST. Use a stateless
    // sender so the existence of an account cannot change the response cookies.
    const sender = createClient(env.url, env.anonKey, {
      auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: supabaseFetch },
    });
    await sender.auth.resetPasswordForEmail(email, { redirectTo: `${siteUrl}/${lang}/auth/forgot` });
  }
  return data<ForgotActionData>({ ok: true, identifier, via: "email" }, { headers });
}

const FORM_ERRORS: Record<string, string> = {
  db_not_connected: "auth.errors.generic",
  identifier_invalid: "auth.errors.identifierInvalid",
  robot: "auth.robot.required",
  too_many: "phoneCode.err.too_many",
  code_tries: "phoneCode.err.too_many_tries",
  bad_code: "auth.forgot.invalidCode",
  recovery_failed: "auth.verify.expired",
  generic: "auth.errors.generic",
};

export default function ForgotPage({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const lang = loaderData.lang;
  const link = loaderData.link;
  const actionData = useActionData<typeof action>();
  const fetcher = useFetcher<ForgotActionData>();
  const navigate = useNavigate();

  const result = fetcher.data ?? actionData;
  const errorData = result && !result.ok ? result : null;

  useEffect(() => {
    if (result?.ok && "done" in result) navigate(`/${lang}/account`, { replace: true });
  }, [result, lang, navigate]);

  const sent = result?.ok === true;
  const [code, setCode] = useState("");
  const [robot, setRobot] = useState("");
  const [robotMissing, setRobotMissing] = useState(false);
  const [robotRound, setRobotRound] = useState(0);
  // A check works once: after a refused submit ask for a new one.
  useEffect(() => {
    if (result && !result.ok) {
      setRobot("");
      setRobotRound((n) => n + 1);
    }
  }, [result]);

  const sendForm = useForm<z.input<typeof forgotSchema>, unknown, z.output<typeof forgotSchema>>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { identifier: "" },
  });
  const codeForm = useForm<z.input<typeof resetCodeSchema>, unknown, z.output<typeof resetCodeSchema>>({
    resolver: zodResolver(resetCodeSchema),
    defaultValues: { token: "", password: "", confirmPassword: "" },
  });
  const newPasswordForm = useForm<z.input<typeof resetPasswordSchema>, unknown, z.output<typeof resetPasswordSchema>>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });

  const ErrorBox = errorData ? (
    <div role="alert" className="flex items-start gap-1.5 rounded-md border border-danger/40 bg-danger-soft p-3 text-sm text-danger">
      <AlertIcon aria-hidden="true" className="mt-0.5 shrink-0" />
      <span className="font-bold">{t(FORM_ERRORS[errorData.formError] ?? "auth.errors.generic")}</span>
    </div>
  ) : null;

  // The link is verified when this form is submitted.
  if (link) {
    return (
      <Card className="w-full max-w-md">
        <CardBody className="flex flex-col gap-4 p-6">
          <h1 className="text-lg font-extrabold text-text">{t(link.type === "invite" ? "auth.forgot.inviteTitle" : "auth.forgot.newTitle")}</h1>
          {link.type === "invite" ? <p className="text-sm text-text-muted">{t("auth.forgot.inviteHint")}</p> : null}
          {ErrorBox}
          <fetcher.Form method="post" onSubmit={newPasswordForm.handleSubmit((_values, event) => {
              if (event?.target instanceof HTMLFormElement) fetcher.submit(event.target, { method: "post" });
            })} noValidate className="flex flex-col gap-4">
            <input type="hidden" name="intent" value="reset_new" />
            <input type="hidden" name="token_hash" value={link.token_hash} />
            <input type="hidden" name="type" value={link.type} />
            <Input label={t("auth.forgot.newPassword")} type="password" showPasswordToggle autoComplete="new-password" hint={t("auth.register.passwordHint")} error={newPasswordForm.formState.errors.password?.message ?? errorData?.fieldErrors?.password} {...newPasswordForm.register("password")} />
            <Input label={t("auth.forgot.confirmNewPassword")} type="password" showPasswordToggle autoComplete="new-password" error={newPasswordForm.formState.errors.confirmPassword?.message ?? errorData?.fieldErrors?.confirmPassword} {...newPasswordForm.register("confirmPassword")} />
            <Button type="submit" size="lg" block>
              {t("auth.forgot.resetSubmit")}
            </Button>
          </fetcher.Form>
        </CardBody>
      </Card>
    );
  }

  // Path 2: code sent — user types the 6-digit code + new password.
  if (sent) {
    const identifier = result && result.ok && "identifier" in result ? (result.identifier ?? "") : "";
    const via = result && result.ok && "via" in result ? result.via : "email";
    return (
      <Card className="w-full max-w-md">
        <CardBody className="flex flex-col gap-4 p-6">
          <h1 className="text-lg font-extrabold text-text">{t("auth.forgot.newTitle")}</h1>
          <p className="text-sm text-text-muted">
            {t("auth.forgot.sentTo")}
          </p>
          {via === "phone" ? (
            <Link reloadDocument to={"/" + loaderData.lang + "/auth/forgot"} className="self-start text-sm font-bold text-action underline underline-offset-2">
              {t("auth.forgot.useEmail")}
            </Link>
          ) : null}
          {ErrorBox}
          <fetcher.Form method="post" onSubmit={codeForm.handleSubmit((_values, event) => {
              if (event?.target instanceof HTMLFormElement) fetcher.submit(event.target, { method: "post" });
            })} noValidate className="flex flex-col gap-4">
            <input type="hidden" name="intent" value="reset_code" />
            <input type="hidden" name="identifier" value={identifier} />
            <input type="hidden" name="via" value={via} />
            <input type="hidden" name="token" value={code} />
            <fieldset>
              <legend className="mb-2 text-sm font-bold text-text">{t("auth.verify.code")}</legend>
              <CodeCells value={code} onChange={(v) => { setCode(v); codeForm.setValue("token", v, { shouldValidate: v.length === 6 }); }} invalid={Boolean(codeForm.formState.errors.token)} label={t("auth.verify.code")} />
            </fieldset>
            <Input label={t("auth.forgot.newPassword")} type="password" showPasswordToggle autoComplete="new-password" hint={t("auth.register.passwordHint")} error={codeForm.formState.errors.password?.message ?? errorData?.fieldErrors?.password} {...codeForm.register("password")} />
            <Input label={t("auth.forgot.confirmNewPassword")} type="password" showPasswordToggle autoComplete="new-password" error={codeForm.formState.errors.confirmPassword?.message ?? errorData?.fieldErrors?.confirmPassword} {...codeForm.register("confirmPassword")} />
            <Button type="submit" size="lg" block loading={fetcher.state !== "idle"}>
              {t("auth.forgot.resetSubmit")}
            </Button>
          </fetcher.Form>
        </CardBody>
      </Card>
    );
  }

  // Path 0: request a code.
  return (
    <Card className="w-full max-w-md">
      <CardBody className="flex flex-col gap-4 p-6">
        <div>
          <h1 className="text-lg font-extrabold text-text">{t("auth.forgot.title")}</h1>
          <p className="text-sm text-text-muted">{t("auth.forgot.subtitle")}</p>
        </div>
        {ErrorBox}
        <fetcher.Form method="post" onSubmit={sendForm.handleSubmit((_values, event) => {
            if (!robot) {
              setRobotMissing(true);
              return;
            }
            if (event?.target instanceof HTMLFormElement) fetcher.submit(event.target, { method: "post" });
          })} noValidate className="flex flex-col gap-4">
          <input type="hidden" name="intent" value="send" />
          <PhoneInput
            mode="smart"
            label={t("auth.forgot.identifier")}
            autoComplete="username"
            error={sendForm.formState.errors.identifier ? t("auth.errors.identifierInvalid") : undefined}
            {...sendForm.register("identifier")}
          />
          <input type="hidden" name="robot" value={robot} />
          <RobotCheck
            key={robotRound}
            onToken={(token) => { setRobot(token); setRobotMissing(false); }}
            error={robotMissing ? t("auth.robot.required") : undefined}
          />
          <Button type="submit" size="lg" block loading={fetcher.state !== "idle"}>
            {t("auth.forgot.submit")}
          </Button>
        </fetcher.Form>
      </CardBody>
    </Card>
  );
}

/** H-24: shown while the client hydrates / while the loader streams — stable shapes, CLS 0. */
export function HydrateFallback() {
  return <ForgotSkeleton />;
}
