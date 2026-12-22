import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "./ui";

export function CopyButton({
  text,
  label,
  variant,
  autoFocus,
  fallbackLabel,
}: {
  text: string;
  label: string;
  variant: "default" | "outline";
  autoFocus?: boolean;
  /** For text shown nowhere else: names the field that offers it when copying fails. */
  fallbackLabel?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state !== "copied") return;
    const timer = setTimeout(() => setState("idle"), 2_000);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <>
      <Button
        variant={variant}
        size="sm"
        autoFocus={autoFocus}
        onClick={() =>
          // Absent on plain-HTTP self-hosted sites; the text then has to be selectable somewhere.
          void Promise.resolve()
            .then(() => navigator.clipboard.writeText(text))
            .then(() => setState("copied"), () => setState("failed"))
        }
      >
        {state === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        <span aria-live="polite">
          {state === "copied" ? "Copied" : state === "failed" ? "Couldn’t copy" : label}
        </span>
      </Button>
      {state === "failed" && fallbackLabel && (
        <textarea
          readOnly
          autoFocus
          aria-label={fallbackLabel}
          value={text}
          rows={5}
          onFocus={(event) => event.currentTarget.select()}
          className="order-last basis-full w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30"
        />
      )}
    </>
  );
}
