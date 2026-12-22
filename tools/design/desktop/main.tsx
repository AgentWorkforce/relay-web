// Entry for the desktop app prototype, served at /desktop/ by the workbench's Vite server.
// v2 (default): the app's functions in the browser app's design – same stylesheets as the operator view.
// ?v=1: the first concept (chat list + large chat), kept for comparison with its own stylesheet.
import "../styles.css";
import "../../../src/brand.css";
import "../../../src/styles.css";
import "../operator/fonts.css";
import "../operator/theme/agent-relay-theme.css";
import "../operator/theme/scale.css";
import "../operator/theme/flat-shell.css";
import "../operator/operator-v1.css";
import "../operator/operator-v23.css";
import "../operator2/v2.css";
import "../operator2/ask.css";
import "../operator2/access.css";
import "../operator2/teams.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { initTheme } from "../../../src/shell/theme";
import { DesktopApp } from "./App";
import { ConceptV1 } from "./ConceptV1";

const concept = new URLSearchParams(location.search).get("v") === "1";
if (concept) await import("./concept.css");
else {
  await import("./desktop.css");
  // Motion for every page, after desktop.css so its own transitions win
  await import("./motion.css");
}

initTheme();
createRoot(document.getElementById("root")!).render(<StrictMode>{concept ? <ConceptV1 /> : <DesktopApp />}</StrictMode>);
