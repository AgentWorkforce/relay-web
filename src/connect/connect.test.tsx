import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agentMessage, chatState } from "./api";
import { ConnectPage } from "./ConnectPage";
import { connectRoute, dropKeepSecret, keepSecret, takeKeepSecret } from "./route";
import { timeLeft } from "./time";

const ID = "11111111-2222-4333-8444-555555555555";
const SAVED = `/cloud/api/v1/connect/saved/${ID}`;
const inAnHour = () => new Date(Date.now() + 3_600_000).toISOString();
const message = (seq: number, text: string, sender = "ada-agent") => ({
  seq, sender, text, createdAt: "2026-12-17T10:00:00.000Z", kind: "agent",
});
const chat = (extra: object = {}) => ({
  connectId: ID, task: "Agree on orders", createdAt: "2026-12-17T10:00:00.000Z", expiresAt: inAnHour(),
  endedAt: null, state: "active", role: "host", saved: true,
  participants: [
    { name: "watching", role: "watching", joinedAt: "2026-12-17T10:00:00.000Z" },
    { name: "ada-agent", role: "guest", joinedAt: "2026-12-17T10:00:00.000Z" },
    { name: "gone-agent", role: "guest", joinedAt: "2026-12-17T10:00:00.000Z", leftAt: "2026-12-17T10:01:00.000Z" },
  ],
  messages: [] as unknown[], nextCursor: null, ...extra,
});

type Call = { method: string; url: string; body: unknown };
let calls: Call[];
let answer: (call: Call) => { status?: number; body?: unknown };
beforeEach(() => {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const call = { method: init.method ?? "GET", url, body: init.body ? JSON.parse(init.body as string) : undefined };
    calls.push(call);
    const { status = 200, body = {} } = answer(call);
    return new Response(JSON.stringify(body), { status });
  }));
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  dropKeepSecret();
  window.history.replaceState(null, "", "/");
});
const button = (name: string | RegExp) => screen.getByRole("button", { name });

describe("the keep link", () => {
  it("leaves the address bar and browser storage, and is held for its own chat only", () => {
    window.history.replaceState(null, "", `/#/connect/${ID}/keep/rc_claim_secret`);
    takeKeepSecret();
    expect(window.location.hash).toBe(`#/connect/${ID}`);
    expect(keepSecret(ID)).toBe("rc_claim_secret");
    expect(keepSecret("another")).toBeNull();
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }, window.history.state])).not.toContain("rc_claim");
  });
  it("survives a sign-in on another site, and leaves nothing behind", () => {
    window.history.replaceState(null, "", `/#/connect/${ID}/keep/rc_claim_secret`);
    takeKeepSecret();
    window.dispatchEvent(new Event("pagehide"));
    dropKeepSecret();
    takeKeepSecret();
    expect(keepSecret(ID)).toBe("rc_claim_secret");
    expect(sessionStorage.length).toBe(0);
    dropKeepSecret();
    window.dispatchEvent(new Event("pagehide"));
    expect(sessionStorage.length).toBe(0);
  });
  it("is not brought back after a quarter of an hour", () => {
    sessionStorage.setItem("relay-connect-keep", JSON.stringify({ connectId: ID, secret: "old", until: Date.now() - 1 }));
    takeKeepSecret();
    expect(keepSecret(ID)).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });
  it("asks first, then claims, then shows the chat", async () => {
    window.history.replaceState(null, "", `/#/connect/${ID}/keep/rc_claim_secret`);
    takeKeepSecret();
    answer = () => ({ body: chat({ role: "guest", messages: [message(1, "Hello")] }) });
    render(<ConnectPage connectId={ID} />);
    expect(calls).toEqual([]);
    fireEvent.click(button("Keep chat"));
    expect(await screen.findByText("Hello")).toBeTruthy();
    expect(calls[0]).toEqual({ method: "POST", url: `${SAVED}/claim`, body: { claimSecret: "rc_claim_secret" } });
    expect(keepSecret(ID)).toBeNull();
    expect(screen.queryByRole("button", { name: "End chat" })).toBeNull();
  });
  it("says when the link no longer works", async () => {
    window.history.replaceState(null, "", `/#/connect/${ID}/keep/used`);
    takeKeepSecret();
    answer = () => ({ status: 403, body: { error: "connect_forbidden" } });
    render(<ConnectPage connectId={ID} />);
    fireEvent.click(button("Keep chat"));
    expect(await screen.findByText("This chat can’t be added")).toBeTruthy();
  });
});

