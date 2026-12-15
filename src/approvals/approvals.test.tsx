import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "../app";
import { ApprovalRequestPage } from "./ApprovalRequestPage";
import { approvalHref, approvalRoute } from "./api";

type Call = { method: string; path: string; body: Record<string, unknown> | undefined; init: RequestInit };
type Answer = { status: number; body: unknown };
let calls: Call[] = [];
let signedIn = true;
let read: () => Answer;
let decide: (body: Record<string, unknown>) => Answer;
let inbox: () => Answer;
let answer: (body: Record<string, unknown>) => Answer;

const REQUEST_ID = "apq_abcdef123456";
const QUESTION_ID = "huq_abcdef123456";
const REQUEST_PATH = `/cloud/api/v1/workspaces/w1/delegates/approval-requests/${REQUEST_ID}`;

const view = (over: Record<string, unknown> = {}) => ({
  request_id: REQUEST_ID,
  status: "pending",
  actions: [{ class: "pr_ops", target: "acme/web#7:comment", conditions: [{ type: "not_before", at: "2026-12-09T00:00:00Z" }] }],
  note: "Post the release note",
  single_use: true,
  severity: "urgent",
  requester: { agent_id: "a1", name: "builder" },
  approval_id: null,
  expires_at: "2099-12-10T12:00:00.000Z",
  created_at: "2026-12-10T11:00:00.000Z",
  decided_at: null,
  ...over,
});

