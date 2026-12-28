export type NormalizedRuleValue =
  | "allowed"
  | "conditional"
  | "restricted"
  | "prohibited"
  | "required"
  | "optional"
  | "unspecified";

export type GenderScope = "all" | "male" | "female" | "asymmetric";

export interface AttributeDefinitionSeed {
  key: string;
  label: string;
  category: string;
  categoryLabel: string;
  valueType: "enum" | "boolean" | "text";
  enumValues: Array<NormalizedRuleValue>;
  description: string;
  displayOrder: number;
  isComparable: boolean;
}

export const NORMALIZED_VALUE_META: Record<
  NormalizedRuleValue,
  { label: string; tone: "positive" | "warning" | "danger" | "neutral" }
> = {
  allowed: { label: "許可・自由", tone: "positive" },
  optional: { label: "選択可", tone: "positive" },
  conditional: { label: "条件付・届出制", tone: "warning" },
  restricted: { label: "制限あり", tone: "warning" },
  required: { label: "規定・義務あり", tone: "danger" },
  prohibited: { label: "禁止", tone: "danger" },
  unspecified: { label: "記載なし", tone: "neutral" },
};

export const GENDER_SCOPE_LABELS: Record<GenderScope, string> = {
  all: "共通",
  male: "男子規定",
  female: "女子規定",
  asymmetric: "男女別規定あり",
};

/**
 * 初期の構造化属性定義カタログ。
 * DB の attribute_definitions テーブルにシードされ、
 * マイグレーションなしで新しい項目を追加できる。
 */
export const DEFAULT_ATTRIBUTE_DEFINITIONS: ReadonlyArray<AttributeDefinitionSeed> = [
  {
    key: "uniform_policy",
    label: "制服",
    category: "appearance",
    categoryLabel: "服装・身だしなみ",
    valueType: "enum",
    enumValues: ["allowed", "optional", "required", "unspecified"],
    description: "制服の着用義務や私服・標準服の可否",
    displayOrder: 10,
    isComparable: true,
  },
  {
    key: "uniform_gender_choice",
    label: "スラックス・スカート選択",
    category: "appearance",
    categoryLabel: "服装・身だしなみ",
    valueType: "enum",
    enumValues: ["allowed", "conditional", "prohibited", "unspecified"],
    description: "性別によらずスラックス・スカート等を選択できるか",
    displayOrder: 20,
    isComparable: true,
  },
  {
    key: "socks",
    label: "靴下の指定",
    category: "appearance",
    categoryLabel: "服装・身だしなみ",
    valueType: "enum",
    enumValues: ["allowed", "restricted", "unspecified"],
    description: "靴下の色や丈・形状の指定の有無",
    displayOrder: 30,
    isComparable: true,
  },
  {
    key: "shoes",
    label: "靴の指定",
    category: "appearance",
    categoryLabel: "服装・身だしなみ",
    valueType: "enum",
    enumValues: ["allowed", "restricted", "required", "unspecified"],
    description: "通学靴の指定や色・種類の制限の有無",
    displayOrder: 35,
    isComparable: true,
  },
  {
    key: "outerwear",
    label: "防寒着・カーディガン",
    category: "appearance",
    categoryLabel: "服装・身だしなみ",
    valueType: "enum",
    enumValues: ["allowed", "restricted", "prohibited", "unspecified"],
    description: "コート・マフラー・カーディガン等の着用可否と色指定",
    displayOrder: 40,
    isComparable: true,
  },
  {
    key: "hair_dye",
    label: "髪染め・脱色",
    category: "hair_body",
    categoryLabel: "頭髪・化粧",
    valueType: "enum",
    enumValues: ["allowed", "conditional", "prohibited", "unspecified"],
    description: "染毛・脱色の可否",
    displayOrder: 50,
    isComparable: true,
  },
  {
    key: "hair_perm_style",
    label: "パーマ・髪型指定",
    category: "hair_body",
    categoryLabel: "頭髪・化粧",
    valueType: "enum",
    enumValues: ["allowed", "restricted", "prohibited", "unspecified"],
    description: "パーマ・整髪料・前髪や刈り上げ等の規定",
    displayOrder: 60,
    isComparable: true,
  },
  {
    key: "natural_hair_cert",
    label: "地毛届出・証明書",
    category: "hair_body",
    categoryLabel: "頭髪・化粧",
    valueType: "enum",
    enumValues: ["required", "optional", "prohibited", "unspecified"],
    description: "地毛が茶髪・くせ毛等の場合の届出制度の有無",
    displayOrder: 70,
    isComparable: true,
  },
  {
    key: "makeup_accessories",
    label: "化粧・ピアス・装飾品",
    category: "hair_body",
    categoryLabel: "頭髪・化粧",
    valueType: "enum",
    enumValues: ["allowed", "restricted", "prohibited", "unspecified"],
    description: "化粧・マニキュア・ピアス・アクセサリー等の規定",
    displayOrder: 80,
    isComparable: true,
  },
  {
    key: "smartphone",
    label: "スマホ持込・使用",
    category: "daily_life",
    categoryLabel: "校内生活・持ち物",
    valueType: "enum",
    enumValues: ["allowed", "conditional", "restricted", "prohibited", "unspecified"],
    description: "スマートフォン・携帯電話の持込や校内使用のルール",
    displayOrder: 90,
    isComparable: true,
  },
  {
    key: "part_time_job",
    label: "アルバイト",
    category: "out_of_school",
    categoryLabel: "校外生活・通学",
    valueType: "enum",
    enumValues: ["allowed", "conditional", "prohibited", "unspecified"],
    description: "アルバイトの可否・許可制・長期休業限定など",
    displayOrder: 100,
    isComparable: true,
  },
  {
    key: "motorcycle_license",
    label: "バイク・免許取得",
    category: "out_of_school",
    categoryLabel: "校外生活・通学",
    valueType: "enum",
    enumValues: ["allowed", "conditional", "prohibited", "unspecified"],
    description: "原付・二輪・四輪免許の取得や通学の可否",
    displayOrder: 110,
    isComparable: true,
  },
  {
    key: "bicycle_commute",
    label: "自転車通学",
    category: "out_of_school",
    categoryLabel: "校外生活・通学",
    valueType: "enum",
    enumValues: ["allowed", "conditional", "prohibited", "unspecified"],
    description: "自転車通学の許可制・ヘルメット・ステッカー規定など",
    displayOrder: 120,
    isComparable: true,
  },
  {
    key: "leaving_campus",
    label: "昼休み等の外出",
    category: "daily_life",
    categoryLabel: "校内生活・持ち物",
    valueType: "enum",
    enumValues: ["allowed", "conditional", "prohibited", "unspecified"],
    description: "登校後の校外外出や買い出しの可否",
    displayOrder: 130,
    isComparable: true,
  },
  {
    key: "disciplinary_measures",
    label: "指導・懲戒規定",
    category: "governance",
    categoryLabel: "指導・運用",
    valueType: "enum",
    enumValues: ["required", "restricted", "unspecified"],
    description: "特別指導・一時預かり・謹慎等の明記状況",
    displayOrder: 140,
    isComparable: true,
  },
] as const;

const NORMALIZED_VALUE_MAP = new Map<
  string,
  { label: string; tone: "positive" | "warning" | "danger" | "neutral" }
>(Object.entries(NORMALIZED_VALUE_META));

export function getNormalizedValueMeta(value: string) {
  return (
    NORMALIZED_VALUE_MAP.get(value) ?? {
      label: value,
      tone: "neutral" as const,
    }
  );
}
