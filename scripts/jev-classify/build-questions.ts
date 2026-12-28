import { readFile } from "node:fs/promises";

interface TaxonomySubtype {
  axis_id: string;
  axis_value: string;
  label_ja: string;
}

interface TaxonomyAxis {
  id: string;
  label_ja: string;
  type: string;
  values?: Array<string>;
  description?: string;
}

interface TaxonomyDomain {
  domain: string;
  axes: Array<TaxonomyAxis>;
  subtypes: Array<TaxonomySubtype>;
}

interface TaxonomyV2 {
  domains: Array<TaxonomyDomain>;
}

export type JevQuestion =
  | { type: "noul"; instructions: string }
  | { type: "choice"; instructions: string; criteria: Record<string, string> };

const COMMON_VALUE_JA: Record<string, string> = {
  not_mentioned: "校則に記載なし",
  no_rule: "規定なし",
  no_specific_rule: "特段の規定なし",
  none_stated: "記載なし",
  not_required_or_not_mentioned: "不要または記載なし",
  no_power_rule: "電源規定なし",
  no_storage_rule: "保管規定なし",
  no_appearance_standard: "外見基準なし",
  prohibited: "禁止",
  permitted: "許可",
  required: "義務",
  optional: "任意",
  yes: "あり",
  no: "なし",
};

function isTaxonomyV2(v: unknown): v is TaxonomyV2 {
  return Boolean(v && typeof v === "object" && "domains" in v && Array.isArray(v.domains));
}

