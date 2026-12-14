import { describe, expect, it, vi } from "vitest";

import { backOf, documentBag, NO_ACTIONS, NO_UI } from "../../app/pages/document/bag";
import type { DocData, DocumentBody } from "../../app/pages/document/data";
import { withInstance } from "../../app/sample/office";
import { shellHref } from "../../app/shell/links";
import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";
import type { Bag } from "../../app/ui/runtime";
import { rewrittenLogic } from "./rewritten-logic";

// A32 T2: the Document bag, fed what the server answers, gives the same bar, panels and left-off list as the design's own logic (the sample board's app/sample/document-design.ts, once app/ui/legacy/Document.logic.ts) for the
// Owner, the Project manager, Gabe (Sales), Eli (Sales) and Jaran (General contractor). Who may open a document is the server's answer, not a table in the bag: where the
// design refuses, the bag is fed the matching 403 reason and must draw the design's panel; where the design opens the document, the bag is fed the document.
// The differences are listed in DIFFERENCES, each with its reason (docs/briefs/a32-document-screen.md).
type ScreenModule = { default: Screen; meta: BoardMeta };
const screens = import.meta.glob<ScreenModule>("../../app/ui/generated/Document.tsx");
const logics = import.meta.glob("../../app/ui/legacy/*.logic.ts");

type Who = "owner" | "pm" | "sales-gabe" | "sales-eli" | "gc";
const ROLE = { owner: "owner_admin", pm: "project_manager", "sales-gabe": "estimator", "sales-eli": "estimator", gc: "general_contractor" } as const;

async function design(who: Who, doc: string, from = "") {
  vi.resetModules();
  const s = await screens["../../app/ui/generated/Document.tsx"]!();
  const L = await rewrittenLogic("Document", logics);
  const host = new DcHost({ file: "Document", Logic: withInstance(L), screen: s.default, props: boardProps(s.meta, { viewAs: who }) });
  host.logic.state = { ...host.logic.state, kitHash: { raw: `doc=${doc}${from ? `&from=${encodeURIComponent(from)}` : ""}` } };
  const { bag, error } = host.bag();
  expect(error, "renderVals").toBeNull();
  return bag as Bag;
}

// The design's stored documents: its id, the engine's kind, its job (the design's job id stands in for the project id and the job number).
const DOCS: Array<{ id: string; kind: string; job: string }> = [
  { id: "contract-1039", kind: "agreement", job: "P-1039" },
  { id: "invoice-1032-deposit", kind: "invoice", job: "P-1032" },
  { id: "picklist-1036", kind: "pick_list", job: "P-1036" },
  { id: "workorder-1036-v1", kind: "work_order", job: "P-1036" },
];
const WHO: Who[] = ["owner", "pm", "sales-gabe", "sales-eli", "gc"];

/** What the server answers for a document it lets the person open: its fingerprint is withheld from the General contractor and from on-request kinds (brief decision 5). */
function served(d: { id: string; kind: string; job: string }, who: Who): DocumentBody {
  const onRequest = d.kind === "pick_list";
  return {
    id: d.id, kind: d.kind, title: "Title", jobNumber: d.job, projectId: d.job, createdAt: "2026-12-01T00:00:00.000Z", stored: !onRequest,
    fingerprint: onRequest || who === "gc" ? null : { short: "ab12…cd34", full: "f".repeat(64) }, file: `/api/documents/${d.id}/file`, downloadOnly: false, pages: [["A line"]], may: { send: false },
  };
}
const bagOf = (who: Who, data: DocData, from: string | null = null) => documentBag({ role: ROLE[who], from, data, ui: NO_UI, act: NO_ACTIONS });

// What differs from the design, and why. Each is asserted below, so the list cannot go stale.
const DIFFERENCES = {
  // Brief decision 5: the pick list is printed on request and has no stored hash, so no chip (the design draws "Stored"). Decision 6/1: the design's drawn paper, "Preview" and
  // "Superseded" states, the customer link and its sample-job link targets are not drawn.
  chipOnRequest: "pick_list",
  // Brief decision 8: the engine holds the certificate and the warranty back from Sales, the Project manager and Crew; the design lets Sales and the Project manager open them.
  heldBack: ["certificate", "warranty"],
};

