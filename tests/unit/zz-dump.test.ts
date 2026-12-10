import { writeFileSync } from "node:fs";
import { it, vi, expect } from "vitest";
import { withInstance } from "../../app/sample/office";
import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";
type M = { default: Screen; meta: BoardMeta };
const screens = import.meta.glob<M>("../../app/ui/generated/Project-Measure.tsx");
const logics = import.meta.glob<{ default: LogicClass }>("../../app/ui/legacy/Project-Measure.logic.ts");
it("dump", async () => {
  const out: Record<string, unknown> = {};
  for (const who of ["owner", "sales-gabe", "sales-eli", "gc"]) for (const job of ["P-1041", "P-1039", "P-1044", "P-1043"]) for (const panel of ["ready", "first use"]) {
    vi.resetModules();
    const s = await screens["../../app/ui/generated/Project-Measure.tsx"]!();
    const l = await logics["../../app/ui/legacy/Project-Measure.logic.ts"]!();
    const host = new DcHost({ file: "Project-Measure", Logic: withInstance(l.default), screen: s.default, props: boardProps(s.meta, { viewAs: who, panelState: panel }) });
    host.logic.state = { ...host.logic.state, kitJob: job };
    const { bag, error } = host.bag();
    out[`${who}|${job}|${panel}`] = error ? "ERR " + String(error) : JSON.parse(JSON.stringify(bag, (_k, v) => (typeof v === "function" ? "[fn]" : v)));
  }
  writeFileSync("/tmp/claude-0/s/667843639161/scratchpad/dump.json", JSON.stringify(out, null, 1));
  expect(1).toBe(1);
}, 60000);
