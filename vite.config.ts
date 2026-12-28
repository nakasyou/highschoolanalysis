import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import cloudflare from "@cloudflare/oxlint-config/vite-plus";
import { defineConfig } from "vite-plus";
import { voidPlugin } from "void";
import { voidReact } from "@void/react/plugin";
import { buildSchoolcodeParquet } from "./scripts/build-schoolcode-parquet";

const VIRTUAL_PARQUET_ID = "virtual:schoolcode-parquet";
const RESOLVED_VIRTUAL_PARQUET_ID = `\0${VIRTUAL_PARQUET_ID}`;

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
  plugins: [schoolcodeParquetPlugin(), voidPlugin(), voidReact({ react: { compiler: true } })],
});
