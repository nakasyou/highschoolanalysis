import { defineHandler } from "void";
import { env } from "void/env";
import { createSubmissionSessionToken } from "../../../../src/lib/submission-session";
import { verifyTurnstileToken } from "../../../../src/lib/turnstile";

export const POST = defineHandler(async (c) => {
  const body = await c.req.json<{
    schoolName?: string;
    turnstileToken?: string;
  }>();

  const schoolName = typeof body.schoolName === "string" ? body.schoolName.trim() : "";
  const turnstileToken = typeof body.turnstileToken === "string" ? body.turnstileToken : "";

  if (!schoolName) {
    return c.json({ ok: false, error: "学校名を入力してください", field: "schoolName" }, 400);
  }

  const remoteIp =
    c.req.header("CF-Connecting-IP") ??
    c.req.header("X-Real-IP") ??
    c.req.header("X-Forwarded-For")?.split(",")[0]?.trim();

  const verify = await verifyTurnstileToken({
    token: turnstileToken,
    secretKey: env.TURNSTILE_SECRET_KEY,
    remoteIp,
  });
  if (!verify.success) {
    return c.json(
      {
        ok: false,
        error: "人間確認 (Turnstile) に失敗しました。もう一度お試しください。",
        field: "turnstile",
        codes: verify.errorCodes,
      },
      400,
    );
  }

  const sessionToken = await createSubmissionSessionToken(
    schoolName,
    env.TURNSTILE_SECRET_KEY ?? "",
  );
  return c.json({ ok: true, sessionToken }, 200);
});
