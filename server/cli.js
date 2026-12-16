// Rooftec administration commands. Plain JavaScript so Node runs it directly, in development
// (through Vite, like `npm run dev`) or against the production build.
//
//   node server/cli.js migrate
//   node server/cli.js bootstrap --company "DeYoung Contracting" --email you@example.org --name "Your Name" [--dev-seed] [area]
//       area (optional, makes the company's one default area; without --area the company has none):
//         --area "Missoula, MT" --area-state MT --area-time-zone America/Denver --area-centre -113.994,46.872 --area-zoom 11.5 --area-box -114.75,45.95,-113.65,48.45
//   node server/cli.js reconcile <restored database name or URL>
//
// The nightly backup (ops/backup/backup.sh) and the restore drill (ops/backup/restore-check.sh) use:
//   node server/cli.js backup-start                       prints the run id
//   node server/cli.js backup-snapshot                    holds a snapshot until stdin closes (see server/backups.ts)
//   node server/cli.js mark-durable                       photo ids on stdin, one per line; prints how many changed
//   node server/cli.js backup-finish <run id> --status ok|local_only|failed [--detail …] [--free-disk-bytes N] [--disk-total-bytes N] [--second-copy ok|failed|not_configured|skipped] [more, below]
//   node server/cli.js reconcile-facts <facts.json, or - for stdin> <restored database name or URL>
//
// Storm data (MX3), public NOAA files into the shared storm tables, Sioux Falls service area only:
//   node server/cli.js storms-import --from 2025-04-01 --to 2025-09-30 [--sources spc_daily,mesh] [--years 2023,2024,2025] [--no-notify]
//
// The shared building index (MX1), FEMA / ORNL USA Structures for the service area, named fields only:
//   node server/cli.js buildings-import --release "USA Structures Phase 3, data current to 2026-09-13"
//
// bootstrap creates the first company and its Owner/Admin and prints a one-time set-password token.
// There is no public sign-up (G11); everyone else is invited by an Owner/Admin.
//
//   node server/cli.js reset-password --email you@example.org
// reset-password is the Owner's recovery, free and on the server: it prints a fresh one-time set-password token (24 hours) for an
// account that exists, and deletes that person's earlier outstanding reset tokens. Using the token ends the person's sessions.
//
//   node server/cli.js two-factor-off --email you@example.org
// two-factor-off is the recovery from a lost phone, free and on the server: it deletes the account's authenticator secret and backup
// codes and turns the second sign-in step off, so the next sign-in is email and password. An email with no account is refused.
//
//   node server/cli.js clear-sign-in-locks [--email you@example.org]
// clear-sign-in-locks is the recovery from a sign-in lock (too many wrong passwords), free and on the server: with --email it clears that
// email's lock and every address lock; without it, every lock. It needs no account, since a lock can sit on any typed email.
//
//   node server/cli.js sample-add --email owner@example.org [--source-dir fixtures/sample-missoula/house]
//   node server/cli.js sample-remove --email owner@example.org
// sample-add makes the plainly labelled SAMPLE Missoula job (409 Woodford St, made-up people) through the app's own API as that Owner/Admin: the same
// as Settings, Add sample job. It needs the Missoula, MT service area. Run twice it adds nothing. sample-remove deletes every sample record and file and
// nothing else. Both print the result as JSON; the email must be an Owner or an Admin (a short-lived session is made for them and deleted after).
//
//   node server/cli.js export-bundle --email owner@example.org --out bundle.zip [--sample-only] [--project <id or job number>]...
// export-bundle writes the project bundle (docs/briefs/sample7-export-bundle.md): one zip with everything the app holds for the jobs, the same zip the
// Settings button downloads. With no flag at all it holds EVERY project; --sample-only, only the sample jobs; --project (repeatable), just those jobs,
// named by id or job number. --sample-only with --project is an error (exit 2). The email must be an Owner or an Admin (a short-lived session is made
// for them and deleted after). It prints one summary line; it exits 1, with a plain message, when the bundle could not be written or its audit row not saved.
//
//   node server/cli.js import-bundle <file.zip> --email owner@example.org
// import-bundle loads a project bundle (the zip export-bundle writes) into the company of that Owner/Admin on a local install (npm run stack), keeping the
// ids, times and audit rows as the bundle has them (docs/briefs/sample7-export-bundle.md, part 2). The company must hold no other jobs; run twice it prints
// "Already loaded: nothing changed." and changes nothing. The bundle is checked first (format, schema version, every file's SHA-256, safe names, names the
// database knows); any refusal is a plain message, exit 1, and nothing was written. The load is one transaction as the database owner (DATABASE_URL), which must
// be a superuser or have BYPASSRLS. It prints a summary: projects, rows by table, files stored, what the export left out, and an open question about people.
//
// Every command runs as the database owner (DATABASE_URL). The CLI never reads ROOFTEC_DB_LOGIN_SECRET: only the
// server sets and uses the runtime logins (server/db-logins.ts).
const [command, ...rest] = process.argv.slice(2);
const flag = (name) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};

