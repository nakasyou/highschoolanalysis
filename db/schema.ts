import { sql } from "void/db";
import { index, integer, real, sqliteTable, text, uniqueIndex } from "void/schema-d1";

/**
 * 学校マスタ。
 * kousoku.org の学校コード (例: D111210000469) を正規キーとし、
 * minkou.jp の school ID も紐付け可能。
 */
export const schools = sqliteTable(
  "schools",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    schoolCode: text("school_code").notNull().unique(),
    name: text("name").notNull(),
    kana: text("kana"),
    prefecture: text("prefecture").notNull(),
    prefectureName: text("prefecture_name").notNull(),
    municipality: text("municipality"),
    ownerType: text("owner_type").notNull().default("public"), // public | national | private
    genderType: text("gender_type").notNull().default("coeducational"), // coeducational | male | female
    minkouId: integer("minkou_id").unique(),
    kousokuUrl: text("kousoku_url"),
    minkouUrl: text("minkou_url"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index("idx_schools_prefecture").on(table.prefecture),
    index("idx_schools_name").on(table.name),
  ],
);

/**
 * 校則データソースのメタデータ。
 * 全文 (rule_source_contents / R2) と構造化属性 (school_attributes) を分離して管理する。
 */
export const ruleSources = sqliteTable(
  "rule_sources",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    schoolId: integer("school_id")
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    sourceType: text("source_type").notNull(), // kousoku_org | minkou_review | submission
    sourceUrl: text("source_url"),
    externalId: text("external_id"),
    title: text("title"),
    publishedAt: text("published_at"),
    modifiedAt: text("modified_at"),
    storageKey: text("storage_key"), // R2 (void/storage) に保存された原文 JSON/テキストのキー
    contentHash: text("content_hash"),
    textLength: integer("text_length"),
    metaJson: text("meta_json"), // minkou口コミスコアや投稿者区分などソース固有メタ情報
    fetchedAt: text("fetched_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index("idx_rule_sources_school_id").on(table.schoolId),
    index("idx_rule_sources_type").on(table.sourceType),
    uniqueIndex("uidx_rule_sources_school_ext").on(
      table.schoolId,
      table.sourceType,
      table.externalId,
    ),
  ],
);

/**
 * 取得した原文・セクション構造の DB 側保管テーブル (構造化属性と分離)。
 * 公開 UI では表示せず、ソース取得 API 経由でのみ参照する。
 * 大容量や実運用時は R2 (rule_sources.storage_key) を優先利用する。
 */
