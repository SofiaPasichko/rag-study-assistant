import { useEffect, useRef, useState } from "react";
import Markdown from "../components/Markdown.jsx";
import { api } from "../api";
import { IconCamera } from "../components/Icons.jsx";
import DocSelect from "../components/DocSelect.jsx";

// Підказки для порожнього чату
const STARTERS = [
  "Поясни цю тему простими словами",
  "Які формули тут треба знати напам’ять?",
  "Розв’яжи приклад з матеріалу по кроках",
  "Дай мені схожу задачу для тренування",
];

// Швидкі дії під останньою відповіддю
const QUICK_ACTIONS = [
  { label: "Поясни простіше", text: "Поясни це ще простіше, як учневі, який пропустив цю тему" },
  { label: "Розпиши по кроках", text: "Розпиши розв’язок детально, по кроках, пояснюючи кожну дію" },
  { label: "Дай підказку", text: "Не давай готової відповіді, а дай одну підказку, щоб я розв’язав сам" },
  { label: "Схожа задача", text: "Дай мені схожу задачу для самостійного розв’язання, відповідь не показуй" },
  { label: "Де помиляються?", text: "Які типові помилки роблять учні в цій темі і як їх уникнути?" },
];

function Sources({ sources }) {
  const [open, setOpen] = useState(null);
  if (!sources?.length) return null;
  return (
    <div className="sources">
      {sources.map((s) => (
        <button key={s.n} className={`chip ${open === s.n ? "active" : ""}`} onClick={() => setOpen(open === s.n ? null : s.n)}>
          [{s.n}] {s.filename}{s.page ? `, с. ${s.page}` : ""}
        </button>
      ))}
      {open && <div className="snippet">{sources.find((s) => s.n === open)?.snippet}…</div>}
    </div>
  );
}

function CopyButton({ text }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="link small msg-tool"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "✓ Скопійовано" : "Копіювати"}
    </button>
  );
}

