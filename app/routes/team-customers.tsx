import { CustomersPage } from "../pages/team/customers/CustomersPage";
import drawerSheet from "../styles/pages/CustomerDrawer.css?url";
import customersSheet from "../styles/pages/TeamHub-Customers.css?url";
import fitSheet from "../styles/team-customers-fit.css?url";

// Customers and the customer panel (A45): the route holds the page's address, title and style sheets; the page is
// app/pages/team/customers/CustomersPage.tsx (A21's pattern). /team/customers draws the Customers board; /team/customers?customer=<id> draws the
// panel board over it. The two sheets share the panel's rules and no selector of either is given a different rule by the other
// (docs/tasks/A7d-style-collisions.md), so both load for the one route. The third sheet is hand-written (a long name wraps, a chip with no job is not drawn).

export const links = () => [customersSheet, drawerSheet, fitSheet].map((href) => ({ rel: "stylesheet", href }));

export function meta() {
  return [{ title: "Customers · Rooftec" }];
}

export default function TeamCustomersRoute() {
  return <CustomersPage />;
}
