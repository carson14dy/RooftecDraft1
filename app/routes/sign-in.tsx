import { useSearchParams } from "react-router";

import { SignInPage } from "../paper/SignInPage";
import kit from "../styles/kit.css?url";
import shell from "../styles/shell.css?url";
import page from "../styles/pages/SignIn.css?url";

export function meta() {
  return [{ title: "Sign in · Rooftec" }];
}

// The page's own sheets (A24): the shell and kit sheets the board's classes read, then the board's page sheet. The paper
// layout loads none of them (tests/unit/client-bundle.test.ts).
export const links = () => [shell, kit, page].map((href) => ({ rel: "stylesheet", href }));

/** Invite-only sign-in (G11): there is no sign-up here; an Owner/Admin invites every member. The generated SignIn board. */
export default function SignInRoute() {
  const [params] = useSearchParams();
  return <SignInPage initial="signin" next={params.get("next")} />;
}
