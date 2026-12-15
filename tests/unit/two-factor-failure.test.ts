import { describe, expect, it } from "vitest";

import { codeFailure } from "../../app/paper/two-factor-live";

// The second sign-in step's answers (migration 131): each Better Auth answer reads as one plain message.
describe("codeFailure (/sign-in/code)", () => {
  it("reads owner-only refusals as Access ended", () => {
    expect(codeFailure(403, { code: "OWNER_ONLY" })).toBe("ended");
    expect(codeFailure(401, { reason: "owner_only" })).toBe("ended");
  });
  it("keeps a rate limit short and a lock long", () => {
    expect(codeFailure(429, {})).toBe("slow");
    expect(codeFailure(429, { code: "ACCOUNT_TEMPORARILY_LOCKED" })).toBe("limited");
  });
  it("sends an expired challenge back to sign in, and calls the rest a wrong code", () => {
    expect(codeFailure(401, { code: "INVALID_TWO_FACTOR_COOKIE" })).toBe("expired");
    expect(codeFailure(400, { code: "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE" })).toBe("expired");
    expect(codeFailure(401, { code: "INVALID_CODE" })).toBe("wrong");
    expect(codeFailure(502, null)).toBe("unavailable");
  });
});
