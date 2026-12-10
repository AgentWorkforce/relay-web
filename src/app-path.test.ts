import { afterEach, expect, it } from "vitest";
import { appPath, loginHref, serverLoginHref, sessionVisualizationsEnabled, sessionAgentNamesEnabled, operatorViewEnabled } from "./app-path";

afterEach(() => {
  delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
});

it("uses the configured same-origin paths", () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = {
    appPath: "/",
    loginPath: "/login",
  };
  expect(appPath()).toBe("/");
  expect(loginHref("/x")).toBe("/#/sign-in?next=%2Fx");
  expect(serverLoginHref("/x")).toBe("/login?next=%2Fx");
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

it("keeps the Operator view on hosted builds and off only when runtime config says false", () => {
  expect(operatorViewEnabled()).toBe(true);
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { operatorView: true };
  expect(operatorViewEnabled()).toBe(true);
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { operatorView: false };
  expect(operatorViewEnabled()).toBe(false);
});
