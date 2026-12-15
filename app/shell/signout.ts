// Sign out from the office frame's profile menu (P-07; A5). The shell template draws "Sign out" as a plain link to the
// sign-in page (`<a role="menuitem" href=SignIn>`), with no handler of its own, and the sign-in page ends no session.
// The office layout therefore catches a press on that item and ends the session (POST /api/auth/sign-out, as the old
// shell did). Only when the server answers OK does it go to the sign-in page. A failed
// sign-out (an error answer, or no answer offline) leaves the session valid, so the person stays on the page and a
// toast says so: on a shared office computer they must not believe they are signed out (the old shell went to the
// sign-in page either way; A5's review 3 changed that here). The link stays a link, so it is still announced and
// reached as one; only its press is taken over.
//
// Only the office layout binds this (app/routes/_office.tsx); the sample test build has no session and never does.
// Unit tested in tests/unit/shell-signout.test.ts.
import { useEffect } from "react";

import { resetAreas } from "./current-area";
import { forgetChangedWords } from "./words";
import { useNavigate } from "react-router";

import { api } from "../lib/api";
import { forgetLaunchHome } from "../lib/offline";
import { shellHref } from "./links";
import type { PopupManager } from "./popups/manager";

/** Better Auth's sign-out route (server/api.ts mounts Better Auth under /api/auth). */
export const SIGN_OUT_PATH = "/api/auth/sign-out";

/** Where "Sign out" leads in the office frame: the shell's SignIn link, as the address map turns it. */
export const SIGN_IN_PATH = shellHref("SignIn");

/** The selector of the profile menu's items. */
const ITEM = '[data-sh-pop="P-07"] a[role="menuitem"]';

/** The profile menu's "Sign out" item a press landed on, or null when it landed on anything else. */
export function signOutItem(target: EventTarget | null): Element | null {
  const t = target as Element | null;
  if (!t || typeof t.closest !== "function") return null;
  const a = t.closest(ITEM);
  return a && a.getAttribute("href") === SIGN_IN_PATH ? a : null;
}

/** What a failed sign-out says (the toast). */
export const SIGN_OUT_FAILED = "Could not sign out. Check the connection and try again.";

/**
 * What binding needs: somewhere to listen, how to end the session (resolves on an OK answer, rejects on any other or
 * on none), how to move to the sign-in page, and how to say that it failed.
 */
export interface SignOutDeps {
  doc: Pick<Document, "addEventListener" | "removeEventListener">;
  post: () => Promise<unknown>;
  go: (to: string) => void;
  fail: (message: string) => void;
}

/**
 * Listens for a press on "Sign out": the link is not followed and the session is ended. On an OK answer the sign-in
 * page opens; on anything else the page stays and `fail` says so. Returns the function that stops listening.
 */
export function bindSignOut({ doc, post, go, fail }: SignOutDeps): () => void {
  let busy = false;
  const onClick = (e: Event) => {
    if (!signOutItem(e.target)) return;
    e.preventDefault();
    if (busy) return;
    busy = true;
    post().then(
      () => {
        busy = false;
        forgetChangedWords(); // the company's changed words are not left on a phone someone else may use (A39a)
        resetAreas(); // A60b: the next member's company reads its own areas
        void forgetLaunchHome(); // the crew-phone launch marker (public/sw.js) is not left for the next person
        go(SIGN_IN_PATH);
      },
      () => {
        busy = false;
        fail(SIGN_OUT_FAILED);
      },
    );
  };
  doc.addEventListener("click", onClick, true);
  return () => doc.removeEventListener("click", onClick, true);
}

/**
 * What a failed sign-out does to the frame's popups (`m`): the profile menu closes if it is still open, and the toast
 * says so. A failure can come late (a weak connection that times out), when the person has closed the menu and moved
 * on to another popup; that popup stays open, with its focus and its typing, and no "Discard what you typed?" question
 * is skipped (A5, review 4: it closed whatever was open, forced).
 */
export function signOutFailed(m: Pick<PopupManager, "is" | "close" | "toast">, message: string): void {
  if (m.is("P-07")) m.close(true);
  m.toast.show(message);
}

/**
 * The office layout's hook: "Sign out" ends the session and goes to the sign-in page; when it fails, `signOutFailed`
 * closes the profile menu and the frame's toast (the popup manager `m`) says so. `api` rejects on any answer that is
 * not OK.
 */
export function useSignOut(m: PopupManager): void {
  const navigate = useNavigate();
  useEffect(
    () =>
      bindSignOut({
        doc: document,
        post: () => api("POST", SIGN_OUT_PATH, {}),
        go: (to) => navigate(to, { replace: true }),
        fail: (message) => signOutFailed(m, message),
      }),
    [navigate, m],
  );
}
