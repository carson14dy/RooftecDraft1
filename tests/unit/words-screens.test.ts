import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router";
import { describe, expect, it } from "vitest";

import { StatePanel, STATE_KINDS } from "../../app/components/StatePanel";
import { backing, PLANNED } from "../../app/components/Planned";
import { ProjectTabs } from "../../app/components/ProjectTabs";
import { Shell } from "../../app/components/Shell";
import { ApiError } from "../../app/lib/api";
import { makeWords } from "../../app/lib/words";
import CrewPage from "../../app/routes/crew";
import { PUBLIC_PATH, readWho } from "../../app/shell/old-words";
import { walkWords, WORD_ROOTS } from "../../app/shell/words";
import rules from "../../app/words/rules.json";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
import { FDoc } from "../support/fake-dom";
import { foundIn } from "../support/jsx-words";
// @ts-expect-error: plain JavaScript module without type declarations
import { problems, sampleSentinels } from "../../scripts/words-check.mjs";

// A39a part 2 (plan 4.1, "Words"; rows W57, W58, W60): the screens already on main (the office old screens and the crew
// phone) read in Español for a member whose language it is. These tests sweep their fixed words, and walk the real markup
// of the crew phone and the old screens' shell and shared parts. Typed text, money, numbers and job numbers are values and
// stay as they are. Synthetic names only.

const W = makeWords({ en, es }, rules);
const ROOT = join(__dirname, "..", "..");

/** Every page file the walk now covers: the office old screens, the crew phone and the parts they draw. The public pages (sign-in, set-password, the customer's link) and the layouts are not. */
function screenFiles(): string[] {
  const walk = (d: string): string[] => readdirSync(join(ROOT, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : /\.tsx$/.test(e.name) ? [join(d, e.name)] : []));
  return [...walk("app/routes"), ...walk("app/components")].filter((f) => !/\/(link|sign-in|set-password|not-found|_office|_old-screens)\.tsx$/.test(f));
}

/** Fixed texts that read the same in both languages on purpose: a brand, a code, a service or a place named as it is, a file kind. */
const SAME = new Set(["Rooftec", "SKU", "SMS", "Apple Maps", "Google Maps", "Hash", "Total", "Tornado", "PRC-6", "MNY-4", "LAB-1, LAB-3", "Manual", "{1} {2}", "1420 Example Ave"]);

describe("the screens already on main have their words in both languages (the sweep over their source)", () => {
  it("every fixed word of the office old screens and the crew phone has a row, or reads the same on purpose", () => {
    const files = screenFiles();
    expect(files.length).toBeGreaterThan(50);
    const left = new Map<string, string>();
    for (const f of files)
      for (const x of foundIn(join(ROOT, f))) {
        if (SAME.has(x.text)) continue;
        const shown = x.text.replace(/\{\d\}/g, "7"); // a value stands in each marker
        if (!W.has(shown) && W.translate(shown, "es") === shown) left.set(x.text, `${f.replace(/^.*app\//, "app/")}:${x.line}`);
      }
    expect([...left.entries()]).toEqual([]);
  });

  it("holds no sample name or job number, and no problem: both files keep every twin, and each row keeps its value markers", () => {
    expect(problems()).toEqual([]);
    const words = [...Object.values(en), ...Object.values(es)].join("\n");
    for (const s of sampleSentinels(readFileSync(join(ROOT, "fixtures/canvas/registry.ts"), "utf8"))) expect(words).not.toContain(s);
  });

  it("unknown reads desconocido and not entered reads sin dato in every row of this task, never 0", () => {
    const own = Object.keys(en).filter((k) => k.startsWith("app."));
    expect(own.length).toBeGreaterThan(1000);
    for (const k of own) {
      const e = en[k as keyof typeof en] as string, s = es[k as keyof typeof es] as string;
      if (/\bunknown\b/i.test(e)) expect(s.toLowerCase(), k).toMatch(/desconoc/);
      if (/not entered/i.test(e)) expect(s.toLowerCase(), k).toMatch(/sin dato/);
      expect(s, k).not.toMatch(/^\s*0\s*$/);
    }
  });

  it("keeps money, numbers and job numbers out of the rows: a value is a marker, so it is the same in both languages", () => {
    const own = Object.keys(en).filter((k) => k.startsWith("app."));
    for (const k of own) {
      const e = en[k as keyof typeof en] as string, s = es[k as keyof typeof es] as string;
      expect(e, k).not.toMatch(/P-\d{3,}/);
      expect([...e.matchAll(/\$\d[\d,.]*/g)].map((m) => m[0]), k).toEqual([...s.matchAll(/\$\d[\d,.]*/g)].map((m) => m[0]));
    }
    // A value placed in a row's marker goes in exactly as it is.
    expect(W.translate("Jobs saved at 2:15 PM.", "es")).toBe("Trabajos guardados a las 2:15 PM.");
    expect(W.translate("Payments: $12,500.00 collected", "es")).toBe("Pagos: $12,500.00 cobrado");
    expect(W.translate("Due Dec 14", "es")).toBe("Para el dic 14");
  });
});

// ---------- the real markup, walked ----------

const wrap = (html: string) => `<div data-sh-words>${html}</div>`;
/** What the synthetic person typed or was named, and the brand: values, not fixed words. */
const VALUES = new Set(["Rooftec", "Example Roofing"]);

function leftOver(html: string, language: "es" | "en" = "es"): string[] {
  const doc = new FDoc(wrap(html));
  return walkWords(doc as unknown as Document, W, language).filter((t) => !VALUES.has(t));
}

