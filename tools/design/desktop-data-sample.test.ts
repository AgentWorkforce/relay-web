// The same checks for the sample without the demos' story (?demo=0)
import { vi } from "vitest";

vi.hoisted(() => history.replaceState(null, "", "?demo=0"));
import "./desktop-data.test";
