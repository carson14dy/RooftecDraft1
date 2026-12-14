import { readdirSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { CHANGE_PASSWORD, nameRequest, passwordRequest, UPDATE_USER } from "../../app/pages/settings/profile";
import { wordKey } from "../../app/pages/settings/words";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";

// Settings, Your profile: a member changes their own name and password through Better Auth's routes. The request bodies and the checks
// that run before anything is sent. Synthetic values only.
describe("Your profile: the name request", () => {
  it("sends the trimmed name to Better Auth's update-user", () => {
    expect(UPDATE_USER).toBe("/api/auth/update-user");
    expect(nameRequest("  Carson D  ")).toEqual({ ok: true, body: { name: "Carson D" } });
  });
  it("refuses an empty name and one over 100 characters, and accepts exactly 100", () => {
    expect(nameRequest("   ")).toMatchObject({ ok: false });
    expect(nameRequest("a".repeat(101))).toMatchObject({ ok: false });
    expect(nameRequest("a".repeat(100))).toMatchObject({ ok: true });
  });
});

describe("Your profile: the password request", () => {
  it("sends the current and new password to change-password and ends the other sessions", () => {
    expect(CHANGE_PASSWORD).toBe("/api/auth/change-password");
    expect(passwordRequest("old-password-1", "new-password-22", "new-password-22")).toEqual({
      ok: true,
      body: { currentPassword: "old-password-1", newPassword: "new-password-22", revokeOtherSessions: true },
    });
  });
  it("refuses a missing current password, a short or long new one, and two that do not match, before anything is sent", () => {
    expect(passwordRequest("", "new-password-22", "new-password-22")).toMatchObject({ ok: false });
    expect(passwordRequest("x", "short", "short")).toMatchObject({ ok: false });
    expect(passwordRequest("x", "a".repeat(129), "a".repeat(129))).toMatchObject({ ok: false });
    const mismatch = passwordRequest("x", "new-password-22", "new-password-23");
    expect(mismatch).toMatchObject({ ok: false, message: "The two new passwords do not match." });
    expect(passwordRequest("x", "a".repeat(8), "a".repeat(8))).toMatchObject({ ok: true });
    expect(passwordRequest("x", "a".repeat(128), "a".repeat(128))).toMatchObject({ ok: true });
  });
});

describe("Your profile: the words", () => {
  it("holds every fixed sentence of the settings folder in both word files", () => {
    const dir = "app/pages/settings";
    const sentences = new Set<string>();
    for (const f of readdirSync(dir).filter((n) => /\.tsx?$/.test(n) && n !== "words.ts")) {
      const text = readFileSync(`${dir}/${f}`, "utf8");
      if (!/from "\.\/words"/.test(text)) continue; // only a file that marks its sentences with t()
      for (const m of text.matchAll(/\bt\(\s*"([^"\\]+)"\s*\)/g)) sentences.add(m[1]!);
    }
    expect(sentences.size).toBeGreaterThan(10);
    for (const s of sentences) {
      const k = wordKey(s);
      expect((en as Record<string, string>)[k], `English row for "${s}"`).toBe(s);
      const spanish = (es as Record<string, string>)[k];
      expect(spanish, `Spanish row for "${s}"`).toBeTruthy();
    }
  });
});
