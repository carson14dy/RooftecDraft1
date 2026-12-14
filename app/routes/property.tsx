import { useParams } from "react-router";

import { PropertyPage } from "../pages/property/PropertyPage";

// One property (owner-map part 1, 2026-12-14): its location, structures and sections, roof history with its sources, and related jobs, in the office
// frame. The page is app/pages/property/PropertyPage.tsx; the address stays /properties/:id so the Maps cards, the building drawer and the search keep
// their links. The way back is /maps#property=<id>, which Maps reads.
export function meta() {
  return [{ title: "Property · Rooftec" }];
}

export default function PropertyRoute() {
  const { id = "" } = useParams();
  return <PropertyPage id={id} />;
}
