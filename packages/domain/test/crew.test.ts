import { describe, expect, it } from "vitest";

import { THRESHOLD_NOT_COMPUTED, crewDocumentState, form1099View, workOrderStatus } from "../src/crew";
import { known, unknown } from "../src/unknown";
import { fixture } from "./fixture-input";

// T15-1099, read from the signed golden file (T15-NAMED, signed 2026-11-16, landed by A12a).
interface Named1099 { crew: { paid: string; form1099: boolean; w9OnFile: boolean }; expect: { reportable: boolean; w9: string; thresholdKnown: boolean; thresholdReason: string } }
const T15_1099 = fixture<{ cases: { id: string }[] }>("t15-named-cases.json").cases.find((x) => x.id === "T15-1099") as unknown as Named1099;

describe("form1099View", () => {
  it("T15-1099: a crew paid $3,000 shows as 1099-reportable with a W-9 on file", () => {
    const c = T15_1099;
    const v = form1099View({ paid: BigInt(c.crew.paid), form1099: c.crew.form1099, w9OnFile: c.crew.w9OnFile });
    expect(v.paid).toBe(300_000n);
    expect(v.reportable).toEqual(known(c.expect.reportable));
    expect(v.w9).toBe(c.expect.w9);
    expect(v.threshold).toEqual(unknown(c.expect.thresholdReason));
    expect(THRESHOLD_NOT_COMPUTED).toBe(c.expect.thresholdReason);
  });
  it("an unset flag is unknown, not false", () => {
    expect(form1099View({ paid: 0n, form1099: null, w9OnFile: false }).reportable).toEqual(unknown("1099 flag not set"));
    expect(form1099View({ paid: 1n, form1099: false, w9OnFile: false }).w9).toBe("missing");
  });
  it("refuses a negative paid amount", () => {
    expect(() => form1099View({ paid: -1n, form1099: true, w9OnFile: true })).toThrow(RangeError);
  });
});

describe("crewDocumentState", () => {
  const s = (insuranceExpiresOn: string | null, endsOn: string | null, form1099: boolean | null = true, w9OnFile = true) =>
    crewDocumentState({ insuranceExpiresOn, w9OnFile, form1099, endsOn });
  it("insurance valid, expired, unknown", () => {
    expect(s("2027-12-31", "2027-06-01").insurance).toBe("valid");
    expect(s("2027-05-31", "2027-06-01").insurance).toBe("expired");
    expect(s("2027-06-01", "2027-06-01").insurance).toBe("valid");
    expect(s(null, "2027-06-01").insurance).toBe("unknown");
    expect(s("2027-12-31", null).insurance).toBe("unknown");
  });
  it("crew insurance date (A10 fix): a certificate that lapses mid-job is expired, because it must cover the install's last day", () => {
    // Install 2027-06-01 to 2027-06-03; the certificate ends 2027-06-02. The draft compared the start day and read valid.
    expect(s("2027-06-02", "2027-06-03").insurance).toBe("expired");
    expect(s("2027-06-03", "2027-06-03").insurance).toBe("valid");
  });
  it("rejects a malformed day", () => {
    expect(() => s("2027-13-45", "2027-06-01")).toThrow(RangeError);
  });
  it("w9 states", () => {
    expect(s(null, null, true, true).w9).toBe("on_file");
    expect(s(null, null, true, false).w9).toBe("missing");
    expect(s(null, null, false, true).w9).toBe("not_required");
    expect(s(null, null, null, true).w9).toBe("unknown");
  });
});

describe("workOrderStatus", () => {
  const v = [{ id: "v1", number: 1 }, { id: "v2", number: 2 }] as [{ id: string; number: number }, { id: string; number: number }];
  it("no versions", () => {
    expect(workOrderStatus({ versions: [], acceptances: [], crewMemberId: "c1" })).toEqual({ status: "no_work_order", versionId: null, number: null });
  });
  it("v1 accepted then v2 present is awaiting v2", () => {
    const a = [{ versionId: "v1", crewMemberId: "c1", decision: "accepted" as const }];
    expect(workOrderStatus({ versions: [v[1], v[0]], acceptances: a, crewMemberId: "c1" })).toEqual({ status: "awaiting", versionId: "v2", number: 2 });
    expect(workOrderStatus({ versions: [v[0]], acceptances: a, crewMemberId: "c1" }).status).toBe("accepted");
  });
  it("rejected is declined", () => {
    const a = [{ versionId: "v2", crewMemberId: "c1", decision: "rejected" as const }];
    expect(workOrderStatus({ versions: v, acceptances: a, crewMemberId: "c1" }).status).toBe("declined");
  });
  it("another member's acceptance does not count", () => {
    const a = [{ versionId: "v2", crewMemberId: "c2", decision: "accepted" as const }];
    expect(workOrderStatus({ versions: v, acceptances: a, crewMemberId: "c1" }).status).toBe("awaiting");
  });
});
