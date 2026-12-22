import { afterEach, expect, it } from "vitest";
import { appPath, loginHref, serverLoginHref, sessionVisualizationsEnabled, sessionAgentNamesEnabled, operatorViewEnabled, approvalsViewEnabled } from "./app-path";

afterEach(() => {
  delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
});

it("uses the configured same-origin paths", () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = {
    appPath: "/",
    loginPath: "/login",
  };
  expect(appPath()).toBe("/");
  // Signed out always goes to relaycontrol's /login, never the in-app card.
  expect(loginHref("/x")).toBe("/login?next=%2Fx");
  expect(loginHref("/#/settings/workspace")).toBe("/login?next=%2F%23%2Fsettings%2Fworkspace");
  expect(serverLoginHref("/x")).toBe("/login?next=%2Fx");
  expect(serverLoginHref("/x", "sh_inv_abc&d")).toBe("/login?next=%2Fx&invite=sh_inv_abc%26d");
});

it("adds next and invite as their own parameters to a configured login path with a query or fragment", () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { loginPath: "/login?lang=en#top" };
  expect(serverLoginHref("/x", "sh_inv_abc")).toBe("/login?lang=en&next=%2Fx&invite=sh_inv_abc#top");
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { loginPath: "/login?next=%2Fold" };
  expect(loginHref("/#/a b")).toBe("/login?next=%2F%23%2Fa+b");
});

it("keeps hosted builds and custom login paths on the configured page", () => {
  expect(loginHref("/x")).toBe("/login?next=%2Fx");
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { loginPath: "/session/login" };
  expect(loginHref("/x")).toBe("/session/login?next=%2Fx");
});

it("rejects protocol-relative and absolute configured paths", () => {
  for (const bad of ["//evil.example", "/\\evil.example", "https://evil.example/"]) {
    window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { appPath: bad, loginPath: bad };
    expect(appPath()).toBe(import.meta.env.BASE_URL);
    expect(loginHref("/x")).toBe("/login?next=%2Fx");
  }
});

it.each([undefined, false, null, "true", 1])("requires an explicit boolean visualization flag (%s)", (value) => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { sessionVisualizations: value };
  expect(sessionVisualizationsEnabled()).toBe(false);
});
it("enables visualization views only for the explicit runtime boolean", () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { sessionVisualizations: true };
  expect(sessionVisualizationsEnabled()).toBe(true);
});

it.each([undefined, false, null, "true", "false", 1, {}, []])("keeps recorded-agent requests off for missing/malformed flags (%j)", (value) => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { sessionAgentNames: value };
  expect(sessionAgentNamesEnabled()).toBe(false);
});
it("enables recorded-agent requests only for the operator's strict runtime boolean", () => {
  expect(sessionAgentNamesEnabled()).toBe(false);
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { sessionAgentNames: true };
  expect(sessionAgentNamesEnabled()).toBe(true);
});

it("keeps the Operator view on hosted builds; a published runtime config shows it only on a literal true", () => {
  expect(operatorViewEnabled()).toBe(true);
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { operatorView: true };
  expect(operatorViewEnabled()).toBe(true);
  for (const value of [false, "true", "false", null, 1, undefined]) {
    window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { operatorView: value };
    expect(operatorViewEnabled()).toBe(false);
  }
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { appPath: "/" };
  expect(operatorViewEnabled()).toBe(false);
});

it("keeps the Needs your input view on hosted builds; a published runtime config shows it only on a literal true", () => {
  expect(approvalsViewEnabled()).toBe(true);
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { approvalsView: true };
  expect(approvalsViewEnabled()).toBe(true);
  for (const value of [false, "true", "false", null, 1, undefined]) {
    window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { approvalsView: value };
    expect(approvalsViewEnabled()).toBe(false);
  }
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { operatorView: true };
  expect(approvalsViewEnabled()).toBe(false);
});
