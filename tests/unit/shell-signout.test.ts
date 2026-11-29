// A5: "Sign out" in the office frame's profile menu (P-07) ends the session, then opens the sign-in page
// (app/shell/signout.ts). The shell template draws it as a plain link to the sign-in page, which ends no session, so
// the office layout catches the press: it is not followed, POST /api/auth/sign-out is sent, and the sign-in page opens
// whether or not the server answered. No other press is touched.
import { describe, expect, it } from "vitest";

import { bindSignOut, SIGN_IN_PATH, SIGN_OUT_PATH, signOutItem } from "../../app/shell/signout";

/** A stand-in element: its attributes, and the ancestors `closest` may find (itself first). */
function el(attrs: Record<string, string>, up: { matches: (sel: string) => boolean; attrs: Record<string, string> }[] = []) {
  const self = { attrs, matches: (sel: string) => sel.includes(`a[role="${attrs.role}"]`) && up.some((u) => u.matches(sel)) };
  return {
    getAttribute: (n: string) => attrs[n] ?? null,
    closest: (sel: string) => (self.matches(sel) ? { getAttribute: (n: string) => attrs[n] ?? null } : null),
  };
}
const inP07 = { attrs: { "data-sh-pop": "P-07" }, matches: (sel: string) => sel.startsWith('[data-sh-pop="P-07"]') };
const inP06 = { attrs: { "data-sh-pop": "P-06" }, matches: () => false };

function fakeDoc() {
  const ls: ((e: Event) => void)[] = [];
  return {
    ls,
    addEventListener: (_t: string, f: (e: Event) => void) => void ls.push(f),
    removeEventListener: (_t: string, f: (e: Event) => void) => void ls.splice(ls.indexOf(f), 1),
    press(target: unknown) {
      let prevented = false;
      const e = { target, preventDefault: () => (prevented = true) } as unknown as Event;
      for (const f of [...ls]) f(e);
      return prevented;
    },
  };
}

describe("Sign out in the office frame (A5)", () => {
  it("leads to the sign-in page and posts to Better Auth's sign-out route", () => {
    expect(SIGN_IN_PATH).toBe("/sign-in");
    expect(SIGN_OUT_PATH).toBe("/api/auth/sign-out");
  });

  it("only the profile menu's Sign out item is caught", () => {
    expect(signOutItem(el({ role: "menuitem", href: SIGN_IN_PATH }, [inP07]) as unknown as Element)).not.toBeNull();
    expect(signOutItem(el({ role: "menuitem", href: "/settings" }, [inP07]) as unknown as Element)).toBeNull();
    expect(signOutItem(el({ role: "menuitem", href: SIGN_IN_PATH }, [inP06]) as unknown as Element)).toBeNull();
    expect(signOutItem(null)).toBeNull();
    expect(signOutItem({} as EventTarget)).toBeNull();
  });

  it("a press ends the session, then opens the sign-in page; a second press meanwhile sends nothing more", async () => {
    const doc = fakeDoc();
    const calls: string[] = [];
    let answer!: () => void;
    const off = bindSignOut({ doc, post: () => (calls.push("post"), new Promise<void>((r) => (answer = r))), go: (to) => calls.push("go " + to) });
    const item = el({ role: "menuitem", href: SIGN_IN_PATH }, [inP07]);
    expect(doc.press(item), "the link is not followed").toBe(true);
    expect(doc.press(item)).toBe(true);
    expect(calls).toEqual(["post"]);
    answer();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual(["post", "go /sign-in"]);
    expect(doc.press(el({ role: "menuitem", href: "/settings" }, [inP07])), "another item is followed as a link").toBe(false);
    off();
    expect(doc.ls).toHaveLength(0);
  });

  it("the sign-in page opens even when the server does not answer", async () => {
    const doc = fakeDoc();
    const calls: string[] = [];
    bindSignOut({ doc, post: () => Promise.reject(new Error("offline")), go: (to) => calls.push("go " + to) });
    doc.press(el({ role: "menuitem", href: SIGN_IN_PATH }, [inP07]));
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual(["go /sign-in"]);
  });
});
