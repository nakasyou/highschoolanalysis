import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import cloudflare from "@cloudflare/oxlint-config/vite-plus";
import { defineConfig } from "vite-plus";
import { voidPlugin } from "void";
import { voidReact } from "@void/react/plugin";
import { buildSchoolcodeParquet } from "./scripts/build-schoolcode-parquet";
import { buildDatasetParquet } from "./scripts/build-dataset-parquet";

const LRML_API_RE = /^\/api\/schools\/([A-Za-z0-9_-]+)\/lrml(?:\?.*)?$/;

function lrmlDataPlugin() {
  return {
    name: "lrml-data-dev",
    configureServer(server: {
      middlewares: {
        use: (
          fn: (
            req: { url?: string; method?: string },
            res: {
              statusCode: number;
              setHeader: (name: string, value: string) => void;
              end: (body: string) => void;
            },
            next: () => void,
          ) => void,
        ) => void;
      };
    }) {
      server.middlewares.use(async (req, res, next) => {
        if (req.method !== "GET" || !req.url) {
          next();
          return;
        }
        const match = LRML_API_RE.exec(req.url);
        if (!match) {
          next();
          return;
        }
        const code = match[1] ?? "";
        const urlObj = new URL(req.url, "http://localhost");
        const requestedDate = urlObj.searchParams.get("date");
        const dirPath = resolve("data/lrml", code);
        try {
          const entries = await readdir(dirPath);
          const xmlFiles = entries
            .filter((f) => f.endsWith(".xml"))
            .sort((a, b) => b.localeCompare(a));
          if (xmlFiles.length === 0) {
            res.statusCode = 200;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(
              JSON.stringify({
                available: false,
                schoolCode: code,
                versions: [],
                activeDate: null,
                xml: null,
              }),
            );
            return;
          }
          const versions = xmlFiles.map((filename) => ({
            date: filename.replace(/\.xml$/, ""),
            filename,
          }));
          const active =
            (requestedDate ? versions.find((v) => v.date === requestedDate) : undefined) ??
            versions[0]!;
          const xml = await readFile(resolve(dirPath, active.filename), "utf8");
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(
            JSON.stringify({
              available: true,
              schoolCode: code,
              versions,
              activeDate: active.date,
              xml,
            }),
          );
        } catch {
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(
            JSON.stringify({
              available: false,
              schoolCode: code,
              versions: [],
              activeDate: null,
              xml: null,
            }),
          );
        }
      });
    },
  };
}

const VIRTUAL_PARQUET_ID = "virtual:schoolcode-parquet";
const RESOLVED_VIRTUAL_PARQUET_ID = `\0${VIRTUAL_PARQUET_ID}`;
const VIRTUAL_DATASET_PARQUET_ID = "virtual:dataset-parquet";
const RESOLVED_VIRTUAL_DATASET_PARQUET_ID = `\0${VIRTUAL_DATASET_PARQUET_ID}`;

const DATASET_TABLES = [
  "schools",
  "attribute_definitions",
  "school_attributes",
  "school_scores",
  "school_clusters",
  "rule_sources",
] as const;

function datasetParquetPlugin() {
  let built = false;
  async function ensureDatasetParquet() {
    if (built) return;
    built = true;
    await buildDatasetParquet();
  }
  return {
    name: "dataset-parquet",
    async buildStart() {
      await ensureDatasetParquet();
    },
    async configureServer() {
      await ensureDatasetParquet();
    },
    resolveId(id: string) {
      if (id === VIRTUAL_DATASET_PARQUET_ID) {
        return RESOLVED_VIRTUAL_DATASET_PARQUET_ID;
      }
      return undefined;
    },
    async load(id: string) {
      if (id !== RESOLVED_VIRTUAL_DATASET_PARQUET_ID) {
        return undefined;
      }
      await ensureDatasetParquet();
      const entries: Record<string, string> = {};
      for (const name of DATASET_TABLES) {
        const buf = await readFile(resolve("data/parquet", `${name}.parquet`));
        entries[name] = buf.toString("base64");
      }
      return `const tables = ${JSON.stringify(entries)};
export function getDatasetParquetBuffer(name) {
  const b64 = tables[name];
  if (!b64) throw new Error("Unknown dataset table: " + name);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}
`;
    },
  };
}

function schoolcodeParquetPlugin() {
  let built = false;
  async function ensureParquet() {
    if (built) return;
    built = true;
    await buildSchoolcodeParquet();
  }
  return {
    name: "schoolcode-parquet",
    async buildStart() {
      await ensureParquet();
    },
    async configureServer() {
      await ensureParquet();
    },
    resolveId(id: string) {
      if (id === VIRTUAL_PARQUET_ID) {
        return RESOLVED_VIRTUAL_PARQUET_ID;
      }
      return undefined;
    },
    async load(id: string) {
      if (id !== RESOLVED_VIRTUAL_PARQUET_ID) {
        return undefined;
      }
      await ensureParquet();
      const buf = await readFile(resolve("public/schoolcode.parquet"));
      const base64 = buf.toString("base64");
      return `const b64 = ${JSON.stringify(base64)};
export function getSchoolcodeParquetBuffer() {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}
`;
    },
  };
}

export default defineConfig({
  lint: {
    options: { typeAware: true, typeCheck: true },
    extends: [cloudflare],
    env: cloudflare.env,
    ignorePatterns: [
      ...cloudflare.ignorePatterns,
      "**/dist/**",
      "**/.void/**",
      "**/.wrangler/**",
      "**/.cloudflare/**",
    ],
  },
  fmt: {
    ignorePatterns: ["db/migrations/meta/**"],
  },
  plugins: [
    lrmlDataPlugin(),
    schoolcodeParquetPlugin(),
    datasetParquetPlugin(),
    voidPlugin(),
    voidReact({ react: { compiler: true } }),
  ],
});
