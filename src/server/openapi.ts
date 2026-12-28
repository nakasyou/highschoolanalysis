export function buildOpenApiSpec(serverUrl: string) {
  return {
    openapi: "3.1.0",
    info: {
      title: "High School Analysis API",
      version: "1.0.0",
      description:
        "全国の高校の校則を項目別に構造化して検索・比較・分析できるデータベースの公開 REST API 仕様書です。",
    },
    servers: [
      {
        url: serverUrl,
        description: "Current server",
      },
    ],
    tags: [
      { name: "Schools", description: "学校マスタの検索・一覧・詳細・属性・スコア・ソース取得" },
      { name: "Compare", description: "複数校の校則属性・スコア比較" },
      { name: "Analytics", description: "スコアランキング・都道府県サマリー・全体統計" },
      { name: "Attributes", description: "構造化校則属性の定義マスタ" },
      { name: "Submissions", description: "ユーザーからの校則資料投稿" },
      { name: "Ingest", description: "外部ソース (kousoku.org / minkou.jp) からのデータ取り込み" },
    ],
    paths: {
      "/api/schools": {
        get: {
          tags: ["Schools"],
          summary: "学校一覧の取得・絞り込み",
          description:
            "キーワード、都道府県、構造化属性、学校コード一覧、スコア範囲などで学校一覧を絞り込み取得します。",
          parameters: [
            {
              name: "q",
              in: "query",
              description: "学校名・かな・学校コード・市区町村などの部分一致検索",
              schema: { type: "string" },
            },
            {
              name: "prefecture",
              in: "query",
              description: "都道府県スラッグ (例: tokyo, osaka)",
              schema: { type: "string" },
            },
            {
              name: "attr_key",
              in: "query",
              description: "絞り込み対象の属性キー (例: hair_dye, smartphone)",
              schema: { type: "string" },
            },
            {
              name: "attr_value",
              in: "query",
              description: "絞り込み対象の正規化属性値 (例: allowed, prohibited)",
              schema: { type: "string" },
            },
            {
              name: "codes",
              in: "query",
              description: "学校コードのカンマ区切りリスト",
              schema: { type: "string" },
            },
            {
              name: "metric",
              in: "query",
              description: "スコア絞り込み対象の指標名 (例: black_score)",
              schema: { type: "string" },
            },
            {
              name: "min_score",
              in: "query",
              description: "スコア下限値 (metric 指定時に有効)",
              schema: { type: "number" },
            },
            {
              name: "max_score",
              in: "query",
              description: "スコア上限値 (metric 指定時に有効)",
              schema: { type: "number" },
            },
            {
              name: "limit",
              in: "query",
              description: "取得件数上限 (デフォルト: 100)",
              schema: { type: "integer", default: 100, minimum: 1, maximum: 500 },
            },
            {
              name: "offset",
              in: "query",
              description: "取得開始位置 (デフォルト: 0)",
              schema: { type: "integer", default: 0, minimum: 0 },
            },
          ],
          responses: {
            "200": {
              description: "学校一覧",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["count", "schools"],
                    properties: {
                      count: { type: "integer" },
                      schools: {
                        type: "array",
                        items: { $ref: "#/components/schemas/SchoolWithAttributes" },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      "/api/schools/search": {
        get: {
          tags: ["Schools"],
          summary: "学校マスタのオートコンプリート検索",
          description: "文部科学省学校コードマスタ (Parquet) から学校名・コードで高速検索します。",
          parameters: [
            {
              name: "q",
              in: "query",
              description: "検索クエリ (学校名・コード等)",
              schema: { type: "string" },
            },
            {
              name: "limit",
              in: "query",
              description: "取得件数上限 (デフォルト: 8)",
              schema: { type: "integer", default: 8, minimum: 1, maximum: 50 },
            },
            {
              name: "include_closed",
              in: "query",
              description: "廃校を含める場合は true",
              schema: { type: "boolean", default: false },
            },
          ],
          responses: {
            "200": {
              description: "検索結果",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["count", "schools"],
                    properties: {
                      count: { type: "integer" },
                      schools: {
                        type: "array",
                        items: { $ref: "#/components/schemas/ParquetSchoolItem" },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      "/api/schools/{code}": {
        get: {
          tags: ["Schools"],
          summary: "学校詳細の取得",
          description:
            "指定した学校コードの学校情報、構造化校則属性、引用ソース、スコア、クラスタ情報を取得します。",
          parameters: [
            {
              name: "code",
              in: "path",
              required: true,
              description: "学校コード (例: D111210000469)",
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": {
              description: "学校詳細",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["school"],
                    properties: {
                      school: { $ref: "#/components/schemas/SchoolWithAttributes" },
                    },
                  },
                },
              },
            },
            "404": { $ref: "#/components/responses/NotFound" },
          },
        },
      },
      "/api/schools/{code}/attributes": {
        get: {
          tags: ["Schools"],
          summary: "学校の構造化校則属性一覧を取得",
          description:
            "指定した学校の構造化校則属性を配列で取得します。カテゴリや属性キーでの絞り込みが可能です。",
          parameters: [
            {
              name: "code",
              in: "path",
              required: true,
              description: "学校コード",
              schema: { type: "string" },
            },
            {
              name: "category",
              in: "query",
              description: "属性カテゴリで絞り込み",
              schema: { type: "string" },
            },
            {
              name: "key",
              in: "query",
              description: "特定の属性キーで絞り込み",
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": {
              description: "構造化校則属性一覧",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["schoolCode", "schoolName", "count", "attributes"],
                    properties: {
                      schoolCode: { type: "string" },
                      schoolName: { type: "string" },
                      count: { type: "integer" },
                      attributes: {
                        type: "array",
                        items: { $ref: "#/components/schemas/StructuredAttributeItem" },
                      },
                    },
                  },
                },
              },
            },
            "404": { $ref: "#/components/responses/NotFound" },
          },
        },
      },
      "/api/schools/{code}/scores": {
        get: {
          tags: ["Schools"],
          summary: "学校のスコア一覧を取得",
          description: "指定した学校の各種指標スコア (black_score 等) を取得します。",
          parameters: [
            {
              name: "code",
              in: "path",
              required: true,
              description: "学校コード",
              schema: { type: "string" },
            },
            {
              name: "metric",
              in: "query",
              description: "特定の指標名で絞り込み",
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": {
              description: "スコア一覧",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["schoolCode", "schoolName", "count", "scores"],
                    properties: {
                      schoolCode: { type: "string" },
                      schoolName: { type: "string" },
                      count: { type: "integer" },
                      scores: {
                        type: "array",
                        items: { $ref: "#/components/schemas/SchoolScoreItem" },
                      },
                    },
                  },
                },
              },
            },
            "404": { $ref: "#/components/responses/NotFound" },
          },
        },
      },
      "/api/schools/{code}/sources": {
        get: {
          tags: ["Schools"],
          summary: "学校の校則ソース全文・セクションを取得",
          description: "取得済み校則ソースのメタデータ、全文テキスト、構造化セクションを返します。",
          parameters: [
            {
              name: "code",
              in: "path",
              required: true,
              description: "学校コード",
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": {
              description: "校則ソース一覧",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["schoolCode", "schoolName", "sources"],
                    properties: {
                      schoolCode: { type: "string" },
                      schoolName: { type: "string" },
                      sources: {
                        type: "array",
                        items: { $ref: "#/components/schemas/RuleSourceWithText" },
                      },
                    },
                  },
                },
              },
            },
            "404": { $ref: "#/components/responses/NotFound" },
          },
        },
      },
      "/api/compare": {
        get: {
          tags: ["Compare"],
          summary: "複数校の校則を比較",
          description:
            "最大10校の学校コードをカンマ区切りで指定し、比較可能な属性定義と各校のデータをまとめて取得します。",
          parameters: [
            {
              name: "codes",
              in: "query",
              required: true,
              description: "比較対象の学校コード (カンマ区切り、最大10件)",
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": {
              description: "比較データ",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: [
                      "requestedCodes",
                      "notFoundCodes",
                      "schools",
                      "attributeDefinitions",
                    ],
                    properties: {
                      requestedCodes: { type: "array", items: { type: "string" } },
                      notFoundCodes: { type: "array", items: { type: "string" } },
                      schools: {
                        type: "array",
                        items: { $ref: "#/components/schemas/SchoolWithAttributes" },
                      },
                      attributeDefinitions: {
                        type: "array",
                        items: { $ref: "#/components/schemas/AttributeDefinition" },
                      },
                    },
                  },
                },
              },
            },
            "400": { $ref: "#/components/responses/BadRequest" },
          },
        },
      },
      "/api/attributes": {
        get: {
          tags: ["Attributes"],
          summary: "構造化校則属性の定義マスタを取得",
          responses: {
            "200": {
              description: "属性定義一覧",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["attributes"],
                    properties: {
                      attributes: {
                        type: "array",
                        items: { $ref: "#/components/schemas/AttributeDefinition" },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      "/api/prefectures": {
        get: {
          tags: ["Analytics"],
          summary: "都道府県別の登録学校数サマリーを取得",
          responses: {
            "200": {
              description: "都道府県サマリー",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["count", "prefectures"],
                    properties: {
                      count: { type: "integer" },
                      prefectures: {
                        type: "array",
                        items: {
                          type: "object",
                          required: ["slug", "name", "count"],
                          properties: {
                            slug: { type: "string" },
                            name: { type: "string" },
                            count: { type: "integer" },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      "/api/stats": {
        get: {
          tags: ["Analytics"],
          summary: "データベース全体の統計情報を取得",
          description:
            "登録学校数、都道府県数、ソース数、スコア統計、属性別の値分布などを返します。",
          responses: {
            "200": {
              description: "全体統計情報",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/DatabaseStats" },
                },
              },
            },
          },
        },
      },
      "/api/scores": {
        get: {
          tags: ["Analytics"],
          summary: "スコアランキング・サジェスト検索",
          description:
            "指定指標のランキング一覧、または mode=suggest による順位付きサジェスト検索を行います。",
          parameters: [
            {
              name: "metric",
              in: "query",
              description: "指標名 (デフォルト: black_score)",
              schema: { type: "string", default: "black_score" },
            },
            {
              name: "mode",
              in: "query",
              description: "suggest を指定すると順位付きサジェスト結果を返す",
              schema: { type: "string", enum: ["suggest"] },
            },
            {
              name: "q",
              in: "query",
              description: "学校名・コード等の絞り込みクエリ",
              schema: { type: "string" },
            },
            {
              name: "limit",
              in: "query",
              description: "取得件数上限",
              schema: { type: "integer", default: 50, minimum: 1, maximum: 200 },
            },
            {
              name: "offset",
              in: "query",
              description: "取得開始位置",
              schema: { type: "integer", default: 0, minimum: 0 },
            },
          ],
          responses: {
            "200": {
              description: "スコアランキングまたはサジェスト結果",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      metric: { type: "string" },
                      total: { type: "integer" },
                      offset: { type: "integer" },
                      limit: { type: "integer" },
                      hasMore: { type: "boolean" },
                      items: {
                        type: "array",
                        items: { $ref: "#/components/schemas/ScoreRankingItem" },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      "/api/submissions": {
        get: {
          tags: ["Submissions"],
          summary: "最近の校則資料投稿一覧を取得",
          responses: {
            "200": {
              description: "投稿一覧 (最新50件)",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["submissions"],
                    properties: {
                      submissions: {
                        type: "array",
                        items: { $ref: "#/components/schemas/SubmissionSummary" },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        post: {
          tags: ["Submissions"],
          summary: "校則資料ファイルを投稿",
          description:
            "multipart/form-data で校則画像・PDF等をアップロードします。Turnstile トークンまたはセッショントークンが必要です。",
          requestBody: {
            required: true,
            content: {
              "multipart/form-data": {
                schema: {
                  type: "object",
                  required: ["schoolName", "files"],
                  properties: {
                    schoolName: { type: "string", description: "学校名" },
                    note: { type: "string", description: "補足メモ (最大500文字)" },
                    sessionToken: { type: "string", description: "事前取得したセッショントークン" },
                    turnstileToken: {
                      type: "string",
                      description: "Cloudflare Turnstile トークン",
                    },
                    files: {
                      type: "array",
                      items: { type: "string", format: "binary" },
                    },
                  },
                },
              },
            },
          },
          responses: {
            "201": {
              description: "投稿完了",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      ok: { type: "boolean" },
                      submission: { $ref: "#/components/schemas/SubmissionSummary" },
                      submissions: {
                        type: "array",
                        items: { $ref: "#/components/schemas/SubmissionSummary" },
                      },
                    },
                  },
                },
              },
            },
            "400": { $ref: "#/components/responses/BadRequest" },
          },
        },
      },
      "/api/submissions/session": {
        post: {
          tags: ["Submissions"],
          summary: "投稿用セッショントークンを発行",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["schoolName", "turnstileToken"],
                  properties: {
                    schoolName: { type: "string" },
                    turnstileToken: { type: "string" },
                  },
                },
              },
            },
          },
          responses: {
            "200": {
              description: "セッショントークン発行成功",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["ok", "sessionToken"],
                    properties: {
                      ok: { type: "boolean" },
                      sessionToken: { type: "string" },
                    },
                  },
                },
              },
            },
            "400": { $ref: "#/components/responses/BadRequest" },
          },
        },
      },
      "/api/ingest/kousoku": {
        post: {
          tags: ["Ingest"],
          summary: "kousoku.org から校則データを取り込む",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    url: { type: "string", format: "uri" },
                    prefecture: { type: "string" },
                    code: { type: "string" },
                  },
                },
              },
            },
          },
          responses: {
            "201": {
              description: "取り込み成功",
              content: {
                "application/json": {
                  schema: { type: "object", additionalProperties: true },
                },
              },
            },
            "502": { description: "外部サイトからの取得失敗" },
          },
        },
      },
      "/api/ingest/minkou": {
        post: {
          tags: ["Ingest"],
          summary: "minkou.jp から口コミ・校則データを取り込む",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["minkouId"],
                  properties: {
                    minkouId: { type: "integer", minimum: 1 },
                    schoolCode: { type: "string" },
                    maxPages: { type: "integer", minimum: 1, maximum: 10 },
                  },
                },
              },
            },
          },
          responses: {
            "201": {
              description: "取り込み成功",
              content: {
                "application/json": {
                  schema: { type: "object", additionalProperties: true },
                },
              },
            },
            "502": { description: "外部サイトからの取得失敗" },
          },
        },
      },
    },
    components: {
      responses: {
        BadRequest: {
          description: "不正なリクエスト",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  ok: { type: "boolean" },
                  error: { type: "string" },
                  field: { type: "string" },
                },
              },
            },
          },
        },
        NotFound: {
          description: "対象リソースが見つかりません",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  error: { type: "string" },
                },
              },
            },
          },
        },
      },
      schemas: {
        AttributeDefinition: {
          type: "object",
          required: [
            "key",
            "label",
            "category",
            "categoryLabel",
            "valueType",
            "enumValues",
            "displayOrder",
            "isComparable",
          ],
          properties: {
            key: { type: "string" },
            label: { type: "string" },
            category: { type: "string" },
            categoryLabel: { type: "string" },
            valueType: { type: "string", enum: ["enum", "boolean", "text"] },
            enumValues: { type: "array", items: { type: "string" } },
            description: { type: ["string", "null"] },
            displayOrder: { type: "integer" },
            isComparable: { type: "boolean" },
          },
        },
        StructuredAttributeItem: {
          type: "object",
          required: [
            "key",
            "normalizedValue",
            "displayValue",
            "genderScope",
            "confidence",
            "updatedAt",
          ],
          properties: {
            key: { type: "string" },
            normalizedValue: { type: "string" },
            displayValue: { type: "string" },
            detailSummary: { type: ["string", "null"] },
            genderScope: { type: "string", enum: ["all", "male", "female", "asymmetric"] },
            confidence: { type: "string", enum: ["verified", "extracted", "estimated"] },
            sourceId: { type: ["integer", "null"] },
            sourceUrl: { type: ["string", "null"] },
            sourceType: { type: ["string", "null"] },
            updatedAt: { type: "string" },
          },
        },
        CitationSource: {
          type: "object",
          required: ["id", "sourceType", "fetchedAt"],
          properties: {
            id: { type: "integer" },
            sourceType: { type: "string" },
            sourceUrl: { type: ["string", "null"] },
            title: { type: ["string", "null"] },
            publishedAt: { type: ["string", "null"] },
            modifiedAt: { type: ["string", "null"] },
            fetchedAt: { type: "string" },
            textLength: { type: ["integer", "null"] },
          },
        },
        SchoolScoreItem: {
          type: "object",
          required: ["metric", "version", "value", "computedAt"],
          properties: {
            metric: { type: "string" },
            version: { type: "string" },
            value: { type: "number" },
            details: {},
            computedAt: { type: "string" },
          },
        },
        SchoolClusterItem: {
          type: "object",
          required: ["modelVersion", "clusterId", "labels", "assignedAt"],
          properties: {
            modelVersion: { type: "string" },
            clusterId: { type: "string" },
            clusterName: { type: ["string", "null"] },
            labels: { type: "array", items: { type: "string" } },
            confidence: { type: ["number", "null"] },
            assignedAt: { type: "string" },
          },
        },
        SchoolWithAttributes: {
          type: "object",
          required: [
            "id",
            "schoolCode",
            "name",
            "prefecture",
            "prefectureName",
            "ownerType",
            "genderType",
            "attributes",
            "citations",
            "scores",
            "clusters",
          ],
          properties: {
            id: { type: "integer" },
            schoolCode: { type: "string" },
            name: { type: "string" },
            kana: { type: ["string", "null"] },
            prefecture: { type: "string" },
            prefectureName: { type: "string" },
            municipality: { type: ["string", "null"] },
            address: { type: ["string", "null"] },
            ownerType: { type: "string", enum: ["public", "national", "private"] },
            genderType: { type: "string", enum: ["coeducational", "male", "female"] },
            minkouId: { type: ["integer", "null"] },
            kousokuUrl: { type: ["string", "null"] },
            minkouUrl: { type: ["string", "null"] },
            attributes: {
              type: "object",
              additionalProperties: { $ref: "#/components/schemas/StructuredAttributeItem" },
            },
            citations: {
              type: "array",
              items: { $ref: "#/components/schemas/CitationSource" },
            },
            scores: {
              type: "array",
              items: { $ref: "#/components/schemas/SchoolScoreItem" },
            },
            clusters: {
              type: "array",
              items: { $ref: "#/components/schemas/SchoolClusterItem" },
            },
          },
        },
        ParquetSchoolItem: {
          type: "object",
          properties: {
            schoolCode: { type: "string" },
            name: { type: "string" },
            prefecture: { type: "string" },
            prefectureName: { type: "string" },
            address: { type: ["string", "null"] },
            closed: { type: "boolean" },
          },
        },
        RuleSourceWithText: {
          type: "object",
          properties: {
            id: { type: "integer" },
            sourceType: { type: "string" },
            sourceUrl: { type: ["string", "null"] },
            externalId: { type: ["string", "null"] },
            title: { type: ["string", "null"] },
            publishedAt: { type: ["string", "null"] },
            modifiedAt: { type: ["string", "null"] },
            fetchedAt: { type: "string" },
            storageKey: { type: ["string", "null"] },
            textLength: { type: ["integer", "null"] },
            meta: {},
            fullText: { type: ["string", "null"] },
            sections: {},
          },
        },
        ScoreRankingItem: {
          type: "object",
          required: ["schoolCode", "name", "prefectureName", "value"],
          properties: {
            schoolCode: { type: "string" },
            name: { type: "string" },
            prefectureName: { type: "string" },
            value: { type: "number" },
            rank: { type: "integer" },
          },
        },
        DatabaseStats: {
          type: "object",
          required: [
            "totalSchools",
            "totalPrefectures",
            "totalSources",
            "totalAttributes",
            "totalAttributeDefinitions",
            "totalScores",
            "availableMetrics",
            "attributeDistributions",
          ],
          properties: {
            totalSchools: { type: "integer" },
            totalPrefectures: { type: "integer" },
            totalSources: { type: "integer" },
            totalAttributes: { type: "integer" },
            totalAttributeDefinitions: { type: "integer" },
            totalScores: { type: "integer" },
            availableMetrics: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  metric: { type: "string" },
                  count: { type: "integer" },
                  avg: { type: "number" },
                  min: { type: "number" },
                  max: { type: "number" },
                },
              },
            },
            attributeDistributions: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  key: { type: "string" },
                  label: { type: "string" },
                  category: { type: "string" },
                  categoryLabel: { type: "string" },
                  counts: {
                    type: "object",
                    additionalProperties: { type: "integer" },
                  },
                  total: { type: "integer" },
                },
              },
            },
          },
        },
        SubmissionSummary: {
          type: "object",
          properties: {
            id: { type: "integer" },
            schoolName: { type: "string" },
            schoolCode: { type: ["string", "null"] },
            prefecture: { type: "string" },
            prefectureName: { type: "string" },
            fileName: { type: "string" },
            fileType: { type: "string" },
            fileCategory: { type: "string", enum: ["image", "pdf", "other"] },
            fileSize: { type: "integer" },
            status: { type: "string" },
            submittedAt: { type: "string" },
          },
        },
      },
    },
  };
}
