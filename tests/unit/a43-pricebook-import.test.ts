import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { NO_ACTIONS, NO_SHEET, NO_UI, pricebookBag, type Actions } from "../../app/pages/pricebook/bag";
import type { BookMay, BookV, PricebookData } from "../../app/pages/pricebook/data";
import { bucketsOf, confirmEnd, confirmImport, NO_IMPORT, previewImport, type ImportPreview, type ImportRowV, type ImportState } from "../../app/pages/pricebook/import";
import { refusalText } from "../../app/pages/pricebook/writes";
import { PageAfter } from "../../app/ui/generated/_pages/Pricebook";
import type { Bag } from "../../app/ui/runtime";

// A43b: the PG-IMP sheet's own rules (app/pages/pricebook/import.ts). The preview's rows are the server's shape (server/pricebook-import.ts); every name, file and price is synthetic.
const ALL: BookMay = { setPrice: true, restore: true, flag: true, edit: true, add: true, import: true, standing: true, suppliers: true, suppliersRead: true };
const NONE: BookMay = { setPrice: false, restore: false, flag: false, edit: false, add: false, import: false, standing: false, suppliers: false, suppliersRead: false };
const book = (may: BookMay): BookV => ({ showsCosts: true, may, store: { label: "Test store", ref: "0000", notices: [] }, lines: [] });
const data = (may: BookMay): PricebookData => ({ book: book(may), rates: { lines: [] }, history: {} });

const row = (n: number, over: Partial<ImportRowV> & { name: string }): ImportRowV => ({
  rowNumber: n, line: "SHINGLES", supplier: "West store", product: "x", unit: "bundle", price: { known: true, price: "31.25" }, observedOn: "2026-12-01", formulaTextCells: [],
  target: { kind: "product", id: `id-${n}`, name: over.name }, action: "add", current: "71.37", ...over,
});
const preview = (over: Partial<ImportPreview> = {}): ImportPreview => ({
  fileName: "synthetic-prices.csv", fingerprint: "f".repeat(64), alreadyImported: null, confirmChangesNothing: false, fileError: null,
  counts: { rowsRead: 8, toSave: 3, unchanged: 1, unknownPrice: 1, refused: 2, skipped: 1 },
  rows: [
    row(2, { name: "Synthetic shingle" }),
    row(3, { name: "Synthetic roll", unit: "roll", current: null, price: { known: true, price: "88.10" } }),
    row(4, { name: "Synthetic vent", unit: "each", price: { known: false }, current: "9.00" }),
    row(5, { name: "Synthetic boot", unit: "each", price: { known: true, price: "5.5" }, current: null, formulaTextCells: ["supplier"], supplier: "=West store" }),
    row(6, { name: "Labor per square", line: "LAB-1", unit: "square", price: { known: true, price: "120.00" }, current: "105.00", target: { kind: "rate", id: "LAB-1", name: "Labor per square" } }),
    row(7, { name: "Synthetic starter", price: { known: true, price: "42.00" }, current: "42.00", action: "unchanged" }),
  ],
  refused: [{ rowNumber: 9, reason: "LAB-2 is never changed by an import." }, { rowNumber: 10, reason: "a coverage is never changed by an import" }],
  skipped: [{ rowNumber: 12, reason: "this row has too few cells" }],
  ...over,
});
const state = (over: Partial<ImportState> = {}): ImportState => ({ ...NO_IMPORT, fileName: "synthetic-prices.csv", ...over });

const bag = (may: BookMay, imp: ImportState, act: Partial<Actions> = {}, online = true): Bag =>
  pricebookBag({ role: "owner_admin", timeZone: "America/Chicago", data: data(may), ui: NO_UI, sheet: { ...NO_SHEET, pop: "PGIMP" }, imp, act: { ...NO_ACTIONS, ...act }, online });
