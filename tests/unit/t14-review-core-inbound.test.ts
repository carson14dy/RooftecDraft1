import { describe, expect, it } from "vitest";

import { pgError } from "../../server/http";

// T14 review F3: the database's internal_figure backstop is a 409 with its own code; every other 42501 stays a 403.
describe("pgError for the document backstop", () => {
  it("maps an internal_figure 42501 to 409 internal_figure with the guard's text", () => {
    const e = pgError({ code: "42501", message: "internal_figure: a customer document carries no cost or margin" });
    expect(e).toMatchObject({ status: 409, code: "internal_figure", message: "A customer document carries no cost or margin" });
  });
  it("keeps any other 42501 a 403", () => {
    expect(pgError({ code: "42501", message: "permission denied" })).toMatchObject({ status: 403, code: "forbidden", message: "Not allowed." });
    expect(pgError({ code: "42501", message: "new row violates row-level security policy" })).toMatchObject({ status: 403 });
  });
});
