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
  text?: string;
}

interface JevChoiceAnswer {
  type: "choice";
  choice: string;
  confidence: number;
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
  minConf = 0.6,
): { choice: string; confidence: number } | null {
  const a = answers[key];
  if (!a || a.type !== "choice") {
    return null;
  }
  if (a.choice === "not_mentioned" || a.confidence < minConf) {
    return null;
  }
  return { choice: a.choice, confidence: a.confidence };
}

function getNoul(answers: Record<string, JevAnswer>, key: string): number {
  const a = answers[key];
  if (!a || a.type !== "noul") {
    return 0;
  }
  return a.noul;
}

function confLabel(c: number): string {
  if (c >= 0.85) {
    return "high";
  }
  if (c >= 0.65) {
    return "medium";
  }
  return "low";
}

function mapJevToAttributes(rec: JevRecord): Array<MappedAttr> {
  const a = rec.answers;
  const out: Array<MappedAttr> = [];
  const hasDirectGender = getNoul(a, "meta__has_direct_gender_rules") >= 0.65;
  const hasMandate = getNoul(a, "meta__has_gender_garment_mandate") >= 0.65;
  const hasGarmentCond = getNoul(a, "meta__has_garment_conditioned_rules") >= 0.65;
  const hasGenderFree = getNoul(a, "meta__has_gender_free_uniform_types") >= 0.65;
  const genderScopeDefault = hasDirectGender || hasMandate ? "asymmetric" : "all";

  // 1. uniform_policy
  const uPol = getChoice(a, "服装__uniform_policy");
  if (uPol) {
    const map: Record<string, [string, string]> = {
      designated_uniform_required: ["required", "指定制服の着用義務"],
      uniform_required_unspecified: ["required", "制服着用義務"],
      uniform_required_with_exceptions: ["conditional", "制服義務（例外・異装届あり）"],
      formal_attire_required_for_events: ["optional", "式典時のみ正装義務"],
    };
    const [nv, dv] = map[uPol.choice] ?? ["required", uPol.choice];
    out.push({
      key: "uniform_policy",
      normalizedValue: nv,
      displayValue: dv,
      detailSummary: null,
      genderScope: genderScopeDefault,
      confidence: confLabel(uPol.confidence),
    });
  }

  // 2. uniform_gender_choice
  if (hasGenderFree) {
    out.push({
      key: "uniform_gender_choice",
      normalizedValue: "allowed",
      displayValue: "性別不問・タイプ選択制あり",
      detailSummary: null,
      genderScope: "all",
      confidence: confLabel(getNoul(a, "meta__has_gender_free_uniform_types")),
    });
  } else if (hasMandate) {
    out.push({
      key: "uniform_gender_choice",
      normalizedValue: "prohibited",
      displayValue: "性別による制服アイテム指定",
      detailSummary: null,
      genderScope: "asymmetric",
      confidence: confLabel(getNoul(a, "meta__has_gender_garment_mandate")),
    });
  }

  // 3. socks_shoes
  const socks = getChoice(a, "服装__socks_stockings_policy");
  const foot = getChoice(a, "服装__footwear_policy");
  if (socks || foot) {
    const conf = Math.max(socks?.confidence ?? 0, foot?.confidence ?? 0);
    out.push({
      key: "socks_shoes",
      normalizedValue: "restricted",
      displayValue:
        socks && foot
          ? "靴下・靴ともに指定あり"
          : socks
            ? "靴下の色・柄・丈に指定あり"
            : "指定靴・履物規定あり",
      detailSummary: null,
      genderScope: genderScopeDefault,
      confidence: confLabel(conf),
    });
  }

  // 4. outerwear
  const outer = getChoice(a, "服装__outerwear_policy");
  if (outer) {
    const map: Record<string, [string, string]> = {
      permitted: ["allowed", "防寒着の着用許可"],
      school_designated_only: ["restricted", "学校指定の防寒着のみ"],
      restricted_by_location_or_time: ["restricted", "時間・場所制限あり"],
      type_or_appearance_restricted: ["restricted", "色・形状の制限あり"],
    };
    const [nv, dv] = map[outer.choice] ?? ["restricted", "防寒着の着用に制限あり"];
    out.push({
      key: "outerwear",
      normalizedValue: nv,
      displayValue: dv,
      detailSummary: null,
      genderScope: "all",
      confidence: confLabel(outer.confidence),
    });
  }

  // 5. hair_dye
  const hairCol = getChoice(a, "頭髪__hair_color_treatment");
  if (hairCol) {
    const isProh = hairCol.choice.includes("prohibited");
    out.push({
      key: "hair_dye",
      normalizedValue: isProh ? "prohibited" : "conditional",
      displayValue: isProh ? "染色・脱色禁止" : "頭髪の色に規定あり",
      detailSummary: null,
      genderScope: "all",
      confidence: confLabel(hairCol.confidence),
    });
  }

  // 6. hair_perm_style
  const hairPerm = getChoice(a, "頭髪__hair_perm_or_processing") ?? getChoice(a, "頭髪__long_hair_management");
  if (hairPerm) {
    const isProh = hairPerm.choice.includes("prohibited");
    out.push({
      key: "hair_perm_style",
      normalizedValue: isProh ? "prohibited" : "restricted",
      displayValue: isProh ? "パーマ・加工禁止" : "髪型・長さ・結び方規定あり",
      detailSummary: null,
      genderScope: genderScopeDefault,
      confidence: confLabel(hairPerm.confidence),
    });
  }

  // 7. natural_hair_cert
  const natHair = getChoice(a, "頭髪__natural_hair_registration");
  if (natHair && natHair.choice !== "no_rule") {
    out.push({
      key: "natural_hair_cert",
      normalizedValue: "required",
      displayValue: "地毛届出・登録制度あり",
      detailSummary: null,
      genderScope: "all",
      confidence: confLabel(natHair.confidence),
    });
  }

  // 8. makeup_accessories
  const cos = getChoice(a, "装飾品_化粧_学習_施設_保健__cosmetic_policy");
  const acc = getChoice(a, "装飾品_化粧_学習_施設_保健__accessory_policy");
  if (cos || acc) {
    const conf = Math.max(cos?.confidence ?? 0, acc?.confidence ?? 0);
    const isProh = (cos?.choice ?? "").includes("prohibited") || (acc?.choice ?? "").includes("prohibited");
    out.push({
      key: "makeup_accessories",
      normalizedValue: isProh ? "prohibited" : "restricted",
      displayValue: isProh ? "化粧・装飾品禁止" : "化粧・装飾品に制限あり",
      detailSummary: null,
      genderScope: "all",
      confidence: confLabel(conf),
    });
  }

  // 9. smartphone
  const phoneCarry = getChoice(a, "持ち物_スマホ__carry_in_policy");
  const phoneUse = getChoice(a, "持ち物_スマホ__in_school_use_policy");
  const phonePower = getChoice(a, "持ち物_スマホ__device_power_policy");
  const phoneStorage = getChoice(a, "持ち物_スマホ__device_storage_policy");
  const phoneCharge = getChoice(a, "持ち物_スマホ__school_charging_policy");
  if (phoneCarry || phoneUse || phonePower || phoneStorage) {
    const carryMap: Record<string, [string, string]> = {
      prohibited: ["prohibited", "持ち込み禁止"],
      permission_required: ["conditional", "申請・許可制で持ち込み可"],
      permitted_with_conditions: ["restricted", "条件付きで持ち込み可"],
      permitted_freely: ["allowed", "持ち込み可"],
    };
    const useMap: Record<string, string> = {
      prohibited_all_day: "校内終日使用禁止",
      prohibited_during_class: "授業・考査中は使用禁止",
      permitted_at_limited_times: "昼休み・放課後等のみ使用可",
      permitted_at_limited_locations: "指定場所のみ使用可",
      permitted_for_necessity: "連絡等必要時のみ使用可",
      permitted_freely: "校内使用可",
    };
    const powerMap: Record<string, string> = {
      power_off_required: "電源オフ義務",
      silent_mode_allowed: "電源オフまたはマナーモード",
    };
    const storageMap: Record<string, string> = {
      power_off_and_bag: "鞄に保管",
      locker_storage: "ロッカー保管",
      teacher_custody: "朝預け・下校時返却",
      bag_or_locker_storage: "鞄またはロッカー保管",
      self_management_unspecified: "自己管理",
    };
    const [nv, dv] = phoneCarry
      ? (carryMap[phoneCarry.choice] ?? ["restricted", "持ち込みに条件あり"])
      : ["restricted", "校内使用に制限あり"];
    const details: Array<string> = [];
    if (phoneUse && useMap[phoneUse.choice]) details.push(useMap[phoneUse.choice]);
    if (phonePower && powerMap[phonePower.choice]) details.push(powerMap[phonePower.choice]);
    if (phoneStorage && storageMap[phoneStorage.choice]) details.push(storageMap[phoneStorage.choice]);
    if (phoneCharge?.choice === "prohibited") details.push("校内充電禁止");
    const conf = Math.max(
      phoneCarry?.confidence ?? 0,
      phoneUse?.confidence ?? 0,
      phonePower?.confidence ?? 0,
    );
    out.push({
      key: "smartphone",
      normalizedValue: nv,
      displayValue: dv,
      detailSummary: details.length > 0 ? details.join(" / ") : null,
      genderScope: "all",
      confidence: confLabel(conf),
    });
  }

  // 10. part_time_job
  const ptj = getChoice(a, "アルバイト__part_time_job_policy");
  if (ptj) {
    const isProh = ptj.choice.includes("prohibited");
    const isCond = ptj.choice.includes("permission") || ptj.choice.includes("conditional") || ptj.choice.includes("vacation");
    out.push({
      key: "part_time_job",
      normalizedValue: isProh ? "prohibited" : isCond ? "conditional" : "allowed",
      displayValue: isProh ? "原則禁止" : isCond ? "許可制・条件付き" : "許可",
      detailSummary: null,
      genderScope: "all",
      confidence: confLabel(ptj.confidence),
    });
  }

  // 11. motorcycle_license
  const lic = getChoice(a, "免許_車両__license_acquisition_policy");
  if (lic) {
    const isProh = lic.choice.includes("prohibited");
    out.push({
      key: "motorcycle_license",
      normalizedValue: isProh ? "prohibited" : "conditional",
      displayValue: isProh ? "免許取得禁止（三ない等）" : "許可制・届出制",
      detailSummary: null,
      genderScope: "all",
      confidence: confLabel(lic.confidence),
    });
  }

  // 12. bicycle_commute
  const bike = getChoice(a, "通学_交通__bicycle_commuting_policy");
  if (bike) {
    const isProh = bike.choice.includes("prohibited");
    const isCond = bike.choice.includes("permission") || bike.choice.includes("registration");
    out.push({
      key: "bicycle_commute",
      normalizedValue: isProh ? "prohibited" : isCond ? "conditional" : "allowed",
      displayValue: isProh ? "自転車通学禁止" : isCond ? "許可制・登録制" : "自転車通学可",
      detailSummary: null,
      genderScope: "all",
      confidence: confLabel(bike.confidence),
    });
  }

  // 13. leaving_campus
  const leave = getChoice(a, "校内生活__leaving_campus_policy");
  if (leave) {
    const isProh = leave.choice.includes("prohibited");
    out.push({
      key: "leaving_campus",
      normalizedValue: isProh ? "prohibited" : "conditional",
      displayValue: isProh ? "無断外出禁止" : "許可制で外出可",
      detailSummary: null,
      genderScope: "all",
      confidence: confLabel(leave.confidence),
    });
  }

  // 14. disciplinary_measures (summary of 10 sanction__* nouls)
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
    if (getNoul(a, k) >= 0.65) {
      sanctionLabels.push(label);
    }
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

  // 15. gender_attribution (new Jev v2 attribute)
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

  // 16-18. violation -> sanction attributes
  const vsPhone = getChoice(a, "sanction_by_violation__smartphone", 0.65);
  if (vsPhone) {
    const map: Record<string, [string, string]> = {
      guidance_or_warning: ["conditional", "注意・指導"],
      same_day_confiscation: ["restricted", "当日返却預かり"],
      fixed_days_or_guardian_pickup: ["prohibited", "一定期間預かり・保護者引取"],
      special_guidance_or_suspension: ["prohibited", "特別指導・停学"],
    };
    const [nv, dv] = map[vsPhone.choice] ?? ["restricted", "制裁規定あり"];
    out.push({
      key: "smartphone_sanction",
      normalizedValue: nv,
      displayValue: dv,
      detailSummary: null,
      genderScope: "all",
      confidence: confLabel(vsPhone.confidence),
    });
  }

  const vsApp = getChoice(a, "sanction_by_violation__appearance_uniform_hair", 0.65);
  if (vsApp) {
    const map: Record<string, [string, string]> = {
      guidance_or_correction: ["conditional", "注意・是正指導"],
      sent_home_or_bar_from_class: ["prohibited", "帰宅指導・別室・授業制限"],
      repurchase_or_confiscation: ["prohibited", "再購入・没収"],
      special_guidance_or_suspension: ["prohibited", "特別指導・停学"],
    };
    const [nv, dv] = map[vsApp.choice] ?? ["restricted", "制裁規定あり"];
    out.push({
      key: "appearance_sanction",
      normalizedValue: nv,
      displayValue: dv,
      detailSummary: null,
      genderScope: genderScopeDefault,
      confidence: confLabel(vsApp.confidence),
    });
  }

  const vsExam = getChoice(a, "sanction_by_violation__exam_cheating", 0.65);
  if (vsExam) {
    const map: Record<string, [string, string]> = {
      zero_score_subject: ["restricted", "当該科目0点"],
      zero_score_all_subjects: ["prohibited", "全科目0点"],
      special_guidance_or_suspension: ["prohibited", "特別指導・停学"],
      expulsion: ["prohibited", "退学を含む厳罰"],
    };
    const [nv, dv] = map[vsExam.choice] ?? ["restricted", "制裁規定あり"];
    out.push({
      key: "exam_cheating_sanction",
      normalizedValue: nv,
      displayValue: dv,
      detailSummary: null,
      genderScope: "all",
      confidence: confLabel(vsExam.confidence),
    });
  }

  return out;
}

