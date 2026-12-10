import { redirect } from "react-router";

// Team Hub (A45): until the conversations page (A44b) lands, /team is the Customers page, as /tools opens Notes.
export function loader() {
  throw redirect("/team/customers");
}

export default function TeamRoute() {
  return null;
}
