import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { AcknowledgeWarnings } from "../../app/kit/AcknowledgeWarnings";
import { acknowledgeRequired, withAcknowledged } from "../../app/lib/acknowledge";
import { ApiError } from "../../app/lib/api";
import { makeWords, type WordFiles } from "../../app/lib/words";
import rules from "../../app/words/rules.json";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
import { fingerprintOf } from "../../server/warnings";

// legal1: the fingerprint of a warning, the client's reading of the 409, and the acknowledge block. Synthetic values only.

const subject = { table: "project", id: "p-1" };
const w = { key: "test.rule", text: "A rule is not met.", values: { days: 2, name: "x" } };

describe("a warning's fingerprint", () => {
  it("is a stable sha256 hex that ignores key order and the sentence, and changes with the facts, the key or the subject", () => {
    const a = fingerprintOf(subject, w);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(fingerprintOf(subject, { ...w, values: { name: "x", days: 2 } })).toBe(a);
    expect(fingerprintOf(subject, { ...w, text: "Other words." } as typeof w)).toBe(a);
    expect(fingerprintOf(subject, { ...w, values: { days: 3, name: "x" } })).not.toBe(a);
    expect(fingerprintOf(subject, { ...w, key: "test.other" })).not.toBe(a);
    expect(fingerprintOf({ table: "project", id: "p-2" }, w)).not.toBe(a);
  });
});

describe("the client's reading", () => {
  it("finds the warnings of an acknowledge_required answer and nothing else", () => {
    const list = [{ key: "k", text: "t", values: {}, fingerprint: "f", acknowledged: null }];
    expect(acknowledgeRequired(new ApiError(409, "acknowledge_required", "t", { warnings: list }))).toEqual(list);
    expect(acknowledgeRequired(new ApiError(409, "stale", "t", { warnings: list }))).toBeNull();
    expect(acknowledgeRequired(new ApiError(409, "acknowledge_required", "t"))).toBeNull();
    expect(acknowledgeRequired(new Error("x"))).toBeNull();
  });
  it("adds fingerprints to a body, each once", () => {
    expect(withAcknowledged({ a: 1 }, ["x", "y"])).toEqual({ a: 1, acknowledge: ["x", "y"] });
    expect(withAcknowledged({ acknowledge: ["x"] }, ["x", "z"]).acknowledge).toEqual(["x", "z"]);
  });
});

describe("the acknowledge block", () => {
  const views = [
    { key: "a", text: "First is not met.", values: {}, fingerprint: "f1", acknowledged: null },
    { key: "b", text: "Second is not set.", values: {}, fingerprint: "f2", acknowledged: { by: "Pat Synthetic", at: "2026-12-16T10:00:00.000Z" } },
  ];
  it("shows a button for a pending warning and keeps an acknowledged one visible with who", () => {
    const html = renderToStaticMarkup(createElement(AcknowledgeWarnings, { warnings: views, onAcknowledge: () => {} }));
    expect(html).toContain("First is not met.");
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain("Acknowledge</button>");
    expect(html).toContain("Second is not set.");
    expect(html).toContain("Acknowledged by Pat Synthetic, ");
    expect(renderToStaticMarkup(createElement(AcknowledgeWarnings, { warnings: [], onAcknowledge: () => {} }))).toBe("");
  });
  it("words a press no request has recorded yet as not recorded, never as acknowledged by the person", () => {
    const local = [{ key: "a", text: "First is not met.", values: {}, fingerprint: "f1", acknowledged: { by: "You", at: "2026-12-16T10:00:00.000Z", pending: true as const } }];
    const html = renderToStaticMarkup(createElement(AcknowledgeWarnings, { warnings: local, onAcknowledge: () => {} }));
    expect(html).toContain("Acknowledged: recorded when you go ahead.");
    expect(html).not.toContain("Acknowledged by");
    const words = makeWords({ en, es } as WordFiles, rules);
    expect(renderToStaticMarkup(createElement(AcknowledgeWarnings, { warnings: local, onAcknowledge: () => {}, words, language: "es" }))).toContain("Confirmado: se registra cuando continúe.");
  });
  it("speaks Spanish from the word files", () => {
    const words = makeWords({ en, es } as WordFiles, rules);
    const html = renderToStaticMarkup(createElement(AcknowledgeWarnings, { warnings: views, onAcknowledge: () => {}, words, language: "es" }));
    expect(html).toContain("Confirmar que lo vi");
    expect(html).toContain("Confirmado por Pat Synthetic, ");
  });
});

describe("the Agreement page forgets a refused request", () => {
  // A source check (the page's hooks need a browser): every way an action finishes drops the refused plan, and a reload drops the presses too,
  // so a stale warning button can never send an old request again.
  const source = readFileSync("app/pages/project/agreement/Agreement.tsx", "utf8");
  const body = (start: string, end: string) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
  it("reload and finish clear the refused plan; reload clears the presses; the job change clears both", () => {
    expect(body("const reload = useCallback", "const requeueKeys")).toMatch(/setRefused\(null\)[\s\S]*setPressed\(\{\}\)[\s\S]*reloadData\(\)/);
    expect(body("const finish = useCallback", "const send = useCallback")).toMatch(/setRefused\(null\)/);
    expect(body("const quick = useCallback", "const step = useCallback")).toMatch(/finally[\s\S]*setRefused\(null\)/);
    expect(body("const step = useCallback", "const acknowledge = useCallback")).toMatch(/finally[\s\S]*setRefused\(null\)/);
    expect(body("const lastJob = useRef", "const carrying = useCallback")).toMatch(/setPressed\(\{\}\)[\s\S]*setRefused\(null\)/);
  });
});
