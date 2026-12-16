import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PersonView } from "./PersonView";

afterEach(() => { vi.unstubAllGlobals(); });

it("refreshes from the latest tail when the final page arrives during send", async () => {
  const root = { id: "1", sender: "skip", text: "Root", thread_id: null,
    reply_to_message_id: null, reply_count: 2, last_reply_at: null };
  const reply = (id: string) => ({ ...root, id, thread_id: "1", reply_to_message_id: "1", text: "Reply " + id });
  let finish!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { finish = resolve; });
  const fetcher = vi.fn(async (url: string, options: RequestInit) => {
    if (options.method === "POST") return pending;
    if (url.endsWith("/roots")) return Response.json({ peer: "skip", messages: [root], earlier: null });
    const id = url.endsWith("after=3") ? "4" : url.endsWith("after=2") ? "3" : "2";
    return Response.json({ root, replies: [reply(id)], next_after: id === "2" ? "2" : null });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<PersonView account="person" hash="#/dm/team/skip" />);
  fireEvent.click(await screen.findByText("2 replies"));
  fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Reply 4" } });
  fireEvent.click(screen.getByText("Send reply"));
  fireEvent.click(screen.getByText("More replies"));
  await screen.findByText("Reply 3");
  finish(Response.json({ message: reply("4") }));
  await screen.findByText("3 replies");
  expect(await screen.findByText("Reply 4", { selector: "p" })).toBeTruthy();
  expect(fetcher.mock.calls.at(-1)?.[0]).toMatch(/after=3$/);
  expect(fetcher.mock.calls.filter(([, opts]) => opts.method === "POST")).toHaveLength(1);
});

it.each(["close", "switch", "page"])("recovers the original send after %s", async action => {
  const root = { id: "1", sender: "skip", text: "First", thread_id: null,
    reply_to_message_id: null, reply_count: 1, last_reply_at: null };
  const other = { ...root, id: "9", text: "Second", reply_count: 0 };
  const bodies: string[] = [];
  let finish!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { finish = resolve; });
  vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
    if (options.method === "POST") {
      bodies.push(String(options.body));
      return bodies.length === 1 ? pending : new Response(null, {status:502});
    }
    if (url.includes("?")) return new Response(null, {status:503});
    if (url.endsWith("/roots")) return Response.json({peer:"skip",messages:[root,other],earlier:"1"});
    return Response.json({root:url.endsWith("/9") ? other : root, replies:[], next_after:"2"});
  });
  render(<PersonView account="person" hash="#/dm/team/skip" />);
  fireEvent.click(await screen.findByText("1 reply"));
  fireEvent.change(await screen.findByRole("textbox"), {target:{value:"Keep me"}});
  fireEvent.click(screen.getByText("Send reply"));
  if (action === "close") fireEvent.click(screen.getByText("Close thread"));
  if (action === "switch") fireEvent.click(screen.getByRole("button",{name:"Reply in thread"}));
  finish(new Response(null,{status:502}));
  await screen.findByText(/Delivery unconfirmed/);
  if (action === "page") {
    fireEvent.click(screen.getByText("More replies"));
    await screen.findByText("Retry replies");
    fireEvent.click(screen.getByText("Older messages"));
    await screen.findByText("Retry messages");
  } else {
    expect(screen.queryByDisplayValue("Keep me")).toBeNull();
    fireEvent.click(screen.getByText("1 reply"));
  }
  await screen.findByDisplayValue("Keep me");
  expect(bodies).toHaveLength(1);
  fireEvent.click(screen.getByText("Retry reply"));
  await screen.findByText("Retry reply");
  expect(bodies).toEqual([bodies[0],bodies[0]]);
  expect(JSON.parse(bodies[0]!).clientMessageId).toBeTruthy();
});

