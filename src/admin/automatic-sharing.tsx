import { useId, useState } from "react";
import { z } from "zod";
import { useProductCapabilities } from "../features/product-capabilities";
import { Button, Switch } from "../shell/ui";
import { adminRequest } from "./api";
import { message, useLoad } from "./use-load";

// Control's per-workspace setting (relay-control docs/team-scoped-sessions.md). Any member reads it;
// only owners may choose all_teams. An unknown value is a newer server's: shown as off, never guessed at.
const settings = z.object({ defaultAudience: z.string() });

const OFF_NOW: Record<string, string> = {
  private: "Off. New sessions stay private until someone shares them.",
  single_team: "Off. The workspace's team setting decides who sees new sessions.",
  workspace: "Off. New sessions are shared with the whole workspace.",
};

/** Owners choose whether members' new sessions go to their groups. Only where sessions have access lists. */
export function AutomaticSharing(props: { workspaceId: string; isOwner: boolean }) {
  const { status, capabilities } = useProductCapabilities();
  return status === "ready" && capabilities.session_access ? <Setting {...props} /> : null;
}

function Setting({ workspaceId, isOwner }: { workspaceId: string; isOwner: boolean }) {
  const path = `/v1/workspaces/${encodeURIComponent(workspaceId)}/session-audience`;
  const current = useLoad((signal) => adminRequest(path, settings, { signal }));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const id = useId();
  // A failed read back leaves the previous value in `data`: it may be out of date, so it is not shown.
  const saved = current.error ? null : current.data;
  const on = saved?.defaultAudience === "all_teams";

  async function choose(next: boolean) {
    setBusy(true);
    setProblem("");
    try {
      await adminRequest(path, null, { method: "PATCH", body: { defaultAudience: next ? "all_teams" : "private" } });
    } catch (error) {
      setProblem(message(error));
    } finally {
      setBusy(false);
      current.reload();
    }
  }

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-3 border-t border-[var(--border-default)] pt-5">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h3 id={`${id}-title`} className="font-medium">Share new sessions with groups</h3>
          <p id={`${id}-about`} className="text-sm text-muted-foreground">
            When this is on and a member starts a session, everyone in their groups can read it. Owners' new
            sessions stay private unless they share them. Sessions that already exist don't change.
          </p>
        </div>
        {saved && (
          <Switch checked={on} disabled={busy || !isOwner} aria-labelledby={`${id}-title`}
            aria-describedby={`${id}-about`} onCheckedChange={(next) => void choose(next)} />
        )}
      </div>
      {problem && <p role="alert" className="text-sm">{problem}</p>}
      {current.error
        ? <p role="alert" className="text-sm">Could not load this setting. <Button onClick={current.reload}>Retry</Button></p>
        : !saved
          ? <p role="status" className="text-sm">Loading setting…</p>
          : (
            <p role="status" className="text-sm">
              {on
                ? "On. Members who are in no group keep their sessions private."
                : OFF_NOW[saved.defaultAudience] ?? "Off."}
              {!isOwner && " Only an owner can change this."}
            </p>
          )}
    </section>
  );
}
