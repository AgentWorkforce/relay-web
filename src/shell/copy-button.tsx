import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "./ui";

export function CopyButton({
  text,
  label,
  variant,
  autoFocus,
}: {
  text: string;
  label: string;
  variant: "default" | "outline";
  autoFocus?: boolean;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state !== "copied") return;
    const timer = setTimeout(() => setState("idle"), 2_000);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <Button
      variant={variant}
      size="sm"
      autoFocus={autoFocus}
      onClick={() =>
        // Absent on plain-HTTP self-hosted sites; the field stays selectable.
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
  );
}
