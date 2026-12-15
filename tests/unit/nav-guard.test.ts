// The navigation guard (debug-nav-guard): no office link may lead to an old (Cream) screen while its new page is live.
// shell-links.test.ts only asks whether the first path segment is a route, so "/pricebook" (old) and "/pricebook" (new)
// looked the same. This file matches every address against the real route table and tells old from new by its layout.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { matchRoutes } from "react-router";
import { describe, expect, it } from "vitest";

import routes from "../../app/routes";
import { newAddress, REPLACED, shellHref } from "../../app/shell/links";
import { FILES } from "../../app/sample/addresses";

const ROOT = path.resolve(__dirname, "../..");
const OLD_LAYOUT = "routes/_old-screens.tsx";
const NOT_FOUND = "routes/not-found.tsx";

type Kind = "new" | "old" | "none";
interface Where {
  kind: Kind;
  leaf: string | null;
}

/** Which route an address reaches: "new" (no old-screens layout), "old" (under it) or "none" (the 404 page). */
function where(address: string): Where {
  const p = address.split(/[?#]/)[0]!;
  const chain = (matchRoutes(routes as never, p) ?? []).map((m) => (m.route as { file?: string }).file ?? "");
  const leaf = chain.length ? chain[chain.length - 1]! : null;
  if (!leaf || leaf === NOT_FOUND) return { kind: "none", leaf };
  return { kind: chain.includes(OLD_LAYOUT) ? "old" : "new", leaf };
}

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const f = path.join(dir, n);
    if (statSync(f).isDirectory()) walk(f, out);
    else if (/\.tsx?$/.test(n)) out.push(f);
  }
  return out;
}

/** Every [file, fragment] design link of the generated screens (hr(v, "File", "#…")) and every design file with the sample fragments. */
function inputs(): [string, string][] {
  const out = new Map<string, [string, string]>();
  for (const f of walk(path.join(ROOT, "app/ui/generated")))
    for (const m of readFileSync(f, "utf8").matchAll(/hr\(v, "([^"]+)"(?:, "([^"]*)")?\)/g)) out.set(`${m[1]}|${m[2] ?? ""}`, [m[1]!, m[2] ?? ""]);
  for (const file of FILES) for (const hash of ["#job=P-9", "#doc=d-1", "#customer=c-1", ""]) out.set(`${file}|${hash}`, [file, hash]);
  return [...out.values()];
}

/** A design file whose old address is already its new page's address, so it was never in REPLACED. */
const SAME_ADDRESS = new Map([
  ["Maps", "the old address /maps is the live page"],
  ["SignIn", "the old address /sign-in is the live page"],
]);

/** Findings the guard made on main that this task does not fix: reported to the coordinator, each with its reason. */
const KNOWN = new Map([["SignIn#state=invite", "the invite link leads to /sign-in, its page is /set-password (links.ts: SignIn is not in REPLACED)"]]);

