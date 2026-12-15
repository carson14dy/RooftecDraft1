import { useSearchParams } from "react-router";

import { TwoFactorCodePage } from "../paper/TwoFactorCodePage";
import { safeNext } from "../paper/landing";
import kit from "../styles/kit.css?url";
import shell from "../styles/shell.css?url";
import page from "../styles/pages/SignIn.css?url";

export function meta() {
  return [{ title: "Enter your code · Rooftec" }];
}

// The same sheets as sign in: the field and button classes are the shell's, and the ended view (access ended, owner-only) is the sign-in board.
export const links = () => [shell, kit, page].map((href) => ({ rel: "stylesheet", href }));

/** The second sign-in step (G11, migration 131): a code from the authenticator app, or a backup code, after a right password. */
export default function SignInCodeRoute() {
  const [params] = useSearchParams();
  return <TwoFactorCodePage next={safeNext(params.get("next"))} />;
}
