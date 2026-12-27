// Demo 5 – Skills and CLAUDE.md (web, beats 1 and 2): what shaped a session, under its cost steps. Grouped by result:
// on a quiet fill what would have helped, below it what was used; a click on a row shows its instruction. A skill's
// name leads to its page (./SkillsPage.tsx). Read only: adding the line is the desktop's part.
import { useId, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { Go } from "../App";
import { GAP, skillOf, usedIn, type Instruction } from "./skills-data";
import "./skills.css";

export function SessionSkills({ sessionId, go }: { sessionId: string; go: Go }) {
  const used = usedIn(sessionId);
  if (!used) return null;
  return (
    <section className="v2-section" aria-label="What shaped this session">
      <div className="v2-section__head">
        <h3 className="v2-h">What shaped this session</h3>
      </div>
      {sessionId === GAP.session.id && (
        <div className="sk-gap">
          <h4 className="sk-label">Would have helped</h4>
          <p className="sk-gap__head">
            <SkillName name={GAP.skill} go={go} />
            <span className="dc-note">Skill, not used</span>
          </p>
          <p>{GAP.text}</p>
          <code className="v2-mono">{GAP.line}</code>
        </div>
      )}
      <div>
        <h4 className="sk-label sk-label--rows">Used</h4>
        <ul className="dc-rows">
          {used.map((x) => (
            <UsedRow key={x.name} x={x} go={go} />
          ))}
        </ul>
      </div>
    </section>
  );
}

/** A skill's name leads to its page; CLAUDE.md is no skill and has none */
function SkillName({ name, go }: { name: string; go: Go }) {
  if (!skillOf(name)) return <span className="sk-name">{name}</span>;
  return (
    <button type="button" data-slot="sk-name" className="sk-name sk-name--link" onClick={() => go({ page: "skills", id: name })}>
      {name}
    </button>
  );
}

function UsedRow({ x, go }: { x: Instruction; go: Go }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li>
      <div className="dc-row sk-row">
        {/* Its click area is the whole row; only the name on top of it goes somewhere else */}
        <button type="button" data-slot="sk-toggle" className="sk-toggle" aria-label={`Instruction in ${x.name}`} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((o) => !o)}>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
        <SkillName name={x.name} go={go} />
        <span className="sk-did">{whole(x.did)}</span>
      </div>
      {open && (
        <dl id={id} className="sk-more">
          <dt>Instruction</dt>
          <dd>“{x.instruction}”</dd>
        </dl>
      )}
    </li>
  );
}

/** A region like eu-central-1 stays on one line */
const whole = (text: string) => text.split(/([a-z]+-[a-z]+-\d)/).map((part, i) => (i % 2 ? <span key={i} className="sk-whole">{part}</span> : part));
