import { SignInLocksPage } from "../pages/account/SignInLocksPage";

export function meta() {
  return [{ title: "Sign-in locks · Rooftec" }];
}

/** The sign-in locks now in force, and the button that clears them (owner 9). Owner/Admin only: anyone else is sent to /. */
export default function AccountSignInLocksRoute() {
  return <SignInLocksPage />;
}
