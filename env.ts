import { defineEnv, string } from "void/env";

/**
 * Turnstile の既定値は Cloudflare 公式のローカル開発用テストキー (常時通過)。
 * 本番運用時はサーバー実行時の環境変数 (.env または void secret put) で実キーを設定すること。
 * VITE_ プレフィックスを付けると Void がビルド時のクライアント定数として埋め込み、
 * 本番実行時の環境変数を無視してしまうため、サーバー専用キーとして定義する。
 */
export default defineEnv({
  TURNSTILE_SITE_KEY: string().default("1x00000000000000000000AA"),
  TURNSTILE_SECRET_KEY: string().optional(),
  MINKOU_SESSION_COOKIE: string().optional(),
});
