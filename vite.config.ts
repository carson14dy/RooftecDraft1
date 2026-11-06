import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";

// The server build bundles server/app.ts (the Express app plus the React Router
// request handler); server/index.js starts it in one Node process (G1).
// React Router 8 reads a custom server entry from environments.ssr.
export default defineConfig({
  environments: {
    ssr: { build: { rolldownOptions: { input: "./server/app.ts" } } },
  },
  plugins: [reactRouter()],
});
