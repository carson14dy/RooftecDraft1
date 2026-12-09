import { createHash } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, createWorld, hasDatabase, type Member, type World } from "./helpers";
import { CASH, ODD_PRICES, oneSection, prepared, syntheticFull } from "./quote-helpers";

// A43: the price import, through the routes and the database. Every file, name and price below is invented; nothing here is a real store, brand or price.
const HEADER = "line,supplier,product,unit,price,price_basis,coverage,observed_on,source,source_product_id,Private Store Name";
const FILE = [
  HEADER,
  "shingles,West store,Synthetic shingle,bundle,31.25,shelf price before rebate and tax,,2026-12-01,store web listing,SYN-1,PRIVSTORE-ALPHA",
  "underlayment,West store,Synthetic roll,roll,88.10,shelf price before rebate and tax,1000,2026-12-01,,SYN-2,PRIVSTORE-BETA",
  "vents,West store,Synthetic vent,each,,shelf price before rebate and tax,,,,SYN-3,PRIVSTORE-GAMMA",
  "pipe_boots,=West store,Synthetic boot,each,5.50,shelf price before rebate and tax,,2026-12-01,,SYN-4,PRIVSTORE-DELTA",
  "LAB-1,,Synthetic labor,square,120.00,per square,,2026-12-01,,,PRIVSTORE-EPSILON",
  "LAB-2,West store,Pitch step,each,6.00,x,,2026-12-01,,,PRIVSTORE-ZETA",
  "LAB-4,West store,Pitch bound,each,12.00,x,,2026-12-01,,,PRIVSTORE-ETA",
  "shingles_coverage,West store,Coverage,each,30.00,x,,2026-12-01,,,PRIVSTORE-THETA",
  "MAT-2,West store,Coverage,each,30.00,x,,2026-12-01,,,PRIVSTORE-IOTA",
  "PRC-1,West store,Customer rate,each,400.00,x,,2026-12-01,,,PRIVSTORE-KAPPA",
  "drip_edge,West store,Synthetic drip,piece,abc-UNREADABLE,x,,2026-12-01,,SYN-5,PRIVSTORE-LAMBDA",
  "fasteners,West store,Short row",
  "starter,West store,Synthetic starter,bundle,=1+1,x,,2026-12-01,,SYN-6,PRIVSTORE-MU",
].join("\n");

