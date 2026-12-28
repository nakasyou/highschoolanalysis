import { useRouter } from "@void/react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { TurnstileWidget } from "../src/components/TurnstileWidget";
import { Button } from "../src/components/ui/Button";
import type { WorkerRequest, WorkerResponse } from "../src/workers/file-processor.worker";
import type { Props } from "./submit.server";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB per image
const MAX_IMAGE_COUNT = 100;
const MAX_OTHER_TOTAL_BYTES = 500 * 1024 * 1024; // 500 MB total for PDF/other
const MAX_SINGLE_OTHER_BYTES = 100 * 1024 * 1024; // 100 MB single upload limit

type ItemStatus = "ready" | "resizing" | "rasterizing" | "uploading" | "done" | "error";

interface UploadItem {
  id: string;
  file: File;
  originalName: string;
  status: ItemStatus;
  progress: number; // 0-100
  statusText?: string;
  error?: string;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isImageFile(file: File): boolean {
  return (
    file.type.startsWith("image/") || /\.(jpe?g|png|webp|heic|heif|gif|bmp|avif)$/i.test(file.name)
  );
}

function isPdfFile(file: File): boolean {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

const FILE_CATEGORY_LABELS: Record<string, string> = {
  image: "画像",
  pdf: "PDF",
  other: "その他",
};

function uploadSingleFileWithProgress(
  formData: FormData,
  onProgress: (percent: number) => void,
): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/internal/submissions");
    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    });
    xhr.addEventListener("load", () => {
      try {
        const parsed: unknown = JSON.parse(xhr.responseText);
        const ok =
          typeof parsed === "object" && parsed !== null && "ok" in parsed && parsed.ok === true;
        const error =
          typeof parsed === "object" &&
          parsed !== null &&
          "error" in parsed &&
          typeof parsed.error === "string"
            ? parsed.error
            : undefined;
        if (xhr.status >= 200 && xhr.status < 300 && ok) {
          onProgress(100);
          resolve({ ok: true });
        } else {
          resolve({
            ok: false,
            error: error ?? `送信に失敗しました (HTTP ${xhr.status})`,
          });
        }
      } catch {
        resolve({ ok: false, error: `送信に失敗しました (HTTP ${xhr.status})` });
      }
    });
    xhr.addEventListener("error", () => {
      reject(new Error("通信エラーが発生しました"));
    });
    xhr.send(formData);
  });
}

