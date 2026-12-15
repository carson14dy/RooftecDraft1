import { createHash, createHmac } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * A stand-in for the photo bucket (A52b), for tests only: a small local HTTP server that acts as the bucket and as
 * the server's role. No network, no AWS account, no real key.
 *
 *   * GET /creds answers like the container-credentials endpoint a role is read from, so a store built with a
 *     region alone finds its credentials the way it will on the server (AWS_CONTAINER_CREDENTIALS_FULL_URI).
 *   * PUT /<bucket>/<key> checks the presigned URL as S3 does: the SigV4 signature over the method, the path, the
 *     query and the signed headers (so another key, another method, another size, type or checksum fails), the
 *     expiry, and the SHA-256 the link signed against the bytes that arrived. It keeps the bytes and the checksum.
 *   * PUT /<bucket>/<key> signed in its Authorization header (the app's own write with the role, `put`, owner 8) checks
 *     the SigV4 signature and payload hash, the x-amz-checksum-sha256 against the bytes, and if-none-match: * (412).
 *   * HEAD and GET /<bucket>/<key> (with Range) read an object back, the way the app's stat and read do. HEAD
 *     reports x-amz-checksum-sha256 unless `reportChecksum` is off (a bucket that cannot say, so the app reads back).
 *   * OPTIONS answers the browser's preflight, as the bucket's browser rule will.
 *
 * The browser rule is the one A52's `storage.tf` writes: PUT only, from one origin, with the listed request headers; a
 * preflight asking for anything else is refused with no CORS headers (so a browser would refuse the send).
 *
 * `enforce: false` turns the bucket's own checks off, to show that the app's confirm step still refuses wrong bytes.
 */
export const TEST_ACCESS_KEY = "AKIATESTSTANDIN000000";
export const TEST_SECRET = "stand-in-secret-for-tests-only";
const REGION = "us-east-2";

/** The request headers A52's bucket browser rule allows (infra/aws storage.tf). */
export const CORS_ALLOWED_HEADERS = [
  "content-type",
  "content-length",
  "content-md5",
  "if-none-match",
  "x-amz-checksum-sha256",
  "x-amz-sdk-checksum-algorithm",
  "x-amz-content-sha256",
  "x-amz-date",
  "x-amz-security-token",
];

export interface FakeBucketOptions {
  /** The one page origin the browser rule names (https://app.rooftecstudio.com in production). Any other is refused. */
  allowedOrigin?: string;
  bucket?: string;
  enforce?: boolean;
  reportChecksum?: boolean;
  clock?: () => Date;
  /**
   * Request headers allowed beyond A52's list. Only a browser test harness that adds a header to every request it
   * makes (Playwright's extra headers, here x-forwarded-for, reach the cross-origin send too) sets this; the real rule
   * has no such header.
   */
  extraAllowedHeaders?: string[];
  /** The role may list the bucket (Carson, 2026-11-29): a missing key answers 404. Off, it answers 403, as before the grant. */
  roleMayList?: boolean;
  /** Answer every HEAD and GET with 500, as a bucket that is not answering (the app must say 503, not "missing"). */
  failReads?: boolean;
}

export interface StoredObject {
  bytes: Buffer;
  /** The base64 SHA-256 of the bytes the bucket holds. */
  checksum: string | null;
  puts: number;
}

export interface FakeBucket {
  url: string;
  bucket: string;
  objects: Map<string, StoredObject>;
  /** Every PUT that reached the bucket, with the answer it got. */
  log: Array<{ key: string; status: number; reason?: string }>;
  options: Required<FakeBucketOptions>;
  /** HEAD and GET requests received, so a test can show a list or a poll sends none. */
  reads: { head: number; get: number };
  setClock(clock: () => Date): void;
  close(): Promise<void>;
}

const hmac = (key: Buffer | string, data: string) => createHmac("sha256", key).update(data).digest();
const sha = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** Why a presigned request is not valid, or null when it is. Re-derives the signature from the secret. */
export function checkPresigned(req: IncomingMessage, url: URL, now: Date): string | null {
  const q = url.searchParams;
  const signature = q.get("X-Amz-Signature");
  const date = q.get("X-Amz-Date");
  const expires = Number(q.get("X-Amz-Expires"));
  const signedHeaders = q.get("X-Amz-SignedHeaders");
  const credential = q.get("X-Amz-Credential");
  if (!signature || !date || !signedHeaders || !credential || !Number.isFinite(expires)) return "not a presigned request";
  const start = Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8), +date.slice(9, 11), +date.slice(11, 13), +date.slice(13, 15));
  if (now.getTime() > start + expires * 1000) return "expired";
  const [accessKey, day, region, service] = credential.split("/");
  if (accessKey !== TEST_ACCESS_KEY || service !== "s3") return "unknown access key";
  const names = signedHeaders.split(";");
  const canonicalHeaders = names.map((n) => `${n}:${String(req.headers[n] ?? "").trim().replace(/\s+/g, " ")}\n`).join("");
  const query = [...q.entries()]
    .filter(([k]) => k !== "X-Amz-Signature")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${enc(k)}=${enc(v)}`)
    .join("&");
  const path = url.pathname.split("/").map((p) => enc(decodeURIComponent(p))).join("/");
  const canonical = [req.method, path, query, canonicalHeaders, signedHeaders, q.get("X-Amz-Content-Sha256") ?? "UNSIGNED-PAYLOAD"].join("\n");
  const scope = `${day}/${region}/${service}/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", date, scope, sha(canonical)].join("\n");
  const key = hmac(hmac(hmac(hmac(`AWS4${TEST_SECRET}`, day!), region!), service!), "aws4_request");
  return createHmac("sha256", key).update(toSign).digest("hex") === signature ? null : "signature does not match";
}

