import { describe, expect, it } from "vitest";

import { NAV } from "../../app/components/Shell";
import { loader } from "../../app/routes/planned";

const entry = (key: string) => NAV.find((n) => n.key === key);
const target = (item: string) => {
  try {
    loader({ params: { item } } as never);
  } catch (r) {
    return (r as Response).headers.get("Location");
  }
  return null;
};

describe("old shell sidebar: Dashboard and Reports are live", () => {
  it("Dashboard leads to / and is not Planned", () => {
    expect(entry("dashboard")).toMatchObject({ to: "/", planned: false });
    expect(entry("dashboard")!.current("/")).toBe(true);
  });
  it("Reports leads to /reports; Productivity is gone", () => {
    expect(entry("reports")).toMatchObject({ to: "/reports", label: "Reports", planned: false });
    expect(entry("reports")!.current("/reports")).toBe(true);
    expect(entry("productivity")).toBeUndefined();
  });
  it("Aerial leads to Maps and is not Planned (2026-12-14); Documents is live on the Index (A51 step 1)", () => {
    expect(entry("aerial")).toMatchObject({ to: "/maps", planned: false });
    expect(NAV.some((n) => n.planned)).toBe(false);
    expect(entry("documents")).toMatchObject({ to: "/index#tab=documents", label: "Documents", planned: false });
    expect(entry("documents")!.current("/index")).toBe(true);
  });
  it("old Planned bookmarks land on the live pages", () => {
    expect(target("dashboard")).toBe("/");
    expect(target("productivity")).toBe("/reports");
    expect(target("aerial")).toBe("/maps");
    expect(target("team")).toBe("/team");
  });
  it("A51 step 1: the job tabs' Planned pages go to the Pipeline (no job named), Documents to the Index's tab", () => {
    for (const item of ["inspection", "materials", "production", "closeout"]) expect(target(item), item).toBe("/pipeline");
    expect(target("documents")).toBe("/index#tab=documents");
  });
});
