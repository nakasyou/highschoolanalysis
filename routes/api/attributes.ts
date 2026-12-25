import { defineHandler } from "void";
import { listAttributeDefinitions } from "../../src/server/schools";

export const GET = defineHandler(async () => {
  const definitions = await listAttributeDefinitions();
  return { attributes: definitions };
});
