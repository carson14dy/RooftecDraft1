import { describe, expect, it } from "vitest";

import { sessionAction } from "../../app/shell/session-watch";

describe("sessionAction", () => {
  it("reloads when the cookie's person is not the page's", () => {
    expect(sessionAction("u1", "c1", { status: 200, userId: "u2", companyId: "c1" })).toBe("reload");
  });
  it("stays for the same person", () => {
    expect(sessionAction("u1", "c1", { status: 200, userId: "u1", companyId: "c1" })).toBe("stay");
  });
  it("reloads when the same person is now in another company", () => {
    expect(sessionAction("u1", "c1", { status: 200, userId: "u1", companyId: "c2" })).toBe("reload");
  });
  it("stays when the company is unknown on either side", () => {
    expect(sessionAction("u1", undefined, { status: 200, userId: "u1", companyId: "c2" })).toBe("stay");
    expect(sessionAction("u1", "c1", { status: 200, userId: "u1" })).toBe("stay");
  });
  it("stays with no answer, a 401 or a server error", () => {
    expect(sessionAction("u1", "c1", null)).toBe("stay");
    expect(sessionAction("u1", "c1", { status: 401 })).toBe("stay");
    expect(sessionAction("u1", "c1", { status: 500 })).toBe("stay");
  });
  it("stays when the page's person or the answer's is unknown", () => {
    expect(sessionAction(undefined, "c1", { status: 200, userId: "u2" })).toBe("stay");
    expect(sessionAction("u1", "c1", { status: 200 })).toBe("stay");
  });
});
