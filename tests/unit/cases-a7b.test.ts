// The pixel cases of A7b (tests/visual/cases-a7b.ts): the Pipeline and the nine project pages. Each case's app address
// shows the same board the case renders from the pinned design, on the design file's own default job, so the app and the
// design are compared on the same page; the Owner's whole page is there at both sizes (plan 1.5).
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { addressFor, DEFAULT_JOB, PROJECT_TAB } from "../../app/sample/addresses";
import { CASES } from "../visual/capture";
import { A7B_BOARDS, A7B_CASES } from "../visual/cases-a7b";

const ROOT = path.resolve(__dirname, "../..");

describe("the cases of A7b", () => {
  it("cover the Pipeline and the nine project pages, each at both sizes, on the Owner's whole page", () => {
    expect(A7B_BOARDS.map((b) => b.board)).toEqual(["Pipeline", "Survey2-Project", "Project-Lead", "Project-Measure", "Survey2-Quote", "Project-Agreement", "Project-Payments", "Project-Materials", "Project-Production", "Project-Closeout"]);
    for (const b of A7B_BOARDS) {
      for (const size of ["1440x900", "390x844"]) {
        const c = A7B_CASES.find((x) => x.id === `page-${b.slug}-${size}`);
        expect(c, `${b.slug} at ${size}`).toBeDefined();
        expect([c!.width, c!.height].join("x")).toBe(size);
        expect(c!.firstScreen, "a plain artboard is compared whole").toBeUndefined();
        expect(c!.storage ?? {}, "the Owner is the default viewer").toEqual({});
      }
    }
  });

  it("are in the gate's list, with unique names, and render a board the pinned design holds", () => {
    const ids = CASES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of A7B_CASES) {
      expect(ids).toContain(c.id);
      expect(existsSync(path.join(ROOT, "design/canvas/v1", `${c.board}.dc.html`)), c.board).toBe(true);
    }
  });

  it("address the page the design file opens on: its default job, at its own tab", () => {
    for (const b of A7B_BOARDS) {
      const expected = b.board === "Pipeline" ? "/pipeline" : addressFor(b.board, "");
      expect(b.app, b.board).toBe(expected);
      if (b.board in PROJECT_TAB) expect(b.app).toContain(DEFAULT_JOB[b.board]);
    }
  });
});
