// Hosted Cloud's recorded summary block, loaded independently of session details.
import { z } from "zod";
import { read } from "../api/client";
import { dateTime } from "./data";

const state = z
  .strictObject({
    state: z.enum(["active", "done", "abandoned", "unknown"]),
    classifiedAt: z.iso.datetime({ offset: true }),
  })
  .nullable();
const summarySchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("ready"),
    kind: z.literal("short"),
    summary: z.string().min(1),
    model: z.string().min(1),
    builtAt: z.iso.datetime({ offset: true }),
    state,
  }),
  z.strictObject({
    status: z.literal("empty"),
    kind: z.literal("short"),
    state,
  }),
  z.strictObject({ status: z.literal("unsupported") }),
]);
export type SessionModelSummaryView = z.infer<typeof summarySchema>;

// Control #386 adds the session's cached, model-written brief title beside the
// summary. It is the latest stored title whatever its freshness: it can come
// with an empty summary, may predate recent activity and has no generation
// time. A Control without it omits the field; both read as `null`.
const readSchema = z.object({
  summary: summarySchema,
  title: z
    .string()
    .nullish()
    .transform((title) => title?.trim() || null),
});
export type SessionModelSummaryRead = z.infer<typeof readSchema>;

export async function sessionModelSummary(
  workspace: string,
  session: { sessionId: string; source: string },
  signal: AbortSignal,
): Promise<SessionModelSummaryRead> {
  const query = new URLSearchParams({ source: session.source, kind: "short" });
  const response = await read(
    `/v1/workspaces/${encodeURIComponent(workspace)}/sessions/${encodeURIComponent(session.sessionId)}/summary?${query}`,
    signal,
  );
  return readSchema.parse(response);
}

const labels = {
  active: "Active",
  done: "Done",
  abandoned: "Abandoned",
  unknown: null,
};

export function SessionModelSummary({
  summary,
  title = null,
}: {
  summary: SessionModelSummaryView | { status: "unavailable" } | undefined;
  /** The recorded brief title, when the page heading does not already show it. */
  title?: string | null;
}) {
  if (!summary || summary.status === "unsupported") return null;
  const stateLabel =
    summary.status === "ready" || summary.status === "empty"
      ? summary.state && labels[summary.state.state]
      : null;
  return (
    <section aria-label="Session summary" className="flex flex-col gap-1.5">
      <h3 className="text-xs font-medium text-muted-foreground">Summary</h3>
      {title && summary.status !== "unavailable" && (
        <p className="text-sm font-medium leading-snug">{title}</p>
      )}
      {summary.status === "ready" ? (
        <>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">
            {summary.summary}
          </p>
          <p className="text-[11px] text-muted-foreground">
            {[stateLabel, summary.model].filter(Boolean).join(" · ")}
            {" · built "}
            <time dateTime={summary.builtAt}>{dateTime(summary.builtAt)}</time>
          </p>
        </>
      ) : summary.status === "empty" ? (
        <p className="text-xs text-muted-foreground">
          No summary yet{stateLabel ? ` · ${stateLabel}` : ""}
        </p>
      ) : (
        <p role="status" className="text-xs text-muted-foreground">
          Summary unavailable
        </p>
      )}
    </section>
  );
}
