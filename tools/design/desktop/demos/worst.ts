// Dev-only (break-ui): ?data=worst also stresses the demos – the longest realistic values each demo shows.
// No imports, so every demo data file can read it without an import cycle through model.ts.
export const DEMO_WORST =
  typeof location !== "undefined" &&
  (new URLSearchParams(location.search).get("data") === "worst" || new URLSearchParams(location.search).get("worst") === "1");
