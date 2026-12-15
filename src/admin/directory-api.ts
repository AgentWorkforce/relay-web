import { z } from "zod";
import { adminRequest } from "./api";

const group = z.object({ id: z.string().min(1), display_name: z.string().trim().min(1).nullable() });
const directory = z.object({ groups: z.array(group) });
const detail = z.object({ members: z.array(z.object({ user_id: z.string().min(1) })) });
export type DirectoryGroup = z.infer<typeof group>;

export function directoryApi(workspace: string) {
  const base = `/v1/workspaces/${encodeURIComponent(workspace)}/directory/groups`;
  const path = (id: string) => `${base}/${encodeURIComponent(id)}`;
  return {
    list: async (signal: AbortSignal) =>
      (await adminRequest(base, directory, { signal })).groups,
    members: async (id: string, signal: AbortSignal) =>
      (await adminRequest(path(id) + "/members", detail, { signal })).members.map(member => member.user_id),
    create: (name: string) =>
      adminRequest(base, null, { method: "POST", body: { display_name: name } }),
    rename: (id: string, name: string) =>
      adminRequest(path(id), null, { method: "PATCH", body: { display_name: name } }),
    remove: (id: string) => adminRequest(path(id), null, { method: "DELETE" }),
    addMember: (id: string, user: string) =>
      adminRequest(path(id) + "/members", null, { method: "POST", body: { user_id: user } }),
    removeMember: (id: string, user: string) =>
      adminRequest(path(id) + "/members/" + encodeURIComponent(user), null, { method: "DELETE" }),
  };
}