beforeEach(() => {
  calls = [];
  signedIn = true;
  read = () => ({ status: 200, body: view() });
  decide = (body) =>
    body.decision === "approve"
      ? { status: 200, body: view({ status: "approved", approval_id: "apv_abcdef123456", decided_at: "2026-12-10T11:05:00.000Z" }) }
      : { status: 200, body: view({ status: "denied", decided_at: "2026-12-10T11:05:00.000Z" }) };
  inbox = () => ({
    status: 200,
    body: {
      items: [
        {
          kind: "question",
          request_id: QUESTION_ID,
          requester: { agent_id: "a2", name: "asker" },
          question: "Which branch?",
          severity: "blocking",
          status: "pending",
          answer: null,
          created_at: "2026-12-10T10:00:00.000Z",
          answered_at: null,
          expires_at: null,
        },
        { kind: "approval", ...view() },
        { kind: "something_new", request_id: "zzz" },
      ],
      truncated: false,
    },
  });
  answer = (body) => ({ status: 200, body: { request_id: QUESTION_ID, status: "answered", answer: body.answer } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const call: Call = {
        method: init.method ?? "GET",
        path: input,
        body: init.body ? JSON.parse(init.body as string) : undefined,
        init,
      };
      calls.push(call);
      let result: Answer = { status: 404, body: { error: "not_found" } };
      if (input.startsWith("/cloud/api/auth/session")) {
        result = signedIn
          ? {
              status: 200,
              body: { authenticated: true, user: { id: "u1", name: "Owner" }, currentWorkspace: { id: "w1", name: "Primary" } },
            }
          : { status: 401, body: { authenticated: false } };
      } else if (!signedIn) {
        result = { status: 401, body: {} };
      } else if (input === REQUEST_PATH) {
        result = call.method === "POST" ? decide(call.body!) : read();
      } else if (input === "/cloud/api/v1/workspaces/w1/delegates/inbox?limit=200") {
        result = inbox();
      } else if (input === `/cloud/api/v1/workspaces/w1/delegates/inbox/questions/${QUESTION_ID}`) {
        result = answer(call.body!);
      }
      return new Response(JSON.stringify(result.body), { status: result.status });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

it("matches the approve link relay-control hands out", () => {
  expect(approvalRoute({ pathname: `/dashboard/approvals/${REQUEST_ID}`, search: "?workspace=w1" })).toEqual({
    requestId: REQUEST_ID,
    workspace: "w1",
  });
  expect(approvalRoute({ pathname: `/dashboard/approvals/${REQUEST_ID}/`, search: "" })).toEqual({
    requestId: REQUEST_ID,
    workspace: null,
  });
  expect(approvalRoute({ pathname: "/dashboard/approvals/", search: "" })).toBeNull();
  expect(approvalRoute({ pathname: "/dashboard/approvals/a/b", search: "" })).toBeNull();
  expect(approvalRoute({ pathname: "/", search: "" })).toBeNull();
  expect(approvalHref("w 1", REQUEST_ID)).toBe(`/dashboard/approvals/${REQUEST_ID}?workspace=w%201`);
});

it("routes /dashboard/approvals/<id>?workspace= to the decision page", async () => {
  window.history.replaceState(null, "", `/dashboard/approvals/${REQUEST_ID}?workspace=w1`);
  render(<App />);
  expect(await screen.findByRole("heading", { name: "Approval request" })).toBeInTheDocument();
  expect(await screen.findByText("acme/web#7:comment")).toBeInTheDocument();
});

it("keeps the approve deep link working while the inbox is off, without linking to the inbox", async () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { approvalsView: false };
  try {
    window.history.replaceState(null, "", `/dashboard/approvals/${REQUEST_ID}?workspace=w1`);
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Approval request" })).toBeInTheDocument();
    expect(await screen.findByText("acme/web#7:comment")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Everything waiting for you" })).toBeNull();
  } finally {
    delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
  }
});

it("#/approvals lands on Sessions while the inbox is off, and never reads the inbox", async () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { approvalsView: false };
  try {
    window.location.hash = "#/approvals";
    render(<App />);
    await waitFor(() => expect(window.location.hash).toBe(""));
    expect(screen.queryByRole("heading", { name: "Needs your input" })).toBeNull();
    window.location.hash = "#/approvals?x=1";
    await waitFor(() => expect(window.location.hash).toBe(""));
    expect(calls.some((call) => call.path.includes("/delegates/inbox"))).toBe(false);
  } finally {
    delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
  }
});

it("shows the exact actions and approves with a same-origin JSON POST", async () => {
  render(<ApprovalRequestPage requestId={REQUEST_ID} workspace="w1" />);
  const actions = await screen.findByRole("list", { name: "Requested actions" });
  expect(within(actions).getByText("pr ops")).toBeInTheDocument();
  expect(within(actions).getByText(/Only if not before/)).toBeInTheDocument();
  expect(screen.getByText(/Post the release note/)).toBeInTheDocument();
  expect(screen.getByText(/not verified/)).toBeInTheDocument();
  expect(screen.queryByRole("note")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(await screen.findByText(/You approved this/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
  const post = calls.find((call) => call.method === "POST")!;
  expect(post.path).toBe(REQUEST_PATH);
  expect(post.body).toEqual({ decision: "approve" });
  expect(post.init.credentials).toBe("same-origin");
  expect((post.init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
});

it("denies", async () => {
  render(<ApprovalRequestPage requestId={REQUEST_ID} workspace="w1" />);
  fireEvent.click(await screen.findByRole("button", { name: "Deny" }));
  expect(await screen.findByText(/You denied this/)).toBeInTheDocument();
  expect(calls.find((call) => call.method === "POST")!.body).toEqual({ decision: "deny" });
});

it("shows the current state when the request was already decided (409)", async () => {
  decide = () => ({ status: 409, body: { error: "This request was already decided", code: "decided", request: view({ status: "denied" }) } });
  render(<ApprovalRequestPage requestId={REQUEST_ID} workspace="w1" />);
  fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
  expect(await screen.findByText(/You denied this/)).toBeInTheDocument();
});

it("surfaces a policy refusal and keeps the request pending", async () => {
  decide = () => ({ status: 403, body: { error: "Delegation is off in this workspace", code: "not_enabled" } });
  render(<ApprovalRequestPage requestId={REQUEST_ID} workspace="w1" />);
  fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Delegation is off in this workspace");
  expect(screen.getByRole("button", { name: "Approve" })).toBeInTheDocument();
});

it("reads the request again when its deadline passes on an open page", async () => {
  let reads = 0;
  read = () =>
    ++reads === 1
      ? { status: 200, body: view({ expires_at: new Date(Date.now() + 50).toISOString() }) }
      : { status: 200, body: view({ status: "expired", decided_at: new Date().toISOString() }) };
  render(<ApprovalRequestPage requestId={REQUEST_ID} workspace="w1" />);
  expect(await screen.findByRole("button", { name: "Approve" })).toBeInTheDocument();
  expect(await screen.findByText(/expired before it was decided/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
  expect(reads).toBe(2);
});

it("drops the request when a 409's current state can't be read", async () => {
  decide = () => ({ status: 409, body: { error: "This request was already decided", code: "decided", request: { status: "approved" } } });
  render(<ApprovalRequestPage requestId={REQUEST_ID} workspace="w1" />);
  fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t be read");
  expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
});

it("goes to sign-in when the session ends before the deadline check", async () => {
  let reads = 0;
  read = () => {
    reads += 1;
    return reads === 1
      ? { status: 200, body: view({ expires_at: new Date(Date.now() + 50).toISOString() }) }
      : { status: 401, body: {} };
  };
  const navigate = vi.fn();
  render(<ApprovalRequestPage requestId={REQUEST_ID} workspace="w1" navigate={navigate} />);
  await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
  expect(reads).toBe(2);
});

it("keeps an approval made on the page when an older deadline read comes back pending", async () => {
  // Approve is clicked just before the browser's deadline; the deadline read
  // starts while the POST is in flight and answers pending after it.
  read = () => ({ status: 200, body: view({ expires_at: new Date(Date.now() + 200).toISOString() }) });
  let releasePost: (() => void) | null = null;
  let releaseRead: (() => void) | null = null;
  let gets = 0;
  const realFetch = globalThis.fetch as unknown as (input: string, init?: RequestInit) => Promise<Response>;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init: RequestInit = {}) => {
      if (input === REQUEST_PATH && init.method === "POST") await new Promise<void>((resolve) => (releasePost = resolve));
      if (input === REQUEST_PATH && (init.method ?? "GET") === "GET" && ++gets === 2)
        await new Promise<void>((resolve) => (releaseRead = resolve));
      return realFetch(input, init);
    }),
  );
  render(<ApprovalRequestPage requestId={REQUEST_ID} workspace="w1" />);
  fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
  await waitFor(() => expect(releaseRead).not.toBeNull());
  releasePost!();
  expect(await screen.findByText(/You approved this/)).toBeInTheDocument();
  releaseRead!();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.getByText(/You approved this/)).toBeInTheDocument();
  expect(screen.queryByText(/Checking whether it was decided/)).not.toBeInTheDocument();
});

it("does not re-read in a tight loop when Control still says pending past the browser's deadline", async () => {
  let reads = 0;
  read = () => {
    reads += 1;
    return { status: 200, body: view({ expires_at: new Date(Date.now() - 1_000).toISOString() }) };
  };
  render(<ApprovalRequestPage requestId={REQUEST_ID} workspace="w1" />);
  expect(await screen.findByText(/Checking whether it was decided/)).toBeInTheDocument();
  await new Promise((resolve) => setTimeout(resolve, 300));
  // The first load and one deadline check; the next waits RECHECK_MS.
  expect(reads).toBe(2);
  expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
});

it("shows an approval made elsewhere, not expiry, once the deadline passes", async () => {
  let reads = 0;
  read = () =>
    ++reads === 1
      ? { status: 200, body: view({ expires_at: new Date(Date.now() + 50).toISOString() }) }
      : { status: 200, body: view({ status: "approved", approval_id: "apv_abcdef123456" }) };
  render(<ApprovalRequestPage requestId={REQUEST_ID} workspace="w1" />);
  expect(await screen.findByText(/You approved this/)).toBeInTheDocument();
  expect(screen.queryByText(/expired before it was decided/)).not.toBeInTheDocument();
});

it("drops the request when the decision answers 404", async () => {
  decide = () => ({ status: 404, body: { error: "Not found", code: "not_found" } });
  render(<ApprovalRequestPage requestId={REQUEST_ID} workspace="w1" />);
  fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("does not exist, or it was not sent to you");
  expect(screen.queryByText("acme/web#7:comment")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
});

it("never offers a decision on a request it can't read completely", async () => {
  read = () => ({ status: 200, body: view({ actions: [] }) });
  render(<ApprovalRequestPage requestId={REQUEST_ID} workspace="w1" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t be read");
  expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
});

it("says nothing about a request that is not the viewer's (404)", async () => {
  read = () => ({ status: 404, body: { error: "Not found" } });
  render(<ApprovalRequestPage requestId={REQUEST_ID} workspace="w1" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("does not exist, or it was not sent to you");
  expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
});

it("refuses a malformed id without calling Control", async () => {
  render(<ApprovalRequestPage requestId="not-an-id" workspace="w1" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("does not exist");
  expect(calls.some((call) => call.path.includes("approval-requests"))).toBe(false);
});

it("falls back to the signed-in workspace when the link has none", async () => {
  render(<ApprovalRequestPage requestId={REQUEST_ID} workspace={null} />);
  expect(await screen.findByText("acme/web#7:comment")).toBeInTheDocument();
  expect(calls.some((call) => call.path === REQUEST_PATH)).toBe(true);
});

it("warns that hard-limit classes may still need a code owner's own go", async () => {
  read = () => ({ status: 200, body: view({ actions: [{ class: "deploy", target: "staging" }] }) });
  render(<ApprovalRequestPage requestId={REQUEST_ID} workspace="w1" />);
  expect(await screen.findByRole("note")).toHaveTextContent(/code owner’s own direct go/);
});

it("sends a signed-out person through sign-in and back to the same link", async () => {
  signedIn = false;
  window.history.replaceState(null, "", `/dashboard/approvals/${REQUEST_ID}?workspace=w1`);
  const navigate = vi.fn();
  render(<ApprovalRequestPage requestId={REQUEST_ID} workspace="w1" navigate={navigate} />);
  await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
  const target = new URL(navigate.mock.calls[0]![0] as string, "https://dash.test");
  expect(target.searchParams.get("next")).toBe(`/dashboard/approvals/${REQUEST_ID}?workspace=w1`);
  expect(calls.some((call) => call.path.includes("approval-requests"))).toBe(false);
});

it("lists the owner's inbox at #/approvals, answers a question and links approvals to their page", async () => {
  window.location.hash = "#/approvals";
  render(<App />);
  expect(await screen.findByRole("heading", { name: "Needs your input" })).toBeInTheDocument();
  const list = await screen.findByRole("list", { name: "Waiting for you" });
  // The unknown kind from a newer Control is skipped.
  expect(list.children).toHaveLength(2);
  expect(within(list).getByText("Which branch?")).toBeInTheDocument();
  expect(within(list).getByText(/decide before/)).toBeInTheDocument();
  const decideLink = within(list).getByRole("link", { name: "Review and decide" });
  expect(decideLink).toHaveAttribute("href", `/dashboard/approvals/${REQUEST_ID}?workspace=w1`);

  fireEvent.change(within(list).getByLabelText("Your answer"), { target: { value: "main" } });
  fireEvent.click(within(list).getByRole("button", { name: "Send answer" }));
  await waitFor(() =>
    expect(calls.find((call) => call.path.includes("/inbox/questions/"))?.body).toEqual({ answer: "main" }),
  );
  // Answered while the list reloads: the form is gone, so it can't be sent twice.
  expect(await within(list).findByText(/^Answered\./)).toBeInTheDocument();
  expect(within(list).queryByRole("button", { name: "Send answer" })).not.toBeInTheDocument();
  // The inbox is read again after an answer.
  await waitFor(() => expect(calls.filter((call) => call.path.includes("/delegates/inbox?")).length).toBe(2));
});

it("says when nothing is waiting", async () => {
  inbox = () => ({ status: 200, body: { items: [], truncated: false } });
  window.location.hash = "#/approvals";
  render(<App />);
  expect(await screen.findByText("Nothing is waiting for you.")).toBeInTheDocument();
});

it("never says nothing is waiting when a known item can't be read", async () => {
  inbox = () => ({
    status: 200,
    body: { items: [{ kind: "approval", request_id: REQUEST_ID }, { kind: "something_new" }], truncated: false },
  });
  window.location.hash = "#/approvals";
  render(<App />);
  expect(await screen.findByRole("alert")).toHaveTextContent("1 request waiting for you couldn’t be shown here.");
  expect(screen.queryByText("Nothing is waiting for you.")).not.toBeInTheDocument();
});

it("shows an expired question's refusal inline", async () => {
  answer = () => ({ status: 409, body: { error: "expired", message: "This question has expired" } });
  window.location.hash = "#/approvals";
  render(<App />);
  const list = await screen.findByRole("list", { name: "Waiting for you" });
  fireEvent.change(within(list).getByLabelText("Your answer"), { target: { value: "main" } });
  fireEvent.click(within(list).getByRole("button", { name: "Send answer" }));
  expect(await within(list).findByRole("alert")).toHaveTextContent("This question has expired");
});

it("lets the owner undo a keyboard decision and sends a later denial once", async () => {
  window.location.hash = "#/approvals";
  render(<App />);
  const card = await screen.findByRole("group", { name: "Approval from @builder" });
  vi.useFakeTimers();
  try {
    fireEvent.keyDown(card, { key: "ArrowRight" });
    fireEvent.click(screen.getByText("Undo"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls.filter(c => c.method === "POST")).toHaveLength(0);
    fireEvent.click(screen.getByText("← Deny"));
    await vi.advanceTimersByTimeAsync(4999);
    expect(calls.filter(c => c.method === "POST")).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls.filter(c => c.method === "POST").map(c => c.body)).toEqual([{ decision: "deny" }]);
  } finally {
    vi.useRealTimers();
  }
});

it("answers explicit yes/no prompts without a textarea", async () => {
  const original = inbox;
  inbox = () => {
    const result = original();
    (result.body as { items: { question: string }[] }).items[0].question = "Continue? (yes/no)";
    return result;
  };
  window.location.hash = "#/approvals";
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Yes" }));
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(calls.find(c => c.method === "POST")?.body).toEqual({ answer: "yes" });
});

it("springs back below 40%, cancels interrupted gestures and queues a right swipe", async () => {
  window.location.hash = "#/approvals";
  render(<App />);
  const card = await screen.findByRole("group", { name: "Approval from @builder" });
  card.setPointerCapture = vi.fn();
  vi.spyOn(card, "getBoundingClientRect").mockReturnValue({ width: 300 } as DOMRect);
  const start = { pointerId: 1, isPrimary: true, button: 0, clientX: 0, clientY: 0 };
  fireEvent.pointerDown(card, start);
  fireEvent.pointerUp(card, { ...start, clientX: 119 });
  expect(screen.queryByText("Undo")).toBeNull();
  fireEvent.pointerDown(card, start);
  fireEvent.pointerCancel(card, start);
  fireEvent.pointerUp(card, { ...start, clientX: 150 });
  expect(screen.queryByText("Undo")).toBeNull();
  fireEvent.pointerDown(card, start);
  fireEvent.pointerUp(card, { ...start, clientX: 120 });
  fireEvent.click(screen.getByText("Undo"));
  expect(calls.some(c => c.method === "POST")).toBe(false);
});

it.each(["merge", "deploy", "release", "destructive", "secret_change", "config_change", "prod", "unknown"])(
  "opens confirmation for a mixed %s request without queuing a write", async (action) => {
    const navigation = vi.spyOn(await import("../app-path"), "redirectBrowser").mockImplementation(() => {});
    try {
      inbox = () => ({ status: 200, body: { truncated: false, items: [{ kind: "approval", ...view({
        actions: [...view().actions, { class: action, target: "example" }],
      }) }] } });
      window.location.hash = "#/approvals";
      render(<App />);
      const card = await screen.findByRole("group", { name: "Approval from @builder" });
      fireEvent.keyDown(card, { key: "ArrowRight" });
      expect(navigation).toHaveBeenCalledWith(approvalHref("w1", REQUEST_ID));
      expect(screen.queryByText("Undo")).toBeNull();
      expect(calls.some(c => c.method === "POST")).toBe(false);
    } finally {
      navigation.mockRestore();
    }
  },
);

it("ArrowLeft supports Undo and sends one delayed denial", async () => {
  window.location.hash = "#/approvals";
  render(<App />);
  const card = await screen.findByRole("group", { name: "Approval from @builder" });
  const posts = () => calls.filter(call => call.method === "POST");
  vi.useFakeTimers();
  try {
    card.focus();
    fireEvent.keyDown(card, { key: "ArrowLeft" });
    expect(screen.getByText(/Denial sends/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await vi.advanceTimersByTimeAsync(6000);
    expect(posts()).toHaveLength(0);
    fireEvent.keyDown(card, { key: "ArrowLeft" });
    fireEvent.keyDown(card, { key: "ArrowLeft" });
    await vi.advanceTimersByTimeAsync(4999);
    expect(posts()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(posts()).toMatchObject([{ path: REQUEST_PATH, body: { decision: "deny" } }]);
    await vi.advanceTimersByTimeAsync(6000);
    expect(posts()).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

it.each(["Enter", "gated swipe left", "gated swipe right"])(
  "%s opens review without queuing or sending a decision",
  async (gesture) => {
    if (gesture !== "Enter") {
      inbox = () => ({ status: 200, body: { truncated: false, items: [{ kind: "approval", ...view({
        actions: [...view().actions, { class: "deploy", target: "example" }],
      }) }] } });
    }
    window.location.hash = "#/approvals";
    render(<App />);
    const card = await screen.findByRole("group", { name: "Approval from @builder" });
    const navigation = vi.spyOn(await import("../app-path"), "redirectBrowser").mockImplementation(() => {});
    vi.useFakeTimers();
    try {
      card.focus();
      if (gesture === "Enter") {
        fireEvent.keyDown(card, { key: "Enter" });
      } else {
        card.setPointerCapture = vi.fn();
        vi.spyOn(card, "getBoundingClientRect").mockReturnValue({ width: 300 } as DOMRect);
        const start = { pointerId: 1, isPrimary: true, button: 0, clientX: 150, clientY: 10 };
        const end = { ...start, clientX: gesture === "gated swipe left" ? 10 : 290 };
        fireEvent.pointerDown(card, start);
        fireEvent.pointerMove(card, end);
        expect(screen.getByText(gesture === "gated swipe left" ? "Deny" : "Approve")).toBeVisible();
        fireEvent.pointerUp(card, end);
      }
      expect(navigation).toHaveBeenCalledExactlyOnceWith(approvalHref("w1", REQUEST_ID));
      expect(screen.queryByText("Undo")).toBeNull();
      expect(calls.some(call => call.method === "POST")).toBe(false);
      await vi.advanceTimersByTimeAsync(6000);
      expect(screen.queryByText("Undo")).toBeNull();
      expect(calls.some(call => call.method === "POST")).toBe(false);
    } finally {
      vi.useRealTimers();
      navigation.mockRestore();
    }
  },
);

it("distinguishes an unverified note from session context and never guesses a session from the requester", async () => {
  window.location.hash = "#/approvals";
  render(<App />);
  const list = within(await screen.findByRole("list", { name: "Waiting for you" }));
  expect(list.getAllByText("Why")).toHaveLength(2);
  expect(list.getByText("Agent note (unverified): Post the release note")).toBeInTheDocument();
  expect(list.getAllByText(/No source session linked/)).toHaveLength(2);
  expect(list.getAllByRole("link").map(link => link.getAttribute("href"))).toEqual([approvalHref("w1", REQUEST_ID)]);
  expect(calls.some(call => call.path.includes("/sessions/"))).toBe(false);
});
