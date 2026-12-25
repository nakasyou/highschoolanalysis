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

  const [allSchools, attributes] = await Promise.all([
    listSchools({ limit: 200 }),
    listAttributeDefinitions(),
  ]);

  const selectedCodes =
    requestedCodes.length > 0
      ? requestedCodes.filter((code) => allSchools.some((s) => s.schoolCode === code))
      : allSchools.slice(0, 3).map((s) => s.schoolCode);

  const schoolMap = new Map(allSchools.map((s) => [s.schoolCode, s]));
  const selectedSchools = selectedCodes
    .map((code) => schoolMap.get(code))
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

  return {
    selectedSchools,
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
