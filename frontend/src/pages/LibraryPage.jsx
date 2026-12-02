import { useRef, useState } from "react";
import { api } from "../api";
import { IconFile, IconUpload } from "../components/Icons.jsx";
import DailyProblem from "../components/DailyProblem.jsx";

const GRADE_GROUPS = ["5–6", "7", "8", "9", "10–11"];
const gradeGroup = (grade) => {
  const n = parseInt(grade, 10);
  if (n <= 6) return "5–6";
  if (n >= 10) return "10–11";
  return String(n);
};

function TopicsSection({ topics, ready, open }) {
  const [group, setGroup] = useState("all");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = topics.filter(
    (t) => (group === "all" || gradeGroup(t.grade) === group) && (!q || t.title.toLowerCase().includes(q))
  );

  return (
    <section className="topics-section">
      <div className="section-head">
        <h2>Теми шкільної програми</h2>
        <input
          className="topic-search"
          type="search"
          placeholder="Знайти тему"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Пошук теми"
        />
      </div>
      <div className="grade-filter" role="group" aria-label="Клас">
        <button className={`chip ${group === "all" ? "active" : ""}`} onClick={() => setGroup("all")}>Усі класи</button>
        {GRADE_GROUPS.map((g) => {
          const n = topics.filter((t) => gradeGroup(t.grade) === g).length;
          return (
            <button key={g} className={`chip ${group === g ? "active" : ""}`} onClick={() => setGroup(g)} disabled={ready && n === 0}>
              {g} клас{topics.length > 0 && <span className="chip-count">{n}</span>}
            </button>
          );
        })}
      </div>

      {topics.length === 0 ? (
        <div className="card topics-loading">
          <div className="spinner small-spinner" />
          <span className="muted">Готуємо теми. Під час першого запуску це може тривати хвилину-дві.</span>
        </div>
      ) : shown.length === 0 ? (
        <p className="muted">
          {q ? `Теми «${query.trim()}» поки немає.` : "Для цього класу тем поки немає."} Завантажте свій матеріал нижче, і асистент працюватиме з ним.
        </p>
      ) : (
        <div className="topic-grid">
          {shown.map((t) => (
            <article key={t.id} className="topic-card">
              <div className="topic-card-meta">{t.grade} клас, {t.section.toLowerCase()}</div>
              <h3>{t.title}</h3>
              <div className="topic-actions">
                <button
                  className="outline-btn"
                  onClick={() => open("chat", { documentId: t.id, question: `Поясни тему «${t.title}» простими словами, з прикладом` })}
                >
                  Пояснити
                </button>
                <button onClick={() => open("summary", { documentId: t.id })}>Конспект</button>
                <button onClick={() => open("quiz", { documentId: t.id, autostart: true })}>Тренування</button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export default function LibraryPage({ documents, topics, libraryReady, refreshDocs, open, reward }) {
  const [uploading, setUploading] = useState([]);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const inputRef = useRef(null);

  const handleFiles = async (files) => {
    setError("");
    for (const file of files) {
      setUploading((u) => [...u, file.name]);
      try {
        await api.uploadDocument(file);
        await refreshDocs();
      } catch (err) {
        setError(`${file.name}: ${err.message}`);
      } finally {
        setUploading((u) => u.filter((n) => n !== file.name));
      }
    }
  };

  const remove = async (doc) => {
    if (!confirm(`Видалити «${doc.filename}»?`)) return;
    await api.deleteDocument(doc.id);
    refreshDocs();
  };

  return (
    <div className="page library-page">
      <DailyProblem reward={reward} ready={libraryReady} />
      <TopicsSection topics={topics} ready={libraryReady} open={open} />

      <h2 className="own-title">Мої матеріали</h2>
      <p className="muted small own-hint">Свій конспект, параграф підручника чи збірник задач. Асистент шукатиме відповіді і в ньому.</p>
      <div
        className={`dropzone ${drag ? "drag" : ""}`}
        onClick={() => inputRef.current.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          handleFiles([...e.dataTransfer.files]);
        }}
      >
        <IconUpload />
        <div className="drop-title">Перетягніть сюди конспект, параграф підручника чи збірник задач</div>
        <div className="muted small">PDF, DOCX, TXT або MD, до 20 МБ</div>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.docx,.txt,.md"
          hidden
          onChange={(e) => {
            handleFiles([...e.target.files]);
            e.target.value = "";
          }}
        />
      </div>

      {uploading.map((n) => (
        <div key={n} className="doc-row muted">Читаю {n}…</div>
      ))}
      {error && <div className="error">{error}</div>}

      {documents.length === 0 && uploading.length === 0 ? null : (
        <div className="doc-list">
          {documents.map((d) => (
            <div key={d.id} className="doc-row">
              <div>
                <div className="doc-name"><IconFile /> {d.filename}</div>
                <div className="muted small">
                  {d.num_chunks} фрагментів · {Math.round(d.num_chars / 1000)} тис. символів ·{" "}
                  {new Date(d.created_at).toLocaleDateString("uk-UA")}
                </div>
              </div>
              <div className="doc-actions">
                <button className="link" onClick={() => open("chat", { documentId: d.id })}>Чат</button>
                <button className="link" onClick={() => open("summary", { documentId: d.id })}>Конспект</button>
                <button className="link danger" onClick={() => remove(d)}>Видалити</button>
              </div>
            </div>
          ))}
        </div>
      )}

    </div>
  );
}
