import { describe, expect, it } from "vitest";

import { accountKey, lockKeys, normalizedAddress } from "../../server/sign-in-lock";
import { afterFailure, failureLimit, isLocked, isStale, lockSeconds, lockSettings, type SignInLockRow } from "../../packages/domain/src/sign-in-lock";

// Owner 9: the lock schedule is pure. Synthetic times only.
const s = lockSettings();
const T0 = new Date("2026-12-14T12:00:00Z");
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);

describe("sign-in lock schedule", () => {
  it("reads LCK-1 to LCK-5 from the constants page", () => {
    expect(s).toEqual({ accountFailures: 5, addressFailures: 10, firstLockSeconds: 60, maxLockSeconds: 900, forgetHours: 24 });
    expect(failureLimit("account")).toBe(5);
    expect(failureLimit("address")).toBe(10);
  });

  it("doubles each lock and stops at the cap", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 50, 1000].map((n) => lockSeconds(n))).toEqual([60, 120, 240, 480, 900, 900, 900, 900, 900]);
    expect(lockSeconds(0)).toBe(60);
  });

  it("starts a lock only at the threshold, and starts the next one longer", () => {
    let row: SignInLockRow | null = null;
    for (let i = 1; i < 5; i++) {
      const out = afterFailure(row, "account", at(i), s);
      expect(out.lockSeconds).toBeNull();
      expect(out.row.failures).toBe(i);
      row = out.row;
    }
    const first = afterFailure(row, "account", at(5), s);
    expect(first.lockSeconds).toBe(60);
    expect(first.row).toEqual({ failures: 0, locks: 1, lockedUntil: at(65), lastFailedAt: at(5) });
    // After the lock ends the counts run again from 0 failures with the lock count kept.
    let again: SignInLockRow = first.row;
    for (let i = 0; i < 4; i++) again = afterFailure(again, "account", at(100 + i), s).row;
    expect(again.failures).toBe(4);
    expect(afterFailure(again, "account", at(104), s).lockSeconds).toBe(120);
  });

  it("uses the address threshold for an address", () => {
    let row: SignInLockRow | null = null;
    for (let i = 1; i < 10; i++) row = afterFailure(row, "address", at(i), s).row;
    expect(row!.locks).toBe(0);
    expect(afterFailure(row, "address", at(10), s).lockSeconds).toBe(60);
  });

  it("forgets after LCK-5 with no failed try, but not while locked", () => {
    const row: SignInLockRow = { failures: 3, locks: 2, lockedUntil: null, lastFailedAt: T0 };
    expect(isStale(row, new Date(T0.getTime() + 24 * 3_600_000), s)).toBe(false);
    expect(isStale(row, new Date(T0.getTime() + 24 * 3_600_000 + 1), s)).toBe(true);
    const locked = { ...row, lockedUntil: new Date(T0.getTime() + 48 * 3_600_000) };
    expect(isLocked(locked, new Date(T0.getTime() + 30 * 3_600_000))).toBe(true);
    expect(isStale(locked, new Date(T0.getTime() + 30 * 3_600_000), s)).toBe(false);
    const out = afterFailure(row, "account", new Date(T0.getTime() + 25 * 3_600_000), s);
    expect(out.row.failures).toBe(1);
    expect(out.row.locks).toBe(0);
  });
});

describe("sign-in lock keys", () => {
  it("takes the first forwarded address, IPv4-mapped as IPv4 and other IPv6 as its /64; no valid address means none", () => {
    expect(normalizedAddress("203.0.113.7, 10.0.0.1")).toBe("203.0.113.7");
    expect(normalizedAddress("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(normalizedAddress("::ffff:cb00:7107")).toBe("203.0.113.7");
    expect(normalizedAddress("2001:DB8:0:1::5")).toBe("2001:db8:0:1::/64");
    expect(normalizedAddress("2001:db8:0:1:ffff:0:0:9")).toBe("2001:db8:0:1::/64");
    expect(normalizedAddress("2001:db8::1")).toBe("2001:db8:0:0::/64");
    for (const bad of ["", "unknown", "203.0.113.7:80", "999.1.1.1", null, undefined]) expect(normalizedAddress(bad), String(bad)).toBeNull();
  });
  it("hashes the trimmed, lower-cased email, and stores no raw value", () => {
    expect(accountKey(" Owner@Example.TEST ")).toBe(accountKey("owner@example.test"));
    const keys = lockKeys("Owner@Example.test", new Headers({ "x-forwarded-for": "203.0.113.7" }));
    expect(keys.map((k) => k.kind)).toEqual(["account", "address"]);
    expect(keys.every((k) => /^[0-9a-f]{64}$/.test(k.key))).toBe(true);
    expect(lockKeys(undefined, new Headers()).length).toBe(0);
  });
});
