// Owner 9: the sign-in lock's 429 (code SIGN_IN_LOCKED) reads "locked", Better Auth's own short 429 still reads "limited", and the
// sign-in module shows the lock sentence and holds the button like "limited". The Owner page's helpers read the server's answers.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HOLD_MS, SignInController, WORDS, type SignInClient, type SignInResult } from "../../app/paper/signin";
import { liveSignInClient } from "../../app/paper/signin-live";
import { LK, locksFailure, locksView } from "../../app/paper/sign-in-locks-live";

const LOCK_MESSAGE = "Too many tries. Sign-in is paused for a few minutes. Try again later.";

afterEach(() => vi.unstubAllGlobals());

function answer(status: number, body: unknown) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(body === undefined ? "" : JSON.stringify(body), { status })));
}

describe("the live sign-in client and the lock", () => {
  it("a 429 with code SIGN_IN_LOCKED is locked", async () => {
    answer(429, { code: "SIGN_IN_LOCKED", message: LOCK_MESSAGE, retryAfterSeconds: 300 });
    expect(await liveSignInClient(null).signIn("a@b.c", "x")).toEqual({ kind: "locked" });
  });
  it("any other 429 stays limited", async () => {
    answer(429, { message: "Too many requests. Please try again later." });
    expect(await liveSignInClient(null).signIn("a@b.c", "x")).toEqual({ kind: "limited" });
    answer(429, undefined);
    expect(await liveSignInClient(null).signIn("a@b.c", "x")).toEqual({ kind: "limited" });
  });
  it("the page's sentence is the server's sentence", () => {
    expect(WORDS.locked).toBe(LOCK_MESSAGE);
  });
});

describe("the sign-in module on locked", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("shows the lock sentence and holds the button, then lets go", async () => {
    const calls: string[] = [];
    const client: SignInClient = {
      signIn: async (e): Promise<SignInResult> => (calls.push(e), { kind: "locked" }),
      setPassword: async () => ({ kind: "ok", go: "x" }),
    };
    const c = new SignInController({ client, env: { go: vi.fn(), view: vi.fn(), focus: vi.fn(), entered: vi.fn() }, view: "signin", onChange: () => {} });
    c.bag().pgInEm({ target: { value: "a@b.c" } });
    c.bag().pgInPw({ target: { value: "secret-pass" } });
    c.bag().pgSignIn();
    await vi.advanceTimersByTimeAsync(5);
    expect(c.bag().pgErr.text).toBe(LOCK_MESSAGE);
    expect(c.bag().pgSignOff).toBe(true);
    c.bag().pgSignIn();
    await vi.advanceTimersByTimeAsync(5);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(HOLD_MS);
    expect(c.bag().pgSignOff).toBe(false);
    c.dispose();
  });
});

describe("the Owner page's reading of the server", () => {
  it("reads the counts and refuses another shape", () => {
    expect(locksView({ ownLocked: true, ownLockedUntil: "2026-12-15T10:00:00.000Z", otherEmailsLocked: 2, addressesLocked: 1 })).toEqual({ ownLocked: true, ownLockedUntil: "2026-12-15T10:00:00.000Z", otherEmailsLocked: 2, addressesLocked: 1 });
    expect(locksView({ ownLocked: false, ownLockedUntil: null, otherEmailsLocked: 0, addressesLocked: 0 })?.ownLockedUntil).toBeNull();
    expect(locksView({ error: "x" })).toBeNull();
    expect(locksView(null)).toBeNull();
  });
  it("names 401, 403 and the rest plainly", () => {
    expect([401, 403, 500, 0].map(locksFailure)).toEqual(["signedOut", "denied", "unavailable", "unavailable"]);
    expect(LK.cleared(0, 0)).toBe("Nothing was locked.");
    expect(LK.cleared(1, 2)).toBe("Cleared 1 email and 2 addresses.");
  });
});
