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