export const ruleSourceContents = sqliteTable("rule_source_contents", {
  sourceId: integer("source_id")
    .primaryKey()
    .references(() => ruleSources.id, { onDelete: "cascade" }),
  fullText: text("full_text").notNull(),
  sectionsJson: text("sections_json"),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(datetime('now'))`),
});

/**
 * 構造化校則属性の定義マスタ。
 * 項目が増えてもマイグレーションなしで追加できる設計。
 */
export const attributeDefinitions = sqliteTable(
  "attribute_definitions",
  {
    key: text("key").primaryKey(),
    label: text("label").notNull(),
    category: text("category").notNull(),
    categoryLabel: text("category_label").notNull(),
    valueType: text("value_type").notNull().default("enum"), // enum | boolean | text
    enumValuesJson: text("enum_values_json"),
    description: text("description"),
    displayOrder: integer("display_order").notNull().default(0),
    isComparable: integer("is_comparable").notNull().default(1),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index("idx_attr_defs_category_order").on(table.category, table.displayOrder)],
);

/**
 * 学校ごとの構造化校則属性値。
 * UI に表示する正規化データのみを保持し、原文引用は source_id 経由の URL リンクに限定する。
 */
export const schoolAttributes = sqliteTable(
  "school_attributes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    schoolId: integer("school_id")
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    attributeKey: text("attribute_key")
      .notNull()
      .references(() => attributeDefinitions.key, { onDelete: "cascade" }),
    normalizedValue: text("normalized_value").notNull(), // allowed | conditional | restricted | prohibited | required | optional | unspecified
    displayValue: text("display_value").notNull(),
    detailSummary: text("detail_summary"), // 短い構造化要約 (原文の転載ではない)
    genderScope: text("gender_scope").notNull().default("all"), // all | male | female | asymmetric
    sourceId: integer("source_id").references(() => ruleSources.id, { onDelete: "set null" }),
    confidence: text("confidence").notNull().default("verified"), // verified | extracted | estimated
    extractedBy: text("extracted_by"),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex("uidx_school_attributes_school_key").on(table.schoolId, table.attributeKey),
    index("idx_school_attributes_key_value").on(table.attributeKey, table.normalizedValue),
    index("idx_school_attributes_school").on(table.schoolId),
  ],
);

/**
 * 将来拡張用: 学校ごとの各種指標スコア (例: ブラック校則指数・ジェンダーギャップ等)。
 * metric + version でバージョン管理でき、指標が増えてもマイグレーション不要。
 */
export const schoolScores = sqliteTable(
  "school_scores",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    schoolId: integer("school_id")
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    metric: text("metric").notNull(),
    version: text("version").notNull(),
    value: real("value").notNull(),
    detailsJson: text("details_json"),
    computedAt: text("computed_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex("uidx_school_scores_school_metric_ver").on(
      table.schoolId,
      table.metric,
      table.version,
    ),
    index("idx_school_scores_metric_ver_value").on(table.metric, table.version, table.value),
  ],
);

/**
 * 将来拡張用: Jev によるクラスタリング・分類ラベル。
 */
export const schoolClusters = sqliteTable(
  "school_clusters",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    schoolId: integer("school_id")
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    modelVersion: text("model_version").notNull(),
    clusterId: text("cluster_id").notNull(),
    clusterName: text("cluster_name"),
    labelsJson: text("labels_json"),
    confidence: real("confidence"),
    metadataJson: text("metadata_json"),
    assignedAt: text("assigned_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex("uidx_school_clusters_school_model").on(table.schoolId, table.modelVersion),
    index("idx_school_clusters_model_cluster").on(table.modelVersion, table.clusterId),
  ],
);

/**
 * 将来拡張用: Jev 等で利用する埋め込みベクトル参照。
 * 小規模なら vector_json、大規模なら R2 の storage_key に格納できる。
 */
export const schoolEmbeddings = sqliteTable(
  "school_embeddings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    schoolId: integer("school_id")
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    sourceId: integer("source_id").references(() => ruleSources.id, { onDelete: "set null" }),
    modelVersion: text("model_version").notNull(),
    dimensions: integer("dimensions").notNull(),
    storageKey: text("storage_key"),
    vectorJson: text("vector_json"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex("uidx_school_embeddings_school_model").on(table.schoolId, table.modelVersion),
  ],
);

/**
 * ユーザーからの校則資料投稿メタデータ。
 * ファイル本体は R2 (void/storage) に保存し、メタデータのみを DB に記録する。
 */
export const ruleSubmissions = sqliteTable(
  "rule_submissions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    schoolName: text("school_name").notNull(),
    schoolCode: text("school_code"),
    prefecture: text("prefecture").notNull(),
    prefectureName: text("prefecture_name").notNull(),
    fileName: text("file_name").notNull(),
    fileType: text("file_type").notNull(),
    fileCategory: text("file_category").notNull(), // image | pdf | other
    fileSize: integer("file_size").notNull(),
    storageKey: text("storage_key").notNull(),
    note: text("note"),
    status: text("status").notNull().default("received"),
    submittedAt: text("submitted_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index("idx_rule_submissions_prefecture").on(table.prefecture),
    index("idx_rule_submissions_submitted_at").on(table.submittedAt),
  ],
);
