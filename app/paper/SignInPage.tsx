// The production host of the generated SignIn board (A24): the controller (app/paper/signin.ts) on the live client, drawn
// by the generated board. Sign in and set password are two addresses of the same board; the design's own links change the
// hash (`#state=invite`), and a view the server asked for (access ended) is written there too.
import { useEffect, useReducer, useRef } from "react";
import { useNavigate } from "react-router";

import SignIn from "../ui/generated/SignIn";
import { liveSignInClient } from "./signin-live";
import { SignInController, viewOf, type SignInView } from "./signin";

/** `initial` is the view the address opens: sign in at /sign-in, the invite at /set-password. */
export function SignInPage({ initial, token, next }: { initial: SignInView; token?: string; next?: string | null }) {
  const navigate = useNavigate();
  const [, draw] = useReducer((n: number) => n + 1, 0);
  const to = useRef(navigate);
  to.current = navigate;
  // "Access ended" is reached only by a right password; an address typed by hand cannot open it.
  const asked = useRef(false);
  const live = useRef<SignInController | null>(null);
  if (!live.current) {
    live.current = new SignInController({
      client: liveSignInClient(next ?? null),
      env: {
        go: (href) => void to.current(href, { replace: true }),
        view: (v: SignInView) => {
          asked.current = v === "ended";
          window.location.hash = "state=" + v;
        },
        focus: (id) => document.getElementById(id)?.focus(),
        entered: () => {
          setTimeout(() => {
            window.scrollTo(0, 0);
            document.getElementById("pg-h1")?.focus({ preventScroll: true });
          }, 0);
        },
      },
      view: initial,
      href: "/pipeline",
      token,
      onChange: () => draw(),
    });
  }
  const c = live.current;
  useEffect(() => {
    const onHash = () => {
      const v = viewOf(window.location.hash);
      if (v !== "ended" || asked.current) c.show(v);
      asked.current = false;
    };
    if (window.location.hash) onHash();
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [c]);
  useEffect(() => () => c.dispose(), [c]);
  return SignIn(c.bag());
}
