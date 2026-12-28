import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parquetWriteBuffer } from "hyparquet-writer";
import { resolvePrefectureName } from "../src/lib/prefectures";
import { loadSchoolMetadataByCode } from "./build-schoolcode-parquet";
import { mapV3ToAttributes, type JevRecord } from "./jev-classify/map-v3";

const ATTRIBUTE_DEFINITIONS = [
  {
    key: "uniform_policy",
    label: "制服・服装",
    category: "appearance",
    category_label: "服装・身だしなみ",
    value_type: "enum",
    enum_values_json: '["allowed","optional","required","unspecified"]',
    description: "制服の着用義務や私服・標準服の可否",
    display_order: 10,
    is_comparable: 1,
  },
  {
    key: "uniform_gender_choice",
    label: "スラックス・スカート選択",
    category: "appearance",
    category_label: "服装・身だしなみ",
    value_type: "enum",
    enum_values_json: '["allowed","conditional","prohibited","unspecified"]',
    description: "性別によらずスラックス・スカート等を選択できるか",
    display_order: 20,
    is_comparable: 1,
  },
  {
    key: "gender_attribution",
    label: "男女別規定の構造",
    category: "appearance",
    category_label: "服装・身だしなみ",
    value_type: "enum",
    enum_values_json: '["allowed","conditional","restricted","unspecified"]',
    description: "直接男女別・性別による衣服強制・衣服連動・ジェンダーフリー選択制の区別",
    display_order: 25,
    is_comparable: 1,
  },
  {
    key: "socks_shoes",
    label: "靴下・靴の指定",
    category: "appearance",
    category_label: "服装・身だしなみ",
    value_type: "enum",
    enum_values_json: '["allowed","restricted","required","unspecified"]',
    description: "靴下・靴の色や形状の指定の有無",
    display_order: 30,
    is_comparable: 1,
  },
  {
    key: "socks",
    label: "靴下・タイツの指定",
    category: "appearance",
    category_label: "服装・身だしなみ",
    value_type: "enum",
    enum_values_json: '["allowed","restricted","required","unspecified"]',
    description: "靴下・ストッキング・タイツの色・柄・丈の指定",
    display_order: 31,
    is_comparable: 1,
  },
  {
    key: "shoes",
    label: "靴・上履きの指定",
    category: "appearance",
    category_label: "服装・身だしなみ",
    value_type: "enum",
    enum_values_json: '["allowed","restricted","required","unspecified"]',
    description: "通学靴・上履きの色・種類・指定品の規定",
    display_order: 32,
    is_comparable: 1,
  },
  {
    key: "outerwear",
    label: "防寒着・カーディガン",
    category: "appearance",
    category_label: "服装・身だしなみ",
    value_type: "enum",
    enum_values_json: '["allowed","restricted","prohibited","unspecified"]',
    description: "コート・マフラー・カーディガン等の着用可否と色指定",
    display_order: 40,
    is_comparable: 1,
  },
  {
    key: "hair_dye",
    label: "髪染め・脱色",
    category: "hair_body",
    category_label: "頭髪・化粧",
    value_type: "enum",
    enum_values_json: '["allowed","conditional","prohibited","unspecified"]',
    description: "染毛・脱色の可否",
    display_order: 50,
    is_comparable: 1,
  },
  {
    key: "hair_perm_style",
    label: "パーマ・髪型指定",
    category: "hair_body",
    category_label: "頭髪・化粧",
    value_type: "enum",
    enum_values_json: '["allowed","restricted","prohibited","unspecified"]',
    description: "パーマ・整髪料・前髪や刈り上げ等の規定",
    display_order: 60,
    is_comparable: 1,
  },
  {
    key: "natural_hair_cert",
    label: "地毛届出・証明書",
    category: "hair_body",
    category_label: "頭髪・化粧",
    value_type: "enum",
    enum_values_json: '["required","optional","prohibited","unspecified"]',
    description: "地毛が茶髪・くせ毛等の場合の届出制度の有無",
    display_order: 70,
    is_comparable: 1,
  },
  {
    key: "makeup_accessories",
    label: "化粧・ピアス・装飾品",
    category: "hair_body",
    category_label: "頭髪・化粧",
    value_type: "enum",
    enum_values_json: '["allowed","restricted","prohibited","unspecified"]',
    description: "化粧・マニキュア・ピアス・アクセサリー等の規定",
    display_order: 80,
    is_comparable: 1,
  },
  {
    key: "smartphone",
    label: "スマホ持込・使用",
    category: "daily_life",
    category_label: "校内生活・持ち物",
    value_type: "enum",
    enum_values_json: '["allowed","conditional","restricted","prohibited","unspecified"]',
    description: "スマートフォン・携帯電話の持込や校内使用のルール",
    display_order: 90,
    is_comparable: 1,
  },
  {
    key: "part_time_job",
    label: "アルバイト",
    category: "out_of_school",
    category_label: "校外生活・通学",
    value_type: "enum",
    enum_values_json: '["allowed","conditional","prohibited","unspecified"]',
    description: "アルバイトの可否・許可制・長期休業限定など",
    display_order: 100,
    is_comparable: 1,
  },
  {
    key: "motorcycle_license",
    label: "バイク・免許取得",
    category: "out_of_school",
    category_label: "校外生活・通学",
    value_type: "enum",
    enum_values_json: '["allowed","conditional","prohibited","unspecified"]',
    description: "原付・二輪・四輪免許の取得や通学の可否",
    display_order: 110,
    is_comparable: 1,
  },
  {
    key: "bicycle_commute",
    label: "自転車通学",
    category: "out_of_school",
    category_label: "校外生活・通学",
    value_type: "enum",
    enum_values_json: '["allowed","conditional","prohibited","unspecified"]',
    description: "自転車通学の許可制・ヘルメット・ステッカー規定など",
    display_order: 120,
    is_comparable: 1,
  },
  {
    key: "leaving_campus",
    label: "昼休み等の外出",
    category: "daily_life",
    category_label: "校内生活・持ち物",
    value_type: "enum",
    enum_values_json: '["allowed","conditional","prohibited","unspecified"]',
    description: "登校後の校外外出や買い出しの可否",
    display_order: 130,
    is_comparable: 1,
  },
  {
    key: "disciplinary_measures",
    label: "指導・懲戒規定",
    category: "governance",
    category_label: "指導・運用",
    value_type: "enum",
    enum_values_json: '["required","restricted","unspecified"]',
    description: "特別指導・一時預かり・謹慎等の明記状況",
    display_order: 140,
    is_comparable: 1,
  },
  {
    key: "smartphone_sanction",
    label: "スマホ違反時の制裁",
    category: "governance",
    category_label: "指導・運用",
    value_type: "enum",
    enum_values_json: '["conditional","restricted","prohibited","unspecified"]',
    description: "スマホ・携帯電話の校則違反に対する預かり・保護者引取・特別指導等",
    display_order: 145,
    is_comparable: 1,
  },
  {
    key: "appearance_sanction",
    label: "服装・頭髪違反時の制裁",
    category: "governance",
    category_label: "指導・運用",
    value_type: "enum",
    enum_values_json: '["conditional","restricted","prohibited","unspecified"]',
    description: "服装・頭髪・化粧違反に対する帰宅指導・再購入・没収・特別指導等",
    display_order: 150,
    is_comparable: 1,
  },
  {
    key: "exam_cheating_sanction",
    label: "考査不正時の制裁",
    category: "governance",
    category_label: "指導・運用",
    value_type: "enum",
    enum_values_json: '["restricted","prohibited","unspecified"]',
    description: "定期考査の不正行為に対する0点処分・停学・退学等",
    display_order: 155,
    is_comparable: 1,
  },
] as const;

