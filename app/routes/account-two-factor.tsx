import { TwoFactorPage } from "../pages/account/TwoFactorPage";

export function meta() {
  return [{ title: "Two-factor sign-in · Rooftec" }];
}

/** Turning the second sign-in step on or off (G11, migration 131). Owner/Admin only: anyone else is sent to /. */
export default function AccountTwoFactorRoute() {
  return <TwoFactorPage />;
}
