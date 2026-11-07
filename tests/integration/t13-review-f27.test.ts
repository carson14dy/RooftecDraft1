import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agreementOf, approvedProject, prepareAgreement, setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, type World } from "./helpers";
import { addPrices, approved, CASH, newOption, ODD_PRICES, prepared, syntheticFull } from "./quote-helpers";

// Review F27: the Agreement page's Prepare list matches the Quote page (N18-4: option 1 only). An option 2 created
// through the API must not appear in the list, so the default can never bind option 2's price.

describe.skipIf(!hasDatabase)("T13 review F27: eligibleVersions lists option 1 only", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13f27") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  it("leaves out an approved option 2 version, and prepare for option 1 still works", async () => {
    const p = await approvedProject(w, false);
    const opt2 = await newOption(w, w.ownerA, p.projectId, "Upgrade");
    const v2 = await prepared(w, w.ownerA, p.projectId, { pricing: CASH, optionId: opt2, extras: [{ description: "Synthetic upgrade", amount: "1500.00" }] });
    await approved(w, w.ownerA, v2.version.id);

    const page = await agreementOf(w, p.projectId);
    const ids = page.eligibleVersions.map((v: { id: string }) => v.id);
    expect(ids).toEqual([p.versionId]);
    expect(ids).not.toContain(v2.version.id);

    const a = await prepareAgreement(w, page.eligibleVersions.at(-1).id, [{ projectContactId: p.owner.projectContactId }]);
    expect(a.versionId ?? page.eligibleVersions.at(-1).id).toBe(p.versionId);
  });
});