it.each(["peer", "workspace", "account"].flatMap(scope =>
  ["pending", "failed"].map(phase => ({ scope, phase }))
))("isolates and recovers a $phase attempt across a $scope switch", async ({ scope, phase }) => {
  const root = { id: "1", sender: "agent", text: "Root", thread_id: null,
    reply_to_message_id: null, reply_count: 1, last_reply_at: null };
  const bodies: string[] = [];
  let finish!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { finish = resolve; });
  vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
    if (options.method === "POST") {
      bodies.push(String(options.body));
      return bodies.length === 1 ? pending : new Response(null, { status: 502 });
    }
    const peer = url.includes("/other/roots") ? "other" : "skip";
    return Response.json(url.endsWith("/roots") ? { peer, messages: [root], earlier: null }
      : { root, replies: [], next_after: null });
  });
  const original = <PersonView account="alice" hash="#/dm/team/skip" />;
  const { rerender } = render(original);
  fireEvent.click(await screen.findByText("1 reply"));
  fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Private reply" } });
  fireEvent.click(screen.getByText("Send reply"));
  if (phase === "failed") {
    finish(new Response(null, { status: 502 }));
    await screen.findByRole("alert");
  }
  rerender(<PersonView account={scope === "account" ? "bob" : "alice"}
    hash={scope === "peer" ? "#/dm/team/other" : scope === "workspace" ? "#/dm/second/skip" : "#/dm/team/skip"} />);
  fireEvent.click(await screen.findByText("1 reply"));
  if (phase === "pending") finish(new Response(null, { status: 502 }));
  await screen.findByDisplayValue("");
  expect(screen.queryByRole("alert")).toBeNull();
  rerender(original);
  fireEvent.click(await screen.findByText("Recover reply"));
  await screen.findByDisplayValue("Private reply");
  expect(bodies).toHaveLength(1);
  fireEvent.click(screen.getByText("Retry reply"));
  await screen.findByText("Retry reply");
  expect(bodies).toEqual([bodies[0], bodies[0]]);
});

it.each(["loaded", "in flight", "other root"])("routes confirmation to the reopened pane with a stale read %s", async mode => {
  const root = { id: "1", sender: "skip", text: "Root", thread_id: null,
    reply_to_message_id: null, reply_count: 1, last_reply_at: null };
  const other = { ...root, id: "9", reply_count: 0 };
  const reply = { ...root, id: "3", thread_id: "1", reply_to_message_id: "1", text: "Confirmed" };
  let confirm!: (value: Response) => void;
  let stale!: (value: Response) => void;
  const post = new Promise<Response>(resolve => { confirm = resolve; });
  const delayed = new Promise<Response>(resolve => { stale = resolve; });
  const reads: string[] = [];
  vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
    if (options.method === "POST") return post;
    if (url.endsWith("/roots")) return Response.json({ peer: "skip", messages: [root, other], earlier: null });
    reads.push(url);
    if (reads.length === 2 && mode === "in flight") return delayed;
    return Response.json({ root: url.endsWith("/9") ? other : root,
      replies: reads.length > 2 ? [reply] : [], next_after: null });
  });
  render(<PersonView account="person" hash="#/dm/team/skip" />);
  fireEvent.click(await screen.findByText("1 reply"));
  fireEvent.change(await screen.findByRole("textbox"), { target: { value: reply.text } });
  fireEvent.click(screen.getByText("Send reply"));
  fireEvent.click(screen.getByText("Close thread"));
  fireEvent.click(screen.getByText(mode === "other root" ? "Reply in thread" : "1 reply"));
  if (mode !== "in flight") await screen.findByRole("textbox");
  confirm(Response.json({ message: reply }));
  await screen.findByText("2 replies");
  stale(Response.json({ root, replies: [], next_after: null }));
  if (mode === "other root") {
    expect(reads).toHaveLength(2);
    expect(screen.queryByText("Confirmed")).toBeNull();
  } else {
    await screen.findByText("Confirmed", { selector: "p" });
    expect(reads).toHaveLength(3);
  }
});
