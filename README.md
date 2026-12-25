# highschoolanalysis

全国の高校の校則を項目別に構造化して比較できる Web アプリケーションの基盤。  
[Void](https://void.cloud) (Vite+ / React Pages / Drizzle D1 / R2) で構築しており、デプロイ先固有のバインディング ID をハードコードせず、ローカルおよび self-hosted `workerd` 環境で動作する構成としています。

## 設計方針

- **表示は構造化データのみ**: 公開画面 (`/`, `/compare`, `/schools/:code`) では校則の全文を表示せず、項目ごとに正規化した構造化属性と引用元リンク (`kousoku.org` / `minkou.jp`) のみを表示します。
- **原文と構造化データの分離**: 取得した校則全文・口コミ本文は R2 (`void/storage`) および分離テーブル (`rule_source_contents`) に保持し、API (`GET /api/schools/:code/sources`) 経由でのみ参照できます。
- **拡張に耐えるスキーマ設計**:
  - 構造化項目は `attribute_definitions` + `school_attributes` の構成とし、項目追加時にマイグレーション不要です。
  - 将来的な拡張を見据え、`school_scores` (指標名・バージョン・値・詳細 JSON)、`school_clusters` (クラスタ ID・ラベル)、`school_embeddings` (埋め込みベクトル参照) テーブルを用意しています (現時点では空)。

### 今後の方向性

本リポジトリは比較基盤の初期構築フェーズであり、今後は以下を展開する想定です:

1. 校則原文の構造化パイプライン拡充
2. 学校コード・項目・スコア範囲による構造化データへのアクセシビリティ強化
3. Jev による校則のクラスタリング・分類
4. ジェンダーギャップや身体・プライバシー介入など複数指標による「ブラック校則指数」の算出と可視化

## 構成

```
.
├── db/
│   ├── schema.ts                  # D1 (SQLite) スキーマ定義
│   ├── migrations/                # void db generate で生成した SQL マイグレーション
│   ├── seed.ts                    # 実在校 6 校分の構造化サンプルシード
│   └── seed-data/                 # kousoku.org から事前取得したサンプル原文
├── middleware/
│   └── 01.theme.ts                # テーマ適用用 SSR ヘッダスクリプト
├── pages/
│   ├── layout.tsx                 # 共通ヘッダ・フッタ
│   ├── index.tsx / .server.ts     # 学校一覧・検索・都道府県/項目フィルタ・比較選択
│   ├── compare.tsx / .server.ts   # 複数校の項目別比較マトリクス (最大 6 校・差分表示)
│   ├── schools/[code].tsx         # 学校別の構造化校則詳細・引用元リンク
│   └── submit.tsx / .server.ts    # 校則資料アップロードフォーム (Turnstile + R2)
├── routes/api/
│   ├── schools/index.ts           # GET /api/schools (検索・都道府県・項目・コード・将来スコア範囲)
│   ├── schools/[code]/index.ts    # GET /api/schools/:code (構造化データ)
│   ├── schools/[code]/sources.ts  # GET /api/schools/:code/sources (原文ソース取得)
│   ├── attributes.ts              # GET /api/attributes (属性定義カタログ)
│   ├── ingest/kousoku.ts          # POST /api/ingest/kousoku (kousoku.org 取得→R2/DB)
│   ├── ingest/minkou.ts           # POST /api/ingest/minkou (minkou.jp 取得→R2/DB)
│   └── submissions/index.ts       # GET/POST /api/submissions (Turnstile 検証→R2/DB)
├── src/
│   ├── components/                # 共通 UI (Radix UI / Lucide / TurnstileWidget)
│   ├── lib/
│   │   ├── attributes.ts          # 構造化属性定義・正規化値
│   │   ├── prefectures.ts         # 47 都道府県マスタ
│   │   ├── turnstile.ts           # Cloudflare Turnstile サーバー検証
│   │   └── scrapers/              # kousoku.org / minkou.jp クライアント (hsfind ベース)
│   └── server/                    # DB クエリ・データ取り込みロジック
├── scripts/
│   └── fetch-rules.ts             # ローカル実行用データ取得 CLI
├── env.ts                         # Void 環境変数スキーマ
├── void.config.ts                 # Void 設定
└── vite.config.ts                 # Vite+ / Oxlint / Oxfmt / React 設定
```

## セットアップと起動

### 前提条件

- Node.js `24.22+` または `26.12+` (`void` の動作要件)

### インストール・DB 初期化・起動

```bash
npm install
npx void db migrate
npx void db seed
npm run dev
```

起動後、ブラウザで `http://localhost:5173` を開きます。

- `/` — 学校一覧・検索・都道府県/項目フィルタ・比較選択
- `/compare` — 複数校の校則比較マトリクス (`?codes=D111210000469,D113299908105` 形式で共有可能)
- `/schools/:code` — 個別学校の構造化校則表示 (全文は表示せず引用元リンクのみ)
- `/submit` — 写真・PDF・その他資料の投稿フォーム (Cloudflare Turnstile + R2 保存)

### チェック・ビルド

```bash
npm run check   # フォーマット・Lint・型チェック (vp check)
npm run build   # 本番ビルド (vp build)
```

## 環境変数

環境変数は [`env.ts`](./env.ts) で定義されています。ローカル上書きが必要な場合はプロジェクトルートに `.env` を作成してください (Void の仕様上、`.env.example` や `.env.local` などの別ファイルは配置しません)。

| 変数名                    | 必須 | 既定値 / 説明                                                                                                                                                                        |
| ------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `VITE_TURNSTILE_SITE_KEY` | 任意 | Cloudflare Turnstile サイトキー。未設定時は公式のローカル開発用テストキー (`1x00000000000000000000AA` / 常時通過) を使用します。                                                     |
| `TURNSTILE_SECRET_KEY`    | 任意 | Cloudflare Turnstile シークレットキー。未設定時は公式のテストシークレットキー (`1x0000000000000000000000000000000AA`) にフォールバックします。本番では必ず実キーを設定してください。 |
| `MINKOU_SESSION_COOKIE`   | 任意 | `minkou.jp` のログイン済み `session` cookie 値。未設定でもピックアップ 5 件の口コミは取得可能です。                                                                                  |

ローカルで `.env` を作る場合の例:

```ini
VITE_TURNSTILE_SITE_KEY=1x00000000000000000000AA
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
# MINKOU_SESSION_COOKIE=
```

## データ取得方法

データ取得クライアントは `nakasyou/hsfind` の `packages/kousoku-org` と `packages/minkou` をベースに `src/lib/scrapers/` へ取り込んでいます。

### 1. API 経由で取得して R2 + DB に保存

dev サーバー起動中に以下を実行すると、取得した原文が R2 (`void/storage`) と DB に保存され、`GET /api/schools/:code/sources` から参照できるようになります。

```bash
# 全国校則一覧 (kousoku.org) から取得
curl -X POST http://localhost:5173/api/ingest/kousoku \
  -H 'Content-Type: application/json' \
  -d '{"prefecture":"saitama","code":"D111210000469"}'

# みんなの高校情報 (minkou.jp) から学校情報と口コミを取得
curl -X POST http://localhost:5173/api/ingest/minkou \
  -H 'Content-Type: application/json' \
  -d '{"minkouId":4017,"maxPages":2}'
```

### 2. CLI で JSONL として取得

```bash
# kousoku.org から単一校または都道府県別に取得
node scripts/fetch-rules.ts kousoku https://www.kousoku.org/saitama/d111210000469/
node scripts/fetch-rules.ts kousoku --prefecture saitama --limit 5 --out output/kousoku.jsonl

# minkou.jp から口コミを取得
node scripts/fetch-rules.ts minkou 4017 --max-pages 2 --out output/minkou-reviews.jsonl
```

### 3. 主な読み取り API

```bash
# 学校一覧・絞り込み
GET /api/schools?q=東京&prefecture=tokyo&attr_key=smartphone&attr_value=allowed
GET /api/schools?codes=D111210000469,D113299908105

# 学校別の構造化データ
GET /api/schools/D111210000469

# 原文ソース (R2 / DB から取得。UI には表示せず API 経由で提供)
GET /api/schools/D111210000469/sources

# 属性定義一覧
GET /api/attributes
```
