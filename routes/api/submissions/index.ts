import { ruleSubmissions } from "@schema";
import { defineHandler } from "void";
import { db, desc } from "void/db";
import { env } from "void/env";
import { storage } from "void/storage";
import { getPrefectureBySlug } from "../../../src/lib/prefectures";
import { verifyTurnstileToken } from "../../../src/lib/turnstile";

const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

const MIME_TO_EXT: Record<string, { ext: string; category: "image" | "pdf" | "other" }> = {
  "image/jpeg": { ext: "jpg", category: "image" },
  "image/png": { ext: "png", category: "image" },
  "image/webp": { ext: "webp", category: "image" },
  "image/heic": { ext: "heic", category: "image" },
  "image/heif": { ext: "heif", category: "image" },
  "image/gif": { ext: "gif", category: "image" },
  "application/pdf": { ext: "pdf", category: "pdf" },
  "text/plain": { ext: "txt", category: "other" },
  "text/csv": { ext: "csv", category: "other" },
  "application/msword": { ext: "doc", category: "other" },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": {
    ext: "docx",
    category: "other",
  },
};

function classifyFile(file: File): {
  ext: string;
  category: "image" | "pdf" | "other";
  mime: string;
} {
  const mime = file.type || "application/octet-stream";
  const mapped = MIME_TO_EXT[mime];
  if (mapped) {
    return { ...mapped, mime };
  }
  const rawExt =
    file.name
      .split(".")
      .pop()
      ?.toLowerCase()
      .replaceAll(/[^a-z0-9]/g, "") ?? "";
  const safeExt = rawExt.length > 0 && rawExt.length <= 10 ? rawExt : "bin";
  const category = mime.startsWith("image/")
    ? "image"
    : mime === "application/pdf" || safeExt === "pdf"
      ? "pdf"
      : "other";
  return { ext: safeExt, category, mime };
}

function isUploadedFile(value: unknown): value is File {
  return (
    typeof value === "object" &&
    value !== null &&
    "size" in value &&
    typeof value.size === "number" &&
    "name" in value &&
    typeof value.name === "string" &&
    "arrayBuffer" in value &&
    typeof value.arrayBuffer === "function"
  );
}

export const GET = defineHandler(async () => {
  const rows = await db
    .select({
      id: ruleSubmissions.id,
      schoolName: ruleSubmissions.schoolName,
      schoolCode: ruleSubmissions.schoolCode,
      prefecture: ruleSubmissions.prefecture,
      prefectureName: ruleSubmissions.prefectureName,
      fileName: ruleSubmissions.fileName,
      fileType: ruleSubmissions.fileType,
      fileCategory: ruleSubmissions.fileCategory,
      fileSize: ruleSubmissions.fileSize,
      status: ruleSubmissions.status,
      submittedAt: ruleSubmissions.submittedAt,
    })
    .from(ruleSubmissions)
    .orderBy(desc(ruleSubmissions.id))
    .limit(50);

  return { submissions: rows };
});

export const POST = defineHandler(async (c) => {
  const body = await c.req.parseBody();
  const schoolName = typeof body.schoolName === "string" ? body.schoolName.trim() : "";
  const schoolCode =
    typeof body.schoolCode === "string" && body.schoolCode.trim()
      ? body.schoolCode.trim().toUpperCase()
      : null;
  const prefectureSlug =
    typeof body.prefecture === "string" ? body.prefecture.trim().toLowerCase() : "";
  const note =
    typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 500) : null;
  const turnstileToken =
    typeof body["cf-turnstile-response"] === "string"
      ? body["cf-turnstile-response"]
      : typeof body.turnstileToken === "string"
        ? body.turnstileToken
        : "";
  const file = body.file;

  if (!schoolName) {
    return c.json({ ok: false, error: "学校名を入力してください", field: "schoolName" }, 400);
  }
  const pref = getPrefectureBySlug(prefectureSlug);
  if (!pref) {
    return c.json({ ok: false, error: "都道府県を選択してください", field: "prefecture" }, 400);
  }
  if (!isUploadedFile(file) || file.size === 0) {
    return c.json({ ok: false, error: "ファイルを選択してください", field: "file" }, 400);
  }
  if (file.size > MAX_FILE_BYTES) {
    return c.json(
      { ok: false, error: "ファイルサイズは20MB以下にしてください", field: "file" },
      400,
    );
  }

  // Cloudflare Turnstile 検証
  const verify = await verifyTurnstileToken({
    token: turnstileToken,
    secretKey: env.TURNSTILE_SECRET_KEY,
    remoteIp: c.req.header("CF-Connecting-IP") ?? c.req.header("X-Forwarded-For"),
  });
  if (!verify.success) {
    return c.json(
      {
        ok: false,
        error: "人間確認 (Turnstile) に失敗しました。もう一度お試しください。",
        field: "turnstile",
        codes: verify.errorCodes,
      },
      400,
    );
  }

  const { ext, category, mime } = classifyFile(file);
  const now = new Date();
  const yyyyMm = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const storageKey = `submissions/${yyyyMm}/${pref.slug}/${crypto.randomUUID()}.${ext}`;

  await storage.put(storageKey, await file.arrayBuffer(), {
    httpMetadata: {
      contentType: mime,
      contentDisposition: "attachment",
    },
    customMetadata: {
      schoolName,
      prefecture: pref.slug,
      originalName: file.name,
    },
  });

  const [created] = await db
    .insert(ruleSubmissions)
    .values({
      schoolName,
      schoolCode,
      prefecture: pref.slug,
      prefectureName: pref.name,
      fileName: file.name,
      fileType: mime,
      fileCategory: category,
      fileSize: file.size,
      storageKey,
      note,
      status: "received",
    })
    .returning();

  return c.json({ ok: true, submission: created }, 201);
});
