import { MapsPage } from "../pages/maps/MapsPage";
import mapsSheet from "../styles/pages/Maps.css?url";

// Maps (A41b): the office layout's page at /maps. The route holds the page's address, title and style sheet; the page is app/pages/maps/MapsPage.tsx
// (the A49 and A21 pattern: the generated board on a values builder, the frame from useOffice()). Who reaches it: every office role. Crew never: the office
// layout sends them to /crew. The General contractor reads the page with no write control (no New lead, no watch, no pin) and sees no owner, mailing or
// contractor line. Canvass is /canvass (A42b) and the property page is /properties/:id; the old map page is gone.

export const links = () => [{ rel: "stylesheet", href: mapsSheet }];

export function meta() {
  return [{ title: "Maps · Rooftec" }];
}

export default function MapsRoute() {
  return <MapsPage />;
}
