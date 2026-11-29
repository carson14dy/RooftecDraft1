// Sign out from the office frame's profile menu (P-07; A5). The shell template draws "Sign out" as a plain link to the
// sign-in page (`<a role="menuitem" href=SignIn>`), with no handler of its own, and the sign-in page ends no session.
// The office layout therefore catches a press on that item, ends the session as the old shell does
// (POST /api/auth/sign-out, app/components/Shell.tsx) and then goes to the sign-in page. The link stays a link, so
// it is still announced and reached as one; only its press is taken over.
//
// Only the office layout binds this (app/routes/_office.tsx); the sample test build has no session and never does.
// Unit tested in tests/unit/shell-signout.test.ts.
import { useEffect } from "react";
import { useNavigate } from "react-router";

import { api } from "../lib/api";
import { shellHref } from "./links";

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

/** What binding needs: somewhere to listen, how to end the session, and how to move to the sign-in page. */
export interface SignOutDeps {
  doc: Pick<Document, "addEventListener" | "removeEventListener">;
  post: () => Promise<unknown>;
  go: (to: string) => void;
}

/**
 * Listens for a press on "Sign out": the link is not followed; the session is ended, and then (whether or not the
 * server answered) the sign-in page opens. Returns the function that stops listening.
 */
export function bindSignOut({ doc, post, go }: SignOutDeps): () => void {
  let busy = false;
  const onClick = (e: Event) => {
    if (!signOutItem(e.target)) return;
    e.preventDefault();
    if (busy) return;
    busy = true;
    const done = () => {
      busy = false;
      go(SIGN_IN_PATH);
    };
    post().then(done, done);
  };
  doc.addEventListener("click", onClick, true);
  return () => doc.removeEventListener("click", onClick, true);
}

/** The office layout's hook: "Sign out" ends the session and goes to the sign-in page. */
export function useSignOut(): void {
  const navigate = useNavigate();
  useEffect(
    () =>
      bindSignOut({
        doc: document,
        post: () => api("POST", SIGN_OUT_PATH, {}),
        go: (to) => navigate(to, { replace: true }),
      }),
    [navigate],
  );
}
