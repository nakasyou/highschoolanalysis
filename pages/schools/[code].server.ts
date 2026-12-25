import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { getSchoolByCode, listAttributeDefinitions } from "../../src/server/schools";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async (c) => {
  const code = c.req.param("code") ?? "";
  const [school, attributes] = await Promise.all([
    getSchoolByCode(code),
    listAttributeDefinitions(),
  ]);

  if (!school) {
    c.status(404);
    return { school: null, attributes };
  }

  return { school, attributes };
});

export const head = defineHead<Props>((_c, props) => ({
  title: props.school ? `${props.school.name}の校則` : "学校が見つかりません",
}));
