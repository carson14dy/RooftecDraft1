import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type Member, type World } from "./helpers";
import { ODD_PRICES, addPrices, key, syntheticFull } from "./quote-helpers";

// A43b: the Pricebook screen's `may` flags. For each role, every product's and every price line's flag equals what the matching write route answers: allowed (the route lets
// the person in: 2xx, or a 400 or 409 about the request itself) against refused (403 or 404). The flags are computed with the routes' own checks (server/pricebook.ts pricebookMay,
// server/settings.ts rateMay), and no role without a cost is sent one: no price, no flag reason, no history, no value of a rate. Synthetic data only.
describe.skipIf(!hasDatabase)("A43b: the Pricebook screen's flags, by role", () => {
  let w: World;
  let ids: Record<string, string>;
  const roles: Array<[string, Member]> = [];
  const refused = (s: number) => s === 403 || s === 404;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a43s") });
    ids = await addPrices(w, w.ownerA, ODD_PRICES);
    const grant = async (m: Member) => {
      await w.pool.query("update membership set internal_cost_grant = true where id = $1", [m.membershipId]);
      return m;
    };
    roles.push(["Owner", w.ownerA]);
    roles.push(["Project manager", await w.addMember(w.companyA, "project_manager", "pm-a43s@company-a.test")]);
    roles.push(["Project manager, sees internal costs", await grant(await w.addMember(w.companyA, "project_manager", "pm-grant-a43s@company-a.test"))]);
    roles.push(["Sales", w.estimatorA]);
    roles.push(["Sales, sees internal costs", await grant(await w.addMember(w.companyA, "estimator", "sales-grant-a43s@company-a.test"))]);
    roles.push(["General contractor", await w.addMember(w.companyA, "general_contractor", "gc-a43s@company-a.test")]);
    roles.push(["Crew", w.crewA]);
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  const req = (m: Member, method: string, path: string, body?: unknown) => w.request(m, method, `/api/${path}`, body);
  const MONEY = new RegExp(`"(${[...Object.values(ODD_PRICES).map((x) => x.price), "9.99"].map((x) => x.replace(".", "\\.")).join("|")})"`);

  it("each product's `may` equals what its write routes answer, for every role", async () => {
    for (const [name, m] of roles) {
      const book = await req(m, "GET", "pricebook");
      if (name === "Crew") {
        expect(refused(book.status), name).toBe(true);
        continue;
      }
      expect(book.status, name).toBe(200);
      const may = book.body.may as Record<string, boolean>;
      expect(Object.keys(may).sort(), name).toEqual(["add", "edit", "flag", "import", "restore", "setPrice", "standing", "suppliers", "suppliersRead"]);
      const lines = book.body.lines as Array<{ key: string; products: Array<Record<string, any>> }>;
      expect(lines.flatMap((l) => l.products).length, name).toBe(9);
      for (const l of lines) {
        for (const p of l.products) {
          expect(p.may, `${name} ${l.key} carries the book's flags`).toEqual(may);
          const id = ids[l.key]!;
          // A new price, a hand flag, and the restore (the product has a price, so a permitted role is let in).
          const price = await req(m, "POST", `pricebook/products/${id}/prices`, { key: key("pr"), price: "9.99", source: "synthetic receipt" });
          expect(!refused(price.status), `${name} ${l.key} setPrice ${price.status}`).toBe(p.may.setPrice);
          const flag = await req(m, "POST", `pricebook/products/${id}/flags`, { key: key("fl"), kind: "stale", reason: "Synthetic check" });
          expect(!refused(flag.status), `${name} ${l.key} flag ${flag.status}`).toBe(p.may.flag);
          // The edit: the same revision the book gave.
          const edit = await req(m, "PATCH", `pricebook/products/${id}`, { revision: p.revision, name: `Synthetic ${l.key}` });
          expect(!refused(edit.status), `${name} ${l.key} edit ${edit.status}`).toBe(p.may.edit);
          const restore = await req(m, "POST", `pricebook/products/${id}/restore`, { key: key("rs") });
          expect(!refused(restore.status), `${name} ${l.key} restore ${restore.status}`).toBe(p.may.restore);
          // Put the price back for the next role (the Owner), so every role meets a product with a price.
          if (p.may.restore) await req(w.ownerA, "POST", `pricebook/products/${id}/prices`, { key: key("pb"), price: "9.99", source: "synthetic receipt" });
        }
      }
      // The book's own flags: add (a product on a line that already has one is a 409 duplicate, which a permitted role reaches) and the file import.
      const add = await req(m, "POST", "pricebook/products", { key: key("ad"), recipeLine: "shingles", packageUnit: "bundle", name: "Synthetic again" });
      expect(!refused(add.status), `${name} add ${add.status}`).toBe(may.add);
      const imp = await w.request(m, "POST", "/api/pricebook/import/preview", undefined);
      expect(!refused(imp.status), `${name} import ${imp.status}`).toBe(may.import);
      const standing = await req(m, "GET", "pricebook/standing-prices");
      expect(!refused(standing.status), `${name} standing ${standing.status}`).toBe(may.standing);
      // The flag is also what setting one answers (the screen's Set the standing price).
      const setStanding = await req(m, "POST", "pricebook/standing-prices", { label: "Emergency tarp", price: "450.00", note: "Synthetic check" });
      expect(!refused(setStanding.status), `${name} set standing ${setStanding.status}`).toBe(may.standing);
      if (may.standing) expect(setStanding.body, name).toMatchObject({ label: "Emergency tarp", state: "set", price: "450.00" });
    }
  }, 120_000);

  // A43b T2: the Suppliers tab reads GET /api/suppliers only for the roles the book says may list them, and draws these fields; Add keys itself, Edit carries the revision it read.
  it("the supplier list carries what the tab draws for each role that may list; Add is one row per key and Edit's stale revision is a 409 stale_revision", async () => {
    let tried = 0;
    for (const [name, m] of roles) {
      if (name === "Crew") continue;
      const may = (await req(m, "GET", "pricebook")).body.may as { suppliers: boolean; suppliersRead: boolean };
      const list = await req(m, "GET", "suppliers");
      expect(!refused(list.status), `${name} list ${list.status}`).toBe(may.suppliersRead);
      if (may.suppliersRead) {
        for (const x of list.body.suppliers as Array<Record<string, unknown>>) expect(Object.keys(x), name).toEqual(expect.arrayContaining(["id", "name", "kind", "phone", "note", "active", "revision"]));
      }
      if (!may.suppliers) continue;
      tried += 1;
      const k = key("su");
      const body = { idempotencyKey: k, name: `Synthetic yard ${name}`, kind: "local", phone: "605-555-0100" };
      const one = await req(m, "POST", "suppliers", body);
      const two = await req(m, "POST", "suppliers", body);
      expect([one.status, two.status], name).toEqual([201, 200]);
      expect(two.body.supplier.id, name).toBe(one.body.supplier.id);
      const id = one.body.supplier.id as string;
      const first = await req(m, "PATCH", `suppliers/${id}`, { revision: one.body.supplier.revision, name: `Synthetic yard ${name}`, phone: null, note: "Edited" });
      expect(first.status, name).toBe(200);
      const old = await req(m, "PATCH", `suppliers/${id}`, { revision: one.body.supplier.revision, name: `Synthetic yard ${name}`, note: "Late" });
      expect([old.status, old.body.error ?? old.body.code], name).toEqual([409, "stale_revision"]);
    }
    expect(tried).toBeGreaterThan(0);
  }, 120_000);

  it("each price line's `may` equals what PUT /rates/:id and POST /rates/:id/restore answer", async () => {
    const VALUE: Record<string, unknown> = { "PRC-1": "391.00", "PRC-2": "401.00", "LAB-1": "111.00", "LAB-3": "12.50", "LAB-2": "6.50", "LAB-4": { rise: "13.00", inclusive: true } };
    for (const [name, m] of roles) {
      // Crew read the settings list too (company.read), and every flag on it is false.
      const s = await req(m, "GET", "settings");
      expect(s.status, name).toBe(200);
      const lines = s.body.settings as Array<{ id: string; customizable: boolean; may?: { setRate: boolean; restoreRate: boolean }; value?: unknown }>;
      const priceLines = lines.filter((l) => l.customizable);
      expect(priceLines.map((l) => l.id).sort(), name).toEqual(["LAB-1", "LAB-2", "LAB-3", "LAB-4", "PRC-1", "PRC-2"]);
      // Only a price line carries `may`.
      expect(lines.filter((l) => !l.customizable && l.may !== undefined), name).toEqual([]);
      for (const l of priceLines) {
        expect(Object.keys(l.may!).sort(), `${name} ${l.id}`).toEqual(["restoreRate", "setRate"]);
        const put = await req(m, "PUT", `rates/${l.id}`, { value: VALUE[l.id] });
        expect(!refused(put.status), `${name} ${l.id} setRate ${put.status} ${JSON.stringify(put.body)}`).toBe(l.may!.setRate);
        // A permitted role set a custom price a moment ago, so its restore is let in; a refused role is refused before any "no custom price" answer.
        const back = await req(m, "POST", `rates/${l.id}/restore`, {});
        expect(!refused(back.status), `${name} ${l.id} restoreRate ${back.status}`).toBe(l.may!.restoreRate);
      }
    }
  }, 120_000);

  // The role-by-line matrix: which roles are sent a price line's value (server/settings.ts maySee). A customer rate (PRC-1, PRC-2) needs the customer amounts: the Owner and the Project
  // manager. The pitch lines (LAB-2, LAB-4) are read by every office role and the General contractor. The labor lines (LAB-1, LAB-3) need the Owner, the General contractor or the cost grant.
  // The cost grant gives no customer amounts. Crew are sent no value. A refused write is refused by the role check alone: the same body, valid, is let in for a role that sees the line.
  it("each price line's value reaches exactly the roles that see that kind of price, and a refused write is the role check's 403 (never a 400 about the body)", async () => {
    const SEES: Record<string, string[]> = {
      Owner: ["PRC-1", "PRC-2", "LAB-1", "LAB-2", "LAB-3", "LAB-4"],
      "Project manager": ["PRC-1", "PRC-2", "LAB-2", "LAB-4"],
      "Project manager, sees internal costs": ["PRC-1", "PRC-2", "LAB-1", "LAB-2", "LAB-3", "LAB-4"],
      Sales: ["LAB-2", "LAB-4"],
      "Sales, sees internal costs": ["LAB-1", "LAB-2", "LAB-3", "LAB-4"],
      "General contractor": ["LAB-1", "LAB-2", "LAB-3", "LAB-4"],
      Crew: [],
    };
    const VALID: Record<string, unknown> = { "PRC-1": "391.00", "PRC-2": "401.00", "LAB-1": "111.00", "LAB-3": "12.50", "LAB-2": "6.50", "LAB-4": { rise: "13.00", inclusive: true } };
    // The Owner's own write of each body is let in: the body is valid, so a refusal below can only be the role.
    for (const id of Object.keys(VALID)) expect([200, 201], `Owner ${id}`).toContain((await req(w.ownerA, "PUT", `rates/${id}`, { value: VALID[id] })).status);
    for (const [name, m] of roles) {
      const s = await req(m, "GET", "settings");
      expect(s.status, name).toBe(200);
      const lines = (s.body.settings as Array<{ id: string; customizable: boolean; value?: unknown; may?: { setRate: boolean } }>).filter((l) => l.customizable);
      for (const l of lines) {
        const sees = SEES[name]!.includes(l.id);
        expect(l.value !== undefined, `${name} ${l.id} value sent`).toBe(sees);
        const put = await req(m, "PUT", `rates/${l.id}`, { value: VALID[l.id] });
        if (l.may!.setRate) expect([200, 201], `${name} ${l.id} may change it: ${JSON.stringify(put.body)}`).toContain(put.status);
        else expect([403, 404], `${name} ${l.id} refused by the role check, not the body: ${put.status} ${JSON.stringify(put.body)}`).toContain(put.status);
        // A role that does not see a line is never told its value, and the Owner or an Admin alone changes the pitch lines.
        if (!sees) expect(l.may!.setRate, `${name} ${l.id} may not change a line it does not see`).toBe(false);
        if (l.id === "LAB-2" || l.id === "LAB-4") expect(l.may!.setRate, `${name} ${l.id} is the Owner's`).toBe(name === "Owner");
      }
    }
  }, 120_000);

  it("the same key and body again (a retry after a lost reply) answers as the first call did, with exactly one price event; a different body under that key is key_reused", async () => {
    const id = ids["shingles"]!;
    const k = key("lost");
    const body = { key: k, price: "12.34", source: "synthetic lost reply" };
    const count = async () => Number((await w.pool.query("select count(*)::int as n from price_event where product_id = $1 and idempotency_key = $2", [id, k])).rows[0].n);
    const first = await req(w.ownerA, "POST", `pricebook/products/${id}/prices`, body);
    expect(first.status).toBe(201);
    const again = await req(w.ownerA, "POST", `pricebook/products/${id}/prices`, body);
    expect(again.status).toBe(200);
    expect(again.body.product.id).toBe(first.body.product.id);
    expect(again.body.status).toEqual(first.body.status);
    expect(await count()).toBe(1);
    const other = await req(w.ownerA, "POST", `pricebook/products/${id}/prices`, { ...body, price: "12.35" });
    expect(other.status).toBe(409);
    expect(other.body.error).toBe("key_reused");
    expect(await count()).toBe(1);
  }, 60_000);

  it("no cost reaches a role without it: no price, reason or history on a product, no value on a line the role does not see", async () => {
    for (const [name, m] of roles) {
      const costs = ["Owner", "Project manager, sees internal costs", "Sales, sees internal costs", "General contractor"].includes(name);
      const book = await req(m, "GET", "pricebook");
      if (name === "Crew") continue;
      expect(book.body.showsCosts, name).toBe(costs);
      for (const p of (book.body.lines as Array<{ products: Array<Record<string, unknown>> }>).flatMap((l) => l.products)) {
        for (const k of ["lastGood", "history", "flag"]) expect(k in p, `${name} ${k}`).toBe(costs);
        if (!costs) for (const k of ["unitPrice", "reasons", "reason"]) expect(k in p, `${name} ${k}`).toBe(false);
        if (!costs) expect(p.may, name).toEqual(expect.objectContaining({ setPrice: false, restore: false, flag: false, edit: false, add: false, import: false }));
      }
      if (!costs) expect(JSON.stringify(book.body.lines), name).not.toMatch(MONEY);
      const s = await req(m, "GET", "settings");
      for (const l of s.body.settings as Array<{ id: string; value?: unknown; customizable: boolean; may?: { setRate: boolean } }>) {
        if (l.customizable && l.may?.setRate === false && l.value === undefined) continue;
        // A line carrying a value is one the role sees; a role that may change it sees it.
        if (l.may?.setRate) expect(l.value !== undefined, `${name} ${l.id} may change a line it sees`).toBe(true);
      }
      if (name === "Sales" || name === "Project manager") {
        // No supplier price or labor rate: the labor lines carry no value for a role without the cost grant.
        const labor = (s.body.settings as Array<{ id: string; value?: unknown }>).filter((l) => l.id === "LAB-1" || l.id === "LAB-3");
        for (const l of labor) expect(l.value, `${name} ${l.id}`).toBeUndefined();
      }
    }
  }, 120_000);
});
