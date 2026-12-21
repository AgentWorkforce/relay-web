// Demo 3, beat 5: the picker inside the Orchestrator's task card – Agent, Model, Runs on, the same fields as the
// web's "Assign agent", set to Claude Code, Claude Sonnet, This Mac. No heading: the card names the task.
import { useState } from "react";
import { HarnessLogo } from "../../operator/WeekPanel";
import { MACHINES } from "../model";
import { Select } from "../parts";
import { AGENTS, MODELS_FOR } from "./todos-data";

type Agent = (typeof AGENTS)[number];
export type Choice = { agent: Agent; model: string; machine: string };

/** Agent, Model, Runs on – set to Claude Code, Claude Sonnet, This Mac */
export function usePick() {
  const here = MACHINES.find((m) => m.here)!;
  const [agent, setAgent] = useState<Agent>("Claude Code");
  const [model, setModel] = useState<string>("Claude Sonnet");
  const [machine, setMachine] = useState<string>(here.id);
  const choice: Choice = { agent, model, machine };
  const rows = (
    <>
      <dt>Agent</dt>
      <dd>
        <Select label="Agent" align="start" value={agent} options={[...AGENTS]} icon={(a) => <HarnessLogo source={a === "Claude Code" ? "claude" : a.toLowerCase()} />} onChange={(a) => (setAgent(a), !MODELS_FOR[a].includes(model) && setModel(MODELS_FOR[a][0]))} />
      </dd>
      <dt>Model</dt>
      <dd>
        <Select label="Model" align="start" value={model} options={[...MODELS_FOR[agent]]} onChange={setModel} />
      </dd>
      <dt>Runs on</dt>
      <dd>
        <Select
          label="Runs on"
          align="start"
          value={machine}
          options={MACHINES.map((m) => ({ value: m.id, label: m.here ? `This Mac (${m.name})` : m.name }))}
          onChange={setMachine}
        />
      </dd>
    </>
  );
  return { choice, rows };
}
