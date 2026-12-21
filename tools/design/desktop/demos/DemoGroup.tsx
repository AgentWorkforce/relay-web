// One demo in the dev bar: just its name and a small arrow; the arrow slides its steps out to the right
// and back in. Closed by default; several can be open; which ones are open survives a reload.
import { useId, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";

const KEY = "agent-relay.workbench.desktop-demo-open";

function readOpen(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function DemoGroup({ name, title, children }: { name: string; title: string; children: ReactNode }) {
  const [open, setOpen] = useState(() => readOpen().includes(name));
  const steps = useId();
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try {
      const rest = readOpen().filter((n) => n !== name);
      localStorage.setItem(KEY, JSON.stringify(next ? [...rest, name] : rest));
    } catch {
      // Storage blocked: open for this visit only
    }
  };
  return (
    <div className="dk-datatoggle dk-demo1" role="group" aria-label={`${name}: ${title}`} data-open={open || undefined}>
      <button type="button" className="dk-demo1__toggle" aria-expanded={open} aria-controls={steps} title={title} onClick={toggle}>
        {name}
        <ChevronRight size={14} aria-hidden="true" />
      </button>
      {/* Closed: no width, and out of the tab order (inert) */}
      <div className="dk-demo1__steps" id={steps} inert={!open}>
        <div className="dk-demo1__inner">{children}</div>
      </div>
    </div>
  );
}
