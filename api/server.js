// Placeholder API so the server has something to run end to end.
// Replace this with your real backend; keep a GET /api/health route for the
// Docker healthcheck and deploy smoke test.
const http = require("node:http");

const port = Number(process.env.PORT) || 3000;

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");

  if (pathname === "/api/health") {
    return sendJson(res, 200, { status: "ok", uptimeSeconds: Math.round(process.uptime()) });
  }
  if (pathname === "/api" || pathname === "/api/") {
    return sendJson(res, 200, { name: "Sioux Falls App API", version: "0.1.0" });
  }
  return sendJson(res, 404, { error: "Not found" });
});

server.listen(port, "0.0.0.0", () => {
  console.log(`API listening on :${port}`);
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
