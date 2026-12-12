// Debug lane, Settings: six bugs found walking the production build. Each test seeds its own data (no shared database).
import { describe, expect, it, vi } from "vitest";

import * as V from "../../app/pages/settings/values";
import { lineView, settingsValues, type SettingsActions, type SettingsLine, type SettingsPageData } from "../../app/pages/settings/values";
import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";

const record: ViewerRecord = {
  userId: "u1", id: "m1", name: "Test Owner", role: "owner_admin", isOwner: true, language: "en", companyId: "c1", companyName: "Example Roofing", companyRevision: 1,
  teamId: "t1", teamName: "Team 1", companies: [], teams: [], revenueTotals: true,
};
const owner = viewerFrom(record);
const pm = viewerFrom({ ...record, role: "project_manager", isOwner: undefined });

const line = (id: string, over: Partial<SettingsLine> = {}): SettingsLine => ({ id, name: "Line " + id, status: "Recorded", word: "Set", setters: ["Owner"], source: "signed", value: "1", typeable: false, customizable: false, ...over });
const view = (l: SettingsLine) => lineView(l, { custom: false, history: [], open: () => {}, restore: () => {} });

describe("1. object-valued constants read as units, not JSON", () => {
  const cases: [string, unknown, string][] = [
    ["PHO-1", { capBytes: "8000000000" }, "8 GB"],
    ["PHO-3", { maxBytes: "50000000" }, "50 MB"],
    ["PHO-4", { warnBelowBytes: "600000000" }, "600 MB"],
    ["DUP-2", { radiusMeters: "15" }, "15 m"],
    ["PHO-2", { maxDataLossHours: "24" }, "24 hours"],
    ["PHO-5", { linkLifeSeconds: "900" }, "900 seconds"],
    ["PHO-6", { warnAbovePercent: "80" }, "80%"],
    ["IDX-1", { restoreWindowDays: "90" }, "90 days"],
    ["CNV-1", { pointsPerInch: "30" }, "30 points per inch"],
    ["CNV-2", { capPoints: "60" }, "60 points at most"],
    ["CNV-3", { points: "-40" }, "-40 points"],
    ["CNV-4", { years: "5" }, "5 years"],
    ["CNV-9", { floor: "55" }, "55 at least"],
  ];
  for (const [id, value, want] of cases) {
    it(`${id} ${JSON.stringify(value)} reads ${want}`, () => {
      const v = view(line(id, { value }));
      expect(v.value).toBe(want);
      expect(v.value).not.toMatch(/[{}"]/);
    });
  }
  it("the LAB-4 band still reads as its rise", () => {
    expect(view(line("LAB-4", { value: { rise: "6", inclusive: true } })).value).toBe("6/12 and under");
  });
});

describe("2. the format hint and the saved value carry the line's own unit", () => {
  const hint = (id: string, name: string, over: Partial<SettingsLine> = {}) => settingsValues({
    viewer: owner, pane: "rates", data: { company: null, legal: null, settings: { settings: [line(id, { name, ...over })] }, rates: { custom: [] }, backups: null, laborWarranty: null }, actions: {} as SettingsActions, bag: {},
  }) && V.formatHint({ id, name, customizable: !!over.customizable });
  it("a margin is a percent, not dollars", () => {
    expect(hint("PRC-6", "Margin m")).toMatch(/percent/);
    expect(hint("PRC-7", "Margin floor (a nonblocking warning at approval)")).toMatch(/percent/);
    expect(hint("PRC-6", "Margin m")).not.toMatch(/dollars/);
  });
  it("permit expiry days is days", () => {
    expect(hint("PRM-1", "Permit expiry days")).toMatch(/days/);
    expect(hint("PRM-1", "Permit expiry days")).not.toMatch(/dollars/);
  });
  it("a price is still dollars and LAB-2 still a rise", () => {
    expect(hint("PRC-1", "Customer base, cash", { customizable: true })).toMatch(/dollars/);
    expect(hint("LAB-2", "Pitch")).toMatch(/rise/);
  });
  it("a saved typed value shows its unit", () => {
    expect(view(line("PRC-6", { name: "Margin m", source: "typed", value: "25", typeable: true })).value).toBe("25%");
    expect(view(line("PRM-1", { name: "Permit expiry days", source: "typed", value: "30", typeable: true })).value).toBe("30 days");
  });
});

describe("3. a company save refusal lands on the field it names", () => {
  it("maps the server's reason to a field", () => {
    expect(V.companyErrorField("companyEmail is an email address, such as office@example.com.")).toBe("email");
    expect(V.companyErrorField("companyPhone must be a phone number")).toBe("phone");
    expect(V.companyErrorField("legalName is too long")).toBe("legal");
    expect(V.companyErrorField("legalAddress is too long")).toBe("laddr");
    expect(V.companyErrorField("something else")).toBe("dname");
  });
  it("names the field in words, not the server's key (debug walk: \"companyEmail is an email address\" was shown as typed by the API)", () => {
    expect(V.companyErrorText("companyEmail is an email address, or null to clear it.")).toBe("The company email must be an email address, such as office@example.com.");
    expect(V.companyErrorText("companyPhone is too long")).toBe("The company phone is too long");
    expect(V.companyErrorText("legalName is too long")).toBe("The legal name is too long");
    expect(V.companyErrorText("Could not save.")).toBe("Could not save.");
  });
});

describe("4. the company sheet draws on whichever pane opened it", () => {
  it("is drawn when it is open and a draft exists, on any pane; never when only its flag is stale", () => {
    expect(V.companySheetShown({ P60: true }, true)).toBe(true);
    expect(V.companySheetShown({ P60: true }, false)).toBe(false);
    expect(V.companySheetShown({}, true)).toBe(false);
    expect(V.companySheetShown(undefined, true)).toBe(false);
  });
});

describe("5. a role that cannot save the company identity is not offered the sheet", () => {
  const d: SettingsPageData = { company: { name: "X", time_zone: null, legal_name: null, legal_address: null, city_license_no: null, excise_license_no: null, labor_warranty_years: null }, legal: null, settings: null, rates: null, backups: null, laborWarranty: null };
  const act = () => ({ go: vi.fn(), retry: vi.fn(), editCompany: vi.fn(), openSetting: vi.fn(), restoreRate: vi.fn(), setLaborWarranty: vi.fn(), exportRecords: vi.fn(), notice: vi.fn() }) as SettingsActions & { notice: ReturnType<typeof vi.fn> };
  it("the Project manager's press says why and opens nothing", () => {
    const a = act();
    const out = settingsValues({ viewer: pm, pane: "company", data: d, actions: a, bag: {} }) as Record<string, any>;
    out.pgCoEdit({});
    expect(a.editCompany).not.toHaveBeenCalled();
    expect(a.notice).toHaveBeenCalledWith(expect.stringMatching(/Owner or an Admin/));
    expect(out.pgCoPractice).toMatch(/Owner or an Admin/);
  });
  it("the Owner's press opens it", () => {
    const a = act();
    const out = settingsValues({ viewer: owner, pane: "company", data: d, actions: a, bag: {} }) as Record<string, any>;
    out.pgCoEdit({});
    expect(a.editCompany).toHaveBeenCalled();
  });
});

describe("6. the rates read is asked for only by a role that may read it", () => {
  it("Owner/Admin reads it; the Project manager does not", () => {
    expect(V.mayReadRates(owner)).toBe(true);
    expect(V.mayReadRates(pm)).toBe(false);
  });
});