const imp = (b: Bag) => b.pgImp as Record<string, any>;
const html = (b: Bag) => renderToString(createElement("div", null, PageAfter(b))).replace(/<!-- -->|<[^>]*>/g, "").replace(/&#x27;/g, "'");

describe("the import sheet's states", () => {
  it("none: no file, nothing read, Import off", () => {
    const b = bag(ALL, NO_IMPORT);
    expect(imp(b)).toMatchObject({ noFile: true, hasFile: false, read: false, canRead: false, goOff: true, goLabel: "Nothing to import", nC: 0, nA: 0, nS: 0, nN: 0, nB: 0 });
    expect(b.pgOffImp).toBe("");
    expect(html(b)).toContain("No file chosen.");
  });

  it("a file chosen can be read; the read file is drawn in the design's five lists, with its counts", () => {
    expect(imp(bag(ALL, state()))).toMatchObject({ hasFile: true, canRead: true, read: false, goOff: true });
    const b = bag(ALL, state({ preview: preview() }));
    expect(imp(b)).toMatchObject({ read: true, canRead: false, fileLine: "synthetic-prices.csv · 8 rows", nC: 2, nA: 2, nS: 1, nN: 1, nB: 3, goOff: false, goLabel: "Import 4 prices" });
    expect(imp(b).prev.changed.map((x: any) => [x.name, x.old, x.t])).toEqual([
      ["Synthetic shingle · West store", "$71.37", "$31.25 per bundle"],
      ["Labor per square · West store", "$105.00", "$120.00 per square"],
    ]);
    const out = html(b);
    for (const s of ["Matched and changed · 2", "New · 2", "Unchanged · 1", "No price in the file: unknown · 1", "Could not be read · 3", "Import 4 prices"]) expect(out, s).toContain(s);
  });

  it("an empty price cell reads unknown and never $0.00; a formula-looking cell is kept as text and says so", () => {
    const b = bag(ALL, state({ preview: preview() }));
    expect(imp(b).prev.none).toEqual([{ name: "Synthetic vent · West store", t: "unknown: no price in the file" }]);
    expect(JSON.stringify(b, (_k, v) => (typeof v === "function" ? undefined : v))).not.toMatch(/\$0\.00/);
    const boot = imp(b).prev.added.find((x: any) => x.name.startsWith("Synthetic boot"));
    expect(boot).toEqual({ id: "id-5", name: "Synthetic boot · =West store", t: "$5.50 each · a cell that began with = is kept as text" });
    expect(html(b)).not.toContain("$0.00");
  });

  it("refused rows are named with their reason (hidden price, LAB-2, LAB-4, coverage, LAB-5), then the skipped ones", () => {
    const b = bag(ALL, state({ preview: preview() }));
    expect(imp(b).prev.bad).toEqual([
      { a: "Row 9", b: "LAB-2 is never changed by an import." }, { a: "Row 10", b: "a coverage is never changed by an import" }, { a: "Row 12", b: "this row has too few cells" },
    ]);
    expect(html(b)).toContain("LAB-2 is never changed by an import.");
    expect(bucketsOf(preview({ rows: [], refused: [{ rowNumber: 4, reason: "LAB-5 is not changed by an import until the engine takes it" }], skipped: [] }), (x) => x).bad[0]).toEqual({ a: "Row 4", b: "LAB-5 is not changed by an import until the engine takes it" });
  });

  it("the same file twice: already imported, and Confirm is off", () => {
    const rows = preview().rows.map((r) => (r.action === "add" ? { ...r, action: "already_imported" } : r));
    const p = preview({ alreadyImported: { fileName: "synthetic-prices.csv", importedAt: "2026-12-10T18:00:00.000Z" }, confirmChangesNothing: true, rows, counts: { ...preview().counts, toSave: 0, alreadyImported: 3 } });
    const b = bag(ALL, state({ preview: p }));
    expect(b.pgOffImp).toBe("This file was already imported on Dec 10, 2026. Confirming saves nothing.");
    expect(imp(b)).toMatchObject({ read: true, nC: 0, nA: 0, goOff: true, goLabel: "Nothing to import", nothing: true });
    expect(html(b)).toContain("already imported");
  });

  it("confirm changes nothing (every row unchanged or empty): says so, Import off", () => {
    const p = preview({ rows: [row(2, { name: "Synthetic starter", action: "unchanged", current: "31.25" })], confirmChangesNothing: false, refused: [], skipped: [] });
    const b = bag(ALL, state({ preview: p }));
    expect(b.pgOffImp).toBe("Nothing in this file changes a price.");
    expect(imp(b)).toMatchObject({ goOff: true, nothing: true });
  });

  it("a file that cannot be read, a refusal and a lost connection are the status line; Confirm waits while it posts", () => {
    expect(bag(ALL, state({ preview: preview({ fileError: "no header row", rows: [] }) })).pgOffImp).toBe("This file cannot be read as a price file: no header row.");
    expect(bag(ALL, state({ message: "Your role does not allow this." })).pgOffImp).toBe("Your role does not allow this.");
    const off = bag(ALL, state({ preview: preview() }), {}, false);
    expect(off.pgOffImp).toBe("Importing prices needs a connection. Nothing was saved.");
    expect(imp(off).goOff).toBe(true);
    const busy = bag(ALL, state({ preview: preview(), busy: true }));
    expect(imp(busy)).toMatchObject({ goOff: true, goLabel: "Importing…", canRead: false });
  });

  it("the controls call the page's actions only with may.import; without it every press is the held message and nothing opens", () => {
    const open = vi.fn(), pick = vi.fn(), read = vi.fn(), go = vi.fn(), held = vi.fn();
    const on = bag(ALL, state({ preview: preview() }), { openImport: open, impPick: pick, impRead: read, impGo: go, held });
    (on.pgImpOpen as () => void)(); (on.pgImpPick as () => void)(); (on.pgImpRead as () => void)(); (on.pgImpGo as () => void)();
    expect([open, pick, read, go, held].map((f) => f.mock.calls.length)).toEqual([1, 1, 1, 1, 0]);
    const off = bag(NONE, state({ preview: preview() }), { openImport: open, impPick: pick, impRead: read, impGo: go, held });
    (off.pgImpOpen as () => void)(); (off.pgImpPick as () => void)(); (off.pgImpRead as () => void)(); (off.pgImpGo as () => void)();
    expect([open, pick, read, go, held].map((f) => f.mock.calls.length)).toEqual([1, 1, 1, 1, 4]);
    expect(imp(off).goOff).toBe(true);
  });
});

describe("the import's two writes", () => {
  const bytes = new TextEncoder().encode("line,price\nshingles,31.25\n").buffer as ArrayBuffer;
  const ok = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  const gate = (may: BookMay = ALL, viewing = false) => ({ book: may, viewing });

  it("the preview posts the file's bytes as text/csv with its name, and saves nothing itself", async () => {
    const f = ok(preview());
    const r = await previewImport(f, gate(), { fileName: "synthetic-prices.csv", bytes });
    expect(r).toMatchObject({ ok: true });
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0]! as [string, RequestInit];
    expect(url).toBe("/api/pricebook/import/preview");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ "content-type": "text/csv", "x-rooftec-file-name": "synthetic-prices.csv" });
    expect(init.headers).not.toHaveProperty("x-rooftec-fingerprint");
    expect(init.body).toBe(bytes);
  });

  it("Confirm posts the same bytes with x-rooftec-file-name and x-rooftec-fingerprint", async () => {
    const f = ok({ changed: true, saved: [1, 2] }, 201);
    expect(await confirmImport(f, gate(), { fileName: "synthetic-prices.csv", fingerprint: "a".repeat(64), bytes })).toMatchObject({ ok: true, body: { changed: true } });
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0]! as [string, RequestInit];
    expect(url).toBe("/api/pricebook/import/confirm");
    expect(init.headers).toMatchObject({ "content-type": "text/csv", "x-rooftec-file-name": "synthetic-prices.csv", "x-rooftec-fingerprint": "a".repeat(64) });
    expect(init.body).toBe(bytes);
  });

  it("a name outside Latin-1 is a legal header; a person who may not import, or who is viewing as someone else, sends nothing", async () => {
    const f = ok(preview());
    await previewImport(f, gate(), { fileName: "prices ☃.csv", bytes });
    expect(((f as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1] as RequestInit).headers).toMatchObject({ "x-rooftec-file-name": "prices ?.csv" });
    const g = ok({});
    expect(await previewImport(g, gate(NONE), { fileName: "a.csv", bytes })).toMatchObject({ ok: false, status: 403 });
    expect(await confirmImport(g, gate(ALL, true), { fileName: "a.csv", fingerprint: "x", bytes })).toMatchObject({ ok: false, code: "viewing" });
    expect(g).not.toHaveBeenCalled();
  });

  it("a fingerprint mismatch is a refusal that says to choose the file again; a failed request is a refusal, never a success", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ error: "fingerprint_mismatch", message: "x" }), { status: 409 })) as unknown as typeof fetch;
    const r = await confirmImport(f, gate(), { fileName: "a.csv", fingerprint: "b".repeat(64), bytes });
    expect(r).toMatchObject({ ok: false, status: 409, code: "fingerprint_mismatch" });
    if (!r.ok) expect(refusalText(r)).toBe("This file is not the one that was previewed. Choose it again.");
    const off = vi.fn(async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    expect(await previewImport(off, gate(), { fileName: "a.csv", bytes })).toMatchObject({ ok: false, code: "offline" });
  });
});

