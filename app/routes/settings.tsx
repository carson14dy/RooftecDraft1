import { Link } from "react-router";

import { PageHead } from "../components/PageHead";
import { Shell } from "../components/Shell";
import { StatePanel } from "../components/StatePanel";

export function meta() {
  return [{ title: "Settings · Rooftec" }];
}

/**
 * The Settings hub (template 20): built in stage 8 from existing reads and the Shell's export.
 * Stage 0 of design draft 1 (Cream) registers the route so later stages have the file; until then it shows the
 * first-use state and the sidebar's right item, nothing more.
 */
export default function SettingsPage() {
  return (
    <Shell where="Settings">
      {() => (
        <main className="canvas">
          <PageHead title="Settings" />
          <StatePanel
            kind="first-use"
            title="Settings"
            message="No settings hub yet"
            actions={
              <Link className="btn" to="/pricebook">
                Open Pricebook
              </Link>
            }
          />
        </main>
      )}
    </Shell>
  );
}
