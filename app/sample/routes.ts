// Routes of the sample test build: every pinned design file at its plan 1.2 address, one shared screen module.
// Test builds only (react-router.config.ts reads this file when ROOFTEC_TEST_BUILD=sample).
import { type RouteConfig, route } from "@react-router/dev/routes";

import { ROUTES, routeId } from "./addresses";

export default [
  ...ROUTES.map(([path, _file]) => route(path, "screen.tsx", { id: routeId(path) })),
  // The test build's own page: every screen, View as, language and the screen states (not a design page).
  route("test", "test-index.tsx"),
  // A design link (`…/<File>.dc.html#…`) that reached the server: the page sends it on to the app address.
  route("*", "design-link.tsx"),
] satisfies RouteConfig;
