import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("sign-in", "routes/sign-in.tsx"),
  route("set-password", "routes/set-password.tsx"),
  route("map", "routes/map.tsx"),
  route("properties/:id", "routes/property.tsx"),
  route("projects/:id/measurements", "routes/project-measurements.tsx"),
  route("projects/:id/quote", "routes/project-quote.tsx"),
  route("pricebook", "routes/pricebook.tsx"),
  route("crew", "routes/crew.tsx"),
] satisfies RouteConfig;
