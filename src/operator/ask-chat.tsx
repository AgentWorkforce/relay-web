import { useEffect, useRef, useState, type FormEvent } from "react";
import { SignedOut } from "../api/client";
import { loginHref, redirectBrowser } from "../app-path";
import { appPath } from "../app-path";
import { sessionHref } from "../sessions/route";

/** A cited session without its source opens the session resolver, which looks the source up. */
const resolverHref = (sessionId: string, workspaceId: string) =>
  `${appPath()}?${new URLSearchParams({ session: sessionId, workspace: workspaceId })}`;
import { Button } from "../shell/ui";
import { askSkip, type ChatMessage, type SkipAnswer } from "./skip-api";

type Turn = { question: string; answer: SkipAnswer };
export function AskChat({ workspaceId, workspaceName, available = false }: { workspaceId: string; workspaceName: string; available?: boolean }) {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => { request.current?.abort(); request.current = null; }, [workspaceId]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const text = question.trim();
    if (!available || !text || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPendingQuestion(text);
    setError(null);
    const timer = setTimeout(() => controller.abort(), 120_000);
    const messages: ChatMessage[] = turns.flatMap(turn => [{ role: "user", content: turn.question }, { role: "assistant", content: turn.answer.message }]);
    try {
      const answer = await askSkip(workspaceId, [...messages, { role: "user", content: text }], controller.signal);
      if (!controller.signal.aborted) { setTurns(previous => [...previous, { question: text, answer }]); setQuestion(""); }
    } catch (failure) {
      if (request.current !== controller) return;
      if (failure instanceof SignedOut) redirectBrowser(loginHref());
      else setError(controller.signal.aborted ? "The answer was stopped or timed out. No completed answer is available." : failure instanceof Error ? failure.message : "Skip could not answer. Try again later.");
    } finally {
      clearTimeout(timer);
      if (request.current === controller) { request.current = null; setPendingQuestion(null); }
    }
  }
  function clear() { request.current?.abort(); request.current = null; setTurns([]);setError(null);setQuestion("");setPendingQuestion(null); }
  return <section className="operator-ask" aria-label="Ask Skip">
    <div className="operator-section-heading"><h2>Ask Skip</h2><Button variant="ghost" onClick={clear}>New conversation</Button></div>
    <p>Ask about recorded work in {workspaceName}. Skip looks up evidence within your authorized workspace.</p>
    <p className="operator-note">This conversation stays in memory while this view is open. A dedicated Skip per customer is not provisioned by this view.</p>
    {!available && <p role="status" className="operator-notice">Skip chat is not available on this backend yet. Workspace routing and access must be verified before you can ask.</p>}
    {!turns.length && !pendingQuestion && <div className="operator-suggestions">{["What work has moved forward recently?", "What needs attention in this workspace?", "Summarize the recorded work this week."].map(text => <button key={text} onClick={() => setQuestion(text)}>{text}</button>)}</div>}
    <div aria-label="Conversation">{turns.map((turn,i) => <article className="operator-turn" key={i}><p className="operator-question"><b>You</b>{turn.question}</p><div className="operator-answer"><b>Skip</b><p>{turn.answer.message}</p>{turn.answer.references.length > 0 && <div className="operator-references"><h3>Supporting sessions</h3><ul>{turn.answer.references.map((reference,j) => <li key={j}>{reference.source ? <a href={sessionHref(reference.sessionId, reference.source, null, null, workspaceId)}>{reference.title || `Supporting session ${j + 1}`}</a> : <a href={resolverHref(reference.sessionId, workspaceId)}>{reference.title || `Supporting session ${j + 1}`}</a>}</li>)}</ul></div>}{turn.answer.toolCalls.some(tool => tool.status === "failed") && <p className="operator-note">Some evidence lookups failed. Read the answer with that gap in mind.</p>}{turn.answer.actions.length > 0 && <div className="operator-proposals"><h3>Suggested messages · not sent</h3><p className="operator-note">Review and send through your existing agent conversation. This view cannot dispatch these proposals.</p>{turn.answer.actions.map((action,j) => <blockquote key={j}>{action.message}</blockquote>)}</div>}</div></article>)}</div>
    {pendingQuestion && <div role="status" className="operator-notice"><p>{pendingQuestion}</p><p>Skip is looking up the workspace’s recorded evidence…</p><Button variant="ghost" onClick={() => request.current?.abort()}>Stop waiting</Button></div>}
    {error && <p role="alert" className="operator-notice">{error}</p>}
    <form onSubmit={submit}><label>Question<textarea value={question} onChange={event => setQuestion(event.target.value)} maxLength={12_000} rows={3} placeholder="Ask about your agents’ recorded work" disabled={!available || pendingQuestion !== null} /></label><div className="operator-section-heading"><p className="operator-note">{turns.length >= 20 ? "Start a new conversation to continue." : "Answers may be incomplete. Inspect the supporting evidence."}</p><Button type="submit" disabled={!available || !question.trim() || pendingQuestion !== null || turns.length >= 20}>Ask Skip</Button></div></form>
  </section>;
}
