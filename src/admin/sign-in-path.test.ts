import { expect, it } from "vitest";
import type { SignInMethods } from "./contracts";
import { signInPath, signInSentence } from "./sign-in-path";

const nothing: SignInMethods = {
  oidc: null,
  microsoft: null,
  emailLink: false,
  inviteEmail: false,
  autoJoinDomains: [],
  inviteTtlHours: 168,
};
const everything: SignInMethods = {
  ...nothing,
  oidc: { displayName: "Acme SSO", allowedDomains: [] },
  microsoft: { displayName: "Microsoft" },
  emailLink: true,
  password: true,
  passwordSelfService: true,
  invitePasswordSetup: true,
};

it("picks the first way in: SSO, Microsoft, email link, the invite link, self-service, none", () => {
  const methods = { ...everything };
  expect(signInPath(methods)).toEqual({ kind: "sso", name: "Acme SSO" });
  methods.oidc = null;
  expect(signInPath(methods)).toEqual({ kind: "sso", name: "Microsoft" });
  methods.microsoft = null;
  expect(signInPath(methods)).toEqual({ kind: "emailLink" });
  methods.emailLink = false;
  expect(signInPath(methods)).toEqual({ kind: "choosePassword" });
  methods.invitePasswordSetup = false;
  expect(signInPath(methods)).toEqual({ kind: "selfServicePassword" });
  methods.passwordSelfService = false;
  expect(signInPath(methods)).toEqual({ kind: "none" });
  expect(signInPath(nothing)).toEqual({ kind: "none" });
});

it("self-service needs password sign-in itself to be on, and is on unless reported off", () => {
  expect(signInPath({ ...nothing, password: true })).toEqual({ kind: "selfServicePassword" });
  expect(signInPath({ ...nothing, passwordSelfService: true })).toEqual({ kind: "none" });
});

it("says one sentence for each way in", () => {
  expect(signInSentence({ kind: "sso", name: "Acme SSO" })).toBe(
    "They sign in with Acme SSO using the invited email.",
  );
  expect(signInSentence({ kind: "emailLink" })).toMatch(/link emailed to the invited address/);
  // An address that already has a password is not offered a new one.
  expect(signInSentence({ kind: "choosePassword" })).toBe(
    "They open the link and choose their own password, or sign in with the one they already have here.",
  );
  expect(signInSentence({ kind: "selfServicePassword" })).toMatch(/set up themselves/);
  expect(signInSentence({ kind: "none" })).toMatch(/won't be able to sign in until your operator/);
});
