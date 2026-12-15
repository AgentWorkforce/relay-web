import { z } from "zod";
import { adminRequest } from "../admin/api";

const acknowledgement = z.object({ updated: z.literal(true) });
const enc = encodeURIComponent;

/** Control checks the signed-in member; History owns the uploaded-copy fence. */
export function removeOwnUploadedCopy(workspaceId: string, sessionId: string, source: string, confirmedUserId: string, signal?: AbortSignal) {
  return adminRequest(
    `/v1/workspaces/${enc(workspaceId)}/sessions/${enc(sessionId)}?${new URLSearchParams({ source })}`,
    acknowledgement,
    {
      method: "DELETE",
      signal,
      headers: {
        "X-Confirm-Removal": "remove-cloud-copy",
        "X-Confirm-Removal-User-Id": confirmedUserId,
      },
    },
  );
}
