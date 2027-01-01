// The owner's "Needs your input" inbox (Control's GET delegates/inbox): the
// questions and approval requests the signed-in person's own agents are
// waiting on in the current workspace, in severity order. Questions are
// answered here; approval requests open their decision page, the same one
// the agent's approve link points to. Item text is agent-provided data.
import { useEffect, useState } from "react";
import { getAccount, SignedOut } from "../api/client";
import { loginHref, redirectBrowser } from "../app-path";
import { useLoad } from "../sessions/use-load";
import { Badge, Button, ButtonLink, Card, CardContent, CardDescription, CardHeader, CardTitle, PageSurface } from "../shell/ui";
import {
  approvalHref,
  approvalsApi,
  ApprovalsSignedOut,
  conditionsText,
  type InboxItem,
  type InboxQuestion,
  type Severity,
} from "./api";

const SEVERITY_BADGE: Record<Severity, "danger" | "warning" | "default"> = {
  blocking: "danger",
  urgent: "warning",
  normal: "default",
};

export function InboxPage() {
  const [attempt, setAttempt] = useState(0);
  const account = useLoad(`approvals-account:${attempt}`, getAccount);
  useEffect(() => {
    if (account.error instanceof SignedOut) redirectBrowser(loginHref());
  }, [account.error]);
  if (account.error)
    return (
      <PageSurface>
        <p role="alert">
          {account.error instanceof SignedOut ? "Taking you to sign in…" : "Could not load your workspace."}
        </p>
        <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>
          Retry
        </Button>
      </PageSurface>
    );
  if (!account.data)
    return (
      <PageSurface>
        <p role="status">Loading your workspace…</p>
      </PageSurface>
    );
  const workspace = account.data.currentWorkspace;
  if (!workspace)
    return (
      <PageSurface>
        <h1 className="text-2xl font-semibold">Needs your input</h1>
        <p>Choose a workspace to see what your agents are waiting on.</p>
      </PageSurface>
    );
  return <WorkspaceInbox key={`${account.data.user.id}:${workspace.id}`} workspace={workspace} />;
}

function WorkspaceInbox({ workspace }: { workspace: { id: string; name: string } }) {
  const [attempt, setAttempt] = useState(0);
  const inbox = useLoad(`approvals-inbox:${workspace.id}:${attempt}`, (signal) =>
    approvalsApi.inbox(workspace.id, signal),
  { keepPrevious: true });
  useEffect(() => {
    if (inbox.error instanceof ApprovalsSignedOut) redirectBrowser(loginHref());
  }, [inbox.error]);
  const reload = () => setAttempt((n) => n + 1);
  const items = inbox.data?.items ?? [];

  return (
    <PageSurface>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Needs your input</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Questions and approval requests your agents are waiting on in {workspace.name}. What an agent wrote is
            not verified.
          </p>
        </div>
        <Button variant="outline" onClick={reload} disabled={inbox.loading}>
          Refresh
        </Button>
      </div>
      {inbox.error && !(inbox.error instanceof ApprovalsSignedOut) && (
        <p role="alert" className="mb-4 text-sm text-[var(--status-danger)]">
          {inbox.error.message}
        </p>
      )}
      {!inbox.data && !inbox.error && <p role="status">Loading…</p>}
      {inbox.data && inbox.data.unreadable > 0 && (
        <p role="alert" className="mb-4 text-sm text-[var(--status-danger)]">
          {inbox.data.unreadable === 1
            ? "1 request waiting for you couldn’t be shown here."
            : `${inbox.data.unreadable} requests waiting for you couldn’t be shown here.`}{" "}
          Open the Agent Relay app to see it, or reload to try again.
        </p>
      )}
      {inbox.data && items.length === 0 && inbox.data.unreadable === 0 && (
        <p role="status" className="text-sm text-[var(--text-secondary)]">
          Nothing is waiting for you.
        </p>
      )}
      {items.length > 0 && (
        <ul className="flex flex-col gap-4" aria-label="Waiting for you">
          {items.map((item) => (
            <li key={item.request_id}>
              <InboxCard item={item} workspace={workspace.id} onDone={reload} />
            </li>
          ))}
        </ul>
      )}
      {inbox.data?.truncated && (
        <p className="mt-4 text-sm text-[var(--text-secondary)]">
          More items are waiting than are shown. Decide these to see the rest.
        </p>
      )}
    </PageSurface>
  );
}

