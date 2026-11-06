import { createRequestHandler } from "@react-router/express";
import express from "express";

import { getPool } from "./db";
import { checkHealth } from "./health";

export { startJobs } from "./jobs";

export const app = express();

// Liveness and database check. Reports the database and PostGIS state; never a secret.
app.get("/healthz", async (_req, res) => {
  const health = await checkHealth(getPool());
  res.status(200).json(health);
});

app.use(
  createRequestHandler({
    build: () => import("virtual:react-router/server-build"),
  }),
);
