import { useEffect, useRef, useState } from "react";
import Markdown from "../components/Markdown.jsx";
import { api } from "../api";
import DocSelect from "../components/DocSelect.jsx";

const LOADING_STEPS = [
  "Читаю матеріал…",
  "Виписую формули й правила…",
  "Розбираю приклади…",
  "Оформлюю конспект…",
];

function LoadingCard() {
  const [step, setStep] = useState(0);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    setStep(Math.min(Math.floor(seconds / 12), LOADING_STEPS.length - 1));
  }, [seconds]);

  return (
    <div className="card loading-card">
      <div className="spinner" />
      <div>
        <div className="loading-title">{LOADING_STEPS[step]}</div>
        <div className="muted small">
          {seconds} с. Великі матеріали обробляються частинами, це може тривати 1–3 хвилини.
        </div>
      </div>
      <div className="skeleton">
        <span style={{ width: "40%" }} />
        <span style={{ width: "95%" }} />
        <span style={{ width: "85%" }} />
        <span style={{ width: "35%" }} />
        <span style={{ width: "90%" }} />
      </div>
    </div>
  );
}

export default function SummaryPage({ allDocs: documents, preset }) {
  const [docId, setDocId] = useState(preset?.documentId ?? null);
  const [summary, setSummary] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const doc = documents.find((d) => d.id === docId);

  const handledPreset = useRef(null); // захист від подвійного запуску ефекту в режимі розробки
  useEffect(() => {
    if (!preset?.documentId || handledPreset.current === preset.at) return;
    handledPreset.current = preset.at;
    generate(false, preset.documentId);
  }, [preset?.at]);

  const generate = async (regenerate = false, id = docId) => {
    if (!id) return;
    setError("");
    setLoading(true);
    try {
      const res = await api.summary(id, regenerate);
      setSummary(res.summary);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const copy = async () => {
    await navigator.clipboard.writeText(summary);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const download = () => {
    const name = (doc?.filename || "konspekt").replace(/\.[^.]+$/, "");
    const blob = new Blob([`# Конспект: ${doc?.filename || ""}\n\n${summary}`], { type: "text/markdown;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${name}-конспект.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const words = summary ? summary.split(/\s+/).filter(Boolean).length : 0;

  return (
    <div className="page summary-page">
      <h2 className="no-print">Конспект теми</h2>
      <div className="toolbar no-print">
        <DocSelect documents={documents} value={docId} onChange={(id) => { setDocId(id); setSummary(""); setError(""); }} />
        <button className="primary" disabled={!docId || loading} onClick={() => generate(false)}>
          {loading ? "Генерую…" : "Зробити конспект"}
        </button>
      </div>

      {!docId && !summary && (
        <div className="card empty-state no-print">
          <div className="empty-title">Оберіть матеріал, і асистент складе конспект теми</div>
          <div className="muted small">Головна ідея, формули й правила, розібрані приклади і типові помилки.</div>
        </div>
      )}

      {loading && <LoadingCard />}
      {error && <div className="error">{error}</div>}

      {summary && !loading && (
        <article className="sheet summary-card">
          <header className="summary-head">
            <div>
                            <div className="summary-title">{doc?.filename}</div>
              <div className="muted small">{words} слів, читати близько {Math.max(1, Math.round(words / 180))} хв</div>
            </div>
            <div className="summary-actions no-print">
              <button onClick={copy}>{copied ? "✓ Скопійовано" : "Копіювати"}</button>
              <button onClick={download}>Завантажити .md</button>
              <button onClick={() => window.print()}>Друк або PDF</button>
              <button onClick={() => generate(true)} title="Згенерувати заново">↻ Ще раз</button>
            </div>
          </header>
          <div className="markdown summary-body">
            <Markdown>{summary}</Markdown>
          </div>
        </article>
      )}
    </div>
  );
}
