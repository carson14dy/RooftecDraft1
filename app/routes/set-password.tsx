import { useSearchParams } from "react-router";

import { SignInPage } from "../paper/SignInPage";
import kit from "../styles/kit.css?url";
import shell from "../styles/shell.css?url";
import page from "../styles/pages/SignIn.css?url";

export function meta() {
  return [{ title: "Set a password · Rooftec" }];
}

export const links = () => [shell, kit, page].map((href) => ({ rel: "stylesheet", href }));

/** The invite's one-time link (T4): the member sets their own password; nobody else ever sees it. The generated SignIn board's invite view. */
export default function SetPasswordRoute() {
  const [params] = useSearchParams();
  return <SignInPage initial="invite" token={params.get("token") ?? ""} />;
}
