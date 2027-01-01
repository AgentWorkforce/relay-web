import { ApiError } from "./api";
import { message } from "./use-load";

const RESET_LINK_ERRORS: Record<string, string> = {
  forbidden:
    "Your role doesn't let you create this reset link. Only an owner can create one for an owner or admin.",
  reauthentication_required:
    "Sign in to the dashboard again to create a reset link.",
  member_of_other_organizations:
    "This person also belongs to, or is invited to, another organization on this installation, so you can't reset their password.",
  membership_not_found: "This person is no longer a member.",
  rate_limited: "Too many reset links. Wait a few minutes and try again.",
};

const INVITE_ERRORS: Record<string, string> = {
  invitation_not_found: "This invite no longer exists.",
  invitation_accepted: "This invite was already accepted.",
  invitation_revoked: "This invite was canceled.",
  rate_limited: "Too many invite changes. Wait a moment and try again.",
};

function describe(known: Record<string, string>, error: unknown): string {
  return error instanceof ApiError && Object.hasOwn(known, error.code)
    ? known[error.code]!
    : message(error);
}

export const resetLinkError = (error: unknown) => describe(RESET_LINK_ERRORS, error);
export const inviteError = (error: unknown) => describe(INVITE_ERRORS, error);
