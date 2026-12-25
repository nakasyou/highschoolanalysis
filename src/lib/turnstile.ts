export const TURNSTILE_TEST_SITE_KEY = "1x00000000000000000000AA";
export const TURNSTILE_TEST_SECRET_KEY = "1x0000000000000000000000000000000AA";

export interface TurnstileVerifyResult {
  success: boolean;
  errorCodes: Array<string>;
  hostname?: string;
}

/**
 * Cloudflare Turnstile のトークンをサーバー側で検証する。
 * 環境変数 TURNSTILE_SECRET_KEY が未設定の場合は、ローカル開発用に
 * Cloudflare 公式テストシークレットキーを使用する。
 */
export async function verifyTurnstileToken(params: {
  token: string;
  secretKey?: string;
  remoteIp?: string | null;
}): Promise<TurnstileVerifyResult> {
  const token = params.token.trim();
  if (!token) {
    return { success: false, errorCodes: ["missing-input-response"] };
  }

  const secret = params.secretKey?.trim() || TURNSTILE_TEST_SECRET_KEY;

  const formData = new URLSearchParams();
  formData.set("secret", secret);
  formData.set("response", token);
  if (params.remoteIp) {
    formData.set("remoteip", params.remoteIp);
  }

  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: formData.toString(),
  });

  if (!response.ok) {
    return { success: false, errorCodes: [`http-${response.status}`] };
  }

  const payload = await response.json<{
    success?: boolean;
    "error-codes"?: Array<string>;
    hostname?: string;
  }>();

  return {
    success: Boolean(payload.success),
    errorCodes: payload["error-codes"] ?? [],
    hostname: payload.hostname,
  };
}
