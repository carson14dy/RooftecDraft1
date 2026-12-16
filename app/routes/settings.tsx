import { Link } from "react-router";

import { useViewer } from "../lib/viewer";
import { SJ } from "../paper/sample-job-live";
import { LK } from "../paper/sign-in-locks-live";
import { TF } from "../paper/two-factor-live";
import { SettingsPage } from "../pages/settings/SettingsPage";
import settingsSheet from "../styles/pages/Settings.css?url";

// Settings, part 1 (A49): the route holds the page's address, title and style sheet; the page is app/pages/settings/SettingsPage.tsx
// (the A24 pattern: the generated board is drawn from app/pages, which the port-isolation scan does not list).
// Below the board, outside it, the Owner/Admin's link to turn on two-factor sign-in (G11): the generated board and the sample build do not change.

export const links = () => [{ rel: "stylesheet", href: settingsSheet }];

export function meta() {
  return [{ title: "Settings · Rooftec" }];
}

export default function SettingsRoute() {
  const viewer = useViewer();
  const mayEnroll = viewer.role === "owner_admin" && !viewer.previewing;
  return (
    <>
      <SettingsPage />
      {mayEnroll ? (
        <>
          <p data-testid="settings-two-factor" style={{ margin: "16px 24px" }}>
            <Link to="/account/two-factor">{TF.settingsLink}</Link>
          </p>
          <p data-testid="settings-sign-in-locks" style={{ margin: "16px 24px" }}>
            <Link to="/account/sign-in-locks">{LK.settingsLink}</Link>
          </p>
          <p data-testid="settings-sample-job" style={{ margin: "16px 24px" }}>
            <Link to="/account/practice-job">{SJ.settingsLink}</Link>
          </p>
        </>
      ) : null}
    </>
  );
}
