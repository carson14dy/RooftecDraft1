import { useState } from "react";
import { Link } from "react-router";

import { useViewer } from "../lib/viewer";
import { PB, bundleAction } from "../paper/project-bundle-live";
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

// The download pattern of /api/exports: a hidden form posts from the app's own page (the browser names its origin), the answer is an attachment.
function downloadBundle(scope: string) {
  const form = document.createElement("form");
  form.method = "post";
  form.hidden = true;
  form.action = bundleAction(scope);
  document.body.appendChild(form);
  form.submit();
  form.remove();
}

export default function SettingsRoute() {
  const viewer = useViewer();
  const [scope, setScope] = useState("sample");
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
          <p data-testid="settings-project-bundle" style={{ margin: "16px 24px" }}>
            {PB.lead}{" "}
            <select data-testid="project-bundle-scope" aria-label={PB.scopeLabel} value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="sample">{PB.sample}</option>
              <option value="all">{PB.all}</option>
            </select>{" "}
            <button type="button" data-testid="project-bundle-download" onClick={() => downloadBundle(scope)}>
              {PB.button}
            </button>
          </p>
        </>
      ) : null}
    </>
  );
}
