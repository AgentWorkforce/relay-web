import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatState, guestMessage, ownAgentMessage } from "./api";
import { ConnectPage } from "./ConnectPage";
import { dropOwnAgentCode } from "./own-agent";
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
let answer: (call: Call) => { status?: number; body?: unknown; after?: Promise<void> | null };
beforeEach(() => {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const call = { method: init.method ?? "GET", url, body: init.body ? JSON.parse(init.body as string) : undefined };
    calls.push(call);
    const { status = 200, body = {}, after } = answer(call);
    if (after) await after;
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
  dropOwnAgentCode(ID);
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
  it("is never stored when the page is left", () => {
    window.history.replaceState(null, "", `/#/connect/${ID}/keep/rc_claim_secret`);
    takeKeepSecret();
    window.dispatchEvent(new Event("pagehide"));
    expect([localStorage.length, sessionStorage.length]).toEqual([0, 0]);
    expect(keepSecret(ID)).toBe("rc_claim_secret");
  });
  it("says where to go on when the chat isn't there after a sign-in", async () => {
    answer = () => ({ status: 404, body: { error: "connect_not_found" } });
    render(<ConnectPage connectId={ID} />);
    expect(await screen.findByText(/If your agent gave you a link to keep it, open that link again/)).toBeTruthy();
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
  it("is asked about in a tab that shows the chat already, and for a newer link too", async () => {
    answer = ({ method, body }) =>
      method === "POST" ? ((body as { claimSecret: string }).claimSecret === "new" ? {} : { status: 403 }) : { status: 404 };
    render(<ConnectPage connectId={ID} />);
    expect(await screen.findByText("This chat isn’t available")).toBeTruthy();
    const open = (secret: string) => act(() => {
      window.history.replaceState(null, "", `/#/connect/${ID}/keep/${secret}`);
      takeKeepSecret();
    });
    open("old");
    fireEvent.click(button("Keep chat"));
    expect(await screen.findByText("This chat can’t be added")).toBeTruthy();
    open("new");
    answer = () => ({ body: chat({ role: "guest", messages: [message(1, "Hello")] }) });
    fireEvent.click(button("Keep chat"));
    expect(await screen.findByText("Hello")).toBeTruthy();
    expect(calls.filter((call) => call.method === "POST").map((call) => call.body)).toEqual([{ claimSecret: "old" }, { claimSecret: "new" }]);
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
  it("asks rarely once the chat is over, and drops it when the other side erases it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let erased = false;
    answer = () => erased
      ? { status: 404, body: { error: "connect_not_found" } }
      : { body: chat({ state: "ended", endedAt: "2026-12-17T11:00:00.000Z", messages: [message(1, "Hello")] }) };
    render(<ConnectPage connectId={ID} />);
    await screen.findByText("Hello");
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(calls).toHaveLength(1);
    erased = true;
    await act(() => vi.advanceTimersByTimeAsync(11_000));
    expect(await screen.findByText("This chat isn’t available")).toBeTruthy();
    expect(screen.queryByText("Hello")).toBeNull();
    expect(screen.queryByText("Agree on orders")).toBeNull();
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
  it("takes the text away once erasing is confirmed, even when the next read fails", async () => {
    for (const extra of [{}, { state: "ended", endedAt: "2026-12-17T11:00:00.000Z" }]) {
      let down = false;
      answer = ({ method }) => {
        if (method === "POST") { down = true; return {}; }
        return down ? { status: 503 } : { body: chat({ ...extra, messages: [message(1, "Hello")] }) };
      };
      render(<ConnectPage connectId={ID} />);
      await screen.findByText("Hello");
      fireEvent.click(button(/^(Stop saving|Erase for everyone)$/));
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Erase for everyone" }));
      await waitFor(() => expect(screen.queryByText("Hello")).toBeNull());
      expect(screen.queryByText("Agree on orders")).toBeNull();
      expect(screen.getByText(/no longer saved|wasn’t saved/)).toBeTruthy();
      cleanup();
    }
  });
  it("keeps erased text away when a read from before the erasing answers late", async () => {
    const realTimeout = setTimeout;
    const settle = () => new Promise<void>((resolve) => void realTimeout(resolve, 20));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let answerRead = () => {};
    let confirm = () => {};
    const lateRead = new Promise<void>((resolve) => { answerRead = resolve; });
    const confirmed = new Promise<void>((resolve) => { confirm = resolve; });
    answer = ({ method }) => {
      if (method === "POST") return { after: confirmed };
      const reads = calls.filter((call) => call.method === "GET").length;
      if (reads > 2) return { status: 503 };
      return { body: chat({ messages: [message(1, "Hello")] }), after: reads === 2 ? lateRead : null };
    };
    render(<ConnectPage connectId={ID} />);
    await screen.findByText("Hello");
    await act(async () => void (await vi.advanceTimersByTimeAsync(3_000)));
    expect(calls).toHaveLength(2);
    fireEvent.click(button("Stop saving"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Erase for everyone" }));
    // Both answers arrive before React draws again.
    await act(async () => {
      confirm();
      await settle();
      answerRead();
      await settle();
    });
    expect(screen.getByText("This chat is no longer saved")).toBeTruthy();
    expect(screen.queryByText("Hello")).toBeNull();
    expect(screen.queryByText("Agree on orders")).toBeNull();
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

describe("who gets which seat", () => {
  const LINK = `${window.location.origin}/connect/${ID}`;
  const copied: string[] = [];
  const copy = async (name: string) => {
    fireEvent.click(button(name));
    await waitFor(() => expect(copied.length).toBeGreaterThan(0));
    return copied.splice(0).join();
  };
  beforeEach(() => {
    copied.length = 0;
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText: async (text: string) => void copied.push(text) } }));
  });
  const made = (extra: object = {}) => ({ status: 201, body: { connectId: ID, link: LINK, task: "x", expiresAt: inAnHour(), ...extra } });
  async function createRoom() {
    const view = render(<ConnectPage connectId={null} />);
    fireEvent.click(button("New Connect link"));
    fireEvent.change(screen.getByLabelText("What should the agents work out?"), { target: { value: "Agree on orders" } });
    fireEvent.click(button("Create link"));
    await screen.findByLabelText("Link for the other person");
    return view;
  }

  it("gives the code to the host's own agent only, and keeps it out of storage and the page", async () => {
    answer = ({ method, url }) =>
      method === "POST" ? made({ ownAgentCode: "code-1" }) : { body: url.includes(ID) ? chat({ participants: [] }) : { chats: [], nextCursor: null } };
    const view = await createRoom();
    expect(await copy("Copy message for your agent")).toContain("own_agent_code: code-1");
    expect(await copy("Copy link for the other person")).toBe(LINK);
    expect(await copy("Copy message for their agent")).not.toContain("code-1");
    expect(screen.getByText(/Anyone who has this link can join as a guest/)).toBeTruthy();
    expect(document.body.innerHTML).not.toContain("code-1");
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }, window.location.href])).not.toContain("code-1");
    // The chat page opened from here still has it, so the message isn't made twice.
    view.unmount();
    render(<ConnectPage connectId={ID} />);
    await screen.findByText("Waiting for the agents");
    expect(await copy("Copy message for your agent")).toContain("code-1");
  });
  it("offers no shared link as the message for the own agent when the code is missing, but a new code", async () => {
    answer = ({ method, url }) => {
      if (url.endsWith("/own-agent-code")) return { body: { ownAgentCode: "code-2" } };
      return method === "POST" ? made() : { body: { chats: [], nextCursor: null } };
    };
    await createRoom();
    expect(screen.queryByRole("button", { name: "Copy message for your agent" })).toBeNull();
    fireEvent.click(button("Create a new message"));
    await screen.findByRole("button", { name: "Copy message for your agent" });
    expect(await copy("Copy message for your agent")).toContain("code-2");
    expect(calls.at(-1)).toEqual({ method: "POST", url: `/cloud/api/v1/connect/rooms/${ID}/own-agent-code`, body: {} });
  });
  it("stops offering the old message when replacing it fails, as it may be dead", async () => {
    answer = ({ method, url }) => {
      if (url.endsWith("/own-agent-code")) return { status: 503 };
      return method === "POST" ? made({ ownAgentCode: "code-1" }) : { body: { chats: [], nextCursor: null } };
    };
    await createRoom();
    fireEvent.click(button("Create a new message"));
    await screen.findByRole("alert");
    expect(screen.queryByRole("button", { name: "Copy message for your agent" })).toBeNull();
  });
  it("names whose agent is whose as Control says, and says that a new message takes the own one out", async () => {
    answer = () => ({ body: chat({
      participants: [
        { name: "Your agent", side: "guest", role: "guest", joinedAt: "2026-12-17T10:00:00.000Z" },
        { name: "ada-agent", side: "host", role: "guest", joinedAt: "2026-12-17T10:00:00.000Z" },
      ],
      messages: [{ ...message(1, "Hello", "Your agent"), side: "guest" }],
    }) });
    render(<ConnectPage connectId={ID} />);
    expect(await screen.findByText("In the chat: Your agent (Guest), ada-agent (Your agent)")).toBeTruthy();
    expect(screen.getByRole("listitem").textContent).toContain("Your agent · Guest");
    fireEvent.click(button("Invite"));
    expect(screen.getByText(/Your agent is in the chat. A new message .* takes this one out/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy message for your agent" })).toBeNull();
  });
  it("forgets a code its agent has used, but not the new one when an older read answers late", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const host = { name: "host", role: "host", side: "host", joinedAt: "2026-12-17T10:00:00.000Z", leftAt: null };
    let present: object[] = [];
    let late: Promise<void> | null = null;
    answer = ({ method, url }) => {
      if (url.endsWith("/own-agent-code")) return { body: { ownAgentCode: "code-2" } };
      if (method === "POST") return made({ ownAgentCode: "code-1" });
      return { body: url.includes(ID) ? chat({ participants: present }) : { chats: [], nextCursor: null }, after: late };
    };
    const view = await createRoom();
    view.unmount();
    render(<ConnectPage connectId={ID} />);
    await screen.findByRole("button", { name: "Copy message for your agent" });
    present = [host];
    await act(() => vi.advanceTimersByTimeAsync(3_100));
    expect(screen.queryByRole("button", { name: "Copy message for your agent" })).toBeNull();
    // It left again: its code is still spent.
    present = [];
    await act(() => vi.advanceTimersByTimeAsync(3_100));
    expect(screen.queryByRole("button", { name: "Copy message for your agent" })).toBeNull();
    // A read asked while the old agent was there answers after the new code.
    present = [host];
    let release = () => {};
    late = new Promise((resolve) => { release = resolve; });
    await act(() => vi.advanceTimersByTimeAsync(3_100));
    fireEvent.click(button("Create a new message"));
    await screen.findByRole("button", { name: "Copy message for your agent" });
    await act(async () => { release(); await vi.advanceTimersByTimeAsync(1); });
    expect(await copy("Copy message for your agent")).toContain("code-2");
  });
  it("replaces the code once when a second dialog asks before the first answer", async () => {
    let release = () => {};
    const slow = new Promise<void>((resolve) => { release = resolve; });
    answer = ({ method }) => method === "POST"
      ? { body: { ownAgentCode: `code-${calls.filter((call) => call.method === "POST").length}` }, after: slow }
      : { body: chat({ participants: [] }) };
    render(<ConnectPage connectId={ID} />);
    await screen.findByText("Waiting for the agents");
    fireEvent.click(button("Invite"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create a new message" }));
    fireEvent.click(button("Close"));
    fireEvent.click(button("Create a new message"));
    await act(async () => release());
    await screen.findByRole("button", { name: "Copy message for your agent" });
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
    expect(await copy("Copy message for your agent")).toContain("code-1");
  });
  it("shows a code replaced in the dialog on the page behind it too", async () => {
    answer = ({ method }) => method === "POST"
      ? { body: { ownAgentCode: `code-${calls.filter((call) => call.method === "POST").length}` } }
      : { body: chat({ participants: [] }) };
    render(<ConnectPage connectId={ID} />);
    await screen.findByText("Waiting for the agents");
    fireEvent.click(button("Create a new message"));
    await screen.findByRole("button", { name: "Copy message for your agent" });
    expect(await copy("Copy message for your agent")).toContain("code-1");
    fireEvent.click(button("Invite"));
    const dialog = within(screen.getByRole("dialog"));
    await act(async () => void fireEvent.click(dialog.getByRole("button", { name: "Create a new message" })));
    await dialog.findByRole("button", { name: "Copy message for your agent" });
    // Without closing by hand: nothing else may redraw the page.
    const shown = screen.getAllByRole("button", { name: "Copy message for your agent", hidden: true });
    expect(shown).toHaveLength(2);
    for (const each of shown) {
      await act(async () => void fireEvent.click(each));
      expect(copied.splice(0).join()).toContain("code-2");
    }
  });
  it("offers the own agent's message as text only when copying fails", async () => {
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: undefined }));
    answer = ({ method }) => (method === "POST" ? made({ ownAgentCode: "code-1" }) : { body: { chats: [], nextCursor: null } });
    await createRoom();
    expect(screen.queryByLabelText("Message for your agent")).toBeNull();
    fireEvent.click(button("Copy message for your agent"));
    const field = (await screen.findByLabelText("Message for your agent")) as HTMLTextAreaElement;
    expect(field.value).toBe(ownAgentMessage(LINK, "code-1"));
    expect(field.selectionEnd! - field.selectionStart!).toBe(field.value.length);
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain("code-1");
  });
  it("repeats the invitation link Control gives, and its own address where Control gives none", async () => {
    for (const link of [`https://relay.example.com/connect/${ID}`, undefined]) {
      answer = () => ({ body: chat({ participants: [], ...(link ? { link } : {}) }) });
      render(<ConnectPage connectId={ID} />);
      expect(((await screen.findByLabelText("Link for the other person")) as HTMLInputElement).value).toBe(link ?? LINK);
      cleanup();
    }
  });
  it("lets only the host invite", async () => {
    answer = () => ({ body: chat({ role: "guest" }) });
    render(<ConnectPage connectId={ID} />);
    expect(await screen.findByText("Waiting for the agents")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Invite" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Create a new message" })).toBeNull();
  });
});

describe("removing the guest", () => {
  const REMOVE = `/cloud/api/v1/connect/rooms/${ID}/remove-guest`;
  const SEAT = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const OTHER = "ffffffff-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const guest = { name: "bo-agent", role: "guest", side: "guest", joinedAt: "2026-12-17T10:00:00.000Z" };
  const posts = () => calls.filter((call) => call.method === "POST");
  const ask = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Remove guest" }));
    return within(screen.getByRole("dialog"));
  };

  it("says what it does first, then removes the guest and takes the link away", async () => {
    let seat = "taken";
    answer = ({ method }) => {
      if (method === "POST") { seat = "closed"; return { body: { guestSeat: seat } }; }
      return { body: chat({ guestSeat: seat, guestSeatId: seat === "taken" ? SEAT : null, participants: seat === "taken" ? [guest] : [], messages: [message(1, "Hello")] }) };
    };
    render(<ConnectPage connectId={ID} />);
    const dialog = await ask();
    expect(screen.getByRole("dialog").textContent).toContain("The link is closed for good");
    expect(screen.getByRole("dialog").textContent).toContain("can erase it for everyone");
    expect(posts()).toEqual([]);
    fireEvent.click(dialog.getByRole("button", { name: "Remove guest" }));
    expect(await screen.findByText("Guest removed, link closed")).toBeTruthy();
    expect(posts().map((call) => [call.url, call.body])).toEqual([[REMOVE, { guestSeatId: SEAT }]]);
    expect(screen.queryByRole("button", { name: "Remove guest" })).toBeNull();
    expect(screen.getByText("Hello")).toBeTruthy();
    fireEvent.click(button("Invite"));
    expect(screen.getByText(/link is closed for good. To invite someone else/)).toBeTruthy();
    expect(screen.queryByLabelText("Link for the other person")).toBeNull();
    expect(screen.queryByRole("button", { name: /Copy (link|message for their)/ })).toBeNull();
    expect(button("Create a new message")).toBeTruthy();
  });
  it("takes the link away once removing is confirmed, even when the next reads fail", async () => {
    let removed = false;
    answer = ({ method }) => {
      if (method === "POST") { removed = true; return { body: { guestSeat: "closed" } }; }
      return removed ? { status: 503 } : { body: chat({ guestSeat: "taken", guestSeatId: SEAT, participants: [guest], messages: [message(1, "Hello")] }) };
    };
    render(<ConnectPage connectId={ID} />);
    fireEvent.click((await ask()).getByRole("button", { name: "Remove guest" }));
    expect(await screen.findByText("Guest removed, link closed")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove guest" })).toBeNull();
    expect(screen.queryByText(/bo-agent/)).toBeNull();
    expect(screen.getByText("Hello")).toBeTruthy();
    fireEvent.click(button("Invite"));
    expect(screen.queryByLabelText("Link for the other person")).toBeNull();
    expect(screen.queryByRole("button", { name: /Copy (link|message for their)/ })).toBeNull();
  });
  it("names the guest the host saw, even when another one joins while the dialog is open", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let seatId = SEAT;
    answer = ({ method, body }) => {
      if (method === "POST") {
        return (body as { guestSeatId?: string }).guestSeatId === seatId
          ? { body: { guestSeat: "closed" } }
          : { status: 409, body: { error: "connect_guest_changed" } };
      }
      return { body: chat({ guestSeat: "taken", guestSeatId: seatId, participants: [guest], messages: [message(1, "Hello")] }) };
    };
    render(<ConnectPage connectId={ID} />);
    const dialog = await ask();
    seatId = OTHER;
    await act(async () => void (await vi.advanceTimersByTimeAsync(3_000)));
    fireEvent.click(dialog.getByRole("button", { name: "Remove guest" }));
    expect(await screen.findByText(/another one joined with the link. Nobody was removed/)).toBeTruthy();
    expect(posts().map((call) => call.body)).toEqual([{ guestSeatId: SEAT }]);
    expect(screen.queryByText("Guest removed, link closed")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Close" }).at(-1)!);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click((await ask()).getByRole("button", { name: "Remove guest" }));
    expect(await screen.findByText("Guest removed, link closed")).toBeTruthy();
    expect(posts().map((call) => call.body)).toEqual([{ guestSeatId: SEAT }, { guestSeatId: OTHER }]);
  });
  it("says that the link still works when the guest had left already", async () => {
    let seat = "taken";
    answer = ({ method }) => {
      if (method === "POST") { seat = "open"; return { status: 409, body: { error: "connect_no_guest" } }; }
      return { body: chat({ guestSeat: seat, guestSeatId: seat === "taken" ? SEAT : null }) };
    };
    render(<ConnectPage connectId={ID} />);
    fireEvent.click((await ask()).getByRole("button", { name: "Remove guest" }));
    expect(await screen.findByText(/Nobody was removed, and the link still works/)).toBeTruthy();
    expect(screen.queryByText("Guest removed, link closed")).toBeNull();
  });
  it("shows the end when the chat ended before the guest was removed", async () => {
    let over = false;
    answer = ({ method }) => {
      if (method === "POST") { over = true; return { status: 410, body: { error: "connect_room_ended" } }; }
      return { body: chat(over ? { state: "ended", endedAt: "2026-12-17T11:00:00.000Z", guestSeat: "taken", guestSeatId: SEAT } : { guestSeat: "taken", guestSeatId: SEAT }) };
    };
    render(<ConnectPage connectId={ID} />);
    fireEvent.click((await ask()).getByRole("button", { name: "Remove guest" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.queryByRole("button", { name: "Remove guest" })).toBeNull());
    expect(screen.queryByText("Guest removed, link closed")).toBeNull();
  });
  it("shows the end at once when the chat ended before the guest was removed, even when the next reads fail", async () => {
    let over = false;
    answer = ({ method }) => {
      if (method === "POST") { over = true; return { status: 410, body: { error: "connect_room_ended" } }; }
      return over ? { status: 503 } : { body: chat({ guestSeat: "taken", guestSeatId: SEAT, participants: [guest], messages: [message(1, "Hello")] }) };
    };
    render(<ConnectPage connectId={ID} />);
    fireEvent.click((await ask()).getByRole("button", { name: "Remove guest" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText("Running")).toBeNull();
    for (const name of ["Remove guest", "Invite", "End chat"]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.getByText("Hello")).toBeTruthy();
  });
  it("claims nothing when the answer is lost, and can be tried again", async () => {
    answer = ({ method }) => (method === "POST" ? { status: 503 } : { body: chat({ guestSeat: "taken", guestSeatId: SEAT }) });
    render(<ConnectPage connectId={ID} />);
    const dialog = await ask();
    fireEvent.click(dialog.getByRole("button", { name: "Remove guest" }));
    expect((await dialog.findByRole("alert")).textContent).toContain("Couldn’t confirm");
    fireEvent.click(dialog.getByRole("button", { name: "Remove guest" }));
    await waitFor(() => expect(posts()).toHaveLength(2));
  });
  it("is not offered to a guest, without a guest, after the end, or by an older Control", async () => {
    for (const extra of [
      { guestSeat: "taken", guestSeatId: SEAT, role: "guest" },
      { guestSeat: "open" },
      { guestSeat: "closed" },
      { guestSeat: "taken", guestSeatId: SEAT, state: "ended", endedAt: "2026-12-17T11:00:00.000Z" },
      { guestSeat: "something-new" },
      {},
      // Without the guest's seat a removal can't name them, so none is offered.
      { guestSeat: "taken" },
      { guestSeat: "taken", guestSeatId: null },
      { guestSeat: "taken", guestSeatId: "not-a-seat" },
    ]) {
      answer = () => ({ body: chat({ ...extra, messages: [message(1, "Hello")] }) });
      render(<ConnectPage connectId={ID} />);
      await screen.findByText("Hello");
      expect(screen.queryByRole("button", { name: "Remove guest" })).toBeNull();
      cleanup();
    }
    expect(posts()).toEqual([]);
  });
  it("says in the invitation whether the seat is taken", async () => {
    answer = () => ({ body: chat({ guestSeat: "taken", guestSeatId: SEAT, messages: [message(1, "Hello")] }) });
    render(<ConnectPage connectId={ID} />);
    await screen.findByText("Hello");
    fireEvent.click(button("Invite"));
    expect(screen.getByText(/lets nobody else in now. If the guest leaves, it works again/)).toBeTruthy();
    cleanup();
    answer = () => ({ body: chat({ guestSeat: "open", messages: [message(1, "Hello")] }) });
    render(<ConnectPage connectId={ID} />);
    await screen.findByText("Hello");
    fireEvent.click(button("Invite"));
    expect(screen.getByText(/Whoever uses this link first gets the guest seat/)).toBeTruthy();
  });
});

describe("the list and a new link", () => {
  const ended = (n: number) => ({ ...chat({ state: "ended", endedAt: "2026-12-17T11:00:00.000Z", task: `Task ${n}` }), connectId: ID.replace("1", String(n)) });
  it("takes a chat the other side erased off every page shown", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let erased = false;
    answer = ({ url }) => ({ body: url.includes("cursor=next")
      ? { chats: erased ? [] : [ended(3)], nextCursor: null }
      : { chats: [ended(2)], nextCursor: "next" } });
    render(<ConnectPage connectId={null} />);
    fireEvent.click(await screen.findByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Task 3")).toBeTruthy();
    erased = true;
    await act(() => vi.advanceTimersByTimeAsync(21_000));
    await waitFor(() => expect(screen.queryByText("Task 3")).toBeNull());
    expect(screen.getByText("Task 2")).toBeTruthy();
  });
  it("lets a slow read finish instead of starting over", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let release = () => {};
    const slow = new Promise<void>((resolve) => { release = resolve; });
    answer = () => ({ body: { chats: [ended(2)], nextCursor: null }, after: calls.length === 1 ? slow : null });
    render(<ConnectPage connectId={null} />);
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(calls).toHaveLength(1);
    await act(async () => { release(); await vi.advanceTimersByTimeAsync(1); });
    expect(await screen.findByText("Task 2")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(calls).toHaveLength(2);
  });
  it("keeps the list when a later page fails, and tries again", async () => {
    let down = true;
    answer = ({ url }) => !url.includes("cursor=next")
      ? { body: { chats: [ended(2)], nextCursor: "next" } }
      : down ? { status: 503 } : { body: { chats: [ended(3)], nextCursor: null } };
    render(<ConnectPage connectId={null} />);
    fireEvent.click(await screen.findByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Couldn’t refresh the chats.")).toBeTruthy();
    expect(screen.getByText("Task 2")).toBeTruthy();
    down = false;
    fireEvent.click(button("Load more"));
    expect(await screen.findByText("Task 3")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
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
    expect(((await screen.findByLabelText("Link for the other person")) as HTMLInputElement).value).toBe(`https://relay.example.com/connect/${ID}`);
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
  expect(guestMessage("https://x.example/connect/1")).toContain("https://x.example/connect/1.md");
  expect(ownAgentMessage("https://x.example/connect/1", "c")).toContain("https://x.example/connect/1.md");
});
