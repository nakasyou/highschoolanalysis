import { ruleSubmissions } from "@schema";
import { defineHandler } from "void";
import { db, desc } from "void/db";
import { env } from "void/env";
import { storage } from "void/storage";
import { verifySubmissionSessionToken } from "../../../../src/lib/submission-session";
import { verifyTurnstileToken } from "../../../../src/lib/turnstile";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB
const MAX_OTHER_FILE_BYTES = 100 * 1024 * 1024; // 100 MB (Workers single-request limit)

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

function firstString(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    const found = value.find((v): v is string => typeof v === "string");
    return found ?? "";
  }
  return "";
}

function extractFiles(value: unknown): Array<File> {
  if (Array.isArray(value)) {
    return value.filter(isUploadedFile);
  }
  return isUploadedFile(value) ? [value] : [];
}

export const POST = defineHandler(async (c) => {
  const body = await c.req.parseBody({ all: true });
  const schoolName = firstString(body.schoolName).trim();
  const rawNote = firstString(body.note).trim();
  const note = rawNote ? rawNote.slice(0, 500) : null;
  const turnstileToken =
    firstString(body["cf-turnstile-response"]) || firstString(body.turnstileToken);
  const sessionToken = firstString(body.sessionToken);
  const files = [...extractFiles(body.files), ...extractFiles(body.file)];

  if (!schoolName) {
    return c.json({ ok: false, error: "学校名を入力してください", field: "schoolName" }, 400);
  }
  if (files.length === 0 || files.some((f) => f.size === 0)) {
    return c.json({ ok: false, error: "ファイルを選択してください", field: "file" }, 400);
  }
  for (const f of files) {
    const { category } = classifyFile(f);
    const limit = category === "image" ? MAX_IMAGE_BYTES : MAX_OTHER_FILE_BYTES;
    if (f.size > limit) {
      const limitMb = Math.round(limit / (1024 * 1024));
      return c.json(
        {
          ok: false,
          error: `ファイルサイズが上限 (${limitMb}MB) を超えています (${f.name})`,
          field: "file",
        },
        400,
      );
    }
  }

  // セッショントークン または Cloudflare Turnstile 検証
  let verified = false;
  if (sessionToken) {
    verified = await verifySubmissionSessionToken(
      sessionToken,
      schoolName,
      env.TURNSTILE_SECRET_KEY ?? "",
    );
  }
  if (!verified) {
    const remoteIp =
      c.req.header("CF-Connecting-IP") ??
      c.req.header("X-Real-IP") ??
      c.req.header("X-Forwarded-For")?.split(",")[0]?.trim();

    const verify = await verifyTurnstileToken({
      token: turnstileToken,
      secretKey: env.TURNSTILE_SECRET_KEY,
      remoteIp,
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
  }

  const now = new Date();
  const yyyyMm = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const createdSubmissions = [];

  for (const file of files) {
    const { ext, category, mime } = classifyFile(file);
    const storageKey = `submissions/${yyyyMm}/${crypto.randomUUID()}.${ext}`;

    await storage.put(storageKey, await file.arrayBuffer(), {
      httpMetadata: {
        contentType: mime,
        contentDisposition: "attachment",
      },
      customMetadata: {
        schoolName,
        originalName: file.name,
      },
    });

    const [created] = await db
      .insert(ruleSubmissions)
      .values({
        schoolName,
        schoolCode: null,
        prefecture: "",
        prefectureName: "",
        fileName: file.name,
        fileType: mime,
        fileCategory: category,
        fileSize: file.size,
        storageKey,
        note,
        status: "received",
      })
      .returning();

    createdSubmissions.push(created);
  }

  return c.json(
    { ok: true, submission: createdSubmissions[0], submissions: createdSubmissions },
    201,
  );
});
