import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

// Owner 11 (docs/briefs/owner11-no-sample-text.md): the shared kit blocks KIT:SHEETS and SHELL:KIT carry no design sample text. Every date, time and
// sample person of the design is a hole (kitPh.x for a placeholder attribute, kitTx.x or kitStaleLine for a text node), and the design's SHELL:LOGIC
// answers the old strings, so the sample build draws the same pixels. No exemptions.
const FILES = ["app/ui/generated/_shell/Sheets.tsx", "app/ui/generated/_shell/Kit.tsx"];

const SAMPLE =
  /\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d|\d{1,2}:\d{2}|\d ?(am|pm)\b|\b20\d\d\b|Carson|DeYoung|Lindgren|Larkspur|\bP-10\d\d\b|\b(Jaran|Eli|Allen|Lee|Gabe|Pat|Morgan|Novak)\b/i;

function literals(file: string): string[] {
  const src = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const walk = (n: ts.Node) => {
    if (ts.isJsxText(n)) found.push(n.text);
    else if (ts.isStringLiteralLike(n)) found.push(n.text);
    ts.forEachChild(n, walk);
  };
  walk(src);
  return found.map((s) => s.trim()).filter(Boolean);
}

const KEYS = [
  "kitPh?.back", "kitPh?.due", "kitPh?.date", "kitPh?.start", "kitPh?.end", "kitPh?.day", "kitPh?.ddate", "kitPh?.earlier", "kitPh?.until", "kitPh?.untilEg",
  "kitStaleLine", "kitTx?.setsThis", "kitTx?.accountable", "kitTx?.tarpPrice", "kitTx?.mergeWho", "kitTx?.handed", "kitTx?.confirmNext", "kitTx?.rulesNote",
];

describe("Owner 11: no design sample text in the shell sheets", () => {
  for (const file of FILES) {
    it(`${file} holds no date, time or sample-person literal`, () => {
      const hits = literals(file).filter((s) => SAMPLE.test(s));
      expect(hits).toEqual([]);
    });
  }

  it("every hole of the brief is drawn by the sheets or the kit", () => {
    const all = FILES.map((f) => readFileSync(f, "utf8")).join("\n");
    for (const k of KEYS) expect(all, k).toContain("v." + k);
  });

  it("the design's own logic answers the old strings, so the sample draws the same", () => {
    const logic = readFileSync("design/canvas/v1/_Shell.dc.html", "utf8");
    for (const s of ["Carson DeYoung edited it at 10:09 am.", "Carson sets this.", "Carson changes who is accountable.", "unknown · Carson", "Carson merges records.", "Handed 10:14 am, awaiting confirmation.", "Next: Carson confirms with the customer.", "Fri 4:30 pm", "Thu Nov 12", "Thu Nov 19", "Tue Nov 17", "9:00 am", "10:00 am"]) {
      expect(logic, s).toContain(s);
    }
  });
});
