import { expect, it, vi, afterEach } from "vitest";
import { displayedThrough, personApi } from "./person";

afterEach(() => { vi.unstubAllGlobals(); });

it("advances only over contiguous visible rows of a connected page", () => {
  expect(displayedThrough("1", "3", ["4"], new Set(["4"]))).toBe("1");
  expect(displayedThrough(null, null, ["1","3","8"], new Set(["1","8"]))).toBe("1");
  expect(displayedThrough("1","1",["3","8"], new Set(["3","8"]))).toBe("8");
});
it("retains empty continuation and rejects absent thread metadata", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({peer:"skip", messages:[], earlier:"101"}))
    .mockResolvedValueOnce(Response.json({peer:"skip", messages:[{id:"1", text:"old", sender:"skip"}], earlier:null}));
  vi.stubGlobal("fetch",fetcher);
  const api = personApi("team","skip");
  const signal = new AbortController().signal;
  expect((await api.roots(null,signal)).earlier).toBe("101");
  await expect(api.roots("101",signal)).rejects.toThrow();
  expect(fetcher.mock.calls[1]![0]).toMatch(/roots\?before=101$/);
});
it("never falls back to ordinary DM POST after thread refusal", async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(null,{status:404}));
  vi.stubGlobal("fetch",fetcher);
  await expect(personApi("team","skip").reply("1","2","reply","client-id")).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0]![0]).toMatch(/threads\/1$/);
  expect(JSON.parse(fetcher.mock.calls[0]![1].body)).toMatchObject({thread_id:"1",reply_to:"2",clientMessageId:"client-id"});
});

const root = { id: "100", sender: "skip", text: "Root", thread_id: null,
  reply_to_message_id: null, reply_count: 1, last_reply_at: null };
const legacy = { ...root, id: "101", thread_id: "100", text: "Legacy reply", reply_count: 0 };

it("reads a scoped legacy reply without inferring its immediate parent", async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ root, replies: [legacy], next_after: null }));
  vi.stubGlobal("fetch", fetcher);
  const page = await personApi("team", "skip").thread("100", null, new AbortController().signal);
  expect(page.replies).toEqual([{ id: "101", root: "100", sender: "skip", text: "Legacy reply", count: 0 }]);
  expect(fetcher.mock.calls[0]![0]).toMatch(/workspaces\/team\/messaging\/conversations\/skip\/threads\/100$/);
});

it.each([
  { ...legacy, thread_id: "200" },
  { ...legacy, thread_id: null },
  { ...legacy, reply_to_message_id: "malformed" },
])("rejects an invalid reply scope or ID on read", async row => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ root, replies: [row], next_after: null })));
  await expect(personApi("team", "skip").thread("100", null, new AbortController().signal)).rejects.toThrow();
});

it.each([null, "100"])("rejects a new reply with parent %s instead of 101", async parent => {
  const message = { ...legacy, id: "102", reply_to_message_id: parent };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ message })));
  await expect(personApi("team", "skip").reply("100", "101", "Reply", "client-id")).rejects.toThrow("Unexpected parent");
});
