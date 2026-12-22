// Test support: checks a body against relay-control's own schemas
// (contract.fixture.json, from openapi.yaml at 4e01093c, SessionShareError at b19cab0c,
// descriptions removed). `preview` on a share and on its create request is
// agreed but not in openapi.yaml yet: copy it from there once it is.
import { z } from "zod";
import contract from "./contract.fixture.json";

type Json = Record<string, unknown>;
const operations = contract.operations as Record<string, { request?: Json; response?: Json }>;
const compiled = new Map<string, z.ZodType>();

function check(name: string, schema: Json, body: unknown) {
  if (!compiled.has(name))
    compiled.set(name, z.fromJSONSchema({ ...schema, $defs: contract.schemas } as Parameters<typeof z.fromJSONSchema>[0]));
  const parsed = compiled.get(name)!.safeParse(body);
  if (!parsed.success) throw new Error(`${name} is not what the contract says: ${z.prettifyError(parsed.error)}`);
}

/** Throws unless this share route exists and its bodies fit. Other routes pass. */
export function checkShareContract(method: string, path: string, body: { request?: unknown; status: number; response?: unknown }) {
  if (!path.includes("session-shares")) return;
  const name = Object.keys(operations).find((key) => {
    const [verb, template] = key.split(" ") as [string, string];
    return verb === method && new RegExp(`^${template.replace(/\{[^}]+\}/g, "[^/]+")}$`).test(path);
  });
  if (!name) throw new Error(`The contract has no ${method} ${path}`);
  const { request, response } = operations[name]!;
  if (request) check(`${name} request`, request, body.request);
  if (body.status >= 400) check("SessionShareError", { $ref: "#/$defs/SessionShareError" }, body.response);
  else if (response) check(`${name} response`, response, body.response);
}
