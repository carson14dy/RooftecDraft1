// Rooftec administration commands. Plain JavaScript so Node runs it directly, in development
// (through Vite, like `npm run dev`) or against the production build.
//
//   node server/cli.js migrate
//   node server/cli.js bootstrap --company "DeYoung Roofing" --email you@example.org --name "Your Name"
//   node server/cli.js reconcile <restored database name or URL>    (ops/backup/restore-check.sh)
//
// bootstrap creates the first company and its Owner/Admin and prints a one-time set-password token.
// There is no public sign-up (G11); everyone else is invited by an Owner/Admin.
const [command, ...rest] = process.argv.slice(2);
const flag = (name) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};

async function load() {
  if (process.env.NODE_ENV === "production") return import("../build/server/index.js");
  const vite = await import("vite");
  const server = await vite.createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
  const mod = await server.ssrLoadModule("./server/app.ts");
  return { ...mod, close: () => server.close() };
}

if (!["migrate", "bootstrap", "reconcile"].includes(command)) {
  console.error('usage: node server/cli.js migrate | bootstrap --company "Name" --email address --name "Owner name" | reconcile <database>');
  process.exit(2);
}

const mod = await load();
try {
  if (command === "migrate") {
    console.log(`migrations: ${await mod.prepareDatabase()}`);
  } else if (command === "reconcile") {
    if (!rest[0]) {
      console.error("reconcile needs the restored database name or URL");
      process.exit(2);
    }
    const report = await mod.reconcileDatabases(rest[0]);
    const rows = report.tables.reduce((n, t) => n + t.restoredRows, 0);
    console.log(`tables ${report.tables.length}, rows ${rows}, foreign keys ${report.foreignKeys.restored}, tenant checks ${report.tenantAccess.length}`);
    for (const p of report.problems) console.log(`PROBLEM: ${p}`);
    console.log(report.ok ? "RECONCILED: counts, hashes, relationships and tenant access match." : "NOT RECONCILED");
    if (!report.ok) process.exitCode = 1;
  } else {
    const company = flag("company");
    const email = flag("email");
    const name = flag("name");
    if (!company || !email || !name) {
      console.error("bootstrap needs --company, --email and --name");
      process.exit(2);
    }
    const out = await mod.bootstrapOwner({ company, email, name });
    console.log(`Company ${out.companyId} created with its Owner/Admin (${email}).`);
    console.log("Set the password once, within 24 hours, with POST /api/auth/reset-password and this token:");
    console.log(out.setPasswordToken);
  }
} finally {
  await mod.close?.();
}
process.exit(process.exitCode ?? 0);
