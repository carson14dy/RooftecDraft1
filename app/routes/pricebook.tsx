import { useOffice } from "../shell/office-context";

import { useViewer } from "../lib/viewer";
import { Pricebook } from "../pages/pricebook/Pricebook";
import page from "../styles/pages/Pricebook.css?url";

// The Pricebook (A43b): the office layout's page at /pricebook, the design's Pricebook board on the book's real data (app/pages/pricebook/). Crew never reach it: the office
// layout sends them to the crew phone. No text here: every word is the page's own (app/pages/pricebook/words.ts) so the word sweep of app/routes finds none.
export function meta() {
  return [{ title: "Pricebook · Rooftec" }];
}

export const links = () => [{ rel: "stylesheet", href: page }];

export default function PricebookRoute() {
  const { bag: office } = useOffice();
  const viewer = useViewer();
  return <Pricebook office={office} role={viewer.role} timeZone={viewer.timeZone} viewing={viewer.viewingAs !== null} />;
}