export default function ChatPage({ allDocs: documents, goTo, preset }) {
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(preset?.documentId ? [preset.documentId] : []); // [] = усі
  const bottomRef = useRef(null);
  const abortRef = useRef(null);
  const photoRef = useRef(null);
  const textRef = useRef(null);
  const [photo, setPhoto] = useState(null); // { url, status: "reading" | "ready" }
  // React у режимі розробки запускає ефекти двічі — запам'ятовуємо, що питання з пресету вже надіслано
  const handledPreset = useRef(null);

  useEffect(() => {
    let active = true; // у режимі розробки ефект запускається двічі — враховуємо лише останній запуск
    api.history()
      .then((h) => {
        if (!active) return;
        // якщо учень уже встиг надіслати питання, поки вантажилась історія, — не затираємо його
        setMessages((prev) => [...h, ...prev.filter((m) => typeof m.id === "string")]);
        // «Пояснити» з бібліотеки тем: одразу ставимо питання про цю тему
        if (preset?.question && handledPreset.current !== preset.at) {
          handledPreset.current = preset.at;
          send(preset.question, preset.documentId ? [preset.documentId] : []);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  // оновити останнє (асистентське) повідомлення
  const patchLast = (fn) =>
    setMessages((m) => {
      const last = m[m.length - 1];
      if (!last || last.role !== "assistant") return m;
      return [...m.slice(0, -1), fn(last)];
    });

  const send = async (text, docIds = selected) => {
    const q = (text ?? question).trim();
    if (!q || streaming) return;
    setError("");
    setQuestion("");
    clearPhoto();
    const now = Date.now();
    setMessages((m) => [
      ...m,
      { id: `u${now}`, role: "user", content: q },
      { id: `a${now}`, role: "assistant", content: "", sources: [], pending: true },
    ]);
    setStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await api.askStream(q, docIds, {
        signal: controller.signal,
        onSources: (sources) => patchLast((msg) => ({ ...msg, sources })),
        onToken: (t) => patchLast((msg) => ({ ...msg, content: msg.content + t })),
      });
    } catch (err) {
      if (err.name !== "AbortError") {
        setError(err.message);
        // прибираємо порожню відповідь, якщо модель нічого не встигла написати
        setMessages((m) => (m[m.length - 1]?.content ? m : m.slice(0, -1)));
      }
    } finally {
      patchLast((msg) => ({ ...msg, pending: false }));
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const stop = () => abortRef.current?.abort();

  // Фото задачі → розпізнана умова в полі вводу; учень перевіряє її і надсилає
  const onPhoto = async (file) => {
    if (!file) return;
    setError("");
    const url = URL.createObjectURL(file);
    setPhoto({ url, status: "reading" });
    try {
      const { text } = await api.readImage(file);
      setQuestion(`Розв’яжи по кроках:\n${text}`);
      setPhoto({ url, status: "ready" });
      setTimeout(() => textRef.current?.focus(), 0);
    } catch (err) {
      setError(err.message);
      setPhoto(null);
      URL.revokeObjectURL(url);
    }
  };
  const clearPhoto = () => {
    if (photo) URL.revokeObjectURL(photo.url);
    setPhoto(null);
  };

  const clear = async () => {
    await api.clearHistory();
    setMessages([]);
  };

  if (!documents.length) {
    return (
      <div className="page">
        <h2>Чат</h2>
        <p className="muted">Теми ще готуються, а своїх матеріалів поки немає. Завантажте конспект або зачекайте хвилину.</p>
        <button className="primary" onClick={() => goTo("library")}>До матеріалів</button>
      </div>
    );
  }

  const last = messages[messages.length - 1];

  return (
    <div className="page chat-page">
      <div className="chat-header">
        <h2>Чат з матеріалами</h2>
        {messages.length > 0 && !streaming && <button className="link" onClick={clear}>Очистити історію</button>}
      </div>

      <div className="filter">
        <span className="muted small">Шукати в:</span>
        <DocSelect
          documents={documents}
          value={selected[0] ?? null}
          onChange={(id) => setSelected(id ? [id] : [])}
          emptyLabel="Усі теми й матеріали"
          ariaLabel="Де шукати відповідь"
        />
      </div>

      <div className="messages">
        {messages.length === 0 && (
          <div className="empty-chat">
            <div className="empty-title">Що будемо розбирати?</div>
            <div className="muted">Спитай про тему, встав умову задачі або сфотографуй її кнопкою з камерою. Асистент пояснить за твоїм матеріалом і покаже, звідки взяв.</div>
            <div className="starters">
              {STARTERS.map((s) => (
                <button key={s} className="starter" onClick={() => send(s)}>{s}</button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => (
          <div key={m.id} className={`msg ${m.role}`}>
            <div className="bubble">
              {m.role === "assistant" ? (
                <>
                  {m.pending && !m.content ? (
                    <div className="typing"><span /><span /><span /></div>
                  ) : (
                    <div className={m.pending ? "streaming" : ""}>
                      <Markdown>{m.content}</Markdown>
                    </div>
                  )}
                  <Sources sources={m.sources} />
                  {!m.pending && m.content && <CopyButton text={m.content} />}
                </>
              ) : (
                m.content
              )}
            </div>
          </div>
        ))}

        {last?.role === "assistant" && !streaming && last.content && (
          <div className="quick-actions">
            {QUICK_ACTIONS.map((a) => (
              <button key={a.label} className="chip" onClick={() => send(a.text)}>{a.label}</button>
            ))}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {error && <div className="error">{error}</div>}
      {photo && (
        <div className={`photo-preview ${photo.status}`}>
          <img src={photo.url} alt="Фото задачі" />
          <div className="photo-note">
            {photo.status === "reading" ? (
              <>
                <div className="spinner small-spinner" />
                <span>Розпізнаю умову з фото…</span>
              </>
            ) : (
              <span>Умову розпізнано. Перевірте текст нижче: якщо щось не так, виправте і натисніть «Надіслати».</span>
            )}
          </div>
          <button type="button" className="link small" onClick={clearPhoto}>Прибрати</button>
        </div>
      )}
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <button
          type="button"
          className="icon-btn"
          title="Сфотографувати задачу"
          aria-label="Додати фото задачі"
          disabled={streaming || photo?.status === "reading"}
          onClick={() => photoRef.current?.click()}
        >
          <IconCamera />
        </button>
        <input
          ref={photoRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          capture="environment"
          hidden
          onChange={(e) => {
            onPhoto(e.target.files[0]);
            e.target.value = "";
          }}
        />
        <textarea
          ref={textRef}
          rows={photo?.status === "ready" ? 4 : 2}
          value={question}
          placeholder="Питання або умова задачі. Enter надсилає, Shift+Enter переносить рядок"
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        {streaming ? (
          <button type="button" className="stop-btn" onClick={stop}>■ Зупинити</button>
        ) : (
          <button className="primary" disabled={!question.trim()}>Надіслати</button>
        )}
      </form>
    </div>
  );
}
