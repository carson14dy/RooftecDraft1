import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// T13 F-C (Carson-delegated, 2026-11-07): the customer link's token rides in the X-Rooftec-Link header, so every Caddy
// logger masks it: the global default logger (which also writes the error log a 502 produces) and the site's access
// log. The site's Referrer-Policy is a default only (?), so the app's no-referrer on the link stands. Caddy never logs
// credentials in clear, and it sets no framing header of its own, so the app's anti-framing headers stand. CI also runs
// `caddy validate` on this file with the pinned image (.github/workflows/ci.yml, stack job).

const RAW = readFileSync(join(process.cwd(), "deploy", "Caddyfile"), "utf8");
const FILTER = "request>headers>X-Rooftec-Link replace REDACTED";

interface Node {
  head: string;
  block: boolean;
  children: Node[];
}

/** The Caddyfile as a tree of directives and blocks; whole-line comments and blank lines dropped. */
function parse(text: string): Node[] {
  const root: Node = { head: "", block: true, children: [] };
  const stack = [root];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    if (line === "}") {
      stack.pop();
      expect(stack.length, "a closing brace with no block").toBeGreaterThan(0);
      continue;
    }
    const node: Node = line.endsWith("{") ? { head: line.slice(0, -1).trim(), block: true, children: [] } : { head: line, block: false, children: [] };
    stack.at(-1)!.children.push(node);
    if (node.block) stack.push(node);
  }
  expect(stack.length, "every block is closed").toBe(1);
  return root.children;
}

const blockOf = (nodes: Node[], head: string): Node => {
  const found = nodes.filter((n) => n.block && n.head === head);
  expect(found.length, `one "${head} {" block`).toBe(1);
  return found[0]!;
};
const lines = (n: Node) => n.children.map((c) => c.head);
const walk = (nodes: Node[]): Node[] => nodes.flatMap((n) => [n, ...walk(n.children)]);

describe("deploy/Caddyfile (F-C)", () => {
  const top = parse(RAW);

  it("starts with the global options block, then the one site", () => {
    expect(top.map((n) => [n.head, n.block])).toEqual([
      ["", true],
      ["{$SITE_ADDRESS::80}", true],
    ]);
  });

  it("the global default logger masks the link token, so the error log a 502 writes masks it too", () => {
    const filter = blockOf(blockOf(top[0]!.children, "log default").children, "format filter");
    expect(lines(filter)).toEqual([FILTER]);
  });

  it("the site's access log masks the link token, and no logger is left unfiltered", () => {
    const site = top[1]!.children;
    const filter = blockOf(blockOf(site, "log").children, "format filter");
    expect(lines(filter)).toEqual([FILTER]);
    const all = walk(top);
    expect(all.filter((n) => !n.block && /^log(\s|$)/.test(n.head)).map((n) => n.head)).toEqual([]);
    expect(all.filter((n) => n.head === FILTER)).toHaveLength(2);
  });

  it("writes Referrer-Policy only as a default (?), never unprefixed, and sets no framing header of its own", () => {
    const header = blockOf(top[1]!.children, "header");
    expect(lines(header)).toContain("?Referrer-Policy strict-origin-when-cross-origin");
    const all = walk(top).map((n) => n.head);
    expect(all.filter((h) => /^[+-]?Referrer-Policy\b/i.test(h))).toEqual([]);
    expect(all.filter((h) => /X-Frame-Options|Content-Security-Policy/i.test(h))).toEqual([]);
    expect(lines(header)).toEqual(expect.arrayContaining(["X-Content-Type-Options nosniff", "-Server"]));
  });

  it("never logs credentials in clear, and still sends everything to the one app", () => {
    expect(RAW).not.toMatch(/log_credentials/i);
    expect(lines(top[1]!)).toContain("reverse_proxy app:3000");
  });

  it("the parser reads what it should (not vacuous)", () => {
    const bad = parse("{\n}\n:80 {\n\theader {\n\t\tReferrer-Policy x\n\t}\n\tlog\n}\n");
    expect(walk(bad).filter((n) => !n.block && n.head === "log")).toHaveLength(1);
    expect(walk(bad).filter((n) => /^Referrer-Policy\b/.test(n.head))).toHaveLength(1);
  });
});
