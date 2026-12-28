import { defineHandler } from "void";

export const GET = defineHandler(async () => {
  return { ok: true, service: "highschoolanalysis" };
});
