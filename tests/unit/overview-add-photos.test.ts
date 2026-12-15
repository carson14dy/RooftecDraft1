import { describe, expect, it, vi } from "vitest";

import { NO_ACTIONS, NO_UI, overviewBag, type OverviewInput } from "../../app/pages/project/overview/bag";
import { LOADING, type JobHead, type OverviewBody, type OverviewData } from "../../app/pages/project/overview/data";

// Sample 5: the Overview's Add photos (revises A28's "not wired"). The bag decides who gets the control and passes the chosen stage to the add action.
const JOB = "11111111-1111-1111-1111-111111111111";
const head: JobHead = { id: JOB, jobNumber: "P-1001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const body = { step: { id: "closeout", label: "Closeout", accountable: null, due: null }, trio: [], rail: [], railCount: 0, clocks: { line: "", items: [] }, lien: { known: false, deadline: null, label: "", basis: null }, photos: [], sections: [], file: [], files: [], docs: [], model: null, funding: null, canAttach: false, canAddFile: false, canAddSupplierFile: false, canOpenPhotos: true, canListPhotos: true, sample: false } as OverviewBody;
const data = (over: Partial<OverviewData> = {}): OverviewData => ({ ...LOADING, head, overview: body, history: { history: [], truncated: false }, mayManage: true, levels: {}, assignedToMe: null, ...over });
const input = (over: Partial<OverviewInput> = {}): OverviewInput => ({ jobId: JOB, role: "owner_admin", userId: "u1", tab: "photos", data: data(), now: new Date("2026-12-10T16:00:00Z"), offline: false, ui: NO_UI, act: NO_ACTIONS, ...over });
const FILES = [new File([new Uint8Array([0xff, 0xd8, 0xff])], "a.jpg")];
const pick = (b: Record<string, unknown>) => (b.pgPhAdd as (e: unknown) => void)({ target: { files: FILES, value: "x" } });

describe("Add photos on the Overview", () => {
  it("gives the Owner the control, and the add call carries the chosen stage (the first stage while All is showing)", () => {
    const addPhotos = vi.fn();
    const b = overviewBag(input({ act: { ...NO_ACTIONS, addPhotos } }));
    expect(b.pgPhCanAdd).toBe(true);
    pick(b);
    expect(addPhotos).toHaveBeenCalledWith(FILES, "before_work");
    const c = overviewBag(input({ act: { ...NO_ACTIONS, addPhotos }, ui: { ...NO_UI, stage: "finished_cleanup" } }));
    pick(c);
    expect(addPhotos).toHaveBeenLastCalledWith(FILES, "finished_cleanup");
  });

  it("gives the Project manager and Sales no control, and the General contractor one only on an assigned job", () => {
    for (const role of ["project_manager", "estimator"] as const) expect(overviewBag(input({ role })).pgPhCanAdd).toBe(false);
    expect(overviewBag(input({ role: "general_contractor", data: data({ assignedToMe: true }) })).pgPhCanAdd).toBe(true);
    expect(overviewBag(input({ role: "general_contractor", data: data({ assignedToMe: false }) })).pgPhCanAdd).toBe(false);
    expect(overviewBag(input({ role: "general_contractor", data: data({ assignedToMe: null }) })).pgPhCanAdd).toBe(false);
  });

  it("saves nothing offline and says so", () => {
    const addPhotos = vi.fn();
    const b = overviewBag(input({ offline: true, act: { ...NO_ACTIONS, addPhotos } }));
    expect(b.pgPhOffline).toBe(true);
    pick(b);
    expect(addPhotos).not.toHaveBeenCalled();
  });
});
