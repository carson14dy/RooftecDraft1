import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

// FX02 and permissions.md: Crew sees no price through the UI, API, attachments or cache, and an Estimator sees
// internal costs only with the grant. The client bundle is public (/assets is served without a session and cached
// for a year, and the crew service worker stores it), so no rate or customer price may be built into it. The
// server reads them from the constants page; client code gets only the photo limits (PHO-*).

const CLIENT = "build/client";

/** The "Machine-readable values" block of docs/spec/constants.md, read the way scripts/gen-constants.mjs reads it. */
function constantsPage(): Record<string, unknown> {
  const markdown = readFileSync("docs/spec/constants.md", "utf8");
  const block = markdown.split("## Machine-readable values")[1]?.match(/```json\n([\s\S]*?)\n```/)?.[1];
  if (!block) throw new Error("no machine-readable block in docs/spec/constants.md");
  return JSON.parse(block) as Record<string, unknown>;
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The value as a whole number: "20.00" matches "$20.00" but not "1920.00" or "20.005". */
const asValue = (text: string) => new RegExp(`(?<![0-9.])${escape(text)}(?![0-9])`);

describe("client bundle: no rate or customer price (FX02, permissions.md, T11 D8)", () => {
  const sources = new Map<string, string>();

  beforeAll(() => {
    execFileSync("npm", ["run", "build"], { stdio: "pipe" });
    for (const file of files(CLIENT)) if (/\.(m?js|css|html|json|webmanifest)$/.test(file)) sources.set(file, readFileSync(file, "utf8"));
  }, 300_000);

  const page = constantsPage();
  const money = ["LAB-1", "LAB-3", "PRC-1", "PRC-2"] as const;

  it("the constants page still sets the four values this test looks for", () => {
    for (const id of money) expect(typeof page[id], id).toBe("string");
  });

  for (const id of money) {
    it(`${id} (${String(page[id])}) appears in no file under build/client`, () => {
      expect(sources.size).toBeGreaterThan(0);
      const pattern = asValue(String(page[id]));
      const found = [...sources].filter(([, text]) => pattern.test(text)).map(([file]) => file);
      expect(found).toEqual([]);
    });
  }

  it("no client file carries the constants object (no LAB-, PRC-, QTY-, MAT- or MNY- line as a key)", () => {
    const key = /["'`](LAB|PRC|QTY|MAT|MNY)-\d+["'`]\s*:/;
    const found = [...sources].filter(([, text]) => key.test(text)).map(([file]) => file);
    expect(found).toEqual([]);
  });

  // T13: the rules pack's data (CLK-1 to CLK-8, the holiday table) is server-only (@rooftec/domain/server); the client
  // carries only its decoder and the pure clock arithmetic, and every clock it shows is a server string.
  it("no client file carries the rules pack: no CLK- line as a key, and no holiday from its table", () => {
    const key = /["'`]CLK-\d+["'`]\s*:/;
    expect([...sources].filter(([, text]) => key.test(text)).map(([file]) => file)).toEqual([]);
    for (const name of ["Juneteenth National Independence Day", "Birthday of Martin Luther King, Jr."]) {
      expect([...sources].filter(([, text]) => text.includes(name)).map(([file]) => file), name).toEqual([]);
    }
  });

  it("no client file prints a CLK-3 or CLK-4 label next to its value", () => {
    const bad = [/CLK-3[^\n]{0,60}72/, /CLK-4[^\n]{0,60}[`'"]3[`'"]/];
    for (const re of bad) expect([...sources].filter(([, text]) => re.test(text)).map(([file]) => file), String(re)).toEqual([]);
  });

  it("the supplier lines (MAT-1 product, MAT-3 store) appear in no client file", () => {
    for (const id of ["MAT-1", "MAT-3"]) {
      const value = page[id];
      if (typeof value !== "string") continue;
      const found = [...sources].filter(([, text]) => text.includes(value)).map(([file]) => file);
      expect(found, id).toEqual([]);
    }
  });
});
