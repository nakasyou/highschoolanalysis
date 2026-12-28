import { defineHandler } from "void";
import { env } from "void/env";
import { z } from "zod";
import { ingestFromMinkou } from "../../../../src/server/ingest";

const ingestMinkouBody = z.object({
  minkouId: z.number().int().positive(),
  schoolCode: z.string().min(1).optional(),
  maxPages: z.number().int().min(1).max(10).optional(),
});

export const POST = defineHandler.withValidator({
  body: ingestMinkouBody,
})(async (c, { body }) => {
  try {
    const result = await ingestFromMinkou({
      minkouId: body.minkouId,
      schoolCode: body.schoolCode,
      maxPages: body.maxPages,
      sessionCookie: env.MINKOU_SESSION_COOKIE,
    });
    return c.json({ ok: true, ...result }, 201);
  } catch (error) {
    const message = error instanceof Error ? error.message : "取得に失敗しました";
    return c.json({ ok: false, error: message }, 502);
  }
});
