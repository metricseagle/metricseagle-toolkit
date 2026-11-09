// T015: HTTP + HTTPS fixture server on 127.0.0.1 with a full request log.
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";
import type { AddressInfo } from "node:net";
import { testPki, type LeafName } from "./certs.js";

export interface Route {
  status?: number;
  headers?: Record<string, string>;
  body?: string | Buffer;
  /** Delay before the response headers are sent. */
  delayMs?: number;
  /** Send headers and a first chunk, then never finish. */
  hang?: boolean;
  encoding?: "gzip" | "br";
}

export interface SiteDef {
  host?: string;
  routes: Record<string, Route>;
  /** Delay added to every response, on top of the route's own. */
  latencyMs?: number;
  /** Plain HTTP on port 80: redirect to HTTPS, serve the same routes, or not listen at all. */
  http?: "redirect" | "serve" | "none" | Route;
  /** Serve routes over HTTPS (default true). */
  https?: boolean;
}

export interface LoggedRequest {
  scheme: "http" | "https";
  method: string;
  path: string;
  host: string;
  hasCookie: boolean;
  hasAuthorization: boolean;
  hasBody: boolean;
  at: number;
}

export interface RunningSite {
  host: string;
  httpsPort: number;
  httpPort: number;
  /** Value for METRICSEAGLE_SCAN_CONNECT_TO and the scanner's connectTo option. */
  connectTo: string;
  url: string;
  requests: LoggedRequest[];
  peakConcurrent: () => number;
  ports: number[];
  close: () => Promise<void>;
}

export const HTML = { "content-type": "text/html; charset=utf-8" };
export const JS = { "content-type": "text/javascript" };

export const GOOD_HEADERS: Record<string, string> = {
  "content-security-policy": "default-src 'self'; frame-ancestors 'none'",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
};

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });
}

export async function startSite(
  def: SiteDef,
  opts: { tlsLeaf?: LeafName } = {},
): Promise<RunningSite> {
  const host = def.host ?? "shop.example.test";
  const requests: LoggedRequest[] = [];
  let open = 0;
  let peak = 0;
  const sockets = new Set<net.Socket>();

  const serve =
    (scheme: "http" | "https", routes: Record<string, Route> | null, fixed?: Route) =>
    (req: http.IncomingMessage, res: http.ServerResponse) => {
      // A request counts as open from its arrival until its last byte is written ("finish"),
      // or until the connection drops first ("close"), whichever comes first.
      open++;
      peak = Math.max(peak, open);
      let counted = true;
      const done = () => {
        if (counted) open--;
        counted = false;
      };
      res.on("finish", done);
      res.on("close", done);
      const path = req.url ?? "/";
      let sawBody = false;
      req.on("data", () => (sawBody = true));
      req.on("end", () => {
        requests.push({
          scheme,
          method: req.method ?? "",
          path,
          host: req.headers.host ?? "",
          hasCookie: req.headers.cookie !== undefined,
          hasAuthorization: req.headers.authorization !== undefined,
          hasBody: sawBody,
          at: Date.now(),
        });
        const route = fixed ?? routes?.[path.split("#")[0] ?? path];
        const respond = () => {
          if (!route) {
            res.writeHead(404, HTML).end("<!doctype html><title>Not found</title>");
            return;
          }
          let body =
            typeof route.body === "string"
              ? Buffer.from(route.body)
              : (route.body ?? Buffer.alloc(0));
          const headers: Record<string, string> = { ...(route.headers ?? {}) };
          if (route.encoding === "gzip") {
            body = zlib.gzipSync(body);
            headers["content-encoding"] = "gzip";
          } else if (route.encoding === "br") {
            body = zlib.brotliCompressSync(body);
            headers["content-encoding"] = "br";
          }
          if (route.hang) {
            res.writeHead(route.status ?? 200, headers);
            res.write(body.subarray(0, Math.min(16, body.length)));
            return; // never ends
          }
          res.writeHead(route.status ?? 200, headers);
          res.end(req.method === "HEAD" ? undefined : body);
        };
        const delay = (def.latencyMs ?? 0) + (route?.delayMs ?? 0);
        if (delay > 0) setTimeout(respond, delay);
        else respond();
      });
    };

  const track = (server: net.Server) =>
    server.on("connection", (s: net.Socket) => {
      sockets.add(s);
      s.on("close", () => sockets.delete(s));
    });
  const listen = (server: net.Server) =>
    new Promise<number>((resolve) =>
      server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)),
    );

  const servers: net.Server[] = [];
  let httpsPort: number;
  if (def.https === false) {
    httpsPort = await freePort();
  } else {
    const pki = await testPki();
    const leaf = pki.leaves[opts.tlsLeaf ?? "valid"];
    const httpsServer = https.createServer(
      { cert: leaf.cert, key: leaf.key, minVersion: "TLSv1.2" },
      serve("https", def.routes),
    );
    track(httpsServer);
    servers.push(httpsServer);
    httpsPort = await listen(httpsServer);
  }

  const mode = def.http ?? "redirect";
  let httpPort: number;
  if (mode === "none") {
    httpPort = await freePort();
  } else {
    const handler =
      mode === "redirect"
        ? serve("http", null, undefined)
        : mode === "serve"
          ? serve("http", def.routes)
          : serve("http", null, mode);
    const httpServer = http.createServer(
      mode === "redirect"
        ? (req, res) => {
            const path = req.url ?? "/";
            requests.push({
              scheme: "http",
              method: req.method ?? "",
              path,
              host: req.headers.host ?? "",
              hasCookie: req.headers.cookie !== undefined,
              hasAuthorization: req.headers.authorization !== undefined,
              hasBody: false,
              at: Date.now(),
            });
            res.writeHead(301, { location: `https://${host}${path}` }).end();
          }
        : handler,
    );
    track(httpServer);
    servers.push(httpServer);
    httpPort = await listen(httpServer);
  }

  const connectTo = `${host}:443:127.0.0.1:${httpsPort},${host}:80:127.0.0.1:${httpPort}`;
  return {
    host,
    httpsPort,
    httpPort,
    connectTo,
    url: `https://${host}/`,
    requests,
    peakConcurrent: () => peak,
    ports: [httpsPort, httpPort],
    close: async () => {
      for (const s of sockets) s.destroy();
      await Promise.all(servers.map((s) => new Promise((r) => s.close(() => r(null)))));
    },
  };
}
