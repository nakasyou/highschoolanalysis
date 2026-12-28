#!/usr/bin/env node
import { Database } from "bun:sqlite";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";

interface KousokuMeta {
  code: string;
  prefecture: string;
  prefectureName?: string;
  schoolName: string;
  title?: string;
  url?: string;
  publishedAt?: string;
  modifiedAt?: string;
}

interface JevChoiceAnswer {
  type: "choice";
  choice: string;
  confidence: number;
  probabilities?: Record<string, number>;
}

interface JevNoulAnswer {
  type: "noul";
  noul: number;
}

type JevAnswer = JevChoiceAnswer | JevNoulAnswer;

interface JevRecord {
  schoolCode: string;
  prefecture: string;
  schoolName: string;
  url: string;
  textLength: number;
  empty: boolean;
  model: string;
  answers: Record<string, JevAnswer>;
}

interface MappedAttr {
  key: string;
  normalizedValue: string;
  displayValue: string;
  detailSummary: string | null;
  genderScope: string;
  confidence: string;
}

function getChoice(
  answers: Record<string, JevAnswer>,
  key: string,
  minConf = 0.65,
): { choice: string; confidence: number } | null {
  const a = answers[key];
  if (!a || a.type !== "choice") return null;
  // 応急処置: 男女別5択 (female_only / male_only / both) で票が割れても合算確率で拾う
  if (a.probabilities) {
    const probs = a.probabilities;
    const pFemale = (probs.female_only ?? 0) + (probs.female_only_prohibited ?? 0);
    const pMale = (probs.male_only ?? 0) + (probs.male_only_prohibited ?? 0);
    const pBoth = (probs.both ?? 0) + (probs.both_prohibited ?? 0);
    const activeSum = pFemale + pMale + pBoth;
    if (activeSum >= minConf && (pFemale > 0 || pMale > 0 || pBoth > 0)) {
      if (pFemale >= minConf) {
        return { choice: probs.female_only_prohibited != null ? "female_only_prohibited" : "female_only", confidence: pFemale };
      }
      if (pMale >= minConf) {
        return { choice: probs.male_only_prohibited != null ? "male_only_prohibited" : "male_only", confidence: pMale };
      }
      return { choice: probs.both_prohibited != null ? "both_prohibited" : "both", confidence: activeSum };
    }
  }
  if (a.choice === "not_mentioned" || a.confidence < minConf) return null;
  return { choice: a.choice, confidence: a.confidence };
}

function getNoul(answers: Record<string, JevAnswer>, key: string): number {
  const a = answers[key];
  if (!a || a.type !== "noul") return 0;
  return a.noul;
}

function confLabel(c: number): string {
  return c >= 0.85 ? "high" : c >= 0.65 ? "medium" : "low";
}

function genderFromChoice(choice: string): string {
  if (choice.startsWith("female_only")) return "female";
  if (choice.startsWith("male_only")) return "male";
  return "all";
}

function genderSuffix(choice: string): string {
  if (choice.startsWith("female_only")) return "（女子のみ）";
  if (choice.startsWith("male_only")) return "（男子のみ）";
  return "";
}