describe("what the page does when Confirm's reply comes back (confirmEnd)", () => {
  const saved = (changed: boolean, extra: Record<string, unknown> = {}) => ({ ok: true as const, body: { changed, saved: changed ? [1, 2, 3] : [], ...extra } });
  it("an import that committed is said and refreshes the page, closing the sheet only if it is still the one Confirm was pressed on", () => {
    expect(confirmEnd(saved(true), "a.csv", true)).toEqual({ kind: "saved", say: "3 prices imported from a.csv.", closeSheet: true });
    // The sheet was closed (or another opened) while the file was posted: the book is still refreshed, and the new sheet is left alone.
    expect(confirmEnd(saved(true), "a.csv", false)).toEqual({ kind: "saved", say: "3 prices imported from a.csv.", closeSheet: false });
  });
  it("a reply that changed nothing, or was refused, touches nothing once the sheet is gone", () => {
    expect(confirmEnd(saved(false), "a.csv", false)).toEqual({ kind: "ignore" });
    expect(confirmEnd({ ok: false, status: 409, code: "fingerprint_mismatch", message: "x" }, "a.csv", false)).toEqual({ kind: "ignore" });
    expect(confirmEnd({ ok: false, status: 500, code: "error", message: "x" }, "a.csv", false)).toEqual({ kind: "ignore" });
  });
  it("with the sheet still open: nothing changed, already imported, the file differs, a refusal", () => {
    expect(confirmEnd(saved(false), "a.csv", true)).toEqual({ kind: "nothing", message: "Nothing in this file changes a price." });
    expect(confirmEnd(saved(false, { import: { id: "i" } }), "a.csv", true)).toEqual({ kind: "nothing", message: "This file was already imported. Nothing changed." });
    expect(confirmEnd({ ok: false, status: 409, code: "fingerprint_mismatch", message: "x" }, "a.csv", true)).toEqual({ kind: "reread", message: "This file is not the one that was previewed. Choose it again." });
    expect(confirmEnd({ ok: false, status: 400, code: "bad", message: "Nope" }, "a.csv", true)).toEqual({ kind: "refused", message: "Nope" });
  });
});

