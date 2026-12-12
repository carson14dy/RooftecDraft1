import { describe, expect, it } from "vitest";
import { landingFor, safeNext } from "../../app/paper/landing";

describe("A24 landing: safeNext", () => {
  it.each(["/pipeline", "/projects/P-1?x=1"])("lets the app path %s through", (p) => {
    expect(safeNext(p)).toBe(p);
  });

  it.each(["//evil.com", "/\\evil.com", "/\t/evil.com", "/a\\b", "/a\nb", "https://evil.com", "", null, undefined])(
    "refuses %j",
    (p) => {
      expect(safeNext(p as string | null | undefined)).toBeNull();
    },
  );
});

describe("A24 landing: landingFor", () => {
  it("sends crew to /crew, an estimator to /maps, the Owner/Admin to the Dashboard, everyone else to /pipeline", () => {
    expect(landingFor("crew")).toBe("/crew");
    expect(landingFor("estimator")).toBe("/maps");
    expect(landingFor("owner_admin")).toBe("/");
    expect(landingFor("project_manager")).toBe("/pipeline");
    expect(landingFor("general_contractor")).toBe("/pipeline");
    expect(landingFor(undefined)).toBe("/pipeline");
  });
});
