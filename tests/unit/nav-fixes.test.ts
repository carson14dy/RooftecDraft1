// The old Cream sidebar and the old Planned pages lead to the live Dashboard and Reports (debug-nav-guard).
import { describe, expect, it } from "vitest";

import { NAV } from "../../app/components/Shell";
import { loader } from "../../app/routes/planned";

async function redirectOf(item: string): Promise<string | null> {
  try {
    await loader({ params: { item } } as never);
  } catch (e) {
    const r = e as Response;
    return r.status === 302 || r.status === 301 ? r.headers.get("Location") : null;
  }
  return null;
}

describe("the Cream sidebar", () => {
  it("leads Dashboard to / and Productivity to /reports as live entries", () => {
    const dash = NAV.find((n) => n.key === "dashboard")!;
    const prod = NAV.find((n) => n.key === "productivity")!;
    expect([dash.to, dash.planned]).toEqual(["/", false]);
    expect([prod.to, prod.planned]).toEqual(["/reports", false]);
  });

  it("keeps the labels and the current marks", () => {
    const dash = NAV.find((n) => n.key === "dashboard")!;
    const prod = NAV.find((n) => n.key === "productivity")!;
    expect([dash.label, prod.label]).toEqual(["Dashboard", "Productivity"]);
    expect(dash.current("/") && dash.current("/planned/dashboard")).toBe(true);
    expect(prod.current("/reports") && prod.current("/planned/productivity")).toBe(true);
    expect(dash.current("/reports") || prod.current("/")).toBe(false);
  });
});

describe("the old Planned pages of live pages", () => {
  it("redirect to the live page", async () => {
    expect(await redirectOf("dashboard")).toBe("/");
    expect(await redirectOf("productivity")).toBe("/reports");
    expect(await redirectOf("calendar")).toBe("/tools/cal");
  });
});