const COMMANDS = ["migrate", "bootstrap", "reset-password", "two-factor-off", "clear-sign-in-locks", "reconcile", "backup-start", "backup-snapshot", "mark-durable", "backup-finish", "reconcile-facts", "storms-import", "buildings-import", "sample-add", "sample-remove", "export-bundle", "import-bundle"];

async function load() {
  if (process.env.NODE_ENV === "production") return import("../build/server/index.js");
  const vite = await import("vite");
  const server = await vite.createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
  const mod = await server.ssrLoadModule("./server/app.ts");
  return { ...mod, close: () => server.close() };
}

if (!COMMANDS.includes(command)) {
  console.error(`usage: node server/cli.js ${COMMANDS.join(" | ")} (see the comment at the top of server/cli.js)`);
  process.exit(2);
}

const stdinText = () =>
  new Promise((resolve) => {
    let text = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => (text += d));
    process.stdin.on("end", () => resolve(text));
    process.stdin.resume();
  });

// Commands that read stdin start reading before the app loads: in development the Vite server, created while
// loading, would otherwise take the input first.
const readsStdin = command === "mark-durable" || command === "backup-snapshot" || (command === "reconcile-facts" && rest[0] === "-");
const stdinDone = readsStdin ? stdinText() : null;

function printReport(report) {
  const rows = report.tables.reduce((n, t) => n + t.restoredRows, 0);
  console.log(`tables ${report.tables.length}, rows ${rows}, foreign keys ${report.foreignKeys.restored}, tenant checks ${report.tenantAccess.length}`);
  for (const p of report.problems) console.log(`PROBLEM: ${p}`);
  console.log(report.ok ? "RECONCILED: counts, hashes, relationships and tenant access match." : "NOT RECONCILED");
  if (!report.ok) process.exitCode = 1;
}