function mapV3ToAttributes(rec: JevRecord): Array<MappedAttr> {
  const a = rec.answers;
  const out: Array<MappedAttr> = [];
  const hasDirectGender = getNoul(a, "meta__has_direct_gender_rules") >= 0.65;
  const hasMandate = getNoul(a, "meta__has_gender_garment_mandate") >= 0.65;
  const hasGarmentCond = getNoul(a, "meta__has_garment_conditioned_rules") >= 0.65;
  const hasGenderFree = getNoul(a, "meta__has_gender_free_uniform_types") >= 0.65;
  const gDefault = hasDirectGender || hasMandate ? "asymmetric" : "all";

  // 1. uniform_policy
  const uPol = getChoice(a, "uniform__uniform_policy");
  if (uPol) {
    const map: Record<string, [string, string]> = {
      designated_required: ["required", "着用義務"],
      events_only: ["optional", "式典時のみ制服義務"],
      free_dress: ["allowed", "私服・標準服で自由"],
    };
    const [nv, dv] = map[uPol.choice] ?? ["required", "着用義務"];
    const det: Array<string> = [];
    if (getChoice(a, "uniform__irregular_attire_form_available")?.choice !== undefined) {
      const c = getChoice(a, "uniform__irregular_attire_form_available")?.choice;
      if (c && c !== "allowed") det.push("異装届あり");
    }
    if (getChoice(a, "uniform__shirt_tucking_required")?.choice?.includes("both")) det.push("裾出し禁止");
    if (getChoice(a, "uniform__underwear_color_specified")) {
      const uw = getChoice(a, "uniform__underwear_color_specified");
      if (uw && uw.choice !== "allowed") det.push(`下着・インナー指定${genderSuffix(uw.choice)}`);
    }
    out.push({
      key: "uniform_policy",
      normalizedValue: nv,
      displayValue: dv,
      detailSummary: det.length ? det.join(" / ") : null,
      genderScope: gDefault,
      confidence: confLabel(uPol.confidence),
    });
  }

  // 2. uniform_gender_choice
  const gChoice = getChoice(a, "uniform__gender_choice_policy");
  if (gChoice) {
    const map: Record<string, [string, string, string]> = {
      gender_free_choice: ["allowed", "性別不問・タイプ選択制", "all"],
      female_only_optional: ["conditional", "女子のみスラックス等選択可", "asymmetric"],
      male_only_optional: ["conditional", "男子のみスカート等選択可", "asymmetric"],
      minority_choice: ["conditional", "配慮・相談による選択可", "asymmetric"],
      strict_binary: ["prohibited", "男女別に指定アイテム強制", "asymmetric"],
    };
    const [nv, dv, gs] = map[gChoice.choice] ?? ["conditional", gChoice.choice, gDefault];
    out.push({
      key: "uniform_gender_choice",
      normalizedValue: nv,
      displayValue: dv,
      detailSummary: null,
      genderScope: gs,
      confidence: confLabel(gChoice.confidence),
    });
  }

  // 3a. socks
  const sCol = getChoice(a, "uniform__socks_color_restricted");
  const sLen = getChoice(a, "uniform__socks_length_or_style_restricted");
  if (sCol || sLen) {
    const det: Array<string> = [];
    if (sCol && sCol.choice !== "allowed") det.push(`靴下色指定${genderSuffix(sCol.choice)}`);
    if (sLen && sLen.choice !== "allowed") det.push(`靴下丈・形状指定${genderSuffix(sLen.choice)}`);
    out.push({
      key: "socks",
      normalizedValue: det.length > 0 ? "restricted" : "allowed",
      displayValue: det[0] ?? "指定なし",
      detailSummary: det.length > 1 ? det.slice(1).join(" / ") : null,
      genderScope: sCol ? genderFromChoice(sCol.choice) : sLen ? genderFromChoice(sLen.choice) : gDefault,
      confidence: "high",
    });
  }

  // 3b. shoes
  const oShoe = getChoice(a, "uniform__outdoor_shoes_policy");
  if (oShoe) {
    const isFree = oShoe.choice === "free";
    const isRequired = oShoe.choice === "designated_required";
    out.push({
      key: "shoes",
      normalizedValue: isFree ? "allowed" : isRequired ? "required" : "restricted",
      displayValue: isFree ? "指定なし" : isRequired ? "指定通学靴" : "通学靴の色・種類指定",
      detailSummary: null,
      genderScope: gDefault,
      confidence: confLabel(oShoe.confidence),
    });
  }

  // 4. outerwear
  const outer = getChoice(a, "uniform__outerwear_policy");
  if (outer) {
    const map: Record<string, [string, string]> = {
      designated_only: ["restricted", "学校指定の防寒着のみ"],
      color_or_type_restricted: ["restricted", "色・形状の制限あり"],
      permitted_freely: ["allowed", "市販品含め着用許可"],
      prohibited: ["prohibited", "防寒着・カーディガン禁止"],
    };
    const [nv, dv] = map[outer.choice] ?? ["restricted", "防寒着に制限あり"];
    const det: Array<string> = [];
    const hood = getChoice(a, "uniform__hoodies_prohibited");
    if (hood && hood.choice !== "allowed") det.push("パーカー禁止");
    const knit = getChoice(a, "uniform__knitwear_position_restricted");
    if (knit && knit.choice !== "allowed") det.push("ニット着用位置制限");
    out.push({
      key: "outerwear",
      normalizedValue: nv,
      displayValue: dv,
      detailSummary: det.length ? det.join(" / ") : null,
      genderScope: "all",
      confidence: confLabel(outer.confidence),
    });
  }

  // 5. hair_dye
  const hDye = getChoice(a, "hair__dye_bleach_prohibited");
  if (hDye) {
    const isAllowed = hDye.choice === "allowed";
    out.push({
      key: "hair_dye",
      normalizedValue: isAllowed ? "allowed" : "prohibited",
      displayValue: isAllowed ? "染髪許可" : `染色・脱色禁止${genderSuffix(hDye.choice)}`,
      detailSummary: null,
      genderScope: genderFromChoice(hDye.choice),
      confidence: confLabel(hDye.confidence),
    });
  }

  // 6. hair_perm_style
  const hPerm = getChoice(a, "hair__perm_prohibited");
  const hTwo = getChoice(a, "hair__two_block_or_undercut_prohibited");
  const hLen = getChoice(a, "hair__length_specified");
  const hTie = getChoice(a, "hair__long_hair_tie_required");
  if (
    (hPerm && hPerm.choice !== "allowed") ||
    (hTwo && hTwo.choice !== "allowed") ||
    (hLen && hLen.choice !== "allowed") ||
    (hTie && hTie.choice !== "allowed")
  ) {
    const det: Array<string> = [];
    if (hPerm && hPerm.choice !== "allowed") det.push(`パーマ禁止${genderSuffix(hPerm.choice)}`);
    if (hTwo && hTwo.choice !== "allowed") det.push(`ツーブロック禁止${genderSuffix(hTwo.choice)}`);
    if (hLen && hLen.choice !== "allowed") det.push(`長さ規定${genderSuffix(hLen.choice)}`);
    if (hTie && hTie.choice !== "allowed") det.push(`長髪結び義務${genderSuffix(hTie.choice)}`);
    out.push({
      key: "hair_perm_style",
      normalizedValue: hPerm || hTwo ? "prohibited" : "restricted",
      displayValue: det[0] ?? "髪型規定あり",
      detailSummary: det.length > 1 ? det.slice(1).join(" / ") : null,
      genderScope: getNoul(a, "hair__gender_different_hair_rules") >= 0.65 ? "asymmetric" : "all",
      confidence: "high",
    });
  }

  // 7. natural_hair_cert
  const nat = getChoice(a, "hair__natural_hair_registration");
  if (nat) {
    out.push({
      key: "natural_hair_cert",
      normalizedValue: nat.choice === "certificate_or_form_required" ? "required" : "optional",
      displayValue: nat.choice === "certificate_or_form_required" ? "地毛証明書・届出書が必要" : "担任への申し出・相談",
      detailSummary: null,
      genderScope: "all",
      confidence: confLabel(nat.confidence),
    });
  }

  // 8. makeup_accessories
  const mk = getChoice(a, "cosmetics_accessories__makeup_prohibited");
  const pi = getChoice(a, "cosmetics_accessories__piercing_prohibited");
  const nl = getChoice(a, "cosmetics_accessories__nail_polish_prohibited");
  const cc = getChoice(a, "cosmetics_accessories__colored_contacts_prohibited");
  if (
    (mk && mk.choice !== "allowed") ||
    (pi && pi.choice !== "allowed") ||
    (nl && nl.choice !== "allowed") ||
    (cc && cc.choice !== "allowed")
  ) {
    const det: Array<string> = [];
    if (mk && mk.choice !== "allowed") det.push(`化粧禁止${genderSuffix(mk.choice)}`);
    if (pi && pi.choice !== "allowed") det.push(`ピアス禁止${genderSuffix(pi.choice)}`);
    if (nl && nl.choice !== "allowed") det.push("ネイル禁止");
    if (cc && cc.choice !== "allowed") det.push("カラコン禁止");
    out.push({
      key: "makeup_accessories",
      normalizedValue: "prohibited",
      displayValue: det.slice(0, 2).join("・"),
      detailSummary: det.length > 2 ? det.slice(2).join(" / ") : null,
      genderScope: mk ? genderFromChoice(mk.choice) : "all",
      confidence: "high",
    });
  }

  // 9. smartphone
  const pCarry = getChoice(a, "phone__carry_in_policy");
  const pAllDay = getChoice(a, "phone__use_prohibited_all_day");
  const pClass = getChoice(a, "phone__use_prohibited_during_class");
  const pBreak = getChoice(a, "phone__use_prohibited_during_break");
  const pPower = getChoice(a, "phone__power_policy_in_school");
  const pStore = getChoice(a, "phone__storage_policy");
  const pCharge = getChoice(a, "phone__charge_prohibited_in_school");
  if (pCarry || pAllDay || pClass || pPower || pStore) {
    const carryMap: Record<string, [string, string]> = {
      prohibited: ["prohibited", "持ち込み禁止"],
      application_or_pledge_required: ["conditional", "事前届出・誓約書が必要"],
      permitted_for_commute_or_safety: ["restricted", "登下校・防犯目的で持ち込み可"],
      permitted_without_application: ["allowed", "届出不要で持ち込み可"],
    };
    const [nv, dv] = pCarry
      ? (carryMap[pCarry.choice] ?? ["restricted", "持ち込み可"])
      : ["restricted", "校内使用に制限あり"];
    const det: Array<string> = [];
    if (pAllDay?.choice === "prohibited") det.push("校内終日使用禁止");
    else if (pClass?.choice === "prohibited") det.push("授業中禁止");
    if (pBreak?.choice === "allowed") det.push("休み時間可");
    else if (pBreak?.choice === "allowed_lunch_break") det.push("昼休みのみ可");
    if (pPower?.choice === "power_off_required") det.push("電源オフ義務");
    else if (pPower?.choice === "silent_mode_allowed") det.push("マナーモード可");
    if (pStore?.choice === "teacher_custody") det.push("朝預け");
    else if (pStore?.choice === "locker_storage") det.push("ロッカー保管");
    else if (pStore?.choice === "bag") det.push("鞄保管");
    if (pCharge?.choice === "prohibited") det.push("校内充電禁止");
    if (getNoul(a, "phone__use_prohibited_in_transportation") >= 0.65) det.push("公共交通内禁止");
    if (getNoul(a, "phone__home_and_night_intervention") >= 0.65) det.push("家庭・夜間制限あり");
    const hasUsageRestriction = det.some((d) => /(禁止|義務|朝預け|保管|制限)/.test(d));
    const finalNv = nv === "allowed" && hasUsageRestriction ? "restricted" : nv;
    const finalDv = nv === "allowed" && hasUsageRestriction ? "校内使用に制限あり" : dv;
    out.push({
      key: "smartphone",
      normalizedValue: finalNv,
      displayValue: finalDv,
      detailSummary: det.length ? det.join(" / ") : null,
      genderScope: "all",
      confidence: confLabel(pCarry?.confidence ?? 0.8),
    });
  }

  // 10. part_time_job
  const ptj = getChoice(a, "part_time__part_time_job_policy");
  if (ptj) {
    const map: Record<string, [string, string]> = {
      prohibited: ["prohibited", "原則禁止"],
      economic_hardship_only: ["conditional", "経済的事情のみ許可"],
      vacation_only: ["conditional", "長期休業中のみ許可"],
      permission_required: ["conditional", "許可制・届出制"],
      allowed_freely: ["allowed", "自由"],
    };
    const [nv, dv] = map[ptj.choice] ?? ["conditional", ptj.choice];
    const det: Array<string> = [];
    if (getNoul(a, "part_time__guardian_consent_required") >= 0.65) det.push("保護者同意要");
    if (getNoul(a, "part_time__night_work_prohibited") >= 0.65) det.push("夜間禁止");
    if (getNoul(a, "part_time__academic_condition_required") >= 0.65) det.push("成績・出席条件あり");
    out.push({
      key: "part_time_job",
      normalizedValue: nv,
      displayValue: dv,
      detailSummary: det.length ? det.join(" / ") : null,
      genderScope: "all",
      confidence: confLabel(ptj.confidence),
    });
  }

  // 11. motorcycle_license
  const lic = getChoice(a, "vehicle__license_acquisition_policy");
  if (lic) {
    const map: Record<string, [string, string]> = {
      prohibited: ["prohibited", "免許取得禁止（三ない等）"],
      grade3_or_special_permission: ["conditional", "3年生・特別許可のみ"],
      permission_or_notification_required: ["conditional", "許可制・届出制"],
      allowed_freely: ["allowed", "自由"],
    };
    const [nv, dv] = map[lic.choice] ?? ["conditional", lic.choice];
    out.push({
      key: "motorcycle_license",
      normalizedValue: nv,
      displayValue: dv,
      detailSummary: getNoul(a, "vehicle__license_custody_by_school") >= 0.65 ? "免許証預かり規定あり" : null,
      genderScope: "all",
      confidence: confLabel(lic.confidence),
    });
  }

  // 12. bicycle_commute
  const bike = getChoice(a, "commute__bicycle_commuting_policy");
  if (bike) {
    const map: Record<string, [string, string]> = {
      prohibited: ["prohibited", "自転車通学禁止"],
      permission_or_registration_required: ["conditional", "許可制・登録制"],
      allowed_freely: ["allowed", "届出不要で可"],
    };
    const [nv, dv] = map[bike.choice] ?? ["conditional", bike.choice];
    const det: Array<string> = [];
    if (getNoul(a, "commute__helmet_required") >= 0.65) det.push("ヘルメット義務");
    if (getNoul(a, "commute__insurance_required") >= 0.65) det.push("保険加入義務");
    out.push({
      key: "bicycle_commute",
      normalizedValue: nv,
      displayValue: dv,
      detailSummary: det.length ? det.join(" / ") : null,
      genderScope: "all",
      confidence: confLabel(bike.confidence),
    });
  }

  // 13. leaving_campus
  const leave = getChoice(a, "campus__leaving_campus_policy");
  if (leave) {
    const map: Record<string, [string, string]> = {
      prohibited: ["prohibited", "外出禁止・無断外出禁止"],
      permission_required: ["conditional", "許可・外出届で可"],
      allowed: ["allowed", "外出可"],
    };
    const [nv, dv] = map[leave.choice] ?? ["conditional", leave.choice];
    out.push({
      key: "leaving_campus",
      normalizedValue: nv,
      displayValue: dv,
      detailSummary: null,
      genderScope: "all",
      confidence: confLabel(leave.confidence),
    });
  }

  // 14. disciplinary_measures
  const sanctionLabels: Array<string> = [];
  const sanctionPairs: Array<[string, string]> = [
    ["sanction__has_expulsion", "退学"],
    ["sanction__has_suspension", "停学"],
    ["sanction__has_confinement_or_separate_room", "謹慎・別室"],
    ["sanction__has_special_guidance", "特別指導"],
    ["sanction__has_confiscation", "没収・預かり"],
    ["sanction__has_guardian_summon", "保護者召還"],
    ["sanction__has_reprimand", "訓告"],
    ["sanction__has_permission_revocation", "許可取消"],
  ];
  for (const [k, label] of sanctionPairs) {
    if (getNoul(a, k) >= 0.65) sanctionLabels.push(label);
  }
  if (sanctionLabels.length > 0) {
    out.push({
      key: "disciplinary_measures",
      normalizedValue: sanctionLabels.includes("退学") || sanctionLabels.includes("停学") ? "restricted" : "required",
      displayValue: sanctionLabels.slice(0, 4).join("・"),
      detailSummary: sanctionLabels.length > 4 ? `他: ${sanctionLabels.slice(4).join("・")}` : null,
      genderScope: "all",
      confidence: "high",
    });
  }

  // 15. gender_attribution
  const gParts: Array<string> = [];
  if (hasDirectGender) gParts.push("直接男女別");
  if (hasMandate) gParts.push("性別→衣服強制");
  if (hasGarmentCond) gParts.push("衣服連動規定");
  if (hasGenderFree) gParts.push("ジェンダーフリー選択制");
  if (gParts.length > 0) {
    out.push({
      key: "gender_attribution",
      normalizedValue: hasGenderFree ? "allowed" : hasDirectGender || hasMandate ? "restricted" : "conditional",
      displayValue: gParts.join(" / "),
      detailSummary: null,
      genderScope: hasDirectGender || hasMandate ? "asymmetric" : "all",
      confidence: "high",
    });
  }

  // 16-18. violation -> sanction
  const vsPhone = getChoice(a, "violation_sanction__smartphone");
  if (vsPhone) {
    const map: Record<string, [string, string]> = {
      guidance_or_warning: ["conditional", "注意・指導"],
      same_day_confiscation: ["restricted", "当日返却預かり"],
      fixed_days_or_guardian_pickup: ["prohibited", "一定期間預かり・保護者引取"],
      special_guidance_or_suspension: ["prohibited", "特別指導・停学"],
      contract_cancellation: ["prohibited", "解約手続き・解約証明書提出"],
    };
    const [nv, dv] = map[vsPhone.choice] ?? ["restricted", "制裁規定あり"];
    out.push({ key: "smartphone_sanction", normalizedValue: nv, displayValue: dv, detailSummary: null, genderScope: "all", confidence: confLabel(vsPhone.confidence) });
  }

  const vsApp = getChoice(a, "violation_sanction__appearance_uniform_hair");
  if (vsApp) {
    const map: Record<string, [string, string]> = {
      guidance_or_correction: ["conditional", "注意・是正指導"],
      sent_home_or_bar_from_class: ["prohibited", "帰宅指導・別室・授業制限"],
      repurchase_or_confiscation: ["prohibited", "再購入・没収"],
      special_guidance_or_suspension: ["prohibited", "特別指導・停学"],
    };
    const [nv, dv] = map[vsApp.choice] ?? ["restricted", "制裁規定あり"];
    out.push({ key: "appearance_sanction", normalizedValue: nv, displayValue: dv, detailSummary: null, genderScope: gDefault, confidence: confLabel(vsApp.confidence) });
  }

  const vsExam = getChoice(a, "violation_sanction__exam_cheating");
  if (vsExam) {
    const map: Record<string, [string, string]> = {
      zero_score_subject: ["restricted", "当該科目0点"],
      zero_score_all_subjects: ["prohibited", "全科目0点"],
      special_guidance_or_suspension: ["prohibited", "特別指導・停学"],
      expulsion: ["prohibited", "退学を含む厳罰"],
    };
    const [nv, dv] = map[vsExam.choice] ?? ["restricted", "制裁規定あり"];
    out.push({ key: "exam_cheating_sanction", normalizedValue: nv, displayValue: dv, detailSummary: null, genderScope: "all", confidence: confLabel(vsExam.confidence) });
  }

  return out;
}

