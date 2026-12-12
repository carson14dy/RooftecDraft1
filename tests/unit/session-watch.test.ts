import { describe, expect, it } from "vitest";

import { sessionAction } from "../../app/shell/session-watch";

describe("sessionAction", () => {
  it("reloads when the cookie's person is not the page's", () => {
    expect(sessionAction("u1", { status: 200, userId: "u2" })).toBe("reload");
  });
  it("stays for the same person", () => {
    expect(sessionAction("u1", { status: 200, userId: "u1" })).toBe("stay");
  });
  it("stays with no answer, a 401 or a server error", () => {
    expect(sessionAction("u1", null)).toBe("stay");
    expect(sessionAction("u1", { status: 401 })).toBe("stay");
    expect(sessionAction("u1", { status: 500 })).toBe("stay");
  });
  it("stays when the page's person or the answer's is unknown", () => {
    expect(sessionAction(undefined, { status: 200, userId: "u2" })).toBe("stay");
    expect(sessionAction("u1", { status: 200 })).toBe("stay");
  });
});
