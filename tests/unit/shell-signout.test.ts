// A5: "Sign out" in the office frame's profile menu (P-07) ends the session, then opens the sign-in page
// (app/shell/signout.ts). The shell template draws it as a plain link to the sign-in page, which ends no session, so
// the office layout catches the press: it is not followed and POST /api/auth/sign-out is sent. The sign-in page opens
// only on an OK answer; on an error answer or none (offline) the page stays and the toast says so, since the session
// is still valid (A5, review 3). No other press is touched.
import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../app/lib/api";
import { PopupManager } from "../../app/shell/popups/manager";
import { localStore } from "../../app/shell/popups/state";
import { bindSignOut, SIGN_IN_PATH, SIGN_OUT_FAILED, SIGN_OUT_PATH, signOutFailed, signOutItem } from "../../app/shell/signout";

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
    const off = bindSignOut({ doc, post: () => (calls.push("post"), new Promise<void>((r) => (answer = r))), go: (to) => calls.push("go " + to), fail: (t) => calls.push("fail " + t) });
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

  for (const [why, post] of [
    ["the server answers with an error (500)", () => api("POST", SIGN_OUT_PATH, {})],
    ["no answer comes (offline)", () => Promise.reject(new TypeError("Failed to fetch"))],
  ] as const) {
    it(`when ${why}, the page stays and the toast says the sign-out failed; a later press tries again`, async () => {
      vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ message: "boom" }), { status: 500, headers: { "content-type": "application/json" } }));
      const doc = fakeDoc();
      const calls: string[] = [];
      bindSignOut({ doc, post: () => (calls.push("post"), post()), go: (to) => calls.push("go " + to), fail: (t) => calls.push("fail " + t) });
      const item = el({ role: "menuitem", href: SIGN_IN_PATH }, [inP07]);
      expect(doc.press(item), "the link is not followed").toBe(true);
      await vi.waitFor(() => expect(calls).toEqual(["post", "fail " + SIGN_OUT_FAILED]));
      expect(SIGN_OUT_FAILED).toBe("Could not sign out. Check the connection and try again.");
      doc.press(item);
      await vi.waitFor(() => expect(calls).toEqual(["post", "fail " + SIGN_OUT_FAILED, "post", "fail " + SIGN_OUT_FAILED]));
      expect(calls.some((c) => c.startsWith("go ")), "never the sign-in page").toBe(false);
    });
  }

  it("an OK answer through the app's api() opens the sign-in page", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ success: true }), { status: 200, headers: { "content-type": "application/json" } }));
    const doc = fakeDoc();
    const calls: string[] = [];
    bindSignOut({ doc, post: () => api("POST", SIGN_OUT_PATH, {}), go: (to) => calls.push("go " + to), fail: (t) => calls.push("fail " + t) });
    doc.press(el({ role: "menuitem", href: SIGN_IN_PATH }, [inP07]));
    await vi.waitFor(() => expect(calls).toEqual(["go /sign-in"]));
  });

  it("the office layout's hook says a failure through signOutFailed on the frame's manager", () => {
    const src = readFileSync(new URL("../../app/shell/signout.ts", import.meta.url), "utf8");
    expect(src).toMatch(/fail: \(message\) => signOutFailed\(m, message\)/);
    expect(src).not.toMatch(/then\(done, done\)/);
  });

  it("a failure with the profile menu still open closes it and shows the toast", () => {
    const store = localStore();
    const m = new PopupManager(store);
    m.open("P-07", null);
    signOutFailed(m, SIGN_OUT_FAILED);
    store.flush();
    expect(store.get().open).toBeNull();
    expect(store.get().toast).toMatchObject({ text: SIGN_OUT_FAILED });
    m.toast.stop();
  });

  // A late failure (a weak connection that times out): the person closed the menu and opened something else. That
  // popup stays open, a dirty one too (no forced close past its "Discard what you typed?" question), and the toast shows.
  for (const [id, dirty] of [
    ["P-11", true],
    ["P-08", false],
    ["P-08", true],
  ] as const) {
    it(`a failure that comes after the menu closed leaves ${id}${dirty ? " (typed in)" : ""} open and shows the toast`, () => {
      const store = localStore();
      const m = new PopupManager(store);
      m.open(id, null);
      if (dirty) store.set({ dirty: true });
      store.flush();
      signOutFailed(m, SIGN_OUT_FAILED);
      store.flush();
      expect(store.get()).toMatchObject({ open: id, dirty, ask: false });
      expect(store.get().toast).toMatchObject({ text: SIGN_OUT_FAILED });
      m.toast.stop();
    });
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
});
