import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const DIR = path.join(__dirname, "../../app/ui/generated");

describe("generated boards import shell blocks from their own files (A24)", () => {
  it("no generated file imports the ./_shell barrel", () => {
    const bad: string[] = [];
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const f = path.join(d, e.name);
        if (e.isDirectory()) walk(f);
        else if (/\.tsx?$/.test(e.name) && /from "(\.\.?\/)+_shell"|from "\.\/index"/.test(readFileSync(f, "utf8"))) bad.push(f);
      }
    };
    walk(DIR);
    expect(bad).toEqual([]);
  });
});