async function findLocalD1Sqlite(): Promise<string> {
  const dir = ".void/v3/d1/miniflare-D1DatabaseObject";
  const files = await readdir(dir);
  const target = files.find((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite");
  if (!target) {
    throw new Error(`No local D1 sqlite file found under ${dir}`);
  }
  return join(dir, target);
}

async function main() {
  const sqlitePath = await findLocalD1Sqlite();
  process.stdout.write(`Target local D1 SQLite: ${sqlitePath}\n`);

  // Load kousoku metadata
  const metaMap = new Map<string, KousokuMeta>();
  const rawMeta = await readFile("data/kousoku-rules.jsonl", "utf8");
  for (const line of rawMeta.split("\n")) {
    if (!line.trim()) continue;
    const m = JSON.parse(line) as KousokuMeta;
    metaMap.set(m.code, m);
  }

  // Load Jev v2 records
  const jevRecords: Array<JevRecord> = [];
  const rawJev = await readFile("data/jev-v2-all-1732.jsonl", "utf8");
  for (const line of rawJev.split("\n")) {
    if (!line.trim()) continue;
    jevRecords.push(JSON.parse(line) as JevRecord);
  }

  const db = new Database(sqlitePath);
  db.exec("PRAGMA foreign_keys = ON;");

  const upsertAttrDef = db.prepare(`
    INSERT INTO attribute_definitions (key, label, category, category_label, value_type, enum_values_json, description, display_order, is_comparable)
    VALUES (?, ?, ?, ?, 'enum', ?, ?, ?, 1)
    ON CONFLICT(key) DO UPDATE SET
      label = excluded.label,
      category = excluded.category,
      category_label = excluded.category_label,
      description = excluded.description,
      display_order = excluded.display_order
  `);

  const extraDefs: Array<[string, string, string, string, string, string, number]> = [
    ["gender_attribution", "男女別規定の構造", "appearance", "服装・身だしなみ", '["allowed","conditional","restricted","unspecified"]', "直接男女別・性別による衣服強制・衣服連動・ジェンダーフリー選択制の区別", 25],
    ["smartphone_sanction", "スマホ違反時の制裁", "governance", "指導・運用", '["conditional","restricted","prohibited","unspecified"]', "スマホ・携帯電話の校則違反に対する預かり・保護者引取・特別指導等", 145],
    ["appearance_sanction", "服装・頭髪違反時の制裁", "governance", "指導・運用", '["conditional","restricted","prohibited","unspecified"]', "服装・頭髪・化粧違反に対する帰宅指導・再購入・没収・特別指導等", 150],
    ["exam_cheating_sanction", "考査不正時の制裁", "governance", "指導・運用", '["restricted","prohibited","unspecified"]', "定期考査の不正行為に対する0点処分・停学・退学等", 155],
  ];

  const upsertSchool = db.prepare(`
    INSERT INTO schools (school_code, name, prefecture, prefecture_name, owner_type, gender_type, kousoku_url)
    VALUES (?, ?, ?, ?, 'public', 'coed', ?)
    ON CONFLICT(school_code) DO UPDATE SET
      name = excluded.name,
      prefecture = excluded.prefecture,
      prefecture_name = excluded.prefecture_name,
      kousoku_url = COALESCE(excluded.kousoku_url, schools.kousoku_url),
      updated_at = datetime('now')
    RETURNING id
  `);

  const upsertSource = db.prepare(`
    INSERT INTO rule_sources (school_id, source_type, source_url, external_id, title, published_at, modified_at, text_length)
    VALUES (?, 'kousoku_org', ?, ?, ?, ?, ?, ?)
    ON CONFLICT(school_id, source_type, external_id) DO UPDATE SET
      source_url = excluded.source_url,
      title = excluded.title,
      text_length = excluded.text_length
    RETURNING id
  `);

  const upsertAttr = db.prepare(`
    INSERT INTO school_attributes (school_id, attribute_key, normalized_value, display_value, detail_summary, gender_scope, source_id, confidence, extracted_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(school_id, attribute_key) DO UPDATE SET
      normalized_value = excluded.normalized_value,
      display_value = excluded.display_value,
      detail_summary = excluded.detail_summary,
      gender_scope = excluded.gender_scope,
      source_id = excluded.source_id,
      confidence = excluded.confidence,
      extracted_by = excluded.extracted_by,
      updated_at = datetime('now')
  `);

  const upsertCluster = db.prepare(`
    INSERT INTO school_clusters (school_id, model_version, cluster_id, cluster_name, labels_json, confidence)
    VALUES (?, 'jev-1.14.0-v2', ?, ?, ?, 1.0)
    ON CONFLICT(school_id, model_version) DO UPDATE SET
      cluster_id = excluded.cluster_id,
      cluster_name = excluded.cluster_name,
      labels_json = excluded.labels_json,
      assigned_at = datetime('now')
  `);

  let importedSchools = 0;
  let importedAttrs = 0;

  const tx = db.transaction(() => {
    for (const def of extraDefs) {
      upsertAttrDef.run(...def);
    }

    for (const rec of jevRecords) {
      const meta = metaMap.get(rec.schoolCode);
      const pref = rec.prefecture || meta?.prefecture || "unknown";
      const prefName = meta?.prefectureName || pref;
      const url = rec.url || meta?.url || `https://www.kousoku.org/${pref}/${rec.schoolCode.toLowerCase()}/`;

      const row = upsertSchool.get(rec.schoolCode, rec.schoolName, pref, prefName, url) as { id: number };
      const schoolId = row.id;

      const srcRow = upsertSource.get(
        schoolId,
        url,
        rec.schoolCode,
        meta?.title ?? `${rec.schoolName} 校則`,
        meta?.publishedAt ?? null,
        meta?.modifiedAt ?? null,
        rec.textLength,
      ) as { id: number };

      const attrs = mapJevToAttributes(rec);
      for (const attr of attrs) {
        upsertAttr.run(
          schoolId,
          attr.key,
          attr.normalizedValue,
          attr.displayValue,
          attr.detailSummary,
          attr.genderScope,
          srcRow.id,
          attr.confidence,
          rec.model,
        );
        importedAttrs++;
      }

      // Store active Jev high-confidence labels in school_clusters
      const activeLabels: Array<string> = [];
      for (const [k, v] of Object.entries(rec.answers)) {
        if (v.type === "noul" && v.noul >= 0.65) {
          activeLabels.push(k);
        } else if (v.type === "choice" && v.choice !== "not_mentioned" && v.confidence >= 0.65) {
          activeLabels.push(`${k}=${v.choice}`);
        }
      }
      const clusterId = activeLabels.some((l) => l === "meta__has_gender_free_uniform_types")
        ? "gender_free"
        : activeLabels.some((l) => l === "meta__has_direct_gender_rules")
          ? "gender_binary"
          : "general";
      upsertCluster.run(
        schoolId,
        clusterId,
        clusterId === "gender_free" ? "ジェンダーフリー制服導入校" : clusterId === "gender_binary" ? "男女別規定あり" : "標準・その他",
        JSON.stringify(activeLabels),
      );
      importedSchools++;
    }
  });

  const t0 = Date.now();
  tx();
  const ms = Date.now() - t0;

  const counts = db.query(`
    SELECT
      (SELECT COUNT(*) FROM schools) AS schools,
      (SELECT COUNT(*) FROM attribute_definitions) AS attr_defs,
      (SELECT COUNT(*) FROM school_attributes) AS school_attrs,
      (SELECT COUNT(*) FROM school_clusters) AS clusters
  `).get();

  db.close();
  process.stdout.write(
    `IMPORTED in ${ms}ms! processed=${importedSchools} schools, ${importedAttrs} attributes\nDB totals: ${JSON.stringify(counts)}\n`,
  );
}

await main();