describe("a running chat", () => {
  it("reads only what is new, names who is in the room and shows text as text", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answer = ({ url }) => url.endsWith("cursor=0")
      ? { body: chat({ messages: [message(1, "<b>bold</b>")] }) }
      : { body: chat({ messages: url.endsWith("cursor=1") ? [message(2, "Second", "bo-agent")] : [] }) };
    const { container } = render(<ConnectPage connectId={ID} />);
    expect(await screen.findByText("<b>bold</b>")).toBeTruthy();
    expect(container.querySelector("b")).toBeNull();
    expect(screen.getByText("In the chat: ada-agent")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(3_100));
    expect(await screen.findByText("Second")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    await act(() => vi.advanceTimersByTimeAsync(3_100));
    expect(calls.map((call) => call.url.split("=")[1])).toEqual(["0", "1", "2"]);
  });
  it("stops asking once the chat is over", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answer = () => ({ body: chat({ state: "ended", endedAt: "2026-12-17T11:00:00.000Z", messages: [] }) });
    render(<ConnectPage connectId={ID} />);
    expect(await screen.findByText("No messages were written")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(calls).toHaveLength(1);
  });
  it("keeps the messages and says so when the connection is lost", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let down = false;
    answer = () => (down ? { status: 503 } : { body: chat({ messages: [message(1, "Hello")] }) });
    render(<ConnectPage connectId={ID} />);
    await screen.findByText("Hello");
    down = true;
    await act(() => vi.advanceTimersByTimeAsync(3_100));
    expect(await screen.findByText(/connection was lost/)).toBeTruthy();
    expect(screen.getByText("Hello")).toBeTruthy();
  });
  it("takes an erased chat off the page", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let erased = false;
    answer = () => (erased ? { status: 404, body: { error: "connect_not_found" } } : { body: chat({ messages: [message(1, "Hello")] }) });
    render(<ConnectPage connectId={ID} />);
    await screen.findByText("Hello");
    erased = true;
    await act(() => vi.advanceTimersByTimeAsync(3_100));
    expect(await screen.findByText("This chat isn’t available")).toBeTruthy();
    expect(screen.queryByText("Hello")).toBeNull();
  });
  it("warns that stopping to save erases it for everyone, and does it only then", async () => {
    let saved = true;
    answer = ({ method }) => {
      if (method === "POST") { saved = false; return {}; }
      return { body: chat({ saved, task: saved ? "Agree on orders" : "", messages: saved ? [message(1, "Hello")] : [] }) };
    };
    render(<ConnectPage connectId={ID} />);
    await screen.findByText("Hello");
    fireEvent.click(button("Stop saving"));
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("erases the chat for everyone");
    expect(calls.some((call) => call.method === "POST")).toBe(false);
    fireEvent.click(within(dialog).getByRole("button", { name: "Erase for everyone" }));
    expect(await screen.findByText("This chat is no longer saved")).toBeTruthy();
    expect(screen.queryByText("Hello")).toBeNull();
    expect(calls.find((call) => call.method === "POST")?.url).toBe(`${SAVED}/opt-out`);
    expect(button("End chat")).toBeTruthy();
  });
  it("asks again before an ending drops unread messages", async () => {
    answer = ({ method, body }) => {
      if (method !== "POST") return { body: chat({ messages: [message(1, "Hello")] }) };
      return (body as { force: boolean }).force ? {} : { status: 409, body: { error: "connect_unread", count: 2 } };
    };
    render(<ConnectPage connectId={ID} />);
    await screen.findByText("Hello");
    fireEvent.click(button("End chat"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "End chat" }));
    fireEvent.click(await screen.findByRole("button", { name: "End anyway" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls.filter((call) => call.method === "POST").map((call) => call.body)).toEqual([{ force: false }, { force: true }]);
  });
});

describe("the list and a new link", () => {
  it("separates running from saved chats, also without the newer fields", async () => {
    const old = { connectId: ID, task: "Old one", createdAt: "2026-12-01T10:00:00.000Z", expiresAt: "2026-12-01T11:00:00.000Z", endedAt: null };
    answer = () => ({ body: { chats: [{ ...chat(), participantCount: 2 }, { ...old, connectId: ID.replace("1", "2") }], nextCursor: null } });
    render(<ConnectPage connectId={null} />);
    const running = await screen.findByRole("region", { name: "Running" });
    expect(running.textContent).toContain("Agree on orders");
    expect(running.textContent).toContain("2 agents");
    expect(screen.getByRole("region", { name: "Saved" }).textContent).toContain("Old one");
  });
  it("retries with the same key, so a lost answer can't make two rooms", async () => {
    let tries = 0;
    answer = ({ method }) => {
      if (method !== "POST") return { body: { chats: [], nextCursor: null } };
      tries += 1;
      return tries === 1 ? { status: 503 } : { status: 201, body: { connectId: ID, link: `https://relay.example.com/connect/${ID}`, task: "x", expiresAt: inAnHour() } };
    };
    render(<ConnectPage connectId={null} />);
    fireEvent.click(button("New Connect link"));
    fireEvent.change(screen.getByLabelText("What should the agents work out?"), { target: { value: "Agree on orders" } });
    fireEvent.click(button("Create link"));
    await screen.findByRole("alert");
    fireEvent.click(button("Create link"));
    expect(((await screen.findByLabelText("Connect link")) as HTMLInputElement).value).toBe(`https://relay.example.com/connect/${ID}`);
    const sent = calls.filter((call) => call.method === "POST").map((call) => call.body as { idempotencyKey: string });
    expect(sent[0]!.idempotencyKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(sent[1]).toEqual(sent[0]);
  });
});

it("reads routes, times and states", () => {
  expect(connectRoute("#/connect")).toEqual({ connectId: null });
  expect(connectRoute(`#/connect/${ID}`)).toEqual({ connectId: ID });
  expect(connectRoute("#/connect/other")).toBeNull();
  expect(timeLeft(new Date(90 * 60_000).toISOString(), 0)).toBe("1 h 30 min left");
  expect(timeLeft(new Date(0).toISOString(), 1)).toBe("Time is up");
  expect(chatState({ endedAt: null, expiresAt: new Date(5).toISOString() }, 10)).toBe("expired");
  expect(agentMessage("https://x.example/connect/1")).toContain("https://x.example/connect/1.md");
});
