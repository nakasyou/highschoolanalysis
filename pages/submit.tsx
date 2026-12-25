import { useRouter } from "@void/react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Loader2,
  Upload,
} from "lucide-react";
import { useRef, useState } from "react";
import { TurnstileWidget } from "../src/components/TurnstileWidget";
import { Button } from "../src/components/ui/Button";
import { Select } from "../src/components/ui/Select";
import { PREFECTURES } from "../src/lib/prefectures";
import type { Props } from "./submit.server";

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const FILE_CATEGORY_LABELS: Record<string, string> = {
  image: "画像",
  pdf: "PDF",
  other: "その他",
};

export default function SubmitPage({ turnstileSiteKey, recentSubmissions }: Props) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [schoolName, setSchoolName] = useState("");
  const [prefecture, setPrefecture] = useState("");
  const [schoolCode, setSchoolCode] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReset, setTurnstileReset] = useState(0);

  const [submitting, setSubmitting] = useState(false);
  const [submittedOk, setSubmittedOk] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const prefectureOptions = PREFECTURES.map((p) => ({
    value: p.slug,
    label: p.name,
  }));

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMsg(null);
    setSubmittedOk(false);

    if (!schoolName.trim()) {
      setErrorMsg("学校名を入力してください。");
      return;
    }
    if (!prefecture) {
      setErrorMsg("都道府県を選択してください。");
      return;
    }
    if (!file) {
      setErrorMsg("アップロードするファイルを選択してください。");
      return;
    }
    if (!turnstileToken) {
      setErrorMsg("人間確認 (Turnstile) の完了を待ってから送信してください。");
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.set("schoolName", schoolName.trim());
      formData.set("prefecture", prefecture);
      if (schoolCode.trim()) {
        formData.set("schoolCode", schoolCode.trim());
      }
      if (note.trim()) {
        formData.set("note", note.trim());
      }
      formData.set("file", file);
      formData.set("cf-turnstile-response", turnstileToken);

      const response = await fetch("/api/submissions", {
        method: "POST",
        body: formData,
      });
      const result = await response.json<{ ok?: boolean; error?: string }>();

      if (!response.ok || !result.ok) {
        setErrorMsg(result.error ?? `送信に失敗しました (HTTP ${response.status})`);
        setTurnstileReset((n) => n + 1);
        return;
      }

      setSubmittedOk(true);
      setSchoolName("");
      setPrefecture("");
      setSchoolCode("");
      setNote("");
      setFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      setTurnstileReset((n) => n + 1);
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
          <p className="page-meta">生徒手帳の写真・PDF・その他資料 (最大20MB)</p>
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
        <div className="form-row-2">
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
            <label htmlFor="prefecture-select" className="field-label">
              都道府県<span className="field-req">*</span>
            </label>
            <Select
              id="prefecture-select"
              value={prefecture}
              onValueChange={setPrefecture}
              options={prefectureOptions}
              placeholder="都道府県を選択"
              ariaLabel="都道府県"
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="school-code" className="field-label">
            学校コード (任意)
          </label>
          <input
            id="school-code"
            name="schoolCode"
            className="ui-input"
            value={schoolCode}
            onChange={(e) => setSchoolCode(e.target.value)}
            placeholder="例: D111210000469"
          />
        </div>

        <div className="field">
          <label htmlFor="rule-file" className="field-label">
            校則ファイル<span className="field-req">*</span>
          </label>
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
              const dropped = e.dataTransfer.files?.[0];
              if (dropped) {
                setFile(dropped);
              }
            }}
          >
            <input
              ref={fileInputRef}
              id="rule-file"
              type="file"
              accept="image/*,.pdf,.txt,.csv,.doc,.docx"
              style={{ display: "none" }}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            {file ? (
              <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                {file.type.startsWith("image/") ? (
                  <ImageIcon size={18} strokeWidth={1.8} aria-hidden="true" />
                ) : (
                  <FileText size={18} strokeWidth={1.8} aria-hidden="true" />
                )}
                <span style={{ fontWeight: 500 }}>{file.name}</span>
                <span className="page-meta">({formatFileSize(file.size)})</span>
              </div>
            ) : (
              <div
                style={{
                  display: "grid",
                  gap: 6,
                  justifyItems: "center",
                  color: "var(--text-secondary)",
                }}
              >
                <Upload size={20} strokeWidth={1.7} aria-hidden="true" />
                <span>クリックまたはドラッグ＆ドロップでファイルを選択</span>
                <span className="page-meta">JPG / PNG / WebP / HEIC / PDF / その他</span>
              </div>
            )}
          </div>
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
          <Button type="submit" variant="primary" disabled={submitting}>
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
                  <th>都道府県</th>
                  <th>種別</th>
                  <th>サイズ</th>
                  <th>受付日時</th>
                </tr>
              </thead>
              <tbody>
                {recentSubmissions.map((item) => (
                  <tr key={item.id}>
                    <td style={{ fontWeight: 500 }}>{item.schoolName}</td>
                    <td>{item.prefectureName}</td>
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
