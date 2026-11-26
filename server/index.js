// Rooftec server entry: one Node process serves React Router through Express and
// runs the pg-boss workers (G1). Plain JavaScript so Node runs it directly.
//
//   npm run dev     development, with Vite middleware and hot reload (--dev)
//   npm start       production, serving build/ (run `npm run build` first)
//
// Options: --dev, --port=<n> (or PORT), --build-dir=<folder> (default build; the sample test build is
// .sample-build, scripts/sample.mjs). DATABASE_URL enables the database and jobs.
// DATABASE_URL is the database owner, for migrations and jobs. Requests and sign-in log in as rooftec_web and
// rooftec_auth with passwords derived from ROOFTEC_DB_LOGIN_SECRET, which production requires (server/db-logins.ts).
import express from "express";

const args = process.argv.slice(2);
const DEVELOPMENT = args.includes("--dev");
const portArg = args.find((a) => a.startsWith("--port="));
const PORT = Number.parseInt(portArg ? portArg.slice(7) : (process.env.PORT ?? "3000"), 10);
const BUILD = args.find((a) => a.startsWith("--build-dir="))?.slice(12) || "build";
process.env.NODE_ENV ??= DEVELOPMENT ? "development" : "production";

const server = express();
server.disable("x-powered-by");

/** @type {() => Promise<{ status: string, stop: () => Promise<void> }>} */
let startJobs;
/** @type {() => Promise<string>} */
let prepareDatabase;
/** @type {() => Promise<string>} */
let resumePaymentsAtStart;

// Every answer, static files included, carries the anti-framing headers (T13, server/frame-guard.ts): mounted first.
if (DEVELOPMENT) {
  const vite = await import("vite");
  const viteDevServer = await vite.createServer({ server: { middlewareMode: true } });
  server.use(async (req, res, next) => {
    try {
      (await viteDevServer.ssrLoadModule("./server/frame-guard.ts")).frameGuard(req, res, next);
    } catch (error) {
      next(error);
    }
  });
  server.use(viteDevServer.middlewares);
  server.use(async (req, res, next) => {
    try {
      const mod = await viteDevServer.ssrLoadModule("./server/app.ts");
      return await mod.app(req, res, next);
    } catch (error) {
      if (error instanceof Error) viteDevServer.ssrFixStacktrace(error);
      next(error);
    }
  });
  ({ startJobs, prepareDatabase, resumePaymentsAtStart } = await viteDevServer.ssrLoadModule("./server/app.ts"));
} else {
  const mod = await import(new URL(`../${BUILD}/server/index.js`, import.meta.url).href);
  server.use(mod.frameGuard);
  server.use("/assets", express.static(`${BUILD}/client/assets`, { immutable: true, maxAge: "1y" }));
  server.use(
    express.static(`${BUILD}/client`, {
      maxAge: "1h",
      // The service worker and the manifest are checked for updates on every visit (T8).
      setHeaders: (res, file) => {
        if (file.endsWith("sw.js") || file.endsWith(".webmanifest")) res.setHeader("cache-control", "no-cache");
      },
    }),
  );
  server.use(mod.app);
  ({ startJobs, prepareDatabase, resumePaymentsAtStart } = mod);
}

// Migrations first: a failure stops the process before it serves anything.
const database = await prepareDatabase();
const jobs = await startJobs();
const listener = server.listen(PORT, () => {
  console.log(`Rooftec listening on http://localhost:${PORT} (${process.env.NODE_ENV}; database ${database}; jobs ${jobs.status})`);
  // After listening, so a resume that waits on a lock never stops the server serving (T14, plan section 7).
  resumePaymentsAtStart().then(
    (summary) => console.log(`payments resume: ${summary}`),
    (error) => console.error("payments resume failed", error),
  );
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => {
    listener.close();
    jobs.stop().finally(() => process.exit(0));
  });
}
