import { z } from "zod";
import { read, ReadError, SignedOut } from "../api/client";
import { readCoverageSchema } from "../api/read-coverage";

const person = z.object({ userId: z.string(), name: z.string(), savedAt: z.string() });
export const shareSchema = z.object({
  id: z.string(), sessionId: z.string(), source: z.string(), title: z.string(),
  createdAt: z.string(), expiresAt: z.string(), revokedAt: z.string().nullable(),
  status: z.enum(["active", "expired", "revoked"]), openCount: z.number(),
  lastOpenedAt: z.string().nullable(), savedBy: z.array(person),
});
export type SessionShare = z.infer<typeof shareSchema>;
export const receivedSchema = z.object({
  id: z.string(), title: z.string(), source: z.string(),
  sharedBy: z.object({ name: z.string() }), sharedAt: z.string(), savedAt: z.string(),
  expiresAt: z.string(), status: z.string(),
});
export type ReceivedShare = z.infer<typeof receivedSchema>;
const emptyResource = z.object({ status: z.enum(["empty", "unavailable"]) });
const summaryResource = z.union([emptyResource, z.object({ status: z.literal("ready"), summary: z.string(), model: z.string(), builtAt: z.string() })]);
const analysisResource = z.union([emptyResource, z.object({ status: z.literal("ready"), result: z.record(z.string(), z.unknown()) })]);
export type SharedResource = z.infer<typeof summaryResource> | z.infer<typeof analysisResource>;

const ownerPath = (workspaceId: string) => `/v1/workspaces/${encodeURIComponent(workspaceId)}/session-shares`;
const receivedPath = "/v1/session-shares/received";

export async function listSessionShares(workspaceId: string, signal: AbortSignal, sessionId?: string) {
  const path = ownerPath(workspaceId) + (sessionId ? `?${new URLSearchParams({ sessionId })}` : "");
  return z.object({ shares: z.array(shareSchema) }).parse(await read(path, signal)).shares;
}
export async function listReceivedShares(signal: AbortSignal) {
  return z.object({ shares: z.array(receivedSchema) }).parse(await read(receivedPath, signal)).shares;
}
export async function receivedShare(shareId: string, signal: AbortSignal) {
  return z.object({ received: receivedSchema, shortSummary: summaryResource, longSummary: summaryResource, analysis: analysisResource })
    .parse(await read(`${receivedPath}/${encodeURIComponent(shareId)}`, signal));
}
export async function receivedEvents(shareId: string, cursor: string | null, signal: AbortSignal) {
  const query = cursor ? `?${new URLSearchParams({ cursor })}` : "";
  const page = z.object({
    events: z.array(z.record(z.string(), z.unknown())),
    members: z.array(z.object({ id: z.string(), name: z.string().nullish() })).default([]),
    nextCursor: z.string().nullish().transform((value) => value ?? null),
    incomplete: readCoverageSchema.optional(),
    error: z.boolean().optional(),
  }).parse(await read(`${receivedPath}/${encodeURIComponent(shareId)}/events${query}`, signal, { coverage: true }));
  if (page.error) throw new Error("Shared transcript unavailable");
  return page;
}

async function mutate(path: string, method: "POST" | "DELETE", body?: object) {
  const response = await fetch(`/cloud/api${path}`, {
    method, credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (response.status === 401) throw new SignedOut();
  if (!response.ok) throw new ReadError("Couldn’t update the share. Please try again.", null, response.status);
  return method === "POST" ? response.json() : null;
}
export async function createSessionShare(workspaceId: string, sessionId: string, source: string, expiresInDays: number) {
  const result = await mutate(ownerPath(workspaceId), "POST", { sessionId, source, expiresInDays });
  return z.object({ share: shareSchema, url: z.string().url() }).parse(result);
}
export async function revokeSessionShare(workspaceId: string, shareId: string) {
  await mutate(`${ownerPath(workspaceId)}/${encodeURIComponent(shareId)}`, "DELETE");
}
export async function removeReceivedShare(shareId: string) {
  await mutate(`${receivedPath}/${encodeURIComponent(shareId)}`, "DELETE");
}
