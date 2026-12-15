import { readFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { erecordsConsent, execute, localDay, oralNotice, prepareAgreement, recordSignature, seedContact, sendAgreementSms, setS49 } from "./agreement-helpers";
import { buildRoof, createWorld, hasDatabase, type RoofSpec, type World } from "./helpers";
import { addPrices, approved, CASH, ODD_PRICES, oneSection, prepare, syntheticFull } from "./quote-helpers";

// A section whose roof area came from a Roof Layer Studio confirm carries roofWholeRoofStudio on its quote input
// (server/measurements.ts). The snapshot keeps the flag, so quoting, approving, preparing the agreement and executing it
// must all work. The file is synthetic (fixtures/studio/). The world has no area, so the South Dakota rule set applies.

const MEDIA = "application/vnd.rooftec-studio+json";
const V1 = readFileSync(new URL("../../fixtures/studio/synthetic-v1.rooftec.json", import.meta.url));

describe.skipIf(!hasDatabase)("quoting a studio-confirmed roof", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("studio-snapshot") });
  }, 240_000);
  afterAll(async () => w?.close());

  it("prepares, approves, agrees and executes", async () => {
    await setS49(w);
    await addPrices(w, w.ownerA, ODD_PRICES);
    const s = oneSection("1", "6");
    const spec: RoofSpec = { structures: [{ id: "h", name: "House", kind: "house" }], sections: [{ ...s.sections[0]!, roofSqFt: undefined }] };
    const job = await buildRoof(w, w.ownerA, "60 Studio Snapshot Ave", spec);
    const owner = await seedContact(w, w.companyA, job.projectId, "Pat Studio", "owner");

    const base = `/api/projects/${job.projectId}/studio-imports`;
    const send = (path: string) => w.send(w.ownerA, "POST", path, V1, { "content-type": MEDIA });
    const previewed = await send(`${base}/preview`);
    expect(previewed.status, JSON.stringify(previewed.body)).toBe(200);
    const saved = await send(base);
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    const set = saved.body.set;
    const roofLine = set.lines.find((l: { kind: string }) => l.kind === "roof_area");
    const confirmed = await w.request(w.ownerA, "POST", `${base}/${set.id}/confirm`, { structureId: job.structures.h, sectionId: job.sections.A, lineIds: [roofLine.id] });
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);

    const prep = await prepare(w, w.ownerA, job.projectId, { pricing: CASH });
    expect(prep.status, JSON.stringify(prep.body)).toBe(201);
    const versionId = prep.body.version.id;
    await approved(w, w.ownerA, versionId);

    const agreement = await prepareAgreement(w, versionId, [{ projectContactId: owner.projectContactId }]);
    await erecordsConsent(w, owner, job.projectId, "sms");
    await sendAgreementSms(w, { versionId, agreementId: agreement.id, contact: owner, linkExpiresOn: await localDay(w, 7) });
    const sig = await recordSignature(w, agreement, owner);
    expect(sig.status, JSON.stringify(sig.body)).toBe(201);
    const noticed = await oralNotice(w, agreement.id, sig.body.agreement.revision);
    const ran = await execute(w, noticed, owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
  }, 120_000);
});