const SCORE_KEYS = [
  ["meta__gender_gap_score", "gender_gap_score"],
  ["meta__privacy_intervention_score", "privacy_intervention_score"],
  ["meta__personal_life_intervention_score", "personal_life_intervention_score"],
  ["meta__body_modification_intervention_score", "body_modification_intervention_score"],
] as const;

function strCol<T extends Record<string, unknown>>(rows: Array<T>, key: keyof T): Array<string> {
  return rows.map((r) => (r[key] == null ? "" : String(r[key])));
}

function numCol<T extends Record<string, unknown>>(rows: Array<T>, key: keyof T): Array<number> {
  return rows.map((r) => (r[key] == null ? 0 : Number(r[key])));
}

function optNumCol<T extends Record<string, unknown>>(
  rows: Array<T>,
  key: keyof T,
): Array<number | null> {
  return rows.map((r) => (r[key] == null ? null : Number(r[key])));
}

export async function buildDatasetParquet(): Promise<void> {
  const scoredRoot = resolve("data/scored");
  const outDir = resolve("data/parquet");
  await mkdir(outDir, { recursive: true });

  const schoolDirs = (await readdir(scoredRoot, { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  const records: Array<{ code: string; date: string; rec: JevRecord }> = [];
  for (const code of schoolDirs) {
    const dirPath = resolve(scoredRoot, code);
    const files = (await readdir(dirPath))
      .filter((f) => /^v3-.*\.json$/.test(f))
      .sort((a, b) => b.localeCompare(a));
    if (files.length === 0) continue;
    const latest = files[0]!;
    const dateMatch = /^v3-(\d{8})/.exec(latest);
    const date = dateMatch
      ? `${dateMatch[1]!.slice(0, 4)}-${dateMatch[1]!.slice(4, 6)}-${dateMatch[1]!.slice(6, 8)}`
      : "2026-12-28";
    const rec = JSON.parse(await readFile(resolve(dirPath, latest), "utf8")) as JevRecord;
    records.push({ code, date, rec });
  }

  const schoolsRows: Array<Record<string, unknown>> = [];
  const sourceRows: Array<Record<string, unknown>> = [];
  const attrRows: Array<Record<string, unknown>> = [];
  const scoreRows: Array<Record<string, unknown>> = [];
  const clusterRows: Array<Record<string, unknown>> = [];

  let nextSchoolId = 1;
  let nextSourceId = 1;
  let nextAttrId = 1;
  let nextScoreId = 1;
  let nextClusterId = 1;

  const metadataByCode = await loadSchoolMetadataByCode();

  for (const { code, date, rec } of records) {
    const schoolId = nextSchoolId++;
    const sourceId = nextSourceId++;
    const pref = rec.prefecture || "unknown";
    const prefName = resolvePrefectureName(pref) || pref;
    const url = rec.url || `https://www.kousoku.org/${pref}/${code.toLowerCase()}/`;
    const meta = metadataByCode.get(code.toUpperCase());

    schoolsRows.push({
      id: schoolId,
      school_code: code,
      name: rec.schoolName,
      kana: meta?.kana ?? "",
      prefecture: pref,
      prefecture_name: prefName,
      municipality: meta?.municipality ?? "",
      owner_type: meta?.ownerType ?? "public",
      gender_type: meta?.genderType ?? "unknown",
      minkou_id: meta?.minkouId ?? null,
      kousoku_url: url,
      minkou_url: meta?.minkouUrl ?? "",
      created_at: date,
      updated_at: date,
    });

    sourceRows.push({
      id: sourceId,
      school_id: schoolId,
      source_type: "kousoku_org",
      source_url: url,
      external_id: code,
      title: `${rec.schoolName} 校則`,
      published_at: "",
      modified_at: "",
      storage_key: "",
      content_hash: "",
      text_length: rec.textLength ?? null,
      meta_json: "",
      fetched_at: date,
    });

    // Attributes
    const attrs = mapV3ToAttributes(rec);
    for (const attr of attrs) {
      attrRows.push({
        id: nextAttrId++,
        school_id: schoolId,
        attribute_key: attr.key,
        normalized_value: attr.normalizedValue,
        display_value: attr.displayValue,
        detail_summary: attr.detailSummary ?? "",
        gender_scope: attr.genderScope,
        source_id: sourceId,
        confidence: attr.confidence,
        extracted_by: `${rec.model}-v3`,
        updated_at: date,
      });
    }

    // Scores
    const subScores: Array<number> = [];
    for (const [ansKey, metric] of SCORE_KEYS) {
      const ans = rec.answers[ansKey];
      if (ans && ans.type === "score" && typeof ans.score === "number") {
        const val = Number((ans.score * 100).toFixed(2));
        subScores.push(val);
        scoreRows.push({
          id: nextScoreId++,
          school_id: schoolId,
          metric,
          version: "jev-v3",
          value: val,
          details_json: "",
          computed_at: date,
        });
      }
    }
    if (subScores.length > 0) {
      const avg = Number((subScores.reduce((sum, v) => sum + v, 0) / subScores.length).toFixed(2));
      scoreRows.push({
        id: nextScoreId++,
        school_id: schoolId,
        metric: "black_score",
        version: "jev-v3",
        value: avg,
        details_json: "",
        computed_at: date,
      });
    }

    // Clusters
    const activeLabels: Array<string> = [];
    for (const [k, v] of Object.entries(rec.answers)) {
      if (v.type === "noul" && v.noul >= 0.65) activeLabels.push(k);
      else if (v.type === "choice" && v.choice !== "not_mentioned" && v.confidence >= 0.65) {
        activeLabels.push(`${k}=${v.choice}`);
      }
    }
    const clusterId = activeLabels.includes("meta__has_gender_free_uniform_types")
      ? "gender_free"
      : activeLabels.includes("meta__has_direct_gender_rules")
        ? "gender_binary"
        : "general";
    clusterRows.push({
      id: nextClusterId++,
      school_id: schoolId,
      model_version: "jev-1.14.0-v3",
      cluster_id: clusterId,
      cluster_name:
        clusterId === "gender_free"
          ? "ジェンダーフリー制服導入校"
          : clusterId === "gender_binary"
            ? "男女別規定あり"
            : "標準・その他",
      labels_json: JSON.stringify(activeLabels),
      confidence: 1.0,
      metadata_json: "",
      assigned_at: date,
    });
  }

  async function writeParquet(
    name: string,
    columnData: Parameters<typeof parquetWriteBuffer>[0]["columnData"],
  ) {
    const buf = parquetWriteBuffer({ columnData });
    await writeFile(resolve(outDir, `${name}.parquet`), new Uint8Array(buf));
  }

  await Promise.all([
    writeParquet("schools", [
      { name: "id", data: numCol(schoolsRows, "id"), type: "INT32" },
      { name: "school_code", data: strCol(schoolsRows, "school_code"), type: "STRING" },
      { name: "name", data: strCol(schoolsRows, "name"), type: "STRING" },
      { name: "kana", data: strCol(schoolsRows, "kana"), type: "STRING" },
      { name: "prefecture", data: strCol(schoolsRows, "prefecture"), type: "STRING" },
      { name: "prefecture_name", data: strCol(schoolsRows, "prefecture_name"), type: "STRING" },
      { name: "municipality", data: strCol(schoolsRows, "municipality"), type: "STRING" },
      { name: "owner_type", data: strCol(schoolsRows, "owner_type"), type: "STRING" },
      { name: "gender_type", data: strCol(schoolsRows, "gender_type"), type: "STRING" },
      { name: "minkou_id", data: optNumCol(schoolsRows, "minkou_id"), type: "INT32" },
      { name: "kousoku_url", data: strCol(schoolsRows, "kousoku_url"), type: "STRING" },
      { name: "minkou_url", data: strCol(schoolsRows, "minkou_url"), type: "STRING" },
      { name: "created_at", data: strCol(schoolsRows, "created_at"), type: "STRING" },
      { name: "updated_at", data: strCol(schoolsRows, "updated_at"), type: "STRING" },
    ]),
    writeParquet("attribute_definitions", [
      { name: "key", data: strCol([...ATTRIBUTE_DEFINITIONS], "key"), type: "STRING" },
      { name: "label", data: strCol([...ATTRIBUTE_DEFINITIONS], "label"), type: "STRING" },
      { name: "category", data: strCol([...ATTRIBUTE_DEFINITIONS], "category"), type: "STRING" },
      {
        name: "category_label",
        data: strCol([...ATTRIBUTE_DEFINITIONS], "category_label"),
        type: "STRING",
      },
      {
        name: "value_type",
        data: strCol([...ATTRIBUTE_DEFINITIONS], "value_type"),
        type: "STRING",
      },
      {
        name: "enum_values_json",
        data: strCol([...ATTRIBUTE_DEFINITIONS], "enum_values_json"),
        type: "STRING",
      },
      {
        name: "description",
        data: strCol([...ATTRIBUTE_DEFINITIONS], "description"),
        type: "STRING",
      },
      {
        name: "display_order",
        data: numCol([...ATTRIBUTE_DEFINITIONS], "display_order"),
        type: "INT32",
      },
      {
        name: "is_comparable",
        data: numCol([...ATTRIBUTE_DEFINITIONS], "is_comparable"),
        type: "INT32",
      },
    ]),
    writeParquet("school_attributes", [
      { name: "id", data: numCol(attrRows, "id"), type: "INT32" },
      { name: "school_id", data: numCol(attrRows, "school_id"), type: "INT32" },
      { name: "attribute_key", data: strCol(attrRows, "attribute_key"), type: "STRING" },
      { name: "normalized_value", data: strCol(attrRows, "normalized_value"), type: "STRING" },
      { name: "display_value", data: strCol(attrRows, "display_value"), type: "STRING" },
      { name: "detail_summary", data: strCol(attrRows, "detail_summary"), type: "STRING" },
      { name: "gender_scope", data: strCol(attrRows, "gender_scope"), type: "STRING" },
      { name: "source_id", data: optNumCol(attrRows, "source_id"), type: "INT32" },
      { name: "confidence", data: strCol(attrRows, "confidence"), type: "STRING" },
      { name: "extracted_by", data: strCol(attrRows, "extracted_by"), type: "STRING" },
      { name: "updated_at", data: strCol(attrRows, "updated_at"), type: "STRING" },
    ]),
    writeParquet("school_scores", [
      { name: "id", data: numCol(scoreRows, "id"), type: "INT32" },
      { name: "school_id", data: numCol(scoreRows, "school_id"), type: "INT32" },
      { name: "metric", data: strCol(scoreRows, "metric"), type: "STRING" },
      { name: "version", data: strCol(scoreRows, "version"), type: "STRING" },
      { name: "value", data: numCol(scoreRows, "value"), type: "DOUBLE" },
      { name: "details_json", data: strCol(scoreRows, "details_json"), type: "STRING" },
      { name: "computed_at", data: strCol(scoreRows, "computed_at"), type: "STRING" },
    ]),
    writeParquet("school_clusters", [
      { name: "id", data: numCol(clusterRows, "id"), type: "INT32" },
      { name: "school_id", data: numCol(clusterRows, "school_id"), type: "INT32" },
      { name: "model_version", data: strCol(clusterRows, "model_version"), type: "STRING" },
      { name: "cluster_id", data: strCol(clusterRows, "cluster_id"), type: "STRING" },
      { name: "cluster_name", data: strCol(clusterRows, "cluster_name"), type: "STRING" },
      { name: "labels_json", data: strCol(clusterRows, "labels_json"), type: "STRING" },
      { name: "confidence", data: optNumCol(clusterRows, "confidence"), type: "DOUBLE" },
      { name: "metadata_json", data: strCol(clusterRows, "metadata_json"), type: "STRING" },
      { name: "assigned_at", data: strCol(clusterRows, "assigned_at"), type: "STRING" },
    ]),
    writeParquet("rule_sources", [
      { name: "id", data: numCol(sourceRows, "id"), type: "INT32" },
      { name: "school_id", data: numCol(sourceRows, "school_id"), type: "INT32" },
      { name: "source_type", data: strCol(sourceRows, "source_type"), type: "STRING" },
      { name: "source_url", data: strCol(sourceRows, "source_url"), type: "STRING" },
      { name: "external_id", data: strCol(sourceRows, "external_id"), type: "STRING" },
      { name: "title", data: strCol(sourceRows, "title"), type: "STRING" },
      { name: "published_at", data: strCol(sourceRows, "published_at"), type: "STRING" },
      { name: "modified_at", data: strCol(sourceRows, "modified_at"), type: "STRING" },
      { name: "storage_key", data: strCol(sourceRows, "storage_key"), type: "STRING" },
      { name: "content_hash", data: strCol(sourceRows, "content_hash"), type: "STRING" },
      { name: "text_length", data: optNumCol(sourceRows, "text_length"), type: "INT32" },
      { name: "meta_json", data: strCol(sourceRows, "meta_json"), type: "STRING" },
      { name: "fetched_at", data: strCol(sourceRows, "fetched_at"), type: "STRING" },
    ]),
  ]);
}
