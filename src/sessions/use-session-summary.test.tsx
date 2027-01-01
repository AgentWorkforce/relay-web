import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useSessionSummary } from "./use-session-summary";

const scope = { accountId: "account-a" as string | null, workspaceId: "workspace-a", sessionId: "session-a", source: "codex", attempt: 0 };
const empty = { status: "empty", kind: "short", state: null };
const ready = { status: "ready", kind: "short", state: null, summary: "Recorded result", model: "recorded-model", builtAt: "2026-11-05T05:01:00Z" };
let hidden = false;
const fetcher = vi.fn<typeof fetch>();
const reply = (summary: unknown) => Response.json({ summary });
const flush = () => act(async () => {});
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
function visibility(value: boolean) {
  hidden = value;
  act(() => document.dispatchEvent(new Event("visibilitychange")));
}
function deferred() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => { resolve = done; });
  return { promise, resolve };
}
beforeEach(() => {
  vi.useFakeTimers();
  hidden = false;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  fetcher.mockReset().mockImplementation(async () => reply(empty));
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("reads immediately, waits for completion plus two seconds, and stops at recorded ready", async () => {
  const first = deferred();
  fetcher.mockReturnValueOnce(first.promise).mockImplementation(async () => reply(ready));
  const { result } = renderHook(() => useSessionSummary(scope));
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toBe("/cloud/api/v1/workspaces/workspace-a/sessions/session-a/summary?source=codex&kind=short");
  expect(fetcher.mock.calls[0][1]).toMatchObject({ credentials: "same-origin", cache: "no-store" });
  expect(fetcher.mock.calls[0][1]?.method).toBeUndefined();
  await advance(5_000);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await act(async () => first.resolve(reply(empty)));
  expect(result.current.data?.summary).toEqual(empty);
  await advance(1_999);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await advance(1);
  expect(result.current.data?.summary).toEqual(ready);
  await advance(60_000);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("limits even instant empty reads to thirty total attempts", async () => {
  renderHook(() => useSessionSummary(scope));
  await flush();
  await advance(58_000);
  expect(fetcher).toHaveBeenCalledTimes(30);
  visibility(true);
  visibility(false);
  await advance(60_000);
  expect(fetcher).toHaveBeenCalledTimes(30);
});

it("preserves the completion-based retry time when hidden at 100ms and shown at 200ms", async () => {
  renderHook(() => useSessionSummary(scope));
  await flush();
  await advance(100);
  visibility(true);
  await advance(100);
  visibility(false);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await advance(1_799);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await advance(1);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("cannot burst completed empty reads or renew budgets through repeated visibility toggles", async () => {
  const times: number[] = [];
  fetcher.mockImplementation(async () => { times.push(performance.now()); return reply(empty); });
  renderHook(() => useSessionSummary(scope));
  await flush();
  for (let i = 0; i < 300; i += 1) {
    await advance(100);
    visibility(true);
    await advance(100);
    visibility(false);
    await flush();
    expect(fetcher.mock.calls.length).toBeLessThanOrEqual(Math.min(30, 1 + Math.floor(performance.now() / 2_000)));
  }
  expect(times).toEqual(Array.from({ length: 30 }, (_, i) => i * 2_000));
  await advance(60_000);
  visibility(true);
  visibility(false);
  expect(fetcher).toHaveBeenCalledTimes(30);
});

it("aborts at the original view deadline, even after hiding and returning", async () => {
  const last = deferred();
  renderHook(() => useSessionSummary(scope));
  await flush();
  await advance(1_000);
  visibility(true);
  await advance(58_000);
  fetcher.mockReturnValueOnce(last.promise);
  visibility(false);
  expect(fetcher).toHaveBeenCalledTimes(2);
  const signal = fetcher.mock.calls[1][1]?.signal;
  await advance(1_000);
  expect(signal?.aborted).toBe(true);
  await act(async () => last.resolve(reply(ready)));
  visibility(true);
  visibility(false);
  await advance(10_000);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("does not renew a hidden view's observation window on return", async () => {
  hidden = true;
  renderHook(() => useSessionSummary(scope));
  await advance(60_000);
  visibility(false);
  await advance(2_000);
  expect(fetcher).not.toHaveBeenCalled();
});

it("aborts hidden requests, rejects their late result and waits for settlement before resuming", async () => {
  const first = deferred();
  fetcher.mockReturnValueOnce(first.promise).mockImplementation(async () => reply(ready));
  const { result } = renderHook(() => useSessionSummary(scope));
  const signal = fetcher.mock.calls[0][1]?.signal;
  visibility(true);
  expect(signal?.aborted).toBe(true);
  visibility(false);
  await advance(1_000);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await act(async () => first.resolve(reply({ ...ready, summary: "Obsolete hidden response" })));
  expect(result.current.data).toBeUndefined();
  await advance(0);
  expect(result.current.data?.summary).toEqual(ready);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("terminates a hung request after fifteen seconds without overlapping retries", async () => {
  const pending = deferred();
  fetcher.mockReturnValue(pending.promise);
  const { result } = renderHook(() => useSessionSummary(scope));
  await advance(15_000);
  expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(result.current.error).toBeInstanceOf(Error);
  await act(async () => pending.resolve(reply(ready)));
  visibility(true);
  visibility(false);
  await advance(60_000);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(result.current.data).toBeUndefined();
});

it("aborts on unmount, discards a transport-ignoring late result and removes timer/visibility work", async () => {
  const old = deferred();
  fetcher.mockReturnValueOnce(old.promise);
  const { result, unmount } = renderHook(() => useSessionSummary(scope));
  const signal = fetcher.mock.calls[0][1]?.signal;
  const before = result.current;
  unmount();
  expect(signal?.aborted).toBe(true);
  await act(async () => old.resolve(reply(ready)));
  visibility(true);
  visibility(false);
  await advance(120_000);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(result.current).toBe(before);
  expect(vi.getTimerCount()).toBe(0);
});

it.each([
  { accountId: "account-b" }, { workspaceId: "workspace-b" },
  { sessionId: "session-b" }, { source: "claude" }, { attempt: 1 },
])("fences superseded scope and late results for %j", async (change) => {
  const old = deferred();
  fetcher.mockReturnValueOnce(old.promise);
  const { result, rerender } = renderHook((props) => useSessionSummary(props), { initialProps: scope });
  const signal = fetcher.mock.calls[0][1]?.signal;
  rerender({ ...scope, ...change });
  await flush();
  expect(signal?.aborted).toBe(true);
  expect(result.current.data?.summary).toEqual(empty);
  await act(async () => old.resolve(reply(ready)));
  expect(result.current.data?.summary).toEqual(empty);
});

it("does no work for unknown identity, and aborts/rejects pending work when identity becomes unknown", async () => {
  const old = deferred();
  fetcher.mockReturnValueOnce(old.promise);
  const { result, rerender } = renderHook((props) => useSessionSummary(props), { initialProps: { ...scope, accountId: null as string | null } });
  expect(fetcher).not.toHaveBeenCalled();
  rerender(scope);
  const signal = fetcher.mock.calls[0][1]?.signal;
  rerender({ ...scope, accountId: null });
  expect(signal?.aborted).toBe(true);
  await act(async () => old.resolve(reply(ready)));
  expect(result.current.data).toBeUndefined();
  await advance(60_000);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("clears recorded data immediately when its account scope is removed", async () => {
  fetcher.mockImplementation(async () => reply(ready));
  const { result, rerender } = renderHook((props) => useSessionSummary(props), { initialProps: scope });
  await flush();
  expect(result.current.data?.summary).toEqual(ready);
  rerender({ ...scope, accountId: null });
  expect(result.current.data).toBeUndefined();
});

it.each([400, 401, 403, 404, 410, 429, 501, 503])("stops on HTTP %i without retrying an empty result", async (status) => {
  fetcher.mockResolvedValue(new Response("{}", { status }));
  const { result } = renderHook(() => useSessionSummary(scope));
  await flush();
  expect(result.current.error).toBeInstanceOf(Error);
  await advance(60_000);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each([
  { summary: { ...empty, invented: "invalid inner field" } },
  { summary: { ...ready, model: "" } },
  { summary: { ...ready, builtAt: "invalid" } },
  { summary: { status: "pending" } },
])("stops on an invalid summary/provenance response %j", async (body) => {
  fetcher.mockResolvedValue(Response.json(body));
  const { result } = renderHook(() => useSessionSummary(scope));
  await flush();
  expect(result.current.error).toBeInstanceOf(Error);
  await advance(60_000);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("stops on network failure and on unsupported without visibility-triggered retries", async () => {
  fetcher.mockRejectedValueOnce(new TypeError("Network unavailable"));
  const { result, rerender } = renderHook((props) => useSessionSummary(props), { initialProps: scope });
  await flush();
  expect(result.current.error).toBeInstanceOf(TypeError);
  visibility(true);
  visibility(false);
  await advance(2_000);
  expect(fetcher).toHaveBeenCalledTimes(1);
  fetcher.mockResolvedValue(reply({ status: "unsupported" }));
  rerender({ ...scope, attempt: 1 });
  await flush();
  expect(result.current.data?.summary).toEqual({ status: "unsupported" });
  visibility(true);
  visibility(false);
  await advance(60_000);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
