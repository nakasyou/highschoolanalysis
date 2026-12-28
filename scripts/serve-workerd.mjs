import { once } from "node:events";
import { glob, readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { Miniflare } from "miniflare";

const workerDir = resolve(".cloudflare/output/v1/workers/default");
const bundleDir = resolve(workerDir, "bundle");
const assetsDir = resolve(workerDir, "assets");
const worker = JSON.parse(await readFile(resolve(workerDir, "worker.config.json"), "utf8"));

const modules = {};
for await (const file of glob("**/*.{js,mjs}", { cwd: bundleDir })) {
  modules[file] = { type: "esm", contents: await readFile(resolve(bundleDir, file), "utf8") };
}

const env = {
  DB: { type: "d1", id: "highschoolanalysis" },
  STORAGE: { type: "r2", name: "highschoolanalysis" },
  ASSETS: { type: "assets" },
};
const turnstileSiteKey = process.env.TURNSTILE_SITE_KEY || process.env.VITE_TURNSTILE_SITE_KEY;
if (turnstileSiteKey) {
  env.TURNSTILE_SITE_KEY = { type: "text", value: turnstileSiteKey };
}
for (const key of ["TURNSTILE_SECRET_KEY", "MINKOU_SESSION_COOKIE"]) {
  if (process.env[key]) {
    env[key] = { type: "text", value: process.env[key] };
  }
}

const mf = new Miniflare({
  host: process.env.HOST || "127.0.0.1",
  port: Number(process.env.PORT || 8788),
  resourcePersistencePath: resolve(process.env.DATA_DIR || ".data"),
  cf: false,
  workers: [
    {
      config: {
        name: worker.name,
        compatibilityDate: worker.compatibilityDate,
        compatibilityFlags: worker.compatibilityFlags,
        manifest: { mainModule: worker.manifest.mainModule, modulesRoot: bundleDir, modules },
        env,
        assets: {
          directory: assetsDir,
          hasUserWorker: true,
          runWorkerFirst: worker.assets?.runWorkerFirst,
        },
      },
    },
  ],
});

async function migrate(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY)").run();
  const dir = "db/migrations";
  for (const file of (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort()) {
    if (await db.prepare("SELECT name FROM _migrations WHERE name = ?").bind(file).first())
      continue;
    const sql = await readFile(resolve(dir, file), "utf8");
    const statements = sql
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);
    await db.batch([
      ...statements.map((statement) => db.prepare(statement)),
      db.prepare("INSERT INTO _migrations (name) VALUES (?)").bind(file),
    ]);
    console.log("Applied", file);
  }
}

try {
  const url = await mf.ready;
  await migrate(await mf.getD1Database("DB"));
  console.log("Listening on", url.href);
  // Miniflare handles SIGINT and SIGTERM itself. SIGQUIT waits for full disposal.
  await once(process, "SIGQUIT");
} finally {
  await mf.dispose();
}
