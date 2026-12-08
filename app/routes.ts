import { type RouteConfig, index, layout, route } from "@react-router/dev/routes";

// Three layout trees (plan 1.1), which keep the money rules safe: the office shell is drawn only around office pages,
// never on a phone or a public page. Until a task replaces an old screen, that screen stays under the old-screens
// layout with the styles it has always had, inside the tree it belongs to (plan 4.1, "Links during the build"); the
// task that replaces it moves its route into the new layout of its tree and deletes the old screen.
export default [
  // 1. Office: the one shared shell (A4, routes/_office.tsx) around every office page. It reads the viewer once for
  // every page beneath it. No office page is replaced yet (A7a: no production address changes), so it holds none.
  layout("routes/_office.tsx", []),
  // The old office screens (design draft 1, Cream), until each is replaced.
  layout("routes/_old-screens.tsx", [
    index("routes/home.tsx"),
    route("pipeline", "routes/pipeline.tsx"),
    route("settings", "routes/settings.tsx"),
    route("planned/:item", "routes/planned.tsx"),
    route("map", "routes/map.tsx"),
    route("properties/:id", "routes/property.tsx"),
    route("projects/new", "routes/project-new.tsx"),
    route("projects/:id", "routes/project.tsx"),
    route("projects/:id/measurements", "routes/project-measurements.tsx"),
    route("projects/:id/quote", "routes/project-quote.tsx"),
    route("projects/:id/agreement", "routes/project-agreement.tsx"),
    route("projects/:id/payments", "routes/project-payments.tsx"),
    route("pricebook", "routes/pricebook.tsx"),
  ]),
  // 2. Phones: no office shell. The phone layout (A8b, routes/_phone.tsx) draws no shell, loads no shell or kit sheet and
  // reads no viewer. No phone page is replaced yet (A8b: no production address changes), so it holds none: the crew phone
  // stays the old screen until A39, the sales phone is built by A40 and the canvass phone by A42.
  layout("routes/_phone.tsx", []),
  layout("routes/_old-screens.tsx", { id: "old-screens-phone" }, [route("crew", "routes/crew.tsx")]),
  // 3. Public and paper: no shell. The paper layout (A8a, routes/_paper.tsx) draws no shell, loads no shell or kit sheet
  // and reads no viewer. No paper page is replaced yet (A8a: no production address changes), so it holds none. Sign in
  // and the customer's link (T13: standalone; the token rides in the fragment, never the path) are old screens until
  // A13 and A34. Every other address: 404, with the old styles (A2).
  layout("routes/_paper.tsx", []),
  layout("routes/_old-screens.tsx", { id: "old-screens-public" }, [
    route("sign-in", "routes/sign-in.tsx"),
    route("set-password", "routes/set-password.tsx"),
    route("l", "routes/link.tsx"),
    route("*", "routes/not-found.tsx"),
  ]),
] satisfies RouteConfig;
