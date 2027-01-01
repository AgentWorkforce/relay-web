import type { SignInMethods } from "./contracts";

/** How someone invited to this installation gets in. */
export type SignInPath =
  | { kind: "sso"; name: string }
  | { kind: "emailLink" }
  /** The invite link itself lets them choose a first password. */
  | { kind: "choosePassword" }
  /** They register a password by email. */
  | { kind: "selfServicePassword" }
  | { kind: "none" };

export function signInPath(methods: SignInMethods): SignInPath {
  const sso = methods.oidc ?? methods.microsoft;
  if (sso) return { kind: "sso", name: sso.displayName };
  if (methods.emailLink) return { kind: "emailLink" };
  if (methods.invitePasswordSetup) return { kind: "choosePassword" };
  // Absent on a relay-control whose password sign-in always had self-service.
  if (methods.password && methods.passwordSelfService !== false)
    return { kind: "selfServicePassword" };
  return { kind: "none" };
}

/** The one sentence the invite dialog and the link notice both use. */
export function signInSentence(path: SignInPath): string {
  switch (path.kind) {
    case "sso":
      return `They sign in with ${path.name} using the invited email.`;
    case "emailLink":
      return "They sign in with a link emailed to the invited address.";
    case "choosePassword":
      // An address that already has a password is not offered a new one.
      return "They open the link and choose their own password, or sign in with the one they already have here.";
    case "selfServicePassword":
      return "They sign in with the invited email and a password they set up themselves.";
    case "none":
      return "No sign-in method is configured; they won't be able to sign in until your operator sets one up.";
  }
}
