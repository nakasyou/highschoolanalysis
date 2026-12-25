import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { defineSeed } from "void/seed";
import { DEFAULT_ATTRIBUTE_DEFINITIONS } from "../src/lib/attributes";
import type { GenderScope, NormalizedRuleValue } from "../src/lib/attributes";
import type { KousokuSchoolRules } from "../src/lib/scrapers/kousoku-org";
import type {
  attributeDefinitions,
  ruleSourceContents,
  ruleSources,
  schoolAttributes,
  schools,
} from "./schema";

type SeedSchema = {
  attributeDefinitions: typeof attributeDefinitions;
  ruleSourceContents: typeof ruleSourceContents;
  ruleSources: typeof ruleSources;
  schoolAttributes: typeof schoolAttributes;
  schools: typeof schools;
};

interface SeedAttributeEntry {
  normalizedValue: NormalizedRuleValue;
  displayValue: string;
  detailSummary: string;
  genderScope?: GenderScope;
}

interface SeedSchoolSpec {
  schoolCode: string;
  name: string;
  kana: string;
  prefecture: string;
  prefectureName: string;
  municipality: string;
  ownerType: "public" | "national" | "private";
  genderType: "coeducational" | "male" | "female";
  attributes: Record<string, SeedAttributeEntry>;
}

