// The parts the cost pages (./CostDemo.tsx) and the Skills pages (./SkillsPage.tsx) share: values side by side,
// the cost bar, and a list of sessions by cost whose rows open the session's own page.
import { useState, type ReactNode } from "react";
import { ChevronRight, TriangleAlert } from "lucide-react";
import type { Go } from "../App";
import { faceOf } from "../brands";
import { HarnessLogo } from "../../operator/WeekPanel";
import { est, type DemoSession, type Workstream } from "./cost-data";
import "./cost.css";

/** Values side by side, each group set apart by a thin vertical line – one look on all three demo pages */
export function Meta({ items }: { items: ReactNode[] }) {
  return (
    <span className="dc-meta">
      {items.map((x, i) => (
        <span key={i} className="dc-meta__item">
          {x}
        </span>
      ))}
    </span>
  );
}

export const Track = ({ value, top, hot }: { value: number; top: number; hot?: boolean }) => (
  <span className="v2-models__track" aria-hidden="true">
    <span style={{ width: `${(value / top) * 100}%`, background: hot ? "var(--dc-hot)" : undefined }} />
  </span>
);

/** A long list shows this many first */
const FIRST = 10;

/** Sessions of one workstream, the costliest first */
export function SessionList({ w, list, go }: { w: Workstream; list: DemoSession[]; go: Go }) {
  const [all, setAll] = useState(false);
  const top = list[0]!.cost;
  const shown = all ? list : list.slice(0, FIRST);
  return (
    <>
      <div className="dc-cols dc-cols--s" aria-hidden="true">
        <span>Session</span>
        <span />
        <span>Result</span>
        <span className="dc-num">Cost</span>
        <span />
      </div>
      <ul className="dc-rows">
        {shown.map((s) => {
          // A session stands out when something went wrong in it – it says what, instead of a number
          const hot = !!s.flag;
          return (
            <li key={s.id}>
              <button type="button" className="dc-row dc-row--s" data-hot={hot || undefined} onClick={() => go({ page: "cost", id: `${w.id}:${s.id}` })}>
                <span className="dc-session">
                  <img className="dc-face" src={faceOf(s.person)} alt="" />
                  <span className="dc-session__text">
                    <span className="dc-name">
                      <span className="dc-repo">{s.repo}</span>
                      {s.title}
                    </span>
                    <span className="dc-note">
                      <Meta
                        items={[
                          s.person,
                          <span key="m" className="dc-model">
                            <HarnessLogo source={s.harness} /> {s.model}
                          </span>,
                        ]}
                      />
                      {/* What went wrong gets its own line under who and which model */}
                      {s.flag && (
                        <span className="dc-flag">
                          <TriangleAlert size={12} aria-hidden="true" />
                          {s.flag}
                        </span>
                      )}
                    </span>
                  </span>
                </span>
                <Track value={s.cost} top={top} hot={hot} />
                <span className="dc-result">{s.result === "merged" ? "1 PR merged" : s.result === "review" ? "1 PR in review" : "–"}</span>
                <b className="dc-num o2-num">{est(s.cost)}</b>
                <ChevronRight size={16} aria-hidden="true" className="dc-go" />
              </button>
            </li>
          );
        })}
      </ul>
      {list.length > FIRST && (
        <button type="button" data-slot="gp-more" className="gp-showall" onClick={() => setAll((a) => !a)}>
          {all ? "Show fewer" : `Show all ${list.length}`}
        </button>
      )}
    </>
  );
}
