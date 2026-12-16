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