async function findLocalD1Sqlite(): Promise<string> {
  const dir = ".void/v3/d1/miniflare-D1DatabaseObject";
  const files = await readdir(dir);
  const target = files.find((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite");
  if (!target) throw new Error(`No local D1 sqlite file found under ${dir}`);
  return join(dir, target);
}

async function main() {
  const sqlitePath = await findLocalD1Sqlite();
  const metaMap = new Map<string, KousokuMeta>();
  for (const line of (await readFile("raw-data/kousoku-rules.jsonl", "utf8")).split("\n")) {
    if (!line.trim()) continue;
    const m = JSON.parse(line) as KousokuMeta;
    metaMap.set(m.code, m);
  }
  const jevRecords: Array<JevRecord> = [];
  for (const line of (await readFile("raw-data/jev-v3-all-1732.jsonl", "utf8")).split("\n")) {
    if (!line.trim()) continue;
    jevRecords.push(JSON.parse(line) as JevRecord);
  }

  const db = new Database(sqlitePath);
  db.exec("PRAGMA foreign_keys = ON;");

  const upsertSchool = db.prepare(`
    INSERT INTO schools (school_code, name, prefecture, prefecture_name, owner_type, gender_type, kousoku_url)
    VALUES (?, ?, ?, ?, 'public', 'coed', ?)
    ON CONFLICT(school_code) DO UPDATE SET name = excluded.name, updated_at = datetime('now')
    RETURNING id
  `);
  const upsertSource = db.prepare(`
    INSERT INTO rule_sources (school_id, source_type, source_url, external_id, title, published_at, modified_at, text_length)
    VALUES (?, 'kousoku_org', ?, ?, ?, ?, ?, ?)
    ON CONFLICT(school_id, source_type, external_id) DO UPDATE SET text_length = excluded.text_length
    RETURNING id
  `);
  const clearOldJevAttrs = db.prepare(`DELETE FROM school_attributes WHERE school_id = ?`);
  const upsertAttr = db.prepare(`
    INSERT INTO school_attributes (school_id, attribute_key, normalized_value, display_value, detail_summary, gender_scope, source_id, confidence, extracted_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const upsertCluster = db.prepare(`
    INSERT INTO school_clusters (school_id, model_version, cluster_id, cluster_name, labels_json, confidence)
    VALUES (?, 'jev-1.14.0-v3', ?, ?, ?, 1.0)
    ON CONFLICT(school_id, model_version) DO UPDATE SET
      cluster_id = excluded.cluster_id,
      cluster_name = excluded.cluster_name,
      labels_json = excluded.labels_json,
      assigned_at = datetime('now')
  `);

  const upsertAttrDef = db.prepare(`
    INSERT INTO attribute_definitions (key, label, category, category_label, value_type, enum_values_json, description, display_order, is_comparable)
    VALUES (?, ?, ?, ?, 'enum', ?, ?, ?, 1)
    ON CONFLICT(key) DO NOTHING
  `);
  const extraDefs: Array<[string, string, string, string, string, string, number]> = [
    ["socks", "靴下・タイツの指定", "appearance", "服装・身だしなみ", '["allowed","restricted","required","unspecified"]', "靴下・ストッキング・タイツの色・柄・丈の指定", 31],
    ["shoes", "靴・上履きの指定", "appearance", "服装・身だしなみ", '["allowed","restricted","required","unspecified"]', "通学靴・上履きの色・種類・指定品の規定", 32],
    ["gender_attribution", "男女別規定の構造", "appearance", "服装・身だしなみ", '["allowed","conditional","restricted","unspecified"]', "直接男女別・性別による衣服強制・衣服連動・ジェンダーフリー選択制の区別", 25],
    ["smartphone_sanction", "スマホ違反時の制裁", "governance", "指導・運用", '["conditional","restricted","prohibited","unspecified"]', "スマホ・携帯電話の校則違反に対する預かり・保護者引取・特別指導等", 145],
    ["appearance_sanction", "服装・頭髪違反時の制裁", "governance", "指導・運用", '["conditional","restricted","prohibited","unspecified"]', "服装・頭髪・化粧違反に対する帰宅指導・再購入・没収・特別指導等", 150],
    ["exam_cheating_sanction", "考査不正時の制裁", "governance", "指導・運用", '["restricted","prohibited","unspecified"]', "定期考査の不正行為に対する0点処分・停学・退学等", 155],
  ];

  let importedAttrs = 0;
  const tx = db.transaction(() => {
    for (const def of extraDefs) upsertAttrDef.run(...def);
    for (const rec of jevRecords) {
      const meta = metaMap.get(rec.schoolCode);
      const pref = rec.prefecture || meta?.prefecture || "unknown";
      const prefName = meta?.prefectureName || pref;
      const url = rec.url || meta?.url || `https://www.kousoku.org/${pref}/${rec.schoolCode.toLowerCase()}/`;
      const { id: schoolId } = upsertSchool.get(rec.schoolCode, rec.schoolName, pref, prefName, url) as { id: number };
      const { id: srcId } = upsertSource.get(schoolId, url, rec.schoolCode, meta?.title ?? `${rec.schoolName} 校則`, meta?.publishedAt ?? null, meta?.modifiedAt ?? null, rec.textLength) as { id: number };

      clearOldJevAttrs.run(schoolId);
      const attrs = mapV3ToAttributes(rec);
      for (const attr of attrs) {
        upsertAttr.run(schoolId, attr.key, attr.normalizedValue, attr.displayValue, attr.detailSummary, attr.genderScope, srcId, attr.confidence, `${rec.model}-v3`);
        importedAttrs++;
      }

      const activeLabels: Array<string> = [];
      for (const [k, v] of Object.entries(rec.answers)) {
        if (v.type === "noul" && v.noul >= 0.65) activeLabels.push(k);
        else if (v.type === "choice" && v.choice !== "not_mentioned" && v.confidence >= 0.65) activeLabels.push(`${k}=${v.choice}`);
      }
      const clusterId = activeLabels.includes("meta__has_gender_free_uniform_types")
        ? "gender_free"
        : activeLabels.includes("meta__has_direct_gender_rules")
          ? "gender_binary"
          : "general";
      upsertCluster.run(schoolId, clusterId, clusterId === "gender_free" ? "ジェンダーフリー制服導入校" : clusterId === "gender_binary" ? "男女別規定あり" : "標準・その他", JSON.stringify(activeLabels));
    }
  });

  const t0 = Date.now();
  tx();
  const ms = Date.now() - t0;
  const counts = db.query(`SELECT (SELECT COUNT(*) FROM schools) AS schools, (SELECT COUNT(*) FROM school_attributes) AS school_attrs, (SELECT COUNT(*) FROM school_clusters WHERE model_version = 'jev-1.14.0-v3') AS v3_clusters`).get();
  db.close();
  process.stdout.write(`IMPORTED v3 in ${ms}ms! attrs=${importedAttrs}\nDB: ${JSON.stringify(counts)}\n`);
}

await main();
