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
  it("Aerial and Documents stay Planned", () => {
    expect(entry("aerial")!.planned).toBe(true);
    expect(entry("documents")!.planned).toBe(true);
  });
  it("old Planned bookmarks land on the live pages", () => {
    expect(target("dashboard")).toBe("/");
    expect(target("productivity")).toBe("/reports");
    expect(target("aerial")).toBeNull();
  });
});