const SAMPLE_SCHOOLS: ReadonlyArray<SeedSchoolSpec> = [
  {
    schoolCode: "D111210000469",
    name: "埼玉県立草加高等学校",
    kana: "さいたまけんりつそうかこうとうがっこう",
    prefecture: "saitama",
    prefectureName: "埼玉県",
    municipality: "草加市",
    ownerType: "public",
    genderType: "coeducational",
    attributes: {
      uniform_policy: {
        normalizedValue: "required",
        displayValue: "制服着用",
        detailSummary: "登下校含め指定制服。異装は正当な理由で要許可",
      },
      uniform_gender_choice: {
        normalizedValue: "allowed",
        displayValue: "スラックス選択可",
        detailSummary: "女子制服規定にスカート・ズボン双方の記載あり",
      },
      socks_shoes: {
        normalizedValue: "restricted",
        displayValue: "色指定あり",
        detailSummary: "靴下は黒・紺・グレー・白等の単色。靴は黒・茶等の短靴または運動靴",
      },
      outerwear: {
        normalizedValue: "restricted",
        displayValue: "色・種別制限",
        detailSummary: "コートは黒・紺の単色。ジャンパー・パーカー・派手な色柄不可",
      },
      hair_dye: {
        normalizedValue: "prohibited",
        displayValue: "禁止",
        detailSummary: "染色・脱色を禁止",
      },
      hair_perm_style: {
        normalizedValue: "prohibited",
        displayValue: "禁止",
        detailSummary: "パーマその他特殊な髪型を禁止",
      },
      natural_hair_cert: {
        normalizedValue: "unspecified",
        displayValue: "記載なし",
        detailSummary: "開示範囲(服装・頭髪規定)に記載なし",
      },
      makeup_accessories: {
        normalizedValue: "prohibited",
        displayValue: "禁止",
        detailSummary: "指輪・ピアス・ネックレス・マニキュア・化粧等を禁止",
      },
      smartphone: {
        normalizedValue: "unspecified",
        displayValue: "記載なし",
        detailSummary: "開示範囲(服装・頭髪規定)に記載なし",
      },
      part_time_job: {
        normalizedValue: "unspecified",
        displayValue: "記載なし",
        detailSummary: "開示範囲(服装・頭髪規定)に記載なし",
      },
      motorcycle_license: {
        normalizedValue: "unspecified",
        displayValue: "記載なし",
        detailSummary: "開示範囲(服装・頭髪規定)に記載なし",
      },
      bicycle_commute: {
        normalizedValue: "unspecified",
        displayValue: "記載なし",
        detailSummary: "開示範囲(服装・頭髪規定)に記載なし",
      },
      leaving_campus: {
        normalizedValue: "unspecified",
        displayValue: "記載なし",
        detailSummary: "開示範囲(服装・頭髪規定)に記載なし",
      },
      disciplinary_measures: {
        normalizedValue: "unspecified",
        displayValue: "記載なし",
        detailSummary: "開示範囲(服装・頭髪規定)に記載なし",
      },
    },
  },
  {
    schoolCode: "D113299908105",
    name: "東京都立秋留台高等学校",
    kana: "とうきょうとりつあきるだいこうとうがっこう",
    prefecture: "tokyo",
    prefectureName: "東京都",
    municipality: "あきる野市",
    ownerType: "public",
    genderType: "coeducational",
    attributes: {
      uniform_policy: {
        normalizedValue: "required",
        displayValue: "制服着用",
        detailSummary: "ブレザー指定・白ワイシャツ限定。異装は生徒手帳に保護者記入し担任へ",
      },
      uniform_gender_choice: {
        normalizedValue: "allowed",
        displayValue: "スラックス選択可",
        detailSummary: "女子はスカートまたはスラックス選択可(スラックス時はネクタイ)",
      },
      socks_shoes: {
        normalizedValue: "restricted",
        displayValue: "基本指定あり",
        detailSummary: "通学靴は革靴・運動シューズ基本。上履き等は指定品",
      },
      outerwear: {
        normalizedValue: "restricted",
        displayValue: "色・着用場所制限",
        detailSummary: "ベスト・セーターは濃紺・黒・グレー無地Vネック限定。授業中防寒着禁止",
      },
      hair_dye: {
        normalizedValue: "prohibited",
        displayValue: "禁止",
        detailSummary: "染色・脱色を禁止",
      },
      hair_perm_style: {
        normalizedValue: "prohibited",
        displayValue: "禁止",
        detailSummary: "パーマ・つけ毛・不自然な編み込み・刈り込みを禁止",
      },
      natural_hair_cert: {
        normalizedValue: "required",
        displayValue: "届出制",
        detailSummary: "生来直毛・黒髪でない場合は指導上の混乱防止のため担任へ届出",
      },
      makeup_accessories: {
        normalizedValue: "prohibited",
        displayValue: "禁止",
        detailSummary: "化粧・ピアス・ネックレス・派手な髪留め類を禁止",
      },
      smartphone: {
        normalizedValue: "restricted",
        displayValue: "授業前ロッカー施錠",
        detailSummary: "授業前にロッカーへ施錠保管。独自のSNSルールを規定",
      },
      part_time_job: {
        normalizedValue: "conditional",
        displayValue: "原則禁止(保護者承諾)",
        detailSummary: "原則不許可。やむを得ない場合は保護者の承諾が必要",
      },
      motorcycle_license: {
        normalizedValue: "prohibited",
        displayValue: "通学禁止",
        detailSummary: "自動車・オートバイでの登下校(同乗含む)を禁止",
      },
      bicycle_commute: {
        normalizedValue: "conditional",
        displayValue: "届出制",
        detailSummary: "希望時は生活指導部へ願い出",
      },
      leaving_campus: {
        normalizedValue: "conditional",
        displayValue: "原則禁止(要許可)",
        detailSummary: "登校後の校外外出は禁止。必要時は担任等の許可を受ける",
      },
      disciplinary_measures: {
        normalizedValue: "required",
        displayValue: "厳重指導あり",
        detailSummary: "授業態度(赤態度)・バイク登校・SNSトラブル等を厳重指導対象と明記",
      },
    },
  },
  {
    schoolCode: "D113299910101",
    name: "東京都立若葉総合高等学校",
    kana: "とうきょうとりつわかばそうごうこうとうがっこう",
    prefecture: "tokyo",
    prefectureName: "東京都",
    municipality: "稲城市",
    ownerType: "public",
    genderType: "coeducational",
    attributes: {
      uniform_policy: {
        normalizedValue: "required",
        displayValue: "制服着用",
        detailSummary: "通常服・夏季服(前後2週間移行期間)。異装や改造は不可",
      },
      uniform_gender_choice: {
        normalizedValue: "unspecified",
        displayValue: "記載なし",
        detailSummary: "女子スカート丈(膝中心)規定あり。スラックス選択の明記なし",
        genderScope: "asymmetric",
      },
      socks_shoes: {
        normalizedValue: "allowed",
        displayValue: "色指定なし",
        detailSummary: "上履き指定のみ。通学靴・靴下の色指定の記載なし",
      },
      outerwear: {
        normalizedValue: "restricted",
        displayValue: "色・形状制限",
        detailSummary: "白・黒・濃紺・グレー・茶・ベージュ無地Vネック可(ブレザー常時着用)",
      },
      hair_dye: {
        normalizedValue: "prohibited",
        displayValue: "禁止",
        detailSummary: "染色等の加工を禁止",
      },
      hair_perm_style: {
        normalizedValue: "prohibited",
        displayValue: "禁止",
        detailSummary: "パーマ等の加工を禁止",
      },
      natural_hair_cert: {
        normalizedValue: "unspecified",
        displayValue: "記載なし",
        detailSummary: "地毛届出に関する記載なし",
      },
      makeup_accessories: {
        normalizedValue: "prohibited",
        displayValue: "禁止",
        detailSummary: "化粧(マニキュア・色付きリップ含む)・ピアス・装飾品を禁止",
      },
      smartphone: {
        normalizedValue: "allowed",
        displayValue: "授業・考査中以外可",
        detailSummary: "授業・集会・考査中は電源OFFで鞄収納。その他は時と場合を考えて使用可",
      },
      part_time_job: {
        normalizedValue: "conditional",
        displayValue: "原則禁止(届出許可制)",
        detailSummary: "原則禁止。やむを得ない事情はアルバイト届を提出し許可を得る",
      },
      motorcycle_license: {
        normalizedValue: "prohibited",
        displayValue: "通学禁止",
        detailSummary: "バイク(原付含む)通学・同乗を禁止",
      },
      bicycle_commute: {
        normalizedValue: "conditional",
        displayValue: "届出・ステッカー制",
        detailSummary: "届出許可制・登録ステッカー貼付・ヘルメット極力着用",
      },
      leaving_campus: {
        normalizedValue: "conditional",
        displayValue: "無断外出禁止(要許可)",
        detailSummary: "やむを得ない外出はホームルーム担任へ願い出て許可",
      },
      disciplinary_measures: {
        normalizedValue: "required",
        displayValue: "特別指導あり",
        detailSummary: "無断外出・バイク登校・SNS不当書き込み等を特別指導対象と明記",
      },
    },
  },
  {
    schoolCode: "D101220600053",
    name: "北海道阿寒高等学校",
    kana: "ほっかいどうあかんこうとうがっこう",
    prefecture: "hokkaido",
    prefectureName: "北海道",
    municipality: "釧路市",
    ownerType: "public",
    genderType: "coeducational",
    attributes: {
      uniform_policy: {
        normalizedValue: "required",
        displayValue: "制服着用",
        detailSummary: "正装・冬服・夏服の3種。異装時は指定ジャージ着用＋異装届",
      },
      uniform_gender_choice: {
        normalizedValue: "conditional",
        displayValue: "正装以外で可",
        detailSummary: "女子スラックス(任意購入)は正装時以外なら通年着用可",
        genderScope: "asymmetric",
      },
      socks_shoes: {
        normalizedValue: "restricted",
        displayValue: "女子靴下指定あり",
        detailSummary: "女子正装は紺ハイソックス。タイツは黒/紺/肌色無地。華美な靴不可",
        genderScope: "asymmetric",
      },
      outerwear: {
        normalizedValue: "prohibited",
        displayValue: "カーディガン不可",
        detailSummary: "ブレザー下へのカーディガン・ジャージ着用不可。授業中コート不可",
      },
      hair_dye: {
        normalizedValue: "prohibited",
        displayValue: "禁止",
        detailSummary: "染色・脱色を禁止",
      },
      hair_perm_style: {
        normalizedValue: "prohibited",
        displayValue: "禁止",
        detailSummary: "パーマ等を禁止",
      },
      natural_hair_cert: {
        normalizedValue: "unspecified",
        displayValue: "記載なし",
        detailSummary: "地毛届出に関する記載なし",
      },
      makeup_accessories: {
        normalizedValue: "prohibited",
        displayValue: "禁止",
        detailSummary: "装飾品・化粧品(色付きリップ)・カラーコンタクトを禁止",
      },
      smartphone: {
        normalizedValue: "restricted",
        displayValue: "校内電源OFF",
        detailSummary: "持込可。始業時から終業時まで必ず電源を切る",
      },
      part_time_job: {
        normalizedValue: "conditional",
        displayValue: "届出許可制",
        detailSummary: "保護者同意＋事前届出制。21時まで・試験前禁止・成績不振者は原則不可",
      },
      motorcycle_license: {
        normalizedValue: "prohibited",
        displayValue: "通学禁止",
        detailSummary: "自動車・オートバイ運転での通学を禁止",
      },
      bicycle_commute: {
        normalizedValue: "conditional",
        displayValue: "許可制",
        detailSummary: "自転車通学は許可制(条件は別途規定)",
      },
      leaving_campus: {
        normalizedValue: "conditional",
        displayValue: "原則禁止(要許可)",
        detailSummary: "放課後まで校地外禁止。担任と生徒指導部長の許可で可",
      },
      disciplinary_measures: {
        normalizedValue: "required",
        displayValue: "指導規定あり",
        detailSummary: "アルバイト規定の条件を満たさない場合等は指導対象",
      },
    },
  },
  {
    schoolCode: "D114240110013",
    name: "神奈川県立愛川高等学校",
    kana: "かながわけんりつあいかわこうとうがっこう",
    prefecture: "kanagawa",
    prefectureName: "神奈川県",
    municipality: "愛甲郡愛川町",
    ownerType: "public",
    genderType: "coeducational",
    attributes: {
      uniform_policy: {
        normalizedValue: "required",
        displayValue: "制服着用",
        detailSummary: "11〜4月は上着・ネクタイ/リボン必須(忘れると再登校指導)。5〜10月は省略可",
      },
      uniform_gender_choice: {
        normalizedValue: "allowed",
        displayValue: "スラックス選択可",
        detailSummary: "スラックス着用時はネクタイ、スカート着用時はリボンと明記",
      },
      socks_shoes: {
        normalizedValue: "unspecified",
        displayValue: "記載なし",
        detailSummary: "靴下・通学靴の細則記載なし",
      },
      outerwear: {
        normalizedValue: "allowed",
        displayValue: "単色ワンポイント可",
        detailSummary: "白/黒/紺/茶/グレー/ベージュの単色カーディガン・セーター・ベスト可",
      },
      hair_dye: {
        normalizedValue: "prohibited",
        displayValue: "禁止",
        detailSummary: "染髪・脱色のほか色落ちやアイロン等の傷みによる茶髪も不可",
      },
      hair_perm_style: {
        normalizedValue: "unspecified",
        displayValue: "記載なし",
        detailSummary: "パーマ細則の明記なし",
      },
      natural_hair_cert: {
        normalizedValue: "unspecified",
        displayValue: "記載なし",
        detailSummary: "地毛届出に関する記載なし",
      },
      makeup_accessories: {
        normalizedValue: "prohibited",
        displayValue: "禁止(授業中確認)",
        detailSummary: "ピアス(透明ピアス含む)禁止・授業中にチェックを実施",
      },
      smartphone: {
        normalizedValue: "restricted",
        displayValue: "授業中禁止(預かり)",
        detailSummary: "授業中の机上配置禁止。無断使用は放課後まで預かり指導",
      },
      part_time_job: {
        normalizedValue: "conditional",
        displayValue: "原則禁止(届出制)",
        detailSummary: "原則禁止。経済的理由等は保護者承認のうえ担任へアルバイト届",
      },
      motorcycle_license: {
        normalizedValue: "prohibited",
        displayValue: "一切禁止(特別指導)",
        detailSummary: "バイク登下校・周辺駐輪・走行・送迎すべて禁止(特別指導対象)",
      },
      bicycle_commute: {
        normalizedValue: "allowed",
        displayValue: "利用可",
        detailSummary: "二人乗り・ながら運転等禁止の上で利用可",
      },
      leaving_campus: {
        normalizedValue: "unspecified",
        displayValue: "記載なし",
        detailSummary: "昼休み外出の明記なし(早退は担任許可＋帰宅後電話連絡)",
      },
      disciplinary_measures: {
        normalizedValue: "required",
        displayValue: "特別指導・再登校指導",
        detailSummary: "制服忘れ再登校指導・携帯預かり指導・回数による特別指導あり",
      },
    },
  },
  {
    schoolCode: "D140213000039",
    name: "福岡県立香住丘高等学校",
    kana: "ふくおかけんりつかすみがおかこうとうがっこう",
    prefecture: "fukuoka",
    prefectureName: "福岡県",
    municipality: "福岡市東区",
    ownerType: "public",
    genderType: "coeducational",
    attributes: {
      uniform_policy: {
        normalizedValue: "required",
        displayValue: "制服着用",
        detailSummary:
          "学校指定制服・加工禁止。女子インナー色(白/黒/灰/ベージュ)やスカート膝丈規定",
        genderScope: "asymmetric",
      },
      uniform_gender_choice: {
        normalizedValue: "prohibited",
        displayValue: "スカート規定のみ",
        detailSummary: "女子はスカート丈規定のみでスラックス選択の記載なし",
        genderScope: "asymmetric",
      },
      socks_shoes: {
        normalizedValue: "restricted",
        displayValue: "男女別で細部指定",
        detailSummary: "靴下は男子スニーカー可・女子不可。靴は白基調運動靴(女子は黒ローファー可)",
        genderScope: "asymmetric",
      },
      outerwear: {
        normalizedValue: "restricted",
        displayValue: "要許可・男女差あり",
        detailSummary:
          "コート黒/紺・事前許可制・校内不可。ひざかけ原則禁止。指定カーディガンは女子のみ",
        genderScope: "asymmetric",
      },
      hair_dye: {
        normalizedValue: "prohibited",
        displayValue: "禁止",
        detailSummary: "染色・脱色・ドライヤー/アイロンによる変色を禁止",
      },
      hair_perm_style: {
        normalizedValue: "prohibited",
        displayValue: "男女別で厳格指定",
        detailSummary: "男子は目/耳/襟にかからない等、女子は肩超え結髪・縮毛矯正不可・ゴム色指定",
        genderScope: "asymmetric",
      },
      natural_hair_cert: {
        normalizedValue: "unspecified",
        displayValue: "記載なし",
        detailSummary: "地毛届出に関する記載なし",
      },
      makeup_accessories: {
        normalizedValue: "prohibited",
        displayValue: "禁止",
        detailSummary: "眉そり・眉抜き・化粧・色付きリップ・アイプチ・カラコン・ピアス禁止",
        genderScope: "asymmetric",
      },
      smartphone: {
        normalizedValue: "restricted",
        displayValue: "不要品・運転中禁止",
        detailSummary: "不要物品持込禁止。自転車乗車中の携帯電話使用禁止",
      },
      part_time_job: {
        normalizedValue: "conditional",
        displayValue: "原則禁止(協議許可)",
        detailSummary: "原則禁止。特別事情がある場合は協議の上許可",
      },
      motorcycle_license: {
        normalizedValue: "conditional",
        displayValue: "原則禁止(3年2月〜協議)",
        detailSummary: "免許取得は原則禁止。3年2月以降の進路決定者は申請協議、無許可は特別指導",
      },
      bicycle_commute: {
        normalizedValue: "conditional",
        displayValue: "許可制(2km以上・保険)",
        detailSummary: "通学距離2km以上・任意保険加入・2箇所施錠・ステッカー貼付等",
      },
      leaving_campus: {
        normalizedValue: "conditional",
        displayValue: "要許可(外出許可証)",
        detailSummary: "担任の許可を得て外出許可証を携行",
      },
      disciplinary_measures: {
        normalizedValue: "required",
        displayValue: "特別指導あり",
        detailSummary: "無許可免許取得・交通違反等は特別指導、違反時は自転車許可取消",
      },
    },
  },
];

