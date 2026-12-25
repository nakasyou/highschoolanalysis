import { defineEnv, string } from "void/env";

/**
 * Turnstile の既定値は Cloudflare 公式のローカル開発用テストキー (常時通過)。
 * 本番運用時は .env または void secret put で実キーを設定すること。
 */
export default defineEnv({
  VITE_TURNSTILE_SITE_KEY: string().default("1x00000000000000000000AA"),
  TURNSTILE_SECRET_KEY: string().optional(),
  MINKOU_SESSION_COOKIE: string().optional(),
});