describe("the Document bag follows the design's logic (A32)", () => {
  for (const who of WHO) {
    for (const d of DOCS) {
      it(`${who} on ${d.id}: the same refusal panel, or the same bar`, async () => {
        const dz = await design(who, d.id);
        const deny = dz.pgDeny ? (dz.pgDenyH === "This document is for the office and sales." ? "gc" : /Owner/.test(String(dz.pgDenyH)) ? "owner" : "own") : null;
        if (deny) {
          const b = bagOf(who, { refused: deny });
          expect(b.pgDeny).toBe(true);
          expect(b.pgShow).toBe(false);
          expect([b.pgDenyH, b.pgDenyP, b.pgDenyLabel, b.pgDenyLink]).toEqual([dz.pgDenyH, dz.pgDenyP, dz.pgDenyLabel, dz.pgDenyLink]);
          if (dz.pgDenyLink) expect(b.pgDenyHref).toBe(shellHref("Pipeline"));
          return;
        }
        const b = bagOf(who, { doc: served(d, who) });
        expect(b.pgDeny).toBe(false);
        expect(b.pgShow).toBe(dz.pgShow);
        expect(b.pgFpOn).toBe(dz.pgFpOn && d.kind !== DIFFERENCES.chipOnRequest);
        expect(b.pgChip).toBe(d.kind === DIFFERENCES.chipOnRequest ? "" : dz.pgChip);
        expect(b.pgLeftOn).toBe(dz.pgLeftOn);
        expect(b.pgSendOn).toBe(dz.pgSendOn);
        if (dz.pgLeftOn) expect((b.pgLeft as Array<{ t: string }>).map((x) => x.t)).toEqual((dz.pgLeft as Array<{ t: string }>).map((x) => x.t));
        expect(b.pgLink).toBe(false); // no customer link on this page
        expect(b.pgT).toEqual(dz.pgT);
      });
    }
  }

  it("Back: the design's own file and fragment, through the shell's address map; the job's Overview; the Pipeline", async () => {
    for (const from of ["", "Survey2-Quote.dc.html", "Project-Lead.dc.html", "Artboard-brj7.dc.html", "Survey2-Project.dc.html#job=P-1036"]) {
      const dz = await design("owner", "picklist-1036", from);
      const file = String(dz.pgBack).replace(/\.dc\.html.*$/, "");
      const hash = String(dz.pgBack).includes("#") ? String(dz.pgBack).slice(String(dz.pgBack).indexOf("#")) : "";
      const b = backOf(from ? from.replace(".dc.html", "") : null, "P-1036", "P-1036"); // the app carries the file name without the design's extension
      expect(b.aria, from).toBe(dz.pgBackAria);
      expect(b.href, from).toBe(from ? shellHref(file, hash) : "/projects/P-1036");
    }
    // The design reads the Overview as the default; with no job (a refusal carries none) it is the Pipeline, as the design's `!job` branch.
    expect(backOf(null, null, null)).toEqual({ href: "/pipeline", aria: "Back to the Pipeline" });
    expect(backOf("Survey2-Quote", null, null).href).toBe(shellHref("Survey2-Quote", ""));
  });

  it("never puts an unchecked `from` in an address: the design's own check, else the default", () => {
    for (const bad of ["javascript:alert(1)", "//evil.example/x", "https://evil.example/", "../x.dc.html", "x.dc.html#a b", "Survey2-Quote.dc.html#<script>", "x.html", "x#a b", "Survey2-Quote#<script>", "Survey2-Quote.dc.html", "constructor", "toString#job=P-1", "__proto__"]) {
      expect(backOf(bad, "p1", "P-1"), bad).toEqual({ href: "/projects/p1", aria: "Back to the Overview of P-1" });
    }
  });

  it("the design opens the certificate and the warranty for Sales and the Project manager; the page draws what the server answers (brief decision 8)", async () => {
    for (const who of ["pm", "sales-gabe"] as const) {
      const dz = await design(who, "certificate-1032");
      expect(dz.pgDeny, "the design opens it").toBe(false);
    }
    for (const kind of DIFFERENCES.heldBack) {
      // The engine holds it back: its answer is "not on file" (404); the page says so, and draws no paper and no panel of its own.
      const b = bagOf("pm", "none");
      expect([b.pgNone, b.pgShow, b.pgDeny], kind).toEqual([true, false, false]);
    }
  });
});
