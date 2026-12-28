import { defineHandler } from "void";
import { z } from "zod";
import { ingestFromKousokuOrg } from "../../../../src/server/ingest";

const ingestKousokuBody = z
  .object({
    url: z.string().url().optional(),
    prefecture: z.string().min(1).optional(),
    code: z.string().min(1).optional(),
  })
  .refine((v) => Boolean(v.url || (v.prefecture && v.code)), {
    message: "url または prefecture + code を指定してください",
  });

export const POST = defineHandler.withValidator({
  body: ingestKousokuBody,
})(async (c, { body }) => {
  try {
    const result = await ingestFromKousokuOrg(body);
    return c.json({ ok: true, ...result }, 201);
  } catch (error) {
    const message = error instanceof Error ? error.message : "取得に失敗しました";
    return c.json({ ok: false, error: message }, 502);
  }
});
