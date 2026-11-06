import type { Config } from "@react-router/dev/config";

// Server rendering through the one Express process (G1).
export default {
  ssr: true,
} satisfies Config;