/** Problems with the links, for the replaced set given (the guard's checks (a) to (c)). */
function violations(replaced: ReadonlySet<string>): string[] {
  const bad: string[] = [];
  for (const [file, hash] of inputs()) {
    const href = file + hash;
    const to = shellHref(file, hash, replaced);
    const at = where(to);
    if (at.kind === "none") bad.push(`${href}: ${to} is a 404`);
    const nu = newAddress(file, hash);
    if (!nu) continue;
    // A link that names no job (or no document) has no page of its own: newAddress sends it to the Pipeline, and the old fallback may differ.
    if (nu === "/pipeline" && file !== "Pipeline") continue;
    const live = where(nu);
    if (live.kind !== "new") continue;
    // The one named exception: a Team Hub conversation link stays old until A44b (shell-links.test.ts).
    if (file === "TeamHub" && /(^|[#&])chat=/.test(hash)) continue;
    if (KNOWN.has(href)) continue;
    if (at.kind !== "new" || at.leaf !== live.leaf) bad.push(`${href}: its page is live at ${nu} (${live.leaf}), but the link leads to ${to} (${at.leaf})`);
    // An old address that equals the new one cannot show up above, so a live page must also be in the replaced set.
    else if (!replaced.has(file) && !SAME_ADDRESS.has(file)) bad.push(`${href}: ${file} has a live page at ${nu} but is not in REPLACED`);
  }
  for (const file of replaced) for (const hash of ["", "#job=P-9"]) if (where(shellHref(file, hash, replaced)).kind === "none") bad.push(`${file}${hash}: replaced, but its link is a 404`);
  return bad;
}

describe("the route table", () => {
  it("tells new pages from old screens", () => {
    expect(where("/pricebook")).toEqual({ kind: "new", leaf: "routes/pricebook.tsx" });
    expect(where("/crew").kind).toBe("old"); // the crew phone is the one old screen left
    expect(where("/map?tab=canvass")).toEqual({ kind: "none", leaf: "routes/not-found.tsx" }); // the old map was retired 2026-12-14
    expect(where("/planned/dashboard")).toEqual({ kind: "new", leaf: "routes/planned.tsx" }); // redirect-only, outside every layout (2026-12-14)
    expect(where("/no/such/page").kind).toBe("none");
  });
});

describe("(a) to (c): every office link leads to the live page, and never to a 404", () => {
  it("has no violation with the real REPLACED", () => {
    expect(violations(REPLACED)).toEqual([]);
  });

  it("names the files that stay off REPLACED, each still needed", () => {
    for (const file of SAME_ADDRESS.keys()) expect(REPLACED.has(file), file).toBe(false);
  });

  it("keeps the KNOWN SignIn#state=invite entry only while the invite link still leads to /sign-in", () => {
    // Fixing the link (to /set-password) makes this fail: then drop the KNOWN entry.
    expect(KNOWN.has("SignIn#state=invite")).toBe(true);
    expect(shellHref("SignIn", "#state=invite"), "SignIn#state=invite no longer leads to its old address: drop its KNOWN entry").toBe("/sign-in");
  });
});

describe("(d) the guard bites", () => {
  for (const file of ["Pricebook", "Canvass", "Project-Payments"]) {
    it(`finds ${file} missing from REPLACED`, () => {
      const without = new Set([...REPLACED].filter((f) => f !== file));
      const bad = violations(without);
      expect(bad.length).toBeGreaterThan(0);
      // The message starts with the design file's own name, then a "#fragment" or ": ": an exact match, so Canvass-Phone cannot stand in for Canvass.
      expect(bad.some((b) => b.split(/[#:]/)[0] === file)).toBe(true);
    });
  }
});

/** Hard-coded old links in pages and the shell: address, file, and the reason it stays. */
const ALLOWED: { file: string; address: string; reason: string }[] = [];

/** The text without comments (a // after a colon is part of an address, not a comment). */
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\w"'`])\/\/.*$/gm, "$1");

const PATTERNS = [/\bhref="(\/[^"]*)"/g, /\bhref=\{`(\/[^`]*)`\}/g, /\bto="(\/[^"]*)"/g, /\bnavigate\(\s*["'`](\/[^"'`]*)["'`]/g, /\bredirect\(\s*["'`](\/[^"'`]*)["'`]/g];

describe("(e) no hard-coded link leads to an old screen", () => {
  it("finds none outside the allowlist", () => {
    const found: { file: string; address: string }[] = [];
    for (const dir of ["app/pages", "app/shell"])
      for (const f of walk(path.join(ROOT, dir))) {
        const text = stripComments(readFileSync(f, "utf8"));
        for (const re of PATTERNS) for (const m of text.matchAll(re)) found.push({ file: path.relative(ROOT, f), address: m[1]!.replace(/\$\{[^}]*\}/g, "x") });
      }
    expect(found.length).toBeGreaterThan(10); // the scan reads something
    const old = found.filter((x) => !x.address.startsWith("//") && where(x.address).kind === "old");
    const unlisted = old.filter((x) => !ALLOWED.some((a) => a.file === x.file && a.address === x.address));
    expect(unlisted.map((x) => `${x.file}: ${x.address}`)).toEqual([]);
    for (const a of ALLOWED) expect(old.some((x) => x.file === a.file && x.address === a.address), `${a.file} ${a.address} is no longer an old link: drop it`).toBe(true);
  });
});
