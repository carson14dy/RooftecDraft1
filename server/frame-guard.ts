import type { NextFunction, Request, Response } from "express";

/**
 * Anti-framing (T13, from Carson's teardown notes of 2026-11-07: "another website could embed the signing page and
 * trick a customer into clicking 'Sign'. Both competitors block that"). No answer of this app, HTML, API or static
 * file, is ever shown inside another page: every response carries Content-Security-Policy frame-ancestors 'none' and
 * X-Frame-Options DENY (for browsers that predate frame-ancestors). The app frames none of its own pages, so 'none'
 * costs nothing. This sets no other CSP directive; a response that sets its own policy keeps every other directive,
 * and its frame-ancestors becomes 'none'. Mounted first in server/index.js (before the static files) and in
 * server/app.ts (before the API and React Router); a second mount is a no-op.
 */

export const FRAME_ANCESTORS_NONE = "frame-ancestors 'none'";

/** A Content-Security-Policy with frame-ancestors 'none': every other directive kept, any other frame-ancestors dropped. */
export function withFrameAncestorsNone(policy: string | null | undefined): string {
  const kept = (policy ?? "")
    .split(";")
    .map((d) => d.trim().replace(/\s+/g, " "))
    .filter((d) => d !== "" && !/^frame-ancestors(\s|$)/i.test(d));
  return [...kept, FRAME_ANCESTORS_NONE].join("; ");
}

type HeaderValue = number | string | readonly string[];

/** The policies to send: each one merged; a bare frame-ancestors 'none' (ours) dropped beside a policy of the response's own. */
function mergedPolicies(current: HeaderValue | undefined): string | string[] {
  const list = current === undefined ? [] : Array.isArray(current) ? current.map(String) : [String(current)];
  const own = list.filter((p) => p.trim() !== FRAME_ANCESTORS_NONE && p.trim() !== "");
  if (own.length === 0) return FRAME_ANCESTORS_NONE;
  const merged = own.map(withFrameAncestorsNone);
  return merged.length === 1 ? merged[0]! : merged;
}

const guarded = new WeakSet<Response>();

export function frameGuard(_req: Request, res: Response, next: NextFunction): void {
  if (guarded.has(res)) {
    next();
    return;
  }
  guarded.add(res);
  res.setHeader("Content-Security-Policy", FRAME_ANCESTORS_NONE);
  res.setHeader("X-Frame-Options", "DENY");
  // Just before the head is written, whatever ran in between (a route's own policy, Express's 404 and error pages,
  // React Router's headers): merge the policy and set DENY again. Headers handed to writeHead itself are moved into
  // the header map first, so the merge sees them too.
  const writeHead = res.writeHead.bind(res) as (statusCode: number, reason?: string) => Response;
  res.writeHead = function guardedWriteHead(this: Response, statusCode: number, ...rest: unknown[]) {
    const reason = typeof rest[0] === "string" ? rest[0] : undefined;
    const given = reason === undefined ? rest[0] : rest[1];
    if (Array.isArray(given)) {
      const pairs = new Map<string, string[]>();
      for (let i = 0; i + 1 < given.length; i += 2) {
        const name = String(given[i]).toLowerCase();
        pairs.set(name, [...(pairs.get(name) ?? []), String(given[i + 1])]);
      }
      for (const [name, values] of pairs) this.setHeader(name, values.length === 1 ? values[0]! : values);
    } else if (given !== null && typeof given === "object") {
      for (const [name, value] of Object.entries(given as Record<string, HeaderValue | undefined>)) if (value !== undefined) this.setHeader(name, value);
    }
    this.setHeader("Content-Security-Policy", mergedPolicies(this.getHeader("Content-Security-Policy")));
    this.setHeader("X-Frame-Options", "DENY");
    return reason === undefined ? writeHead(statusCode) : writeHead(statusCode, reason);
  } as Response["writeHead"];
  next();
}
