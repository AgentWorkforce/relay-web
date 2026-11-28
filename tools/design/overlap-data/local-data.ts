// Serves one local overlap file to this machine's browser, and nothing else. Set OVERLAP_DATA_FILE to an
// absolute path outside the repository. The file is never imported, bundled or copied.
import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";
import type { IncomingMessage } from "node:http";
import type { Plugin } from "vite";
import { masked, parseOverlapFile } from "./contract";

export const ROUTE = "/__local/overlaps.json";
const LOOPBACK = /^(127\.0\.0\.1|localhost)(:\d+)?$/;

/** The only requests answered: this page's own, on loopback. Vite allows other localhost origins; this doesn't. */
export const allowed = (r: Pick<IncomingMessage, "method" | "headers">) =>
  r.method === "GET" && LOOPBACK.test(r.headers.host ?? "") && r.headers["sec-fetch-site"] === "same-origin";

export function readLocal(file: string, repository: string) {
  if (!isAbsolute(file)) throw new Error("OVERLAP_DATA_FILE must be an absolute path");
  const real = realpathSync(file);
  const inside = relative(realpathSync(repository), real);
  if (!isAbsolute(inside) && inside !== ".." && !inside.startsWith(`..${sep}`)) throw new Error("OVERLAP_DATA_FILE must be outside the repository");
  const s = statSync(real);
  if (!s.isFile() || (s.mode & 0o077) !== 0) throw new Error("OVERLAP_DATA_FILE must be a file only you can read (chmod 600)");
  return parseOverlapFile(JSON.parse(readFileSync(real, "utf8")));
}

export function localOverlapData(repository: string): Plugin {
  return {
    name: "design-local-overlap-data",
    configureServer(server) {
      server.middlewares.use(ROUTE, (request, response) => {
        const send = (status: number, body: unknown) => {
          response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
          response.end(JSON.stringify(body));
        };
        response.removeHeader("Access-Control-Allow-Origin");
        if (!allowed(request)) return send(403, { error: "local_page_only" });
        const file = process.env.OVERLAP_DATA_FILE;
        if (!file) return send(404, { error: "no_local_data" });
        try {
          // Names only when the page asks for them
          const data = readLocal(file, repository);
          send(200, /[?&]names=1(&|$)/.test(request.url ?? "") ? data : masked(data));
        } catch (error) {
          console.error(error instanceof Error ? error.message : "overlap data could not be read");
          send(422, { error: "local_data_refused" });
        }
      });
    },
  };
}