describe.skipIf(!hasDatabase)("A43: the price import", () => {
  let w: World;
  let gc: Member;
  let pm: Member;
  let ids: Record<string, string>;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a43i") });
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a43i@company-a.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm-a43i@company-a.test");
    // One product per recipe line, each priced on 2026-11-20 (the import's days come after it, so an imported price is the newer observation).
    ids = {};
    for (const [line, p] of Object.entries(ODD_PRICES)) {
      const made = await w.request(w.ownerA, "POST", "/api/pricebook/products", { recipeLine: line, packageUnit: p.unit, name: `Synthetic ${line}`, ...(p.coverage === null ? {} : { coverage: p.coverage, coverageSource: "synthetic test value" }) });
      expect(made.status, line).toBe(201);
      expect((await w.request(w.ownerA, "POST", `/api/pricebook/products/${made.body.id}/prices`, { price: p.price, source: "synthetic shelf tag", observedAt: "2026-11-20T00:00:00Z" })).status, line).toBe(201);
      ids[line] = made.body.id;
    }
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  const sha = (text: string) => createHash("sha256").update(text).digest("hex");
  const send = (m: Member, which: "preview" | "confirm", text: string, over: Record<string, string> = {}) =>
    w.send(m, "POST", `/api/pricebook/import/${which}`, Buffer.from(text), {
      "content-type": "text/csv",
      "x-rooftec-file-name": "synthetic-prices.csv",
      ...(which === "confirm" ? { "x-rooftec-fingerprint": sha(text) } : {}),
      ...over,
    });
  const counts = async () =>
    (await w.pool.query("select (select count(*)::int from price_import) as imports, (select count(*)::int from price_event where price_import_id is not null) as events, (select count(*)::int from custom_rate where price_import_id is not null) as rates, (select count(*)::int from price_event) as all_events, (select count(*)::int from custom_rate) as all_rates")).rows[0];
  const version = async (id: string) => (await w.pool.query("select to_jsonb(v.*)::text as j from estimate_version v where v.id = $1", [id])).rows[0].j as string;

  it("the preview saves nothing, shows the rows, and never echoes or stores a private column", async () => {
    const before = await counts();
    const r = await send(w.ownerA, "preview", FILE);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await counts()).toEqual(before);
    expect(r.body.fingerprint).toBe(sha(FILE));
    expect(r.body.alreadyImported).toBeNull();
    expect(r.body.privateColumns).toEqual([{ column: 11, note: "private column, not imported" }]);
    expect(r.body.counts).toMatchObject({ rowsRead: 13, toSave: 4, unknownPrice: 1, unchanged: 0, refused: 5 });
    const byLine = (line: string) => r.body.rows.find((x: { line: string }) => x.line === line);
    expect(byLine("SHINGLES")).toMatchObject({ price: { known: true, price: "31.25" }, action: "add", current: "71.37", source: "store web listing", target: { kind: "product", id: ids.shingles } });
    expect(byLine("VENTS")).toMatchObject({ price: { known: false }, action: "unknown_price" });
    expect(byLine("LAB-1")).toMatchObject({ price: { known: true, price: "120.00" }, action: "add", target: { kind: "rate", id: "LAB-1" } });
    expect(byLine("PIPE_BOOTS").formulaTextCells).toEqual(["supplier"]);
    expect(JSON.stringify(r.body)).not.toMatch(/PRIVSTORE|Private Store Name|UNREADABLE/);
  });

  it("a row for a hidden price, LAB-2, LAB-4 or a coverage is refused for every role that imports; an unreadable row is listed and skipped", async () => {
    // The Owner, the General contractor and a Project manager with the cost grant and Full on the pricebook.
    await w.pool.query("update membership set internal_cost_grant = true where id = $1", [pm.membershipId]);
    expect((await w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: pm.membershipId, area: "pricebook", level: "full" })).status).toBe(201);
    for (const m of [w.ownerA, gc, pm]) {
      const r = await send(m, "preview", FILE);
      expect(r.status, m.email).toBe(200);
      const refused = new Map<number, string>(r.body.refused.map((x: { rowNumber: number; reason: string }) => [x.rowNumber, x.reason]));
      for (const row of [7, 8, 9, 10]) expect(refused.get(row), `${m.email} row ${row}`).toMatch(/never changed by an import/);
      expect(refused.get(11), `${m.email} PRC-1`).toMatch(/not one your role may change/);
      expect(r.body.rows.every((x: { line: string }) => !["LAB-2", "LAB-4", "MAT-2", "SHINGLES_COVERAGE", "PRC-1"].includes(x.line))).toBe(true);
      const skipped = new Map<number, string>(r.body.skipped.map((x: { rowNumber: number; reason: string }) => [x.rowNumber, x.reason]));
      expect([...skipped.keys()].sort((a, b) => a - b), m.email).toEqual([12, 13, 14]);
      expect(JSON.stringify(skipped)).not.toMatch(/UNREADABLE|=1\+1|PRIVSTORE/);
    }
    // Sales and Crew do not import at all; the same file saves nothing for them.
    const before = await counts();
    for (const m of [w.estimatorA, w.crewA]) {
      expect((await send(m, "preview", FILE)).status, m.email).toBe(403);
      expect((await send(m, "confirm", FILE)).status, m.email).toBe(403);
    }
    expect(await counts()).toEqual(before);
  });

  it("nothing is saved before the confirm, and the confirm needs the file's own fingerprint and a name", async () => {
    const before = await counts();
    expect((await send(w.ownerA, "confirm", FILE, { "x-rooftec-fingerprint": sha("another file") })).status).toBe(409);
    expect((await send(w.ownerA, "confirm", FILE, { "x-rooftec-file-name": "  " })).status).toBe(400);
    expect((await w.request(w.ownerA, "POST", "/api/pricebook/import/confirm", {})).status).toBe(400);
    expect((await send(w.ownerA, "confirm", HEADER + "\nLAB-2,,,,6.00,,,2026-12-01,,,x\n")).body).toMatchObject({ changed: false });
    expect(await counts()).toEqual(before);
  });

  it("a quote version already made does not change; the preview equals what the confirm saves; empty stays unknown; a formula-like cell is text", async () => {
    const roof = await buildRoof(w, w.ownerA, "43 Import Ave", oneSection("2500", "6.00"));
    const made = await prepared(w, w.ownerA, roof.projectId, { pricing: CASH });
    const frozenBefore = await version(made.version.id);
    const preview = await send(w.ownerA, "preview", FILE);
    const saved = await send(w.ownerA, "confirm", FILE);
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    expect(saved.body.changed).toBe(true);
    // The preview equals what is saved: the rows it said it would add are the rows saved, price for price.
    const key = (x: { line: string; price: unknown; target: unknown; observedOn: unknown }) => JSON.stringify([x.line, x.price, x.target, x.observedOn]);
    expect(saved.body.saved.map(key)).toEqual(preview.body.rows.filter((x: { action: string }) => x.action === "add").map(key));
    expect(saved.body.counts).toEqual(preview.body.counts);

    const events = (await w.pool.query("select e.product_id, e.price_cents::text as c, e.source, e.store_label, to_char(e.observed_at at time zone 'UTC', 'YYYY-MM-DD') as day, i.file_name, i.sha256 from price_event e join price_import i on i.id = e.price_import_id order by e.seq")).rows;
    expect(events.map((e) => [e.product_id, e.c, e.source, e.day])).toEqual([
      [ids.shingles, "3125", "store web listing", "2026-12-01"],
      [ids.underlayment, "8810", "store web listing", "2026-12-01"],
      [ids.pipe_boots, "550", "store web listing", "2026-12-01"],
    ]);
    // The cell that starts like a formula is stored as the text it is.
    expect(events.find((e) => e.product_id === ids.pipe_boots).store_label).toBe("=West store");
    // Every saved row has its file name and fingerprint.
    expect(events.every((e) => e.file_name === "synthetic-prices.csv" && e.sha256 === sha(FILE))).toBe(true);
    const rates = (await w.pool.query("select constant_id, value_before, value_after, source, i.file_name from custom_rate r join price_import i on i.id = r.price_import_id")).rows;
    expect(rates).toEqual([{ constant_id: "LAB-1", value_before: "100.00", value_after: "120.00", source: "imported", file_name: "synthetic-prices.csv" }]);
    expect((await w.pool.query("select rows_read, rows_saved, rows_refused, rows_skipped, imported_by from price_import")).rows).toEqual([
      { rows_read: 13, rows_saved: 4, rows_refused: 5, rows_skipped: 3, imported_by: w.ownerA.userId },
    ]);

    // An empty price cell stays unknown: no event, no zero, the vent price is what it was.
    expect((await w.pool.query("select count(*)::int as n from price_event where product_id = $1", [ids.vents])).rows[0].n).toBe(1);
    expect((await w.pool.query("select count(*)::int as n from price_event where price_cents <= 0")).rows[0].n).toBe(0);
    // No LAB-2, LAB-4, coverage or customer-rate row was written; the coverage of a product is as it was.
    expect((await w.pool.query("select count(*)::int as n from custom_rate where constant_id <> 'LAB-1'")).rows[0].n).toBe(0);
    expect((await w.pool.query("select coverage::text as c from product where id = $1", [ids.underlayment])).rows[0].c).toBe("1000.0000");
    // The version made before the import is byte for byte what it was.
    expect(await version(made.version.id)).toBe(frozenBefore);

    // History: the product's price history and the rate's history both name the file.
    const book = (await w.request(w.ownerA, "GET", "/api/pricebook")).body;
    const shingles = book.lines.find((l: { key: string }) => l.key === "shingles").products[0];
    expect(shingles).toMatchObject({ unitPrice: "31.25" });
    expect(shingles.history.map((h: { price: string; importFile: string | null }) => [h.price, h.importFile])).toEqual([["31.25", "synthetic-prices.csv"], ["71.37", null]]);
    const lab1 = (await w.request(w.ownerA, "GET", "/api/settings/LAB-1/history")).body.history;
    expect(lab1).toMatchObject([{ value_after: "120.00", source: "imported", import_file: "synthetic-prices.csv" }]);
  });

  it("the same file twice changes nothing, under any file name", async () => {
    const before = await counts();
    const again = await send(w.ownerA, "confirm", FILE);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ changed: false, saved: [] });
    expect(again.body.reason).toMatch(/already imported/);
    expect((await send(gc, "confirm", FILE, { "x-rooftec-file-name": "renamed.csv" })).body.changed).toBe(false);
    const pre = (await send(w.ownerA, "preview", FILE)).body;
    expect(pre.alreadyImported).toMatchObject({ fileName: "synthetic-prices.csv", rowsSaved: 4 });
    // One voice: the preview says confirm changes nothing, and no row reads "add".
    expect(pre.confirmChangesNothing).toBe(true);
    expect(pre.counts.toSave).toBe(0);
    expect(pre.rows.map((r: { action: string }) => r.action)).not.toContain("add");
    expect(await counts()).toEqual(before);
  });

  it("the General contractor imports a price file of his own; nothing in a private column is stored anywhere in the database", async () => {
    const file = [HEADER, "ice_water,East store,Synthetic ice,roll,92.00,x,,2026-12-02,,SYN-7,PRIVSTORE-NU", "LAB-3,,Synthetic labor,square,14.00,x,,2026-12-02,,,PRIVSTORE-XI", "PRC-2,,Customer,each,500.00,x,,2026-12-02,,,PRIVSTORE-OMICRON"].join("\n");
    const saved = await send(gc, "confirm", file, { "x-rooftec-file-name": "gc-prices.csv" });
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    expect(saved.body.counts).toMatchObject({ toSave: 2, refused: 1 });
    expect((await w.pool.query("select entered_by, store_label from price_event where price_import_id is not null and product_id = $1", [ids.ice_water])).rows).toEqual([{ entered_by: gc.userId, store_label: "East store" }]);
    expect((await w.pool.query("select created_by from custom_rate where constant_id = 'LAB-3'")).rows).toEqual([{ created_by: gc.userId }]);
    // Grep every text column of every table for the private cells and the private header.
    const cols = (await w.pool.query("select c.table_name, c.column_name from information_schema.columns c join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and c.data_type in ('text', 'character varying', 'json', 'jsonb', 'ARRAY')")).rows;
    expect(cols.length).toBeGreaterThan(100);
    const hits: string[] = [];
    for (const { table_name: t, column_name: c } of cols) {
      const n = (await w.pool.query(`select count(*)::int as n from "${t}" where "${c}"::text like '%PRIVSTORE%' or "${c}"::text like '%Private Store Name%'`)).rows[0].n;
      if (n > 0) hits.push(`${t}.${c}`);
    }
    expect(hits).toEqual([]);
  });

  it("a row for a product that is not in the pricebook, or whose coverage differs, is listed and skipped; two rows for one price keep the first", async () => {
    const file = [
      HEADER,
      "hip_ridge,West store,Synthetic hip,bundle,60.00,x,29,2026-12-03,,SYN-8,PRIVSTORE-PI",
      "hip_ridge,East store,Synthetic hip two,bundle,61.00,x,30,2026-12-03,,SYN-9,PRIVSTORE-RHO",
      "hip_ridge,East store,Synthetic hip three,bundle,62.00,x,30,2026-12-03,,SYN-10,PRIVSTORE-SIGMA",
      "starter,West store,Synthetic starter,bundle,43.91,x,,2026-12-03,,SYN-11,PRIVSTORE-TAU",
      "LAB-1,,Labor,square,120.00,x,,2026-12-03,,,PRIVSTORE-UPSILON",
      "fasteners,West store,Synthetic nails,box,500.00,x,,2099-01-01,,SYN-12,PRIVSTORE-PHI",
    ].join("\n");
    const r = await send(w.ownerA, "preview", file);
    expect(r.status).toBe(200);
    expect(r.body.skipped.map((x: { rowNumber: number }) => x.rowNumber)).toEqual([2, 4, 7]);
    expect(r.body.rows.map((x: { rowNumber: number; action: string }) => [x.rowNumber, x.action])).toEqual([[3, "add"], [5, "add"], [6, "unchanged"]]);
    expect(r.body.skipped[2].reason).toMatch(/future/);
  });

  it("after a restore the price reads unknown, and importing the same file again brings it back (the import never calls it unchanged)", async () => {
    const file = [HEADER, "vents,West store,Synthetic vent,each,5.00,shelf price,,2026-12-02,,SYN-30,PRIVSTORE-PSI"].join("\n");
    const state = async () => (await w.request(w.ownerA, "GET", "/api/pricebook")).body.lines.flatMap((l: { products: Array<Record<string, unknown>> }) => l.products).find((p: { id: string }) => p.id === ids.vents);
    expect((await w.request(w.ownerA, "POST", `/api/pricebook/products/${ids.vents}/prices`, { price: "5.00", source: "store web listing", observedAt: "2026-12-02T00:00:00Z" })).status).toBe(201);
    const first = (await send(w.ownerA, "preview", file)).body;
    expect(first.rows[0]).toMatchObject({ action: "unchanged", current: "5.00" });
    // Restore: unknown, history kept.
    const restored = await w.request(gc, "POST", `/api/pricebook/products/${ids.vents}/restore`, {});
    expect(restored.status, JSON.stringify(restored.body)).toBe(201);
    expect(restored.body.status).toEqual({ state: "missing" });
    expect(await state()).toMatchObject({ state: "missing" });
    expect(await state()).toMatchObject({ lastGood: null });
    expect(Object.keys(await state())).not.toContain("unitPrice");
    expect((await w.pool.query("select kind from price_event where product_id = $1 order by seq", [ids.vents])).rows.at(-1)).toEqual({ kind: "restored_default" });
    // The preview reads the restored state: no current price, and the same row is to be saved.
    const second = (await send(w.ownerA, "preview", file)).body;
    expect(second.rows[0]).toMatchObject({ action: "add", current: null });
    const saved = await send(w.ownerA, "confirm", file);
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    expect(await state()).toMatchObject({ unitPrice: "5.00" });
    expect((await state()).state).not.toBe("missing");
    // An older price typed after a restore brings one back too (entry order, not the day observed).
    expect((await w.request(gc, "POST", `/api/pricebook/products/${ids.vents}/restore`, {})).status).toBe(201);
    expect((await w.request(w.ownerA, "POST", `/api/pricebook/products/${ids.vents}/prices`, { price: "4.00", source: "store web listing", observedAt: "2026-11-01T00:00:00Z" })).status).toBe(201);
    expect(await state()).toMatchObject({ unitPrice: "4.00" });
  });

  it("the General contractor sees the supplier price on file in the preview and the confirm answer (old and new), and a labor rate he sees; Sales without the grant import nothing", async () => {
    const file = [HEADER, "drip_edge,West store,Synthetic drip,piece,9.99,shelf price,,2026-12-04,,SYN-31,PRIVSTORE-OMEGA", "LAB-1,,Labor,square,125.00,per square,,2026-12-04,,,PRIVSTORE-CHI"].join("\n");
    const owner = (await send(w.ownerA, "preview", file)).body;
    expect(owner.rows.find((r: { line: string }) => r.line === "DRIP_EDGE").current).toMatch(/^\d+\.\d\d$/);
    for (const which of ["preview", "confirm"] as const) {
      const r = await send(gc, which, file);
      expect(r.status, which).toBe(which === "confirm" ? 201 : 200);
      const rows = which === "confirm" ? r.body.saved : r.body.rows;
      const drip = rows.find((x: { line: string }) => x.line === "DRIP_EDGE");
      expect(drip.current, which).toMatch(/^\d+\.\d\d$/);
      expect(drip.price, which).toMatchObject({ known: true, price: "9.99" });
      expect(rows.find((x: { line: string }) => x.line === "LAB-1").current, which).not.toBeNull();
    }
    // Whoever cannot see a supplier price cannot import, so no preview of theirs can show one.
    expect((await send(w.estimatorA, "preview", file)).status).toBe(403);
  });

  it("a LAB-5 row is refused until the engine takes a custom LAB-5, and nothing is stored for it", async () => {
    const file = [HEADER, "LAB-5,,Later tier,square,50.00,per square,,2026-12-01,,,PRIVSTORE-RHO"].join("\n");
    const r = await send(w.ownerA, "preview", file);
    expect(r.body.rows).toEqual([]);
    expect(r.body.refused.map((x: { rowNumber: number }) => x.rowNumber)).toEqual([2]);
    expect((await send(w.ownerA, "confirm", file)).body).toMatchObject({ changed: false });
    expect((await w.pool.query("select count(*)::int as n from custom_rate where constant_id = 'LAB-5'")).rows[0].n).toBe(0);
  });

  it("Crew reach no import row: the import routes and every price route refuse them", async () => {
    expect((await send(w.crewA, "preview", FILE)).status).toBe(403);
    expect((await send(w.crewA, "confirm", FILE)).status).toBe(403);
    for (const path of ["/api/pricebook", "/api/pricebook/costs", "/api/settings/LAB-1/history"]) {
      const r = await w.request(w.crewA, "GET", path);
      expect(r.status, path).toBe(403);
      expect(JSON.stringify(r.body), path).not.toMatch(/synthetic-prices\.csv|fingerprint/);
    }
  });
});
