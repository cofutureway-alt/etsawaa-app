import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { useTranslation } from "react-i18next";
import { Button } from "~/components/ui/Button";
import { AlertIcon, CheckIcon } from "~/components/ui/icons";
import { CODE_LENGTH } from "~/features/auth/otp";
import { CodeCells } from "./CodeCells";
import { maskNumber } from "~/lib/messaging/text";
import type { PhoneCodeResult } from "~/routes/api/phone-code";

type Channel = NonNullable<Extract<PhoneCodeResult, { ok: true }>["channel"]>;

/** Checkout sends on arrival. Account verification waits for an explicit request. */
export function PhoneCodeBox({ phone, purpose, lang, onVerified, onSkip }: {
  phone: string;
  purpose: "verify" | "checkout";
  lang: "ar" | "en";
  onVerified: () => void;
  onSkip?: () => void;
}) {
  const { t } = useTranslation();
  const send = useFetcher<PhoneCodeResult>();
  const check = useFetcher<PhoneCodeResult>();
  const [code, setCode] = useState("");
  const [left, setLeft] = useState(0);
  const [channel, setChannel] = useState<Channel | null>(null);
  const [showResend, setShowResend] = useState(false);
  const sentOnce = useRef(false);
  const verified = Boolean(check.data?.ok && check.data.verified);

  function request(requestedChannel?: Channel) {
    setCode("");
    send.submit({ intent: "send", purpose, phone, lang, ...(requestedChannel ? { channel: requestedChannel } : {}) }, {
      method: "post", action: "/api/phone-code",
    });
  }

  function confirm(value: string) {
    check.submit({ intent: "check", purpose, phone, code: value, lang }, { method: "post", action: "/api/phone-code" });
  }

  useEffect(() => {
    if (purpose === "checkout" && !sentOnce.current) {
      sentOnce.current = true;
      request();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [purpose]);
  useEffect(() => {
    const result = send.data;
    if (result?.resendIn) setLeft(result.resendIn);
    if (result?.ok && result.channel) setChannel(result.channel);
  }, [send.data]);
  useEffect(() => {
    if (left <= 0) return;
    const id = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [left]);
  useEffect(() => {
    if (verified) onVerified();
  }, [verified, onVerified]);

  const sending = send.state !== "idle";
  const checking = check.state !== "idle";
  const sendError = !sending && send.data && !send.data.ok ? send.data.reason : null;
  const checkError = !checking && check.data && !check.data.ok ? check.data.reason : null;
  const error = sendError ?? (code ? checkError : null);
  const status = sending ? t("phoneCode.sending")
    : channel ? t(channel === "whatsapp" ? "phoneCode.sentWhatsapp" : "phoneCode.sentSms")
    : purpose === "checkout" ? t("phoneCode.willSend") : null;

  return (
    <div className="flex flex-col gap-4">
      <div role="status" className="rounded-lg bg-surface-tint p-3 text-center text-sm text-text">
        {status ? <span>{status} </span> : null}
        <span className="num whitespace-nowrap font-bold" dir="ltr">{channel || purpose === "checkout" ? maskNumber(phone) : phone}</span>
      </div>

      {channel ? (
        <fieldset disabled={verified || checking || sending}>
          <legend className="mb-2 text-sm font-bold text-text">{t("phoneCode.enter")}</legend>
          <CodeCells
            value={code}
            onChange={(value) => {
              setCode(value);
              if (value !== code && value.length === CODE_LENGTH) confirm(value);
            }}
            invalid={Boolean(checkError && code)}
            label={t("phoneCode.enter")}
          />
        </fieldset>
      ) : null}

      {verified ? (
        <p role="status" className="flex items-center justify-center gap-1.5 text-sm font-bold text-success">
          <CheckIcon aria-hidden="true" /> {t("phoneCode.verified")}
        </p>
      ) : error ? (
        <p role="alert" className="flex items-start gap-1.5 rounded-md border border-danger/40 bg-danger-soft p-2.5 text-sm font-bold text-danger">
          <AlertIcon aria-hidden="true" className="mt-0.5 shrink-0" />
          {t(`phoneCode.err.${error}`, { defaultValue: t("phoneCode.err.failed") })}
        </p>
      ) : null}

      {!verified && (channel ? (
        <>
          <Button size="lg" block loading={checking} disabled={code.length !== CODE_LENGTH || sending} onClick={() => confirm(code)}>
            {t("phoneCode.confirm")}
          </Button>
          <div className="flex flex-col items-center gap-2 text-sm">
            <Button variant="ghost" size="sm" aria-expanded={showResend} onClick={() => setShowResend(!showResend)}>
              {t("phoneCode.missing")}
            </Button>
            {showResend ? (
              <>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="outline" size="sm" disabled={left > 0 || sending || checking} onClick={() => request(channel)}>
                    {t("phoneCode.resend")}
                  </Button>
                  <Button variant="outline" size="sm" disabled={left > 0 || sending || checking} onClick={() => request("sms")}>
                    {t("phoneCode.useSms")}
                  </Button>
                </div>
                {left > 0 ? <p className="text-text-muted">{t("auth.verify.resendIn", { seconds: left })}</p> : null}
              </>
            ) : null}
          </div>
        </>
      ) : (
        <>
          <Button size="lg" block loading={sending} disabled={left > 0} onClick={() => request()}>
            {t(purpose === "verify" ? "phoneCode.title" : "phoneCode.send")}
          </Button>
          {left > 0 ? <p className="text-center text-sm text-text-muted">{t("auth.verify.resendIn", { seconds: left })}</p> : null}
        </>
      ))}
      {onSkip && !verified ? <Button variant="outline" block onClick={onSkip}>{t("phoneCode.later")}</Button> : null}
    </div>
  );
}

/** WhatsApp's official mark (simple-icons, CC0). */
export function WhatsAppGlyph({ className = "size-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
    </svg>
  );
}

export function SmsGlyph({ className = "size-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />
      <path d="M8.5 12h.01M12 12h.01M15.5 12h.01" />
    </svg>
  );
}
