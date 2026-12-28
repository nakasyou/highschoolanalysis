import { defineHandler } from "void";
import { getDatabaseStats } from "../../src/server/schools";

export const GET = defineHandler(async () => {
  return getDatabaseStats();
});
