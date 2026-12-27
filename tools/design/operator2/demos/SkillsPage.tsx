// Demo 5 – the Skills page (web, beat 3), in the side menu in Demo mode only: how the team uses its skills this week,
// and a page for each. Not a repository – the skills live in Git. Heads, rows, faces and the list of sessions are the
// cost pages'. Data: ./skills-data.ts.
import { ChevronRight } from "lucide-react";
import type { Go } from "../App";
import { PageHead } from "../PageHead";
import { Faces } from "../GroupPage";
import { faceOf } from "../brands";
import { SessionList } from "./cost-parts";
import { GAP, skillOf, skillsByUse, useOfSkill, type Skill } from "./skills-data";
import "../report.css";
import "./cost.css";
import "./skills.css";

/** The header's breadcrumb below Skills */
export const skillCrumb = (id: string | undefined) => skillOf(id)?.name;

const openGap = (go: Go) => () => go({ page: "cost", id: `${GAP.workstream}:${GAP.session.id}` });

export function SkillsDemo({ id, go }: { id?: string; go: Go }) {
  const skill = skillOf(id);
  return skill ? <SkillPage key={skill.name} skill={skill} go={go} /> : <SkillsOverview go={go} />;
}

function SkillsOverview({ go }: { go: Go }) {
  return (
    <div className="rp dc">
      <PageHead title="Skills" sub="What your team’s skills do, and which sessions used them this week." />
      <section className="sk-gap" aria-label="Would have helped">
        <h3 className="sk-label">Would have helped</h3>
        <button type="button" className="dc-row sk-gaprow" onClick={openGap(go)}>
          <span className="sk-skill">
            <span className="sk-name">{GAP.skill}</span>
            <span className="dc-note">Not loaded in {GAP.session.title}</span>
          </span>
          <ChevronRight size={16} aria-hidden="true" className="dc-go" />
        </button>
      </section>
      <section className="v2-section" aria-label="All skills">
        <div className="dc-cols dc-cols--skill" aria-hidden="true">
          <span>Skill</span>
          <span>People</span>
          <span className="dc-num">Sessions</span>
          <span />
        </div>
        <ul className="dc-rows">
          {skillsByUse().map(({ skill, sessions, people }) => (
            <li key={skill.name}>
              <button type="button" className="dc-row dc-row--skill" onClick={() => go({ page: "skills", id: skill.name })}>
                <span className="sk-skill">
                  <span className="sk-name">{skill.name}</span>
                  <span className="dc-note">{skill.about}</span>
                </span>
                <span className="sk-people">{people.length > 0 && <Faces members={people.map((name) => ({ name }))} />}</span>
                {sessions.length ? <span className="dc-num o2-num">{sessions.length}</span> : <span className="dc-num dc-note sk-none">Not used this week</span>}
                <ChevronRight size={16} aria-hidden="true" className="dc-go" />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function SkillPage({ skill, go }: { skill: Skill; go: Go }) {
  const { sessions, workstream } = useOfSkill(skill);
  const s = GAP.session;
  return (
    <div className="rp dc">
      <PageHead title={skill.name} sub={skill.about} />
      <section className="v2-section" aria-label="Instruction">
        <h3 className="v2-h">Instruction</h3>
        <p className="sk-quote">“{skill.instruction}”</p>
      </section>
      {skill.name === GAP.skill && (
        <section className="sk-gap" aria-label="Would have helped">
          <h3 className="sk-label">Would have helped</h3>
          <button type="button" className="dc-row sk-gaprow" onClick={openGap(go)}>
            <span className="dc-session">
              <img className="dc-face" src={faceOf(s.person)} alt="" />
              <span className="dc-session__text">
                <span className="dc-name">
                  <span className="dc-repo">{s.repo}</span>
                  {s.title}
                </span>
                <span className="dc-note">{s.person}</span>
              </span>
            </span>
            <ChevronRight size={16} aria-hidden="true" className="dc-go" />
          </button>
        </section>
      )}
      <section className="v2-section" aria-label="Sessions this week">
        <div className="v2-section__head">
          <h3 className="v2-h">
            Sessions this week {sessions.length > 0 && <span className="v2-h__total">{sessions.length}</span>}
          </h3>
        </div>
        {workstream && sessions.length ? <SessionList w={workstream} list={sessions} go={go} /> : <p className="sk-quote o2-muted">Not used this week</p>}
      </section>
    </div>
  );
}
