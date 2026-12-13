// Debug (2026-12-13): no two end-to-end specs share a fake client address, so the sign-in rate limit (keyed on
// X-Forwarded-For) cannot couple one spec's sign-ins to another's. Every spec takes its addresses from
// tests/e2e/addresses.ts, under its own name, and that file gives each listed spec its own second octet.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { clientAddress, clientFor, type Spec, SPECS } from "../e2e/addresses";

const E2E = path.resolve(__dirname, "../e2e");
const specFiles = readdirSync(E2E).filter((f) => f.endsWith(".spec.ts"));
const nameOf = (file: string) => file.replace(/\.spec\.ts$/, "");
const textOf = (file: string) => readFileSync(path.join(E2E, file), "utf8");

describe("end-to-end client addresses", () => {
  it("no spec writes a client address of its own", () => {
    const literal = /["']x-forwarded-for["']\s*:\s*[`"']/i;
    expect(specFiles.filter((f) => literal.test(textOf(f)))).toEqual([]);
  });

  it("every spec that sends a client address takes it under its own name, and is listed", () => {
    const wrong: string[] = [];
    for (const file of specFiles) {
      const text = textOf(file);
      const names = [...text.matchAll(/\b(?:clientFor|clientAddress)\(\s*["']([^"']+)["']/g)].map((m) => m[1]);
      const sends = /x-forwarded-for/i.test(text) || names.length > 0;
      if (!sends) continue;
      if (names.length === 0) wrong.push(`${file}: sends x-forwarded-for without clientFor or clientAddress`);
      for (const name of names) if (name !== nameOf(file)) wrong.push(`${file}: uses "${name}"`);
      if (!(SPECS as readonly string[]).includes(nameOf(file))) wrong.push(`${file}: not in SPECS`);
    }
    expect(wrong).toEqual([]);
  });

  it("lists each spec once, and only specs that exist", () => {
    expect(new Set(SPECS).size).toBe(SPECS.length);
    const names = new Set(specFiles.map(nameOf));
    expect(SPECS.filter((s) => !names.has(s))).toEqual([]);
  });

  it("gives every spec its own second octet, the same one for each n", () => {
    const octet = (spec: Spec, n: number) => clientAddress(spec, n).split(".")[1];
    expect(new Set(SPECS.map((s) => octet(s, 0))).size).toBe(SPECS.length);
    for (const spec of SPECS) expect(octet(spec, 255)).toBe(octet(spec, 0));
    expect(clientAddress("a29-lead", 4)).toMatch(/^10\.\d{1,3}\.4\.\d{1,3}$/);
    expect(clientFor("a29-lead")(4)).toEqual({ "x-forwarded-for": clientAddress("a29-lead", 4) });
  });

  it("refuses an unknown spec and an n outside 0-255", () => {
    expect(() => clientAddress("no-such" as Spec, 0)).toThrow(/not in SPECS/);
    expect(() => clientAddress("a29-lead", 256)).toThrow(/0-255/);
    expect(() => clientAddress("a29-lead", -1)).toThrow(/0-255/);
    expect(() => clientAddress("a29-lead", 1.5)).toThrow(/0-255/);
  });
});