export async function buildJevQuestionsV2(
  taxonomyPath = "data/taxonomy-discovery/taxonomy-v2.json",
): Promise<Record<string, JevQuestion>> {
  const raw = await readFile(taxonomyPath, "utf8");
  const parsed: unknown = JSON.parse(raw);
  if (!isTaxonomyV2(parsed)) {
    throw new Error(`Invalid taxonomy-v2 at ${taxonomyPath}`);
  }

  const questions: Record<string, JevQuestion> = {};

  for (const dom of parsed.domains) {
    const domPrefix = dom.domain.replace(/[・／/]/g, "_");
    // Map (axis_id, axis_value) -> Japanese label(s) from subtypes
    const labelMap = new Map<string, Array<string>>();
    for (const st of dom.subtypes) {
      const k = `${st.axis_id}::${st.axis_value}`;
      const arr = labelMap.get(k) ?? [];
      if (arr.length < 2 && !arr.includes(st.label_ja)) {
        arr.push(st.label_ja);
      }
      labelMap.set(k, arr);
    }

    for (const ax of dom.axes) {
      const qKey = `${domPrefix}__${ax.id}`;
      if (ax.type === "boolean") {
        questions[qKey] = {
          type: "noul",
          instructions: `[${dom.domain}] ${ax.label_ja}`,
        };
      } else {
        const vals = Array.isArray(ax.values) && ax.values.length > 0 ? ax.values : ["yes", "no"];
        const criteria: Record<string, string> = {};
        for (const v of vals) {
          const vStr = String(v);
          const jaLabels = labelMap.get(`${ax.id}::${vStr}`);
          criteria[vStr] = jaLabels?.length
            ? jaLabels.join(" / ")
            : (COMMON_VALUE_JA[vStr] ?? vStr.replace(/_/g, " "));
        }
        if (!("not_mentioned" in criteria)) {
          criteria.not_mentioned = "校則に記載なし";
        }
        questions[qKey] = {
          type: "choice",
          instructions: `[${dom.domain}] ${ax.label_ja}`,
          criteria,
        };
      }
    }
  }

  // Orthogonal gender attribution & scope meta questions
  questions.meta__has_direct_gender_rules = {
    type: "noul",
    instructions: "男子・女子という性別を直接条件にして異なる規定（靴下・髪型・下着等）を設けているか",
  };
  questions.meta__has_gender_garment_mandate = {
    type: "noul",
    instructions: "性別によって特定の制服アイテム（例: 女子はスカート、男子はズボン）を強制しているか",
  };
  questions.meta__has_garment_conditioned_rules = {
    type: "noul",
    instructions: "性別ではなく特定衣服の着用を条件とした規定（例: スカート着用時は白靴下）があるか",
  };
  questions.meta__has_gender_free_uniform_types = {
    type: "noul",
    instructions: "男女別ではなくタイプA/Bやスカート型/スラックス型など性別不問の選択制制服があるか",
  };

  // Sanction presence (10 noul questions)
  questions.sanction__has_expulsion = { type: "noul", instructions: "懲戒・制裁として「退学」の規定があるか" };
  questions.sanction__has_suspension = { type: "noul", instructions: "懲戒・制裁として「停学」の規定があるか" };
  questions.sanction__has_reprimand = { type: "noul", instructions: "懲戒・制裁として「訓告」の規定があるか" };
  questions.sanction__has_confinement_or_separate_room = {
    type: "noul",
    instructions: "懲戒・制裁として「謹慎」「自宅謹慎・自宅待機」「別室指導」の規定があるか",
  };
  questions.sanction__has_special_guidance = {
    type: "noul",
    instructions: "懲戒・制裁として「特別指導」の規定があるか",
  };
  questions.sanction__has_confiscation = {
    type: "noul",
    instructions: "違反物の「没収」「一時預かり」の規定があるか",
  };
  questions.sanction__has_reflection_or_service = {
    type: "noul",
    instructions: "違反時の「反省文・始末書」や「奉仕・清掃指導」の規定があるか",
  };
  questions.sanction__has_guardian_summon = {
    type: "noul",
    instructions: "違反時の「保護者召還・来校要請・面談」の規定があるか",
  };
  questions.sanction__has_permission_revocation = {
    type: "noul",
    instructions: "違反時の「許可取消・利用停止」（自転車・バイク・アルバイト等）の規定があるか",
  };
  questions.sanction__has_compensation = {
    type: "noul",
    instructions: "破損・汚損時の「弁償・賠償」の規定があるか",
  };

  // Violation -> Sanction mapping (6 choice questions)
  questions.sanction_by_violation__smartphone = {
    type: "choice",
    instructions: "スマートフォン・携帯電話の違反に対して科される罰・制裁はどれか",
    criteria: {
      not_mentioned: "記載なし",
      guidance_or_warning: "注意・指導のみ",
      same_day_confiscation: "当日返却の一時預かり・没収",
      fixed_days_or_guardian_pickup: "一定期間預かり・保護者引き取り",
      special_guidance_or_suspension: "特別指導・謹慎・停学等の懲戒",
    },
  };
  questions.sanction_by_violation__appearance_uniform_hair = {
    type: "choice",
    instructions: "服装・頭髪・化粧・装飾品の違反に対して科される罰・制裁はどれか",
    criteria: {
      not_mentioned: "記載なし",
      guidance_or_correction: "注意・是正指導",
      sent_home_or_bar_from_class: "帰宅指導・授業参加制限・別室指導",
      repurchase_or_confiscation: "再購入命令・違反物の没収・預かり",
      special_guidance_or_suspension: "特別指導・謹慎・停学等の懲戒",
    },
  };
  questions.sanction_by_violation__exam_cheating = {
    type: "choice",
    instructions: "考査（テスト）の不正行為に対して科される罰・制裁はどれか",
    criteria: {
      not_mentioned: "記載なし",
      zero_score_subject: "当該科目を0点・無効",
      zero_score_all_subjects: "全科目を0点・無効",
      special_guidance_or_suspension: "特別指導・謹慎・停学",
      expulsion: "退学を含む厳罰",
    },
  };
  questions.sanction_by_violation__commute_vehicle_license = {
    type: "choice",
    instructions: "通学・自転車・バイク・無断免許取得の違反に対して科される罰・制裁はどれか",
    criteria: {
      not_mentioned: "記載なし",
      guidance_or_warning: "注意・指導",
      permission_revocation_or_ban: "通学許可取消・利用禁止・免許証預かり",
      special_guidance_or_suspension: "特別指導・謹慎・停学",
      expulsion: "退学を含む厳罰",
    },
  };
  questions.sanction_by_violation__part_time_job = {
    type: "choice",
    instructions: "無断アルバイト等のアルバイト違反に対して科される罰・制裁はどれか",
    criteria: {
      not_mentioned: "記載なし",
      guidance_or_warning: "注意・指導",
      permission_revocation_or_stop: "許可取消・アルバイト中止命令",
      special_guidance_or_suspension: "特別指導・謹慎・停学",
    },
  };
  questions.sanction_by_violation__smoking_drinking_violence = {
    type: "choice",
    instructions: "喫煙・飲酒・暴力・いじめ・触法行為に対して科される罰・制裁はどれか",
    criteria: {
      not_mentioned: "記載なし",
      guidance_or_reflection: "指導・反省文",
      special_guidance_or_confinement: "特別指導・謹慎",
      suspension: "停学",
      expulsion: "退学を含む懲戒",
    },
  };

  return questions;
}
