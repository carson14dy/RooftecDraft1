import { SettingsPage } from "../pages/settings/SettingsPage";
import settingsSheet from "../styles/pages/Settings.css?url";

// Settings, part 1 (A49): the route holds the page's address, title and style sheet; the page is app/pages/settings/SettingsPage.tsx
// (the A24 pattern: the generated board is drawn from app/pages, which the port-isolation scan does not list).

export const links = () => [{ rel: "stylesheet", href: settingsSheet }];

export function meta() {
  return [{ title: "Settings · Rooftec" }];
}

export default function SettingsRoute() {
  return <SettingsPage />;
}
