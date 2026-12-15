import { type RouteConfig, index, layout, route } from "@react-router/dev/routes";

// Three layout trees (plan 1.1), which keep the money rules safe: the office shell is drawn only around office pages,
// never on a phone or a public page. Until a task replaces an old screen, that screen stays under the old-screens
// layout with the styles it has always had, inside the tree it belongs to (plan 4.1, "Links during the build"); the
// task that replaces it moves its route into the new layout of its tree and deletes the old screen.
export default [
  // 1. Office: the one shared shell (A4, routes/_office.tsx) around every office page. It reads the viewer once for
  // every page beneath it. The Dashboard (A25a, routes/dashboard.tsx) is its first page, at /; the front door (routes/index.tsx) is not
  // routed any more. Settings (A49) is the second, the Pipeline (A27a, routes/pipeline.tsx) the third, Tools (A21, routes/tools.tsx) the fourth, Customers (A45, routes/team-customers.tsx) the fifth, Reports (A48b, routes/reports.tsx), and the job's Overview (A28,
  // routes/project-overview.tsx) at /projects/:id after it, then its Measure tab (A30, routes/project-measure.tsx) at /projects/:id/measure, its Lead page (A29, routes/project-lead.tsx) at /projects/:id/lead, its Quote (A31a, routes/project-quote.tsx) at /projects/:id/quote and its Materials tab (A35a, routes/project-materials.tsx) at /projects/:id/materials, and its Payments tab (A34d2, routes/project-payments.tsx) at /projects/:id/payments, its Production tab (A36a-1, routes/project-production.tsx) at /projects/:id/production, and its Closeout tab (A37, routes/project-closeout.tsx) at /projects/:id/closeout. The old /measurements screen was retired in A30 T5; its address redirects to the Measure tab (owner 11, routes/old-measurements-redirect.tsx, a redirect only). Maps (A41b, routes/maps.tsx) with its credits page at /maps/credits. Canvass (A42b, routes/canvass.tsx). The Index (A47, routes/index-page.tsx) at /index. The property page (owner-map part 1, routes/property.tsx) at /properties/:id, a plain kit page; the live links to it stay as they are.
  layout("routes/_office.tsx", [index("routes/dashboard.tsx"), route("settings/:pane?", "routes/settings.tsx"), route("pipeline", "routes/pipeline.tsx"), route("maps", "routes/maps.tsx"), route("maps/credits", "routes/maps-credits.tsx"), route("canvass", "routes/canvass.tsx"), route("tools/:tool?", "routes/tools.tsx"), route("team/customers", "routes/team-customers.tsx"), route("index", "routes/index-page.tsx"), route("reports", "routes/reports.tsx"), route("team", "routes/team.tsx"), route("projects/:id", "routes/project-overview.tsx"), route("projects/:id/measure", "routes/project-measure.tsx"), route("projects/:id/measurements", "routes/old-measurements-redirect.tsx"), route("projects/:id/lead", "routes/project-lead.tsx"), route("projects/:id/quote", "routes/project-quote.tsx"), route("projects/:id/materials", "routes/project-materials.tsx"), route("projects/:id/payments", "routes/project-payments.tsx"), route("projects/:id/agreement", "routes/project-agreement.tsx"), route("projects/:id/production", "routes/project-production.tsx"), route("projects/:id/closeout", "routes/project-closeout.tsx"), route("projects/:id/studio-import", "routes/project-studio-import.tsx"), route("pricebook", "routes/pricebook.tsx"), route("properties/:id", "routes/property.tsx"), route("account/two-factor", "routes/account-two-factor.tsx"), route("account/sign-in-locks", "routes/account-sign-in-locks.tsx"), route("account/practice-job", "routes/account-practice-job.tsx")]),
  // The job's stored document (A32, routes/document.tsx) at /documents/:id: the design's bare Document board. Its own route module, outside every layout: no office frame, and the viewer is read by its own loader.
  route("documents/:id", "routes/document.tsx"),
  // The customer's link (A38, routes/customer-link.tsx) at /l: the design's bare Customer-Link board, outside every layout. The token rides in the fragment, never the path.
  route("l", "routes/customer-link.tsx"),
  // The old Planned addresses (routes/planned.tsx) only redirect to the live pages: their own route module, outside every layout.
  route("planned/:item", "routes/planned.tsx"),
  // 2. Phones: no office shell. The phone layout (A8b, routes/_phone.tsx) draws no shell, loads no shell or kit sheet and
  // reads no viewer. No phone page is replaced yet (A8b: no production address changes), so it holds only the canvass phone (A42c): the crew phone
  // stays the old screen until A39 and the sales phone is built by A40.
  layout("routes/_phone.tsx", [route("canvass/phone", "routes/canvass-phone.tsx")]),
  layout("routes/_old-screens.tsx", { id: "old-screens-phone" }, [route("crew", "routes/crew.tsx")]),
  // 3. Public and paper: no shell. The paper layout (A8a, routes/_paper.tsx) draws no shell, loads no shell or kit sheet
  // and reads no viewer. The front door, sign in and set password (A24) are its first pages; each loads its own sheets. The customer's
  // link is no longer an old screen (A38). Every other address: 404, on the new base styles (routes/not-found.tsx, its own module outside every layout).
  layout("routes/_paper.tsx", [route("sign-in", "routes/sign-in.tsx"), route("sign-in/code", "routes/sign-in-code.tsx"), route("set-password", "routes/set-password.tsx")]),
  route("*", "routes/not-found.tsx"),
] satisfies RouteConfig;
