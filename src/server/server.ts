import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { handleApi } from "./api.ts";
import type { ApiContext, ApiResponse } from "./api.ts";
import { REAL_PORTS } from "./settings.ts";
import type { SettingsPorts } from "./settings.ts";
import { fontPath, readStatic } from "./static.ts";

export interface UiServerOptions {
  /** The run directory shown. Only ever read. */
  readonly runDir: string;
  /** The directory holding `index.html` and the interface's modules. */
  readonly uiDir: string;
  /** The `@fontsource-variable` directory. */
  readonly fontsDir: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly ports?: SettingsPorts;
}

export const LOOPBACK = "127.0.0.1";
const HOSTS = new Set([LOOPBACK, "localhost", "[::1]"]);

/** Nothing from a run is ever treated as markup or script by the browser. */
const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "content-security-policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
};

/**
 * Tirion's session export is one HTML file with its own inline styles and no script. It is shown as a
 * sandboxed document: no script, no network, no form, and it cannot reach the interface around it.
 */
const TRANSCRIPT_HEADERS: Readonly<Record<string, string>> = {
  ...SECURITY_HEADERS,
  "content-security-policy":
    "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

function send(response: ServerResponse, status: number, type: string, body: string | Buffer, headers = SECURITY_HEADERS): void {
  response.writeHead(status, { ...headers, "content-type": type });
  response.end(body);
}

function sendApi(response: ServerResponse, result: ApiResponse): void {
  if ("transcript" in result) send(response, result.status, "text/html; charset=utf-8", result.transcript, TRANSCRIPT_HEADERS);
  else if ("text" in result) send(response, result.status, "text/plain; charset=utf-8", result.text);
  else send(response, result.status, "application/json; charset=utf-8", JSON.stringify(result.body));
}

function hostAllowed(request: IncomingMessage): boolean {
  const host = request.headers.host ?? "";
  const name = host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0] ?? "";
  return HOSTS.has(name);
}

async function sendStatic(response: ServerResponse, options: UiServerOptions, pathname: string, head: boolean): Promise<void> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    send(response, 400, "text/plain; charset=utf-8", "bad path");
    return;
  }
  const font = fontPath(decoded);
  const file =
    font === null
      ? await readStatic(options.uiDir, decoded === "/" ? "index.html" : decoded)
      : await readStatic(options.fontsDir, font);
  if (file === null) send(response, 404, "text/plain; charset=utf-8", "not found");
  else send(response, 200, file.type, head ? Buffer.alloc(0) : file.body);
}

async function route(request: IncomingMessage, response: ServerResponse, options: UiServerOptions, api: ApiContext): Promise<void> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.setHeader("allow", "GET, HEAD");
    send(response, 405, "text/plain; charset=utf-8", "this interface is read-only");
    return;
  }
  if (!hostAllowed(request)) {
    send(response, 403, "text/plain; charset=utf-8", "unexpected host");
    return;
  }
  const { pathname } = new URL(request.url ?? "/", `http://${LOOPBACK}`);
  if (pathname.startsWith("/api/")) sendApi(response, await handleApi(pathname, api));
  else await sendStatic(response, options, pathname, request.method === "HEAD");
}

/** A read-only server for one run directory. It is not listening yet. */
export function createUiServer(options: UiServerOptions): Server {
  const api: ApiContext = { runDir: options.runDir, env: options.env ?? process.env, ports: options.ports ?? REAL_PORTS };
  return createServer((request, response) => {
    route(request, response, options, api).catch((error: unknown) => {
      if (response.headersSent) {
        response.destroy();
        return;
      }
      send(response, 500, "application/json; charset=utf-8", JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    });
  });
}

/** Listens on 127.0.0.1 only. Port 0 picks a free one. */
export function listenUi(server: Server, port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, LOOPBACK, () => {
      server.off("error", reject);
      resolve(`http://${LOOPBACK}:${(server.address() as AddressInfo).port}/`);
    });
  });
}
