import { redirect } from "react-router";

// Team Hub (A45): until the conversations page (A44b) lands, /team is the Customers page, as /tools opens Notes. The query goes with it:
// /team?customer=<id> opens that customer's panel.
export function loader({ request }: { request: Request }) {
  throw redirect("/team/customers" + new URL(request.url).search);
}

export default function TeamRoute() {
  return null;
}
