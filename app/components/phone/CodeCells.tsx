import { useId, useRef, useState } from "react";
import { CODE_LENGTH, codeDigits } from "~/features/auth/otp";

/** A single native OTP input with six visual cells. The caret belongs to the browser. */
export function CodeCells({ value, onChange, invalid, disabled, label }: {
  value: string; onChange: (v: string) => void; invalid?: boolean; disabled?: boolean; label: string;
}) {
  const id = useId();
  const [composition, setComposition] = useState<string | null>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const composing = useRef(false);

  function commit(input: HTMLInputElement) {
    const digits = codeDigits(input.value);
    const position = codeDigits(input.value.slice(0, input.selectionStart ?? input.value.length)).length;
    if (input.value !== digits) {
      input.value = digits;
      input.setSelectionRange(position, position);
    }
    setCaret(position);
    onChange(digits);
  }

  return (
    <div className="relative mx-auto grid w-fit max-w-full grid-cols-6 gap-1.5 sm:gap-2" dir="ltr">
      <input
        id={id}
        name="one-time-code"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        spellCheck={false}
        aria-label={label}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        value={composition ?? value}
        onChange={(event) => {
          if (composing.current) setComposition(event.currentTarget.value);
          else commit(event.currentTarget);
        }}
        onCompositionStart={() => { composing.current = true; }}
        onCompositionEnd={(event) => {
          composing.current = false;
          setComposition(null);
          commit(event.currentTarget);
        }}
        onPaste={(event) => {
          const text = event.clipboardData.getData("text");
          const pasted = codeDigits(text);
          event.preventDefault();
          if (!pasted) return;
          const input = event.currentTarget;
          if (pasted.length === CODE_LENGTH) input.setRangeText(pasted, 0, input.value.length, "end");
          else input.setRangeText(pasted, input.selectionStart ?? 0, input.selectionEnd ?? 0, "end");
          commit(input);
        }}
        onClick={(event) => {
          const input = event.currentTarget;
          const { left, width } = input.getBoundingClientRect();
          const cell = Math.floor((event.clientX - left) * CODE_LENGTH / width);
          if (event.detail === 1 && cell >= 0 && cell < CODE_LENGTH) {
            input.setSelectionRange(cell, cell + 1);
            setCaret(input.selectionStart);
          }
        }}
        onFocus={(event) => setCaret(event.currentTarget.selectionStart)}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        onBlur={() => setCaret(null)}
        className="absolute inset-0 z-10 size-full min-w-0 cursor-text appearance-none border-0 bg-transparent p-0 text-base text-transparent caret-transparent outline-none selection:bg-transparent"
      />
      {Array.from({ length: CODE_LENGTH }, (_, index) => {
        const digit = value[index];
        const active = caret != null && index === Math.min(caret, CODE_LENGTH - 1);
        return (
          <span
            key={index}
            aria-hidden="true"
            className={[
              "num pointer-events-none grid size-10 place-items-center rounded-md border-2 text-lg font-extrabold sm:size-12",
              invalid ? "border-danger bg-danger-soft" : digit ? "border-primary bg-surface-tint" : "border-border bg-surface",
              active ? "shadow-focus" : "",
              disabled ? "opacity-60" : "",
            ].join(" ")}
          >{digit}</span>
        );
      })}
    </div>
  );
}