/**
 * Why a request signed in its Authorization header (the app's own SDK call with the role, e.g. `put`, owner 8) is not
 * valid, or null when it is: the SigV4 signature over the method, path, query, signed headers and payload hash, and the
 * payload hash against the bytes that arrived when the request signed them.
 */
export function checkHeaderSigned(req: IncomingMessage, url: URL, bytes: Buffer): string | null {
  const auth = /^AWS4-HMAC-SHA256 Credential=([^,]+), ?SignedHeaders=([^,]+), ?Signature=([0-9a-f]+)$/.exec(String(req.headers.authorization ?? ""));
  const date = String(req.headers["x-amz-date"] ?? "");
  const payload = String(req.headers["x-amz-content-sha256"] ?? "");
  if (!auth || !date || !payload) return "not a signed request";
  const [, credential, signedHeaders, signature] = auth;
  const [accessKey, day, region, service] = credential!.split("/");
  if (accessKey !== TEST_ACCESS_KEY || service !== "s3") return "unknown access key";
  if (payload !== "UNSIGNED-PAYLOAD" && payload !== sha(bytes)) return "payload hash does not match";
  const names = signedHeaders!.split(";");
  const canonicalHeaders = names.map((n) => `${n}:${String(req.headers[n] ?? "").trim().replace(/\s+/g, " ")}\n`).join("");
  const query = [...url.searchParams.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${enc(k)}=${enc(v)}`)
    .join("&");
  const path = url.pathname.split("/").map((p) => enc(decodeURIComponent(p))).join("/");
  const canonical = [req.method, path, query, canonicalHeaders, signedHeaders, payload].join("\n");
  const scope = `${day}/${region}/${service}/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", date, scope, sha(canonical)].join("\n");
  const key = hmac(hmac(hmac(hmac(`AWS4${TEST_SECRET}`, day!), region!), service!), "aws4_request");
  return createHmac("sha256", key).update(toSign).digest("hex") === signature ? null : "signature does not match";
}

const xmlError = (code: string, message: string) => `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${message}</Message></Error>`;

async function body(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

export async function startFakeBucket(opts: FakeBucketOptions = {}): Promise<FakeBucket> {
  const options = { bucket: "photo-test", enforce: true, reportChecksum: true, clock: () => new Date(), failReads: false, roleMayList: true, extraAllowedHeaders: [] as string[], allowedOrigin: "http://app.test", ...opts };
  const objects = new Map<string, StoredObject>();
  const log: FakeBucket["log"] = [];
  const reads = { head: 0, get: 0 };
  const state = { clock: options.clock };

  const send = (res: ServerResponse, status: number, headers: Record<string, string> = {}, text = "") => {
    res.writeHead(status, { "content-length": Buffer.byteLength(text), ...headers });
    res.end(text);
  };
  // CORS headers only for the one allowed origin; a request without an Origin (the app's own SDK calls) needs none.
  const cors = (req: IncomingMessage): Record<string, string> =>
    req.headers.origin === options.allowedOrigin ? { "access-control-allow-origin": options.allowedOrigin, "access-control-expose-headers": "etag" } : {};

  const server: Server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? "/", "http://stand-in");
      if (url.pathname === "/creds") {
        const expiration = new Date(Date.now() + 6 * 3600_000).toISOString();
        return send(res, 200, { "content-type": "application/json" }, JSON.stringify({ AccessKeyId: TEST_ACCESS_KEY, SecretAccessKey: TEST_SECRET, Token: "stand-in-session", Expiration: expiration }));
      }
      if (req.method === "OPTIONS") {
        const asked = String(req.headers["access-control-request-headers"] ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
        const ok = req.headers.origin === options.allowedOrigin && req.headers["access-control-request-method"] === "PUT" && asked.every((h) => CORS_ALLOWED_HEADERS.includes(h) || options.extraAllowedHeaders.includes(h));
        if (!ok) return send(res, 403, {}, "CORSResponse: This CORS request is not allowed.");
        return send(res, 200, {
          ...cors(req),
          "access-control-allow-methods": "PUT",
          "access-control-allow-headers": [...CORS_ALLOWED_HEADERS, ...options.extraAllowedHeaders].join(", "),
          "access-control-max-age": "600",
        });
      }
      const prefix = `/${options.bucket}/`;
      if (!url.pathname.startsWith(prefix)) return send(res, 404, {}, "NoSuchBucket");
      const key = decodeURIComponent(url.pathname.slice(prefix.length));

      if (req.method === "PUT") {
        const bytes = await body(req);
        const reject = (status: number, reason: string) => {
          log.push({ key, status, reason });
          send(res, status, cors(req), reason);
        };
        if (options.enforce && req.headers.authorization) {
          // The app's own PUT with the role (owner 8, `put`): S3's checks for a header-signed request, answered in S3's XML.
          const fail = (status: number, code: string, message: string) => {
            log.push({ key, status, reason: `${code}: ${message}` });
            send(res, status, { "content-type": "application/xml" }, xmlError(code, message));
          };
          const problem = checkHeaderSigned(req, url, bytes);
          if (problem) return fail(403, "SignatureDoesNotMatch", problem);
          const claimed = req.headers["x-amz-checksum-sha256"];
          if (claimed !== undefined && createHash("sha256").update(bytes).digest("base64") !== String(claimed)) return fail(400, "BadDigest", "The SHA256 you specified did not match the calculated checksum.");
          if (req.headers["if-none-match"] === "*" && objects.has(key)) return fail(412, "PreconditionFailed", "At least one of the pre-conditions you specified did not hold");
        } else if (options.enforce) {
          const problem = checkPresigned(req, url, state.clock());
          if (problem) return reject(403, `SignatureDoesNotMatch: ${problem}`);
          const names = (url.searchParams.get("X-Amz-SignedHeaders") ?? "").split(";");
          for (const need of ["content-length", "content-type", "x-amz-checksum-sha256", "if-none-match"]) {
            if (!names.includes(need)) return reject(403, `AccessDenied: ${need} is not a signed header`);
          }
          const claimed = String(req.headers["x-amz-checksum-sha256"] ?? "");
          if (createHash("sha256").update(bytes).digest("base64") !== claimed) return reject(400, "BadDigest");
          if (req.headers["if-none-match"] === "*" && objects.has(key)) return reject(412, "PreconditionFailed");
        }
        const previous = objects.get(key);
        // What a bucket reports is the digest of the bytes it holds, never the one a request claimed.
        objects.set(key, { bytes, checksum: createHash("sha256").update(bytes).digest("base64"), puts: (previous?.puts ?? 0) + 1 });
        log.push({ key, status: 200 });
        return send(res, 200, { ...cors(req), etag: `"${sha(bytes).slice(0, 32)}"` });
      }

      if (req.method === "HEAD") reads.head++;
      if (req.method === "GET") reads.get++;
      if (options.failReads) return send(res, 500, {}, "InternalError");
      const object = objects.get(key);
      // With s3:ListBucket on the bucket a missing object answers 404; without it, 403.
      if (!object) return options.roleMayList ? send(res, 404, {}, "NoSuchKey") : send(res, 403, {}, "AccessDenied");
      if (req.method === "HEAD") {
        return send(res, 200, {
          "content-length": String(object.bytes.length),
          ...(options.reportChecksum && object.checksum ? { "x-amz-checksum-sha256": object.checksum, "x-amz-checksum-type": "FULL_OBJECT" } : {}),
        });
      }
      if (req.method === "GET") {
        const range = /^bytes=(\d+)-(\d+)$/.exec(String(req.headers.range ?? ""));
        const part = range ? object.bytes.subarray(Number(range[1]), Number(range[2]) + 1) : object.bytes;
        res.writeHead(range ? 206 : 200, { "content-length": part.length, "content-type": "application/octet-stream" });
        return void res.end(part);
      }
      return send(res, 405, {}, "MethodNotAllowed");
    })().catch((error) => {
      res.writeHead(500);
      res.end(String(error));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url,
    bucket: options.bucket,
    objects,
    log,
    reads,
    options,
    setClock(clock) {
      state.clock = clock;
    },
    close: () => new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
}

export { REGION as FAKE_REGION };

/**
 * The environment that makes a store built with a region alone find the stand-in's role, with no key in sight.
 * The caller must also delete AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_SESSION_TOKEN and AWS_PROFILE from the
 * environment it runs in: keys in the environment take precedence over the role in the AWS library's chain.
 */
export function roleEnv(bucket: FakeBucket): Record<string, string> {
  return { AWS_CONTAINER_CREDENTIALS_FULL_URI: `${bucket.url}/creds`, AWS_REGION: REGION, PHOTO_BUCKET: bucket.bucket, PHOTO_S3_ENDPOINT: bucket.url };
}