const crewHtml = () => renderToStaticMarkup(createElement(StaticRouter, { location: "/crew" }, createElement(CrewPage)));
const shellHtml = (where: string) => renderToStaticMarkup(createElement(StaticRouter, { location: "/pipeline" }, createElement(Shell, { where, children: () => null })));

describe("the crew phone and the office old screens, drawn and walked as a member with Español", () => {
  it("shows the crew phone with no English fixed word, and its 'Online · 0 waiting' line, split around a value, reads whole", () => {
    const html = crewHtml();
    expect(html).toContain("data-sh-words");
    expect(leftOver(html)).toEqual([]);
    const doc = new FDoc(wrap(html));
    walkWords(doc as unknown as Document, W, "es");
    const t = doc.texts();
    expect(t).toContain("Con conexión · 0 en espera");
    expect(t).toContain("Vista de cuadrilla");
    expect(t).toContain("Abriendo los trabajos de hoy…");
  });

  it("shows the old screens' shell (the side rail, the account chip, the page head) with no English fixed word", () => {
    for (const where of ["Pipeline", "Maps", "Pricebook", "Settings"]) expect(leftOver(shellHtml(where)), where).toEqual([]);
  });

  it("shows the project tabs for both roles, every state panel, and the planned pages in Español", () => {
    for (const role of ["owner_admin", "estimator"] as const)
      expect(leftOver(renderToStaticMarkup(createElement(StaticRouter, { location: "/projects/p1" }, createElement(ProjectTabs, { projectId: "p1", current: "quote", me: { role } })))), role).toEqual([]);
    for (const kind of STATE_KINDS) expect(leftOver(renderToStaticMarkup(createElement(StatePanel, { kind }))), kind).toEqual([]);
    const planned = PLANNED.map((p) => `<h2>${p.label}</h2><p>${p.holds}</p><p>${p.note}</p><p>${backing(p)}</p>`).join("");
    expect(leftOver(planned)).toEqual([]);
  });

  it("turns the lines the screens build around a value: counts, plural words, notices and money lines", () => {
    const t = (s: string) => W.translate(s, "es");
    expect(t("3 properties saved")).toBe("3 propiedades guardadas");
    expect(t("1 property saved")).toBe("1 propiedad guardada");
    expect(t("2 with a map pin, 1 open project. Pick a property on the map or in the list.")).toBe("2 con marcador en el mapa, 1 proyecto abierto. Elija una propiedad en el mapa o en la lista.");
    expect(t("Recipe SHG-1 2.0, validated")).toBe("Receta SHG-1 2.0, validada");
    expect(t("Agreement, quote version 3, 2 prepared in all")).toBe("Contrato, versión 3 de la cotización, 2 preparados en total");
    expect(t("12 min ago")).toBe("hace 12 min");
    expect(t("Version 3: actions")).toBe("Versión 3: acciones");
    // Typed text has no row and stays exactly as typed.
    for (const typed of ["1420 Prairie Ln, Sioux Falls", "Call back after 5 pm; dog in the yard", "Pat Example", "P-1001"]) expect(t(typed)).toBe(typed);
  });

  it("gives unknown and not entered their words and never a zero", () => {
    const t = (s: string) => W.translate(s, "es");
    expect(t("Unknown: pitch")).toBe("Desconocido: pendiente");
    expect(t("Unknown: area")).toBe("Desconocido: área");
    expect(t("Not entered")).toBe("Sin dato");
    expect(t("Price freshness unknown")).toBe("Vigencia del precio desconocida");
    expect(t("Coverage not entered")).toMatch(/sin dato/);
  });

  it("draws English exactly as written: the walk changes no text and no attribute", () => {
    for (const html of [crewHtml(), shellHtml("Pipeline")]) {
      const doc = new FDoc(wrap(html));
      const before = doc.texts().join("|");
      expect(walkWords(doc as unknown as Document, W, "en")).toEqual([]);
      expect(doc.texts().join("|")).toBe(before);
    }
  });

  it("walks the pages by their data-sh-words root, as the frame is walked, and leaves an unmarked page alone", () => {
    expect(WORD_ROOTS).toContain("[data-sh-words]");
    const doc = new FDoc(`<main><p>Assigned jobs</p></main>`);
    walkWords(doc as unknown as Document, W, "es");
    expect(doc.texts()).toEqual(["Assigned jobs"]);
  });
});

describe("who is signed in, for a page with no viewer", () => {
  it("reads the member's language and company from /api/me, from the saved member when there is no answer at all, and from nobody when signed out", async () => {
    const me = { userId: "u1", companyId: "c1", language: "es", role: "crew" };
    expect(await readWho(async () => me, async () => undefined)).toEqual({ language: "es", companyId: "c1" });
    // offline (fetch rejects with a TypeError): the crew phone's saved member
    expect(await readWho(async () => { throw new TypeError("Failed to fetch"); }, async () => me)).toEqual({ language: "es", companyId: "c1" });
    expect(await readWho(async () => { throw new TypeError("Failed to fetch"); }, async () => undefined)).toBeNull();
    // signed out or refused: nothing to turn, and the saved member is not used
    expect(await readWho(async () => { throw new ApiError(401, "unauthenticated", "Sign in first."); }, async () => me)).toBeNull();
    expect(await readWho(async () => ({ ...me, language: "fr" }), async () => undefined)).toBeNull();
  });

  it("leaves the public pages alone", () => {
    for (const p of ["/sign-in", "/set-password", "/l", "/l/abc"]) expect(PUBLIC_PATH.test(p), p).toBe(true);
    for (const p of ["/crew", "/pipeline", "/projects/p1/quote", "/pricebook", "/settings", "/map"]) expect(PUBLIC_PATH.test(p), p).toBe(false);
  });
});