export default function SubmitPage({
  turnstileSiteKey,
  recentSubmissions,
  initialSchoolName,
}: Props) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const workerRef = useRef<Worker | null>(null);

  const [schoolName, setSchoolName] = useState(initialSchoolName);

  useEffect(() => {
    if (initialSchoolName) {
      setSchoolName(initialSchoolName);
    }
  }, [initialSchoolName]);
  const [note, setNote] = useState("");
  const [items, setItems] = useState<Array<UploadItem>>([]);
  const [dragging, setDragging] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReset, setTurnstileReset] = useState(0);

  const [submitting, setSubmitting] = useState(false);
  const [submittedOk, setSubmittedOk] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const worker = new Worker(new URL("../src/workers/file-processor.worker.ts", import.meta.url), {
      type: "module",
    });
    workerRef.current = worker;

    worker.addEventListener("message", (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.type === "progress") {
        setItems((prev) =>
          prev.map((item) =>
            item.id === msg.id
              ? {
                  ...item,
                  status: "rasterizing",
                  progress: Math.round((msg.currentPage / msg.totalPages) * 100),
                  statusText: `画像化しています... (${msg.currentPage}/${msg.totalPages})`,
                }
              : item,
          ),
        );
      } else if (msg.type === "result-image") {
        const resizedFile = new File([msg.blob], msg.fileName, { type: "image/jpeg" });
        setItems((prev) =>
          prev.map((item) =>
            item.id === msg.id
              ? {
                  ...item,
                  file: resizedFile,
                  status: "ready",
                  progress: 0,
                  statusText: "リサイズ完了",
                }
              : item,
          ),
        );
      } else if (msg.type === "result-pdf") {
        const pageItems: Array<UploadItem> = msg.pages.map((p, idx) => ({
          id: `${msg.id}-p${idx + 1}`,
          file: new File([p.blob], p.fileName, { type: "image/jpeg" }),
          originalName: p.fileName,
          status: "ready",
          progress: 0,
          statusText: "PDFから画像化済み",
        }));
        setItems((prev) => {
          const next: Array<UploadItem> = [];
          for (const item of prev) {
            if (item.id === msg.id) {
              next.push(...pageItems);
            } else {
              next.push(item);
            }
          }
          return next;
        });
      } else if (msg.type === "error") {
        setItems((prev) =>
          prev.map((item) =>
            item.id === msg.id
              ? {
                  ...item,
                  status: "error",
                  statusText: undefined,
                  error: msg.message,
                }
              : item,
          ),
        );
      }
    });

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  function addFiles(incoming: FileList | Array<File>) {
    const list = Array.from(incoming);
    if (list.length === 0) {
      return;
    }
    setErrorMsg(null);

    const currentImages = items.filter((i) => isImageFile(i.file)).length;
    const incomingImages = list.filter((f) => isImageFile(f)).length;
    if (currentImages + incomingImages > MAX_IMAGE_COUNT) {
      setErrorMsg(`写真は最大${MAX_IMAGE_COUNT}枚まで選択できます。`);
      return;
    }

    const currentOtherBytes = items
      .filter((i) => !isImageFile(i.file))
      .reduce((sum, i) => sum + i.file.size, 0);
    const incomingOtherBytes = list
      .filter((f) => !isImageFile(f))
      .reduce((sum, f) => sum + f.size, 0);
    const otherTotalExceeded = currentOtherBytes + incomingOtherBytes > MAX_OTHER_TOTAL_BYTES;

    const existingKeys = new Set(
      items.map((i) => `${i.originalName}:${i.file.size}:${i.file.lastModified}`),
    );

    const newItems: Array<UploadItem> = [];
    const workerJobs: Array<WorkerRequest> = [];

    for (const file of list) {
      const dedupKey = `${file.name}:${file.size}:${file.lastModified}`;
      if (existingKeys.has(dedupKey)) {
        continue;
      }
      existingKeys.add(dedupKey);
      const id = crypto.randomUUID();

      if (isImageFile(file) && file.size > MAX_IMAGE_BYTES) {
        newItems.push({
          id,
          file,
          originalName: file.name,
          status: "resizing",
          progress: 0,
          statusText: "リサイズしています...",
        });
        workerJobs.push({
          id,
          type: "resize-image",
          file,
          maxBytes: MAX_IMAGE_BYTES,
        });
      } else if (isPdfFile(file) && (otherTotalExceeded || file.size > MAX_SINGLE_OTHER_BYTES)) {
        newItems.push({
          id,
          file,
          originalName: file.name,
          status: "rasterizing",
          progress: 0,
          statusText: "PDFを画像化しています...",
        });
        workerJobs.push({
          id,
          type: "rasterize-pdf",
          file,
          maxBytesPerPage: MAX_IMAGE_BYTES,
        });
      } else if (!isImageFile(file) && otherTotalExceeded) {
        newItems.push({
          id,
          file,
          originalName: file.name,
          status: "error",
          progress: 0,
          error: "PDF・その他ファイルの合計サイズが500MBを超えています。",
        });
      } else {
        newItems.push({
          id,
          file,
          originalName: file.name,
          status: "ready",
          progress: 0,
        });
      }
    }

    if (newItems.length > 0) {
      setItems((prev) => [...prev, ...newItems]);
      for (const job of workerJobs) {
        workerRef.current?.postMessage(job);
      }
    }
  }

  function removeItem(id: string) {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }

  const isProcessingFiles = items.some(
    (item) => item.status === "resizing" || item.status === "rasterizing",
  );

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMsg(null);
    setSubmittedOk(false);

    if (!schoolName.trim()) {
      setErrorMsg("学校名を入力してください。");
      return;
    }
    if (items.length === 0) {
      setErrorMsg("アップロードするファイルを選択してください。");
      return;
    }
    if (isProcessingFiles) {
      setErrorMsg("ファイルのリサイズ・画像化が完了するまでお待ちください。");
      return;
    }
    const imageCount = items.filter((i) => isImageFile(i.file)).length;
    if (imageCount > MAX_IMAGE_COUNT) {
      setErrorMsg(`写真は最大${MAX_IMAGE_COUNT}枚まで送信できます。`);
      return;
    }
    const otherTotalBytes = items
      .filter((i) => !isImageFile(i.file))
      .reduce((sum, i) => sum + i.file.size, 0);
    if (otherTotalBytes > MAX_OTHER_TOTAL_BYTES) {
      setErrorMsg("PDF・その他ファイルの合計サイズは500MB以下にしてください。");
      return;
    }
    if (!turnstileToken) {
      setErrorMsg("人間確認 (Turnstile) の完了を待ってから送信してください。");
      return;
    }

    setSubmitting(true);
    try {
      const sessionRes = await fetch("/api/internal/submissions/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          schoolName: schoolName.trim(),
          turnstileToken,
        }),
      });
      const sessionData = await sessionRes.json<{
        ok?: boolean;
        sessionToken?: string;
        error?: string;
      }>();

      if (!sessionRes.ok || !sessionData.ok || !sessionData.sessionToken) {
        setErrorMsg(sessionData.error ?? `認証に失敗しました (HTTP ${sessionRes.status})`);
        setTurnstileReset((n) => n + 1);
        return;
      }

      const sessionToken = sessionData.sessionToken;
      let hasError = false;

      for (const item of items) {
        if (item.status === "done") {
          continue;
        }
        setItems((prev) =>
          prev.map((curr) =>
            curr.id === item.id
              ? {
                  ...curr,
                  status: "uploading",
                  progress: 0,
                  statusText: "送信中 0%",
                  error: undefined,
                }
              : curr,
          ),
        );

        const formData = new FormData();
        formData.set("schoolName", schoolName.trim());
        if (note.trim()) {
          formData.set("note", note.trim());
        }
        formData.set("sessionToken", sessionToken);
        formData.append("files", item.file);

        try {
          const uploadResult = await uploadSingleFileWithProgress(formData, (percent) => {
            setItems((prev) =>
              prev.map((curr) =>
                curr.id === item.id
                  ? {
                      ...curr,
                      status: "uploading",
                      progress: percent,
                      statusText: `送信中 ${percent}%`,
                    }
                  : curr,
              ),
            );
          });

          if (!uploadResult.ok) {
            hasError = true;
            setItems((prev) =>
              prev.map((curr) =>
                curr.id === item.id
                  ? {
                      ...curr,
                      status: "error",
                      statusText: undefined,
                      error: uploadResult.error ?? "送信に失敗しました",
                    }
                  : curr,
              ),
            );
          } else {
            setItems((prev) =>
              prev.map((curr) =>
                curr.id === item.id
                  ? {
                      ...curr,
                      status: "done",
                      progress: 100,
                      statusText: "送信完了",
                    }
                  : curr,
              ),
            );
          }
        } catch {
          hasError = true;
          setItems((prev) =>
            prev.map((curr) =>
              curr.id === item.id
                ? {
                    ...curr,
                    status: "error",
                    statusText: undefined,
                    error: "通信エラーが発生しました",
                  }
                : curr,
            ),
          );
        }
      }

      setTurnstileReset((n) => n + 1);
      if (hasError) {
        setErrorMsg("一部のファイルの送信に失敗しました。各ファイルの状況を確認してください。");
        return;
      }

      setSubmittedOk(true);
      setSchoolName("");
      setNote("");
      setItems([]);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      await router.refresh();
    } catch {
      setErrorMsg("通信エラーが発生しました。時間をおいて再度お試しください。");
      setTurnstileReset((n) => n + 1);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="form-layout">
      <div className="page-head">
        <div>
          <h1 className="page-title">校則資料を投稿</h1>
        </div>
      </div>

      {submittedOk && (
        <div
          className="alert-banner"
          data-tone="success"
          style={{ marginBottom: 16 }}
          role="status"
        >
          <CheckCircle2
            size={17}
            strokeWidth={2}
            style={{ flexShrink: 0, marginTop: 1 }}
            aria-hidden="true"
          />
          <span>資料を受け付けました。ご協力ありがとうございます。</span>
        </div>
      )}

      {errorMsg && (
        <div className="alert-banner" data-tone="error" style={{ marginBottom: 16 }} role="alert">
          <AlertCircle
            size={17}
            strokeWidth={2}
            style={{ flexShrink: 0, marginTop: 1 }}
            aria-hidden="true"
          />
          <span>{errorMsg}</span>
        </div>
      )}

      <form
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
        className="form-grid"
        noValidate
      >
        <div className="field">
          <label htmlFor="school-name" className="field-label">
            学校名<span className="field-req">*</span>
          </label>
          <input
            id="school-name"
            name="schoolName"
            className="ui-input"
            value={schoolName}
            onChange={(e) => setSchoolName(e.target.value)}
            placeholder="例: 埼玉県立草加高等学校"
            required
          />
        </div>

        <div className="field">
          <label htmlFor="rule-file" className="field-label">
            校則ファイル<span className="field-req">*</span>
          </label>
          <p className="page-meta" style={{ margin: 0 }}>
            写真: 1ファイル最大8MB (超過時は自動リサイズ・最大100枚) / PDF・その他: 合計最大500MB
          </p>
          <div
            className="dropzone"
            data-dragging={dragging}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                addFiles(e.dataTransfer.files);
              }
            }}
          >
            <input
              ref={fileInputRef}
              id="rule-file"
              type="file"
              multiple
              accept="image/*,.pdf,.txt,.csv,.doc,.docx"
              style={{ display: "none" }}
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  addFiles(e.target.files);
                }
                e.target.value = "";
              }}
            />
            <div
              style={{
                display: "grid",
                gap: 6,
                justifyItems: "center",
                color: "var(--text-secondary)",
              }}
            >
              <Upload size={20} strokeWidth={1.7} aria-hidden="true" />
              <span>クリックまたはドラッグ＆ドロップでファイルを選択 (複数可)</span>
              <span className="page-meta">JPG / PNG / WebP / HEIC / PDF / その他</span>
            </div>
          </div>
          {items.length > 0 && (
            <ul
              style={{
                listStyle: "none",
                margin: "8px 0 0",
                padding: 0,
                display: "grid",
                gap: 6,
              }}
            >
              {items.map((item) => (
                <li
                  key={item.id}
                  style={{
                    display: "grid",
                    gap: 6,
                    padding: "8px 10px",
                    border: "1px solid var(--border)",
                    borderRadius: 6,
                    fontSize: 13,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 8,
                        minWidth: 0,
                      }}
                    >
                      {item.status === "resizing" ||
                      item.status === "rasterizing" ||
                      item.status === "uploading" ? (
                        <Loader2
                          size={15}
                          strokeWidth={2}
                          className="spin"
                          style={{ flexShrink: 0 }}
                          aria-hidden="true"
                        />
                      ) : item.status === "done" ? (
                        <CheckCircle2
                          size={15}
                          strokeWidth={2}
                          style={{ flexShrink: 0, color: "var(--success, #16a34a)" }}
                          aria-hidden="true"
                        />
                      ) : item.status === "error" ? (
                        <AlertCircle
                          size={15}
                          strokeWidth={2}
                          style={{ flexShrink: 0, color: "var(--danger, #dc2626)" }}
                          aria-hidden="true"
                        />
                      ) : isImageFile(item.file) ? (
                        <ImageIcon
                          size={16}
                          strokeWidth={1.8}
                          style={{ flexShrink: 0 }}
                          aria-hidden="true"
                        />
                      ) : (
                        <FileText
                          size={16}
                          strokeWidth={1.8}
                          style={{ flexShrink: 0 }}
                          aria-hidden="true"
                        />
                      )}
                      <span
                        style={{
                          fontWeight: 500,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {item.file.name}
                      </span>
                      <span className="page-meta" style={{ flexShrink: 0 }}>
                        ({formatFileSize(item.file.size)})
                      </span>
                    </span>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 8,
                        flexShrink: 0,
                      }}
                    >
                      {item.statusText && (
                        <span className="page-meta" style={{ fontSize: 12 }}>
                          {item.statusText}
                        </span>
                      )}
                      {item.error && (
                        <span
                          style={{
                            fontSize: 12,
                            color: "var(--danger, #dc2626)",
                          }}
                        >
                          {item.error}
                        </span>
                      )}
                      {!submitting && (
                        <button
                          type="button"
                          onClick={() => removeItem(item.id)}
                          aria-label={`${item.file.name} を削除`}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            border: "none",
                            background: "transparent",
                            color: "var(--text-secondary)",
                            cursor: "pointer",
                            padding: 2,
                          }}
                        >
                          <X size={15} strokeWidth={2} aria-hidden="true" />
                        </button>
                      )}
                    </span>
                  </div>
                  {(item.status === "uploading" || item.status === "rasterizing") && (
                    <div
                      style={{
                        height: 4,
                        width: "100%",
                        background: "var(--border)",
                        borderRadius: 999,
                        overflow: "hidden",
                      }}
                    >
                      <div
                        style={{
                          height: "100%",
                          width: `${item.progress}%`,
                          background: "var(--accent, #2563eb)",
                          transition: "width 120ms ease-out",
                        }}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="field">
          <label htmlFor="submission-note" className="field-label">
            補足メモ (任意)
          </label>
          <textarea
            id="submission-note"
            name="note"
            className="ui-textarea"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="年度や生徒手帳のページ情報など"
            maxLength={500}
          />
        </div>

        <div className="field">
          <TurnstileWidget
            siteKey={turnstileSiteKey}
            resetSignal={turnstileReset}
            onTokenChange={setTurnstileToken}
          />
        </div>

        <div>
          <Button type="submit" variant="primary" disabled={submitting || isProcessingFiles}>
            {submitting ? (
              <Loader2 size={15} strokeWidth={2} className="spin" aria-hidden="true" />
            ) : submittedOk ? (
              <Check size={15} strokeWidth={2} aria-hidden="true" />
            ) : (
              <Upload size={15} strokeWidth={1.8} aria-hidden="true" />
            )}
            {submitting ? "送信中..." : "資料を送信"}
          </Button>
        </div>
      </form>

      {recentSubmissions.length > 0 && (
        <section style={{ marginTop: 36 }}>
          <h2 className="detail-section-title">最近の受付履歴</h2>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>学校名</th>
                  <th>種別</th>
                  <th>サイズ</th>
                  <th>受付日時</th>
                </tr>
              </thead>
              <tbody>
                {recentSubmissions.map((item) => (
                  <tr key={item.id}>
                    <td style={{ fontWeight: 500 }}>{item.schoolName}</td>
                    <td>{FILE_CATEGORY_LABELS[item.fileCategory] ?? item.fileCategory}</td>
                    <td className="code-mono">{formatFileSize(item.fileSize)}</td>
                    <td className="code-mono">{item.submittedAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
