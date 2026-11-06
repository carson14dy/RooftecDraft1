import type { Config } from "@react-router/dev/config";

// Server rendering through the one Express process (G1). The full route list ships with each page, so a page
// opened offline (the crew page, T8) never asks the server which routes exist.
export default {
  ssr: true,
  routeDiscovery: { mode: "initial" },
} satisfies Config;
