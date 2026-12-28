import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { listAttributeDefinitions, listSchools } from "../src/server/schools";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async (c) => {
  const codesRaw = c.req.query("codes") ?? "";
  const requestedCodes = codesRaw
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean)
    .slice(0, 6);

  const [allSchools, requestedSchools, attributes] = await Promise.all([
    listSchools({ limit: 200 }),
    requestedCodes.length > 0
      ? listSchools({ codes: requestedCodes, limit: 6 })
      : Promise.resolve([]),
    listAttributeDefinitions(),
  ]);

  return {
    selectedSchools: requestedSchools,
    allSchools: allSchools.map((s) => ({
      schoolCode: s.schoolCode,
      name: s.name,
      prefectureName: s.prefectureName,
    })),
    attributes,
  };
});

export const head = defineHead(() => ({
  title: "校則を比較",
}));