function isKousokuSample(item: unknown): item is KousokuSchoolRules {
  return (
    typeof item === "object" &&
    item !== null &&
    "code" in item &&
    typeof item.code === "string" &&
    "text" in item &&
    typeof item.text === "string"
  );
}

export default defineSeed<SeedSchema>(async ({ db, schema }) => {
  // 1. 属性定義カタログを投入
  await db.insert(schema.attributeDefinitions).values(
    DEFAULT_ATTRIBUTE_DEFINITIONS.map((def) => ({
      key: def.key,
      label: def.label,
      category: def.category,
      categoryLabel: def.categoryLabel,
      valueType: def.valueType,
      enumValuesJson: JSON.stringify(def.enumValues),
      description: def.description,
      displayOrder: def.displayOrder,
      isComparable: def.isComparable ? 1 : 0,
    })),
  );

  // 2. kousoku.org から事前取得した実在校の原文サンプルを読み込む
  const samplePath = resolve(process.cwd(), "db/seed-data/kousoku-samples.json");
  const parsed: unknown = JSON.parse(await readFile(samplePath, "utf8"));
  const rawSamples = Array.isArray(parsed) ? parsed.filter(isKousokuSample) : [];
  const sampleByCode = new Map(rawSamples.map((r) => [r.code.toUpperCase(), r]));

  for (const spec of SAMPLE_SCHOOLS) {
    const raw = sampleByCode.get(spec.schoolCode);
    const kousokuUrl =
      raw?.url ?? `https://www.kousoku.org/${spec.prefecture}/${spec.schoolCode.toLowerCase()}/`;

    const [insertedSchool] = await db
      .insert(schema.schools)
      .values({
        schoolCode: spec.schoolCode,
        name: spec.name,
        kana: spec.kana,
        prefecture: spec.prefecture,
        prefectureName: spec.prefectureName,
        municipality: spec.municipality,
        ownerType: spec.ownerType,
        genderType: spec.genderType,
        kousokuUrl,
      })
      .returning({ id: schema.schools.id });

    if (!insertedSchool) {
      continue;
    }

    // 3. 原文ソースメタデータ & 分離保管テーブルへ投入 (UI では表示せず API 経由のみ)
    const [insertedSource] = await db
      .insert(schema.ruleSources)
      .values({
        schoolId: insertedSchool.id,
        sourceType: "kousoku_org",
        sourceUrl: kousokuUrl,
        externalId: spec.schoolCode,
        title: raw?.title ?? `【${spec.prefectureName}】${spec.name}の校則`,
        publishedAt: raw?.publishedAt ?? null,
        modifiedAt: raw?.modifiedAt ?? null,
        textLength: raw?.text.length ?? 0,
      })
      .returning({ id: schema.ruleSources.id });

    if (insertedSource && raw) {
      await db.insert(schema.ruleSourceContents).values({
        sourceId: insertedSource.id,
        fullText: raw.text,
        sectionsJson: JSON.stringify(raw.sections),
      });
    }

    // 4. 構造化属性を投入
    const attrRows = Object.entries(spec.attributes).map(([key, entry]) => ({
      schoolId: insertedSchool.id,
      attributeKey: key,
      normalizedValue: entry.normalizedValue,
      displayValue: entry.displayValue,
      detailSummary: entry.detailSummary,
      genderScope: entry.genderScope ?? "all",
      sourceId: insertedSource?.id ?? null,
      confidence: "verified",
      extractedBy: "seed-kousoku-org",
    }));

    if (attrRows.length > 0) {
      await db.insert(schema.schoolAttributes).values(attrRows);
    }
  }
});
