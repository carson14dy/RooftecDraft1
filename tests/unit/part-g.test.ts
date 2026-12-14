// Part G in the draft layer on every board (Carson, 2026-11-29, decision register part G; adversarial check M2): an
// Interested door stays a door status, never an Opportunity Lead. The pinned Pipeline counts every Interested door under
// Opportunity Leads (pgOpp) and the shared door toast says "Added to Opportunity Leads."; the draft's wrapper
// (draft/part-g.ts) drops the door rows and those words, and leaves the pinned files as they are.
import { beforeAll, describe, expect, it } from "vitest";

import { boardProps, type LogicClass } from "../../app/ui/dc";
import { DOOR_TOAST_TAIL, partGClass } from "../../draft/part-g";
import { boardLogic } from "./rewritten-logic";

const logics = import.meta.glob("../../app/ui/legacy/*.logic.ts");

type Logic = Record<string, any>;

async function load(file: string): Promise<{ Base: LogicClass; meta: never }> {
  // A board whose logic was rewritten (tools/port REWRITTEN) mounts the sample build's module (./rewritten-logic.ts).
  const Base = await boardLogic(file, logics);
  const meta = (await import(`../../app/ui/generated/${file}.tsx`)).meta as never;
  return { Base, meta };
}

describe("part G on the boards other than Maps", () => {
  let Pipeline: { Base: LogicClass; meta: never };
  let Canvass: { Base: LogicClass; meta: never };
  beforeAll(async () => {
    Pipeline = await load("Pipeline");
    Canvass = await load("Canvass");
  });

  it("leaves the Interested doors out of the Pipeline's Opportunity Leads, keeping the other rows", () => {
    const base = new (Pipeline.Base as unknown as new (p: unknown) => Logic)(boardProps(Pipeline.meta, {}));
    const B = partGClass(Pipeline.Base) as unknown as new (p: unknown) => Logic;
    const L = new B(boardProps(Pipeline.meta, {}));
    const rows = base.pgOpp({}) as Logic[];
    const doors = rows.filter((r) => /^Canvass door/.test(r.lead));
    // The pinned rule puts the sample's Interested doors under Opportunity Leads.
    expect(doors.length).toBeGreaterThan(0);
    const now = L.pgOpp({}) as Logic[];
    expect(now.some((r) => /^Canvass door/.test(r.lead))).toBe(false);
    expect(now.map((r) => r.key)).toEqual(rows.filter((r) => !/^Canvass door/.test(r.lead)).map((r) => r.key));
  });

  it("drops 'Added to Opportunity Leads.' from the door toast on every board", () => {
    for (const { Base, meta } of [Pipeline, Canvass]) {
      const said: unknown[] = [];
      const Rec = class extends (Base as unknown as new (p: unknown) => Logic) {
        shToast(msg: unknown) {
          said.push(msg);
        }
      };
      const W = partGClass(Rec as unknown as LogicClass) as unknown as new (p: unknown) => Logic;
      const L = new W(boardProps(meta, {}));
      L.shToast("b-es-090: Interested recorded. Added to Opportunity Leads.");
      L.shToast("b-es-091: Not home recorded.");
      expect(said).toEqual(["b-es-090: Interested recorded.", "b-es-091: Not home recorded."]);
    }
    expect(DOOR_TOAST_TAIL.test(" recorded. Added to Opportunity Leads.")).toBe(true);
  });

  it("wraps a board without pgOpp without adding one", () => {
    const W = partGClass(Canvass.Base) as unknown as { prototype: Logic };
    expect(Object.prototype.hasOwnProperty.call(W.prototype, "pgOpp")).toBe(false);
  });
});
