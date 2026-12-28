import { defineHandler } from "void";
import { buildOpenApiSpec } from "../../src/server/openapi";

export const GET = defineHandler((c) => {
  const origin = new URL(c.req.url).origin;
  return c.json(buildOpenApiSpec(origin));
});
