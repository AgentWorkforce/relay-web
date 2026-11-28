// The live view: past collisions played back one after another, as the detector would have seen them – the
// first agent at work, the second one's request arriving, and the warning (or the miss). Everything shown is
// in the file; only the speed is made up, and the page says so.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pause, Play, ShieldCheck, TriangleAlert } from "lucide-react";
import { inOrder, timeToAct, type Incident, type Side } from "../overlap-data/contract";

const SCENE_MS = 7200;
const STOP = new Set("the a an and or of to in for on with is are was be by this that it so its their them each one once add fix make after before when then goes want need".split(" "));
const words = (s: string) => new Set((s.toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) ?? []).map((w) => w.replace(/s$/, "")).filter((w) => !STOP.has(w)));
const first = (name: string) => (/^Engineer \d+$/.test(name) ? name : name.split(" ")[0]!);
const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
export const ago = (ms: number) => (ms < 3_600_000 ? `${Math.max(1, Math.round(ms / 60_000))} min` : ms < 172_800_000 ? `${Math.round(ms / 3_600_000)} h` : `${Math.round(ms / 86_400_000)} days`);

/** The text with the words both sides share marked */
function Marked({ text, shared, shown = 1 }: { text: string; shared: Set<string>; shown?: number }) {
  const cut = text.slice(0, Math.ceil(text.length * shown));
  return <>{cut.split(/(\s+)/).map((part, k) => (shared.has(part.toLowerCase().replace(/[^a-z0-9-]/g, "").replace(/s$/, "")) ? <mark key={k}>{part}</mark> : part))}{shown < 1 && <span className="lv-caret" aria-hidden="true" />}</>;
}

function AgentCard({ side, tone, status, children }: { side: Side; tone: "a" | "b"; status: ReactNode; children: ReactNode }) {
  return (
    <article className="lv-card" data-tone={tone}>
      <header>
        <span className="lv-avatar" aria-hidden="true">{first(side.person).slice(0, 2)}</span>
        <span><b>{first(side.person)}'s agent</b><small>{status}</small></span>
      </header>
      <p className="lv-brief">{children}</p>
    </article>
  );
}

export function LiveFeed({ items, synthetic }: { items: Incident[]; synthetic: boolean }) {
  const scenes = useMemo(() => [...items].sort((a, b) => Date.parse(a.harmAt) - Date.parse(b.harmAt)).slice(-14), [items]);
  const [n, setN] = useState(0);
  const [t, setT] = useState(() => (calm() ? 1 : 0));
  const [playing, setPlaying] = useState(() => !calm());
  const frame = useRef(0);
  const clock = useRef(t);
  useEffect(() => {
    if (!playing || !scenes.length) return;
    let last: number | null = null;
    const step = (now: number) => {
      const d = last === null ? 0 : (now - last) / SCENE_MS;
      last = now;
      let v = clock.current + d;
      if (v >= 1) {
        v = 0;
        setN((k) => (k + 1) % scenes.length);
      }
      clock.current = v;
      setT(v);
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame.current);
  }, [playing, scenes.length]);
  const i = scenes[n % Math.max(1, scenes.length)];
  if (!i) return null;
  const [a, b] = inOrder(i);
  const warned = i.flaggedAt !== null;
  const textA = a.brief ?? a.title;
  const textB = b.brief ?? b.title;
  const shared = new Set([...words(textA)].filter((w) => words(textB).has(w)));
  const files = i.sharedFiles ?? [];
  const before = scenes.slice(0, n);
  const caught = before.filter((x) => x.flaggedAt !== null).length + (warned && t > 0.55 ? 1 : 0);
  const missed = before.filter((x) => x.flaggedAt === null).length + (!warned && t > 0.55 ? 1 : 0);
  const gap = Math.max(0, Date.parse(b.start) - Date.parse(a.start));
  const act = timeToAct(i);
  return (
    <section className="lv" aria-label="Live replay">
      <header className="lv-top">
        <span className="lv-live"><i aria-hidden="true" /> Replaying past work</span>
        <span className="lv-count" data-tone="good"><b>{caught}</b> caught</span>
        <span className="lv-count"><b>{missed}</b> missed</span>
        <span className="lv-note">{synthetic ? "Invented team" : "Real collisions, names hidden"} · sped up</span>
        <button type="button" data-slot="cx-btn" className="cx-btn" onClick={() => setPlaying(!playing)}>{playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}{playing ? "Pause" : "Play"}</button>
      </header>
      <div className="lv-stage" data-phase={t < 0.3 ? "one" : t < 0.55 ? "two" : "caught"} data-warned={warned || undefined}>
        <AgentCard side={a} tone="a" status={`working for ${ago(gap)} · ${i.repo}`}><Marked text={textA} shared={warned && t > 0.55 ? shared : new Set()} /></AgentCard>
        <svg className="lv-link" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 20 C 35 20, 65 20, 100 20" pathLength={1} style={{ opacity: t > 0.5 ? 1 : 0, strokeDashoffset: t > 0.5 ? Math.max(0, 1 - (t - 0.5) / 0.08) : 1 }} />
        </svg>
        <div className="lv-b" style={{ opacity: t < 0.3 ? 0 : 1 }}>
          <AgentCard side={b} tone="b" status={a.person === b.person ? "another session, same person · just started" : "just started"}>
            <Marked text={textB} shared={warned && t > 0.55 ? shared : new Set()} shown={Math.min(1, Math.max(0, (t - 0.3) / 0.18))} />
          </AgentCard>
        </div>
      </div>
      <div className="lv-verdict" data-on={t > 0.55 || undefined} data-warned={warned || undefined} aria-live="polite">
        {t > 0.55 && (warned ? (
          <>
            <ShieldCheck size={22} aria-hidden="true" />
            <div>
              <b>Caught: {first(a.person)}'s agent is already on this</b>
              <span>
                Told {first(b.person)}'s agent {act ? `${ago(act)} before the work would have been thrown away` : "as its change opened"}
                {files.length > 0 && <> · same files: {files.slice(0, 3).map((f) => <code key={f}>{f.split("/").slice(-2).join("/")}</code>)}</>}
              </span>
              <span className="lv-actions" aria-hidden="true"><i>Hand it to {first(a.person)}</i><i>Work together</i><i>Carry on</i></span>
            </div>
          </>
        ) : (
          <>
            <TriangleAlert size={22} aria-hidden="true" />
            <div>
              <b>Missed: both changes went ahead</b>
              <span>Nothing in what was visible then gave it away. This one is counted against the detector.</span>
            </div>
          </>
        ))}
      </div>
      <ol className="lv-trail" aria-label="Earlier in the replay">
        {before.slice(-6).reverse().map((x) => (
          <li key={x.id} data-warned={x.flaggedAt !== null || undefined}>{inOrder(x).map((s) => first(s.person)).join(" × ")} · {x.flaggedAt !== null ? "caught" : "missed"}</li>
        ))}
      </ol>
    </section>
  );
}
