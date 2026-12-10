import type express from "express";

import type { Action } from "../authorize";
import type { Handler } from "../http";
import { registerDrawerRoutes } from "./drawer";
import { registerLayerRoutes } from "./layers";
import { registerWatchedRoutes } from "./watched";

/**
 * A41 Maps: the server side of the Maps page (docs/briefs/a41-maps.md), all under /api/maps/*.
 * - layers.ts: the typed layer-source seam and the credit lines (T1);
 * - drawer.ts: the building drawer, by role (T3);
 * - watched.ts: watched past-customer addresses, the storm-alert ring and the storm-day notice (T2).
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

export function registerMapRoutes(api: express.Router, route: Route): void {
  registerLayerRoutes(api, route);
  registerDrawerRoutes(api, route);
  registerWatchedRoutes(api, route);
}