function InboxCard({ item, workspace, onDone }: { item: InboxItem; workspace: string; onDone: () => void }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={SEVERITY_BADGE[item.severity ?? "normal"]}>{item.severity ?? "normal"}</Badge>
          <CardTitle>{item.kind === "question" ? "Question" : "Approval request"}</CardTitle>
        </div>
        <CardDescription>
          {item.kind === "approval" && item.delegatee
            ? <>Filed by @{item.requester.name} for {item.delegatee.address}</>
            : <>From @{item.requester.name}</>}
          {item.kind === "approval" && item.environment && <>{" · "}{item.environment}</>}
          {item.expires_at && (
            <>
              {" · "}
              {item.kind === "question" ? "answer" : "decide"} before{" "}
              <time dateTime={item.expires_at}>{new Date(item.expires_at).toLocaleString()}</time>
            </>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {item.kind === "question" ? (
          <QuestionForm question={item} workspace={workspace} onDone={onDone} />
        ) : (
          <div className="flex flex-col gap-3">
            <ul className="flex flex-col gap-1 text-sm" aria-label="Requested actions">
              {item.actions.map((action, index) => {
                const only = conditionsText(action.conditions);
                return (
                  <li key={index}>
                    <span className="font-medium">{action.class.replaceAll("_", " ")}</span>{" "}
                    <span className="break-all font-mono">{action.target}</span>
                    {only && <span className="text-[var(--text-secondary)]"> · {only}</span>}
                  </li>
                );
              })}
            </ul>
            {item.note && <p className="break-words text-sm">Reason (not verified): {item.note}</p>}
            <div>
              <ButtonLink href={approvalHref(workspace, item.request_id)}>Review and decide</ButtonLink>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function QuestionForm({ question, workspace, onDone }: { question: InboxQuestion; workspace: string; onDone: () => void }) {
  const [answer, setAnswer] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [answered, setAnswered] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = `answer-${question.request_id}`;
  const choices = question.choices;
  // Free text goes only where Control takes it: a free-text question, or a
  // structured one that allows another answer.
  const typing = !choices || question.allow_other;
  const text = answer.trim();
  const ready = choices ? picked.length > 0 || (question.allow_other && text.length > 0) : text.length > 0;

  function pick(choiceId: string) {
    setError(null);
    if (question.multi_select) {
      setPicked((current) => (current.includes(choiceId) ? current.filter((idPicked) => idPicked !== choiceId) : [...current, choiceId]));
      return;
    }
    // One answer on a single-choice question: a pick replaces typed text.
    setPicked([choiceId]);
    setAnswer("");
  }

  function type(value: string) {
    setError(null);
    setAnswer(value);
    if (choices && !question.multi_select && value.trim()) setPicked([]);
  }

  async function submit() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      await approvalsApi.answer(
        workspace,
        question.request_id,
        choices
          ? {
              // Control binds the IDs in the question's order.
              choice_ids: choices.filter((choice) => picked.includes(choice.id)).map((choice) => choice.id),
              ...(question.allow_other && text ? { answer: text } : {}),
            }
          : { answer: text },
      );
      // Stays answered while the list reloads, so it can't be sent twice.
      setAnswered(true);
      onDone();
    } catch (reason) {
      if (reason instanceof ApprovalsSignedOut) redirectBrowser(loginHref());
      else setError(reason instanceof Error ? reason.message : "That didn’t go through. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (answered)
    return (
      <div className="flex flex-col gap-3">
        <p className="whitespace-pre-wrap break-words text-sm">{question.question}</p>
        <p role="status" className="text-sm text-[var(--text-secondary)]">
          Answered. @{question.requester.name} gets your answer when it next checks.
        </p>
      </div>
    );
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <p className="whitespace-pre-wrap break-words text-sm">{question.question}</p>
      {choices && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">{question.multi_select ? "Pick one or more" : "Pick one"}</legend>
          {choices.map((choice) => {
            const inputId = `${id}-${choice.id}`;
            return (
              <label
                key={choice.id}
                htmlFor={inputId}
                className="flex cursor-pointer items-start gap-2 rounded-md border border-[var(--border-default)] p-2 text-sm"
              >
                <input
                  id={inputId}
                  type={question.multi_select ? "checkbox" : "radio"}
                  name={id}
                  value={choice.id}
                  checked={picked.includes(choice.id)}
                  onChange={() => pick(choice.id)}
                  className="mt-0.5"
                />
                <span className="flex flex-col">
                  <span className="break-words font-medium">{choice.label}</span>
                  {choice.description && (
                    <span className="break-words text-[var(--text-secondary)]">{choice.description}</span>
                  )}
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      {typing && (
        <>
          <label htmlFor={id} className="text-sm font-medium">
            {choices ? (question.multi_select ? "Add your own answer (optional)" : "Or type your own answer") : "Your answer"}
          </label>
          <textarea
            id={id}
            value={answer}
            maxLength={4000}
            rows={3}
            onChange={(event) => type(event.target.value)}
            className="w-full rounded-md border border-[var(--border-default)] bg-transparent p-2 text-sm"
          />
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-[var(--status-danger)]">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" disabled={busy || !ready}>
          {busy ? "Sending…" : "Send answer"}
        </Button>
      </div>
    </form>
  );
}
