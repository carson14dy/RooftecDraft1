import { CanvassPage } from "../pages/canvass/CanvassPage";
import canvassSheet from "../styles/pages/Canvass.css?url";

// Canvass (A42b): the office layout's page at /canvass. The route holds the page's address, title and style sheet; the page is app/pages/canvass/CanvassPage.tsx
// (the A41b pattern: the generated board on a values builder, the frame from useOffice()). Who reaches it: every office role. Crew never: the office layout
// sends them to /crew. The General contractor reads the page with no write control (no door-result tile, no note box, no assign). The nav's Canvass link
// stays on /map?tab=canvass until the board has a rename and re-assign control for a territory; the old tab and its panel stay until then.

export const links = () => [{ rel: "stylesheet", href: canvassSheet }];

export function meta() {
  return [{ title: "Canvass · Rooftec" }];
}

export default function CanvassRoute() {
  return <CanvassPage />;
}
