import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ShieldIcon, SpinnerIcon } from "~/components/ui/icons";
import { solveRobotChallenge, type RobotChallenge } from "~/lib/robot-check";

type State = "idle" | "working" | "done" | "failed";

/**
 * "I'm not a robot" box. Ticking it solves a short puzzle in the browser and
 * reports the one-time answer; the parent posts it as `robot`.
 * Remount it (change `key`) after every submit: an answer works once.
 */
export function RobotCheck({ onToken, error }: { onToken: (token: string) => void; error?: string }) {
  const { t } = useTranslation();
  const [state, setState] = useState<State>("idle");
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  async function run() {
    if (state === "working" || state === "done") return;
    const controller = new AbortController();
    abort.current = controller;
    setState("working");
    try {
      const response = await fetch("/api/robot-check", { signal: controller.signal, headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("challenge");
      const token = await solveRobotChallenge((await response.json()) as RobotChallenge, controller.signal);
      if (controller.signal.aborted) return;
      if (!token) throw new Error("unsolved");
      setState("done");
      onToken(token);
    } catch {
      if (!controller.signal.aborted) setState("failed");
    }
  }

  const message = state === "failed" ? t("auth.robot.failed") : state === "done" ? undefined : error;
  return (
    <div className="flex flex-col gap-1.5">
      <label className={`flex min-h-[50px] cursor-pointer items-center gap-3 rounded-md border bg-surface px-3 ${message ? "border-danger" : "border-border"}`}>
        {state === "working" ? (
          <SpinnerIcon aria-hidden="true" className="size-5 shrink-0 animate-spin text-action" />
        ) : null}
        <input
          type="checkbox"
          checked={state === "done"}
          onChange={() => void run()}
          aria-invalid={message ? true : undefined}
          aria-describedby={message ? "robot-check-error" : undefined}
          className={state === "working" ? "sr-only" : "size-5 shrink-0 accent-[var(--color-action)]"}
        />
        <span className="flex-1 text-sm font-bold text-text" aria-live="polite">
          {t(state === "working" ? "auth.robot.working" : "auth.robot.label")}
        </span>
        <ShieldIcon aria-hidden="true" className="size-5 shrink-0 text-text-muted" />
      </label>
      {message ? <p id="robot-check-error" role="alert" className="text-sm font-bold text-danger">{message}</p> : null}
    </div>
  );
}
