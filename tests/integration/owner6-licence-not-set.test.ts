import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agreementOf, approvedProject, prepareAgreement, setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, type World } from "./helpers";
import { ODD_PRICES, addPrices, syntheticFull } from "./quote-helpers";

// owner6 (Carson, 2026-12-15: "1. No"): an unset City or excise licence number does not block preparing an agreement. The papers print
// "not set" where the number goes; the practice-copy gate keeps listing the reason, unchanged. docs/changes/2026-12-15-owner6-licence-warning.md.
// Synthetic data only.

describe.skipIf(!hasDatabase)("owner6: preparing with the licence numbers not set", () => {
  let w: World;

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("owner6-lic") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    // Legal name, address and phone set (the refusals that stay); both licence numbers left unset.
    await setS49(w);
  });
  afterAll(async () => w?.close());

  it("prepares (201), lists both licences as not set for the warning, prints \"not set\" in the licence footer, and keeps the practice-copy reasons", async () => {
    const p = await approvedProject(w, false);
    const before = await agreementOf(w, p.projectId);
    expect(before.company.notSet).toEqual(expect.arrayContaining(["cityLicenseNo", "exciseLicenseNo"]));
    expect(before.company.cityLicenseNo).toBe("not set");
    expect(before.company.exciseLicenseNo).toBe("not set");

    const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    expect(ag.id).toBeTruthy();

    const stored = JSON.parse(
      (await w.pool.query<{ document_json: string }>("select document_json from agreement_document where agreement_id = $1 and kind = 'notice'", [ag.id])).rows[0]!.document_json,
    );
    expect(stored.licenceFooter).toBe("City license not set - State excise license not set");

    const page = (await agreementOf(w, p.projectId)).agreement;
    const codes = page.gate.reasons.map((r: { code: string }) => r.code);
    expect(codes).toEqual(expect.arrayContaining(["city_license_not_set", "excise_license_not_set", "practice_mode_rule"]));
  });
});