const mod = await load();
try {
  if (command === "migrate") {
    console.log(`migrations: ${await mod.migrateDatabase()}`);
  } else if (command === "buildings-import") {
    const release = flag("release");
    if (!release || release.length < 4) {
      console.error('buildings-import needs --release "<the source\'s release and data date>"');
      process.exit(2);
    }
    const out = await mod.importBuildings(release, (line) => console.log(line));
    console.log(`buildings: ${out.stored} stored, ${out.refused} refused, ${out.gone} no longer in the source`);
  } else if (command === "sample-add" || command === "sample-remove") {
    const email = flag("email");
    if (!email) {
      console.error(`${command} needs --email (an Owner or Admin)`);
      process.exit(2);
    }
    try {
      const out = await mod.sampleJobCommand({ action: command === "sample-add" ? "add" : "remove", email, sourceDir: flag("source-dir") });
      console.log(JSON.stringify(out, null, 2));
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  } else if (command === "export-bundle") {
    const email = flag("email");
    const outPath = flag("out");
    if (!email || !outPath) {
      console.error("export-bundle needs --email (an Owner or Admin) and --out <file.zip>");
      process.exit(2);
    }
    const projects = rest.flatMap((a, i) => (a === "--project" && rest[i + 1] ? [rest[i + 1]] : []));
    if (rest.includes("--sample-only") && rest.includes("--project")) {
      console.error("export-bundle: --sample-only and --project cannot be used together (name the jobs, or ask for the sample jobs)");
      process.exit(2);
    }
    if (rest.filter((a) => a === "--project").length !== projects.length) {
      console.error("export-bundle: --project needs a project id or job number");
      process.exit(2);
    }
    try {
      const out = await mod.exportBundleCommand({ email, out: outPath, sampleOnly: rest.includes("--sample-only"), projects });
      console.log(`bundle: ${out.projects} project${out.projects === 1 ? "" : "s"}, ${out.files} files, ${out.bytes} bytes, ${out.path}`);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  } else if (command === "import-bundle") {
    const email = flag("email");
    const file = rest.find((a, i) => !a.startsWith("--") && rest[i - 1] !== "--email");
    if (!email || !file) {
      console.error("import-bundle needs the bundle file and --email (an Owner or Admin): import-bundle <file.zip> --email you@example.org");
      process.exit(2);
    }
    try {
      for (const line of mod.summaryLines(await mod.importBundleCommand({ email, file }))) console.log(line);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  } else if (command === "storms-import") {
    const years = (flag("years") ?? "").split(",").filter(Boolean).map(Number);
    const sources = (flag("sources") ?? "spc_daily,mesh").split(",");
    if (years.some((y) => !Number.isInteger(y) || y < 1950) || ((flag("from") === undefined) !== (flag("to") === undefined))) {
      console.error("storms-import needs --from and --to (YYYY-MM-DD) together, and/or --years 2024,2025");
      process.exit(2);
    }
    await mod.importStorms({ from: flag("from"), to: flag("to"), years, sources, notify: !rest.includes("--no-notify") }, (line) => console.log(line));
  } else if (command === "reconcile") {
    if (!rest[0]) {
      console.error("reconcile needs the restored database name or URL");
      process.exit(2);
    }
    printReport(await mod.reconcileDatabases(rest[0]));
  } else if (command === "reconcile-facts") {
    if (!rest[0] || !rest[1]) {
      console.error("reconcile-facts needs the facts file and the restored database name or URL");
      process.exit(2);
    }
    // Read from stdin when the CLI runs in a container that cannot see the host's files.
    const text = rest[0] === "-" ? await stdinDone : (await import("node:fs")).readFileSync(rest[0], "utf8");
    printReport(await mod.reconcileWithFacts(JSON.parse(text), rest[1]));
  } else if (command === "backup-start") {
    console.log(await mod.backupStart());
  } else if (command === "backup-snapshot") {
    // The snapshot stays open until the backup script closes stdin, after pg_dump has read it.
    await mod.backupSnapshot((line) => process.stdout.write(`${line}\n`), stdinDone.then(() => undefined));
  } else if (command === "mark-durable") {
    const ids = (await stdinDone).split(/\s+/).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    console.log(await mod.markPhotosDurable(ids));
  } else if (command === "backup-finish") {
    const status = flag("status");
    if (!rest[0] || !["ok", "local_only", "failed"].includes(status)) {
      console.error("backup-finish needs the run id and --status ok|local_only|failed");
      process.exit(2);
    }
    const count = (name) => (flag(name) === undefined ? undefined : Number(flag(name)));
    await mod.backupFinish(rest[0], {
      status,
      snapshotAt: flag("snapshot-at") || undefined,
      encrypted: flag("encrypted") === "yes",
      remotes: (flag("remotes") ?? "").split(/\s+/).filter(Boolean),
      dumpFile: flag("dump-file") || undefined,
      dumpSha256: flag("dump-sha256") || undefined,
      photosInBackup: count("photos-in-backup"),
      photosCopied: count("photos-copied"),
      photosMarkedDurable: count("marked"),
      detail: flag("detail") || undefined,
      freeDiskBytes: flag("free-disk-bytes") ? Number(flag("free-disk-bytes")) : undefined,
      diskTotalBytes: flag("disk-total-bytes") ? Number(flag("disk-total-bytes")) : undefined,
      secondCopy: flag("second-copy") || undefined,
    });
  } else if (command === "reset-password") {
    const email = flag("email");
    if (!email) {
      console.error("reset-password needs --email");
      process.exit(2);
    }
    let out;
    try {
      out = await mod.resetPassword({ email });
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
    if (out) {
      console.log(`A new set-password token for ${email}. Earlier reset tokens of this account no longer work.`);
      console.log("Set the password once, within 24 hours, with POST /api/auth/reset-password and this token (using it signs the account out everywhere):");
      console.log(out.setPasswordToken);
    }
  } else if (command === "two-factor-off") {
    const email = flag("email");
    if (!email) {
      console.error("two-factor-off needs --email");
      process.exit(2);
    }
    let out;
    try {
      out = await mod.twoFactorOff({ email });
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
    if (out) console.log(`Two-factor sign-in is off for ${email}: ${out.removed} authenticator record${out.removed === 1 ? "" : "s"} removed. Devices it trusted and ${out.sessionsEnded} signed-in session${out.sessionsEnded === 1 ? "" : "s"} ended. The next sign-in is email and password only.`);
  } else if (command === "clear-sign-in-locks") {
    const email = flag("email");
    if (rest.includes("--email") && !email) {
      console.error("clear-sign-in-locks: --email needs an email (leave it out to clear every lock)");
      process.exit(2);
    }
    const out = await mod.clearSignInLocksNow({ email });
    console.log(`Sign-in locks cleared${email ? ` for ${email} and for every address` : " for every email and address"}: ${out.rows} record${out.rows === 1 ? "" : "s"} removed (${out.lockedEmails} email and ${out.lockedAddresses} address lock${out.lockedEmails + out.lockedAddresses === 1 ? "" : "s"} were in force).`);
  } else {
    const company = flag("company");
    const email = flag("email");
    const name = flag("name");
    if (!company || !email || !name) {
      console.error("bootstrap needs --company, --email and --name");
      process.exit(2);
    }
    let area;
    if (flag("area") !== undefined) {
      const list = (name, n) => {
        const parts = String(flag(name) ?? "").split(",").map((x) => (x.trim() === "" ? Number.NaN : Number(x)));
        return parts.length === n ? parts : null;
      };
      const centre = list("area-centre", 2);
      const box = list("area-box", 4);
      const zoom = Number(flag("area-zoom"));
      if (!flag("area-state") || !flag("area-time-zone") || !centre || !box || flag("area-zoom") === undefined || Number.isNaN(zoom)) {
        console.error('--area needs --area-state, --area-time-zone, --area-centre lon,lat, --area-zoom and --area-box west,south,east,north (for example --area "Missoula, MT" --area-state MT --area-time-zone America/Denver --area-centre -113.994,46.872 --area-zoom 11.5 --area-box -114.75,45.95,-113.65,48.45)');
        process.exit(2);
      }
      area = { name: flag("area"), state: flag("area-state"), timeZone: flag("area-time-zone"), centre: { lon: centre[0], lat: centre[1] }, zoom, bbox: box };
    }
    const out = await mod.bootstrapOwner({ company, email, name, devSeed: rest.includes("--dev-seed"), ...(area ? { area } : {}) });
    console.log(`Company ${out.companyId} created with its Owner/Admin (${email}).`);
    if (out.existingAccount) {
      console.log("This email already has an account: sign in with its existing password.");
    } else {
      console.log("Set the password once, within 24 hours, with POST /api/auth/reset-password and this token:");
      console.log(out.setPasswordToken);
    }
  }
} finally {
  await mod.close?.();
}
process.exit(process.exitCode ?? 0);
