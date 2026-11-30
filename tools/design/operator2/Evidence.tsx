// Why an overlap was flagged, as the signals that held – same place, close in time, a result that
// clashes – so it's visible why this is a real overlap and not just related work. Shared by the overlap
// page versions 3 and 4.
import { Check } from "lucide-react";
import type { Overlap } from "../operator/overlaps";
import { signalsOf } from "./overlaps2";

export function Evidence({ o }: { o: Overlap }) {
  return (
    <ul className="v2-evidence" aria-label="Why it was flagged">
      {signalsOf(o).map((s) => (
        <li key={s.label}>
          <Check size={14} aria-hidden="true" />
          <span>
            {s.label}
            {s.value && <code className="v2-evidence__value">{s.value}</code>}
          </span>
        </li>
      ))}
    </ul>
  );
}
