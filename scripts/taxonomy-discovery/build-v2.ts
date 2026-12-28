#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import process from "node:process";

export interface ScopeDimensionDef {
  id: string;
  label_ja: string;
  type: "enum" | "multi_label" | "boolean";
  values: Array<string>;
  lrml_if_predicates: Array<string>;
  description: string;
}

export const SCOPE_DIMENSIONS_V2: Array<ScopeDimensionDef> = [
  {
    id: "gender_scope",
    label_ja: "直接ジェンダー対象",
    type: "enum",
    values: ["all", "male", "female"],
    lrml_if_predicates: ["has_gender"],
    description:
      "条文の条件(if)に性別が直接明示されている場合のみ male/female。衣服条件(wear skirt等)はここに入れず garment_scope に分離する。",
  },
  {
    id: "garment_scope",
    label_ja: "衣服連動条件",
    type: "multi_label",
    values: [
      "skirt",
      "slacks",
      "blazer",
      "sailor",
      "gakuran",
      "sweater",
      "cardigan",
      "vest",
      "coat",
      "socks",
      "stockings",
      "summer_uniform",
      "winter_uniform",
    ],
    lrml_if_predicates: ["wear", "wearing", "wears"],
    description:
      "「スカート着用時は靴下白」「セーター着用時はブレザー必着」など、特定の衣服の着用を前提とする条件。",
  },
  {
    id: "uniform_type_scope",
    label_ja: "制服タイプ区分（ジェンダーフリー）",
    type: "enum",
    values: ["all", "type_a", "type_b", "skirt_type", "slacks_type"],
    lrml_if_predicates: ["has_uniform_type"],
    description: "男女別ではなくタイプA/B・スカート型/スラックス型で規定する学校の区分。",
  },
  {
    id: "grade_scope",
    label_ja: "学年対象",
    type: "enum",
    values: ["all", "grade_1", "grade_2", "grade_3", "grade_2_3"],
    lrml_if_predicates: ["has_grade"],
    description: "3年生特例（運転免許・就職活動・バイト解禁）や1年生制限など。",
  },
  {
    id: "course_group_scope",
    label_ja: "課程・所属対象",
    type: "enum",
    values: ["all", "full_time", "part_time", "correspondence", "club_activity", "dormitory"],
    lrml_if_predicates: ["in_group", "participates_in"],
    description: "全日制/定時制/通信制、部活動生、寮生などの所属による差異。",
  },
  {
    id: "season_scope",
    label_ja: "季節・衣替え期間",
    type: "enum",
    values: ["all", "summer", "winter", "transition"],
    lrml_if_predicates: [
      "is_summer_period",
      "is_winter_period",
      "is_transition_period",
      "is_summer_uniform_period",
      "is_winter_uniform_period",
      "date_between",
    ],
    description: "夏服期間・冬服期間・移行（併用）期間などの時期限定。",
  },
  {
    id: "context_scope",
    label_ja: "場面・時間帯",
    type: "multi_label",
    values: [
      "commute",
      "class",
      "exam",
      "ceremony",
      "lunch",
      "after_school",
      "night",
      "holiday",
      "long_vacation",
    ],
    lrml_if_predicates: ["during", "time_after", "time_before", "time_between"],
    description: "登下校・授業中・考査・式典・夜間（21時/22時以降等）などの場面・時間帯。",
  },
  {
    id: "location_scope",
    label_ja: "適用場所",
    type: "enum",
    values: [
      "all",
      "school",
      "school_building",
      "classroom",
      "gymnasium",
      "off_campus",
      "public_space",
    ],
    lrml_if_predicates: ["in_location"],
    description: "校内か校外（私生活領域）か、教室・体育館等の特定場所か。",
  },
  {
    id: "commute_mode_scope",
    label_ja: "通学手段",
    type: "enum",
    values: ["all", "bicycle", "moped", "motorcycle", "car", "public_transport", "walking"],
    lrml_if_predicates: ["commute_by", "commutes_by"],
    description: "自転車・原付・自動二輪・公共交通など通学手段に連動する条件。",
  },
  {
    id: "permission_gate",
    label_ja: "承認・同意ゲート",
    type: "enum",
    values: [
      "none",
      "notification_only",
      "guardian_consent",
      "staff_approval",
      "principal_approval",
    ],
    lrml_if_predicates: ["has_permission", "has_consent", "submit_form"],
    description: "届出のみ・保護者同意・担任/生徒指導許可・校長許可などの承認要件。",
  },
  {
    id: "socioeconomic_scope",
    label_ja: "経済的事情条件",
    type: "enum",
    values: ["none", "economic_hardship_only"],
    lrml_if_predicates: ["economic_hardship"],
    description: "「家庭の経済的事情によりやむを得ない場合のみ許可」等の例外的条件。",
  },
];

export const GENDER_ATTRIBUTION_MODEL = {
  description:
    "直接ジェンダー規定・性別による衣服強制・衣服連動規定・推論連鎖による間接ジェンダー効果を厳密に分離する4分類モデル。",
  categories: [
    {
      id: "none",
      label_ja: "ジェンダー中立",
      condition: "gender_scope == 'all' && garment_scope.length == 0",
    },
    {
      id: "direct_gender",
      label_ja: "直接ジェンダー規定",
      example: "女子は白靴下を着用すること",
      condition: "gender_scope in ['male','female'] && !isGarmentMandate(then)",
    },
    {
      id: "gender_garment_mandate",
      label_ja: "性別→衣服強制規定",
      example: "女子は指定スカートを着用すること",
      condition: "gender_scope in ['male','female'] && isGarmentMandate(then)",
    },
    {
      id: "garment_conditioned_only",
      label_ja: "純粋な衣服連動規定",
      example: "スカート着用時は白靴下とする（スラックス選択可・または性別不問）",
      condition: "gender_scope == 'all' && garment_scope.length > 0",
    },
    {
      id: "indirect_gender_derived",
      label_ja: "間接ジェンダー効果（推論連鎖）",
      example:
        "「女子はスカート（スラックス不可）」∧「スカート着用時は白靴下」⇒ 実質的に女子のみ白靴下義務",
      condition:
        "derived_at_school_level: exists r1(gender_garment_mandate: g -> item, without free alternative) && exists r2(garment_conditioned_only: item -> norm)",
    },
  ],
};

async function main() {
  const v1Raw = await readFile("data/taxonomy-discovery/taxonomy-v1.json", "utf8");
  const domains: unknown = JSON.parse(v1Raw);
  const v2 = {
    version: "jev-taxonomy/2.0",
    generatedAt: new Date().toISOString(),
    sourceDataset: {
      schoolsTotal: 1732,
      schoolsNonEmpty: 1701,
      rulesTotal: 321_976,
      lrmlProfile: "lrml-sr/2.0",
    },
    scopeDimensions: SCOPE_DIMENSIONS_V2,
    genderAttributionModel: GENDER_ATTRIBUTION_MODEL,
    domains,
  };
  const outPath = "data/taxonomy-discovery/taxonomy-v2.json";
  await writeFile(outPath, JSON.stringify(v2, null, 2), "utf8");
  process.stdout.write(
    `Wrote ${outPath} (scopeDimensions=${SCOPE_DIMENSIONS_V2.length}, genderAttribution=${GENDER_ATTRIBUTION_MODEL.categories.length})\n`,
  );
}

await main();
