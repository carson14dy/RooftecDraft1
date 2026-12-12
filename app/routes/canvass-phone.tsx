import { CanvassPhonePage } from "../pages/canvass/phone/CanvassPhonePage";
import kit from "../styles/kit.css?url";
import shell from "../styles/shell.css?url";
import page from "../styles/pages/Canvass-Phone.css?url";

// The canvass phone (A42c): the phone layout's page at /canvass/phone. The route holds the address, the title and the style sheets the board's classes read
// (the phone layout loads none); the page is app/pages/canvass/phone/CanvassPhonePage.tsx. It has no loader, so the page the service worker saves for a
// cold start with no signal holds no person. Who reaches it: Owner/Admin, Project manager and Sales. The server answers the General contractor and Crew
// with 403 and the page says so; no navigation links to it for them.

export const links = () => [shell, kit, page].map((href) => ({ rel: "stylesheet", href }));

export function meta() {
  return [{ title: "Canvass phone · Rooftec" }];
}

export default function CanvassPhoneRoute() {
  return <CanvassPhonePage />;
}
