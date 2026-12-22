import { useState } from "react";
import { ApiError } from "./api";
import { Button, Input } from "../shell/ui";
import type { Member } from "./contracts";
import { directoryApi, type DirectoryGroup } from "./directory-api";
import { message, useLoad } from "./use-load";

type Props = { workspaceId: string; members: Member[] };

export function DirectoryGroups(props: Props) {
  const [selected, setSelected] = useState("");
  const [revision, setRevision] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [uncertain, setUncertain] = useState(false);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(write: () => Promise<unknown>, retiredId?: string) {
    setBusy(true);
    setProblem("");
    setUncertain(false);
    try {
      await write();
    } catch (error) {
      const code = error instanceof ApiError
        ? (error.body as { code?: string } | null)?.code ?? error.code : null;
      if (error instanceof ApiError && error.status === 503 && code === "directory_publish_failed") {
        setProblem("Change saved, but the directory could not be published. Do not repeat the change.");
      } else if (code === "name_in_use") {
        setProblem("Choose a different group name. Names must be unique regardless of case.");
        return;
      } else {
        setUncertain(true);
        setProblem(message(error) + " Refresh the directory to check what was saved before retrying.");
        return;
      }
    } finally {
      setBusy(false);
    }
    setDrafts({});
    if (retiredId) setSelected(current => current === retiredId ? "" : current);
    setRevision(value => value + 1);
  }

  return (
    <section aria-label="Directory groups" className="space-y-3 border-t border-[var(--border-default)] pt-5">
      <h3 className="font-medium">Directory groups</h3>
      <p className="text-sm text-muted-foreground">
        Members can read sessions shared with their group. Removing a member ends access through that group.
      </p>
      {problem && <p role="alert">{problem}</p>}
      {uncertain && <Button disabled={busy} onClick={() => setRevision(value => value + 1)}>Refresh directory</Button>}
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        <Directory drafts={drafts} edit={(id, value) => setDrafts(current => ({ ...current, [id]: value }))}
          selected={selected} setSelected={setSelected} key={revision} {...props} save={save} />
      </fieldset>
    </section>
  );
}

// Keep unsaved names across read-only refreshes, including a failed read and retry.
type Save = {
  drafts: Record<string, string>;
  edit: (id: string, value: string) => void;
  save: (write: () => Promise<unknown>, retiredId?: string) => Promise<void>;
};

function Directory({ workspaceId, members, save, drafts, edit, selected, setSelected }: Props & Save & { selected: string; setSelected: (id: string) => void }) {
  const api = directoryApi(workspaceId);
  const groups = useLoad(api.list);
  const name = drafts[""] ?? "";
  if (groups.error) return <p role="alert">Could not load directory groups. <Button onClick={groups.reload}>Retry</Button></p>;
  if (!groups.data) return <p role="status">Loading groups…</p>;
  return (
    <>
      <form className="flex gap-2" onSubmit={event => {
        event.preventDefault();
        if (name.trim() && name.trim().length <= 80) void save(() => api.create(name.trim()));
      }}>
        <Input maxLength={80} aria-label="New group name" placeholder="New group name" value={name} onChange={event => edit("", event.target.value)} />
        <Button disabled={!name.trim() || name.trim().length > 80} type="submit">Create group</Button>
      </form>
      {groups.data.length === 0 && <p className="text-sm">No directory groups yet.</p>}
      {groups.data.map(group => (
        <div key={group.id} className="space-y-2">
          <Button variant="outline" aria-expanded={selected === group.id}
            onClick={() => setSelected(selected === group.id ? "" : group.id)}>
            {group.display_name ?? group.id}
          </Button>
          {selected === group.id && (
            <GroupEditor drafts={drafts} edit={edit} group={group} members={members} workspaceId={workspaceId} save={save} />
          )}
        </div>
      ))}
    </>
  );
}

function GroupEditor({ group, workspaceId, members, save, drafts, edit }: Props & Save & { group: DirectoryGroup }) {
  const api = directoryApi(workspaceId);
  const roster = useLoad(signal => api.members(group.id, signal));
  const name = drafts[group.id] ?? group.display_name ?? "";
  const [user, setUser] = useState("");
  const [confirm, setConfirm] = useState(false);
  const available = members.filter(member => !roster.data?.includes(member.userId));
  return (
    <div className="space-y-3 rounded-lg border border-[var(--border-default)] p-4 text-sm">
      <form className="flex gap-2" onSubmit={event => {
        event.preventDefault();
        if (name.trim() && name.trim().length <= 80) void save(() => api.rename(group.id, name.trim()));
      }}>
        <Input maxLength={80} aria-label="Group name" value={name} onChange={event => edit(group.id, event.target.value)} />
        <Button type="submit" disabled={!name.trim() || name.trim().length > 80 || name.trim() === group.display_name}>Rename</Button>
      </form>
      {roster.error && <p role="alert">Could not load members. <Button onClick={roster.reload}>Retry</Button></p>}
      {roster.data && (
        <>
          {roster.data.map(id => {
            const label = members.find(member => member.userId === id)?.email ?? id;
            return (
              <div key={id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="break-all">{label}</span>
                <Button variant="outline" aria-label={`Remove ${label} from group`}
                  onClick={() => void save(() => api.removeMember(group.id, id))}>Remove</Button>
              </div>
            );
          })}
          {available.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <select aria-label="Group member" className="min-w-0 flex-1 bg-transparent" value={user} onChange={event => setUser(event.target.value)}>
                <option value="">Choose a member</option>
                {available.map(member => <option key={member.userId} value={member.userId}>{member.email}</option>)}
              </select>
              <Button disabled={!user} onClick={() => void save(() => api.addMember(group.id, user))}>Add member</Button>
            </div>
          )}
        </>
      )}
      {confirm ? (
        <div className="flex flex-wrap items-center gap-2">
          <p>Delete {group.display_name ?? group.id}? Members will lose access through this group.</p>
          <Button onClick={() => void save(() => api.remove(group.id), group.id)}>Confirm deletion</Button>
          <Button variant="outline" onClick={() => setConfirm(false)}>Cancel</Button>
        </div>
      ) : <Button variant="outline" onClick={() => setConfirm(true)}>Delete group</Button>}
    </div>
  );
}
