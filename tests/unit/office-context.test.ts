// A49 T1: the office layout hands { bag, m } to its pages through the outlet context; useOffice() reads it and says
// plainly when a page is used outside that layout.
import { describe, expect, it } from "vitest";

import { requireOffice, type OfficeContext } from "../../app/shell/office-context";

describe("requireOffice", () => {
  it("returns the context the layout gave", () => {
    const ctx = { bag: {}, m: {} } as unknown as OfficeContext;
    expect(requireOffice(ctx)).toBe(ctx);
  });
  it("throws the clear error when there is no office layout around", () => {
    for (const none of [undefined, null, {}]) {
      expect(() => requireOffice(none as unknown as OfficeContext)).toThrow(/useOffice\(\) was used outside the office layout/);
    }
  });
});
