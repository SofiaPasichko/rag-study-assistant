import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import DocSelect from "../components/DocSelect.jsx";
import Markdown, { MathText } from "../components/Markdown.jsx";

function Quiz({ questions, quizId, documentId, fallbackTopic, goTo, reward }) {
  const [answers, setAnswers] = useState({});
  const [saved, setSaved] = useState(false);
  const [repeat, setRepeat] = useState(false); // кристали за цей тест уже отримано раніше
  const savingRef = useRef(false);
  const answered = Object.keys(answers).length;
  const correct = questions.filter((q, i) => answers[i] === q.correct_index).length;

  // Коли відповіли на все — зберігаємо результат у «Прогрес» (один раз за спробу)
  useEffect(() => {
    if (answered !== questions.length || savingRef.current) return;
    savingRef.current = true;
    const payload = questions.map((q, i) => ({
      topic: (q.topic || fallbackTopic || "Без теми").slice(0, 120),
      correct: answers[i] === q.correct_index,
    }));
    api
      .saveQuizResult(documentId, payload, quizId)
      .then((res) => {
        setSaved(true);
        setRepeat(!!res.crystals?.repeat);
        // кристали вилітають з картки результату
        setTimeout(() => reward?.(res.crystals, document.querySelector(".quiz-page .score") || document.querySelector(".score")), 150);
      })
      .catch(() => {});
  }, [answered]);

  const retry = () => {
    setAnswers({});
    setSaved(false);
    setRepeat(false);
    savingRef.current = false;
  };

  return (
    <div>
      {questions.map((q, i) => (
        <div key={i} className="card quiz-q">
          <div className="q-title"><span className="q-num">{i + 1}.</span> <MathText>{q.question}</MathText></div>
          {q.topic && <div className="q-topic">{q.topic}</div>}
          {q.options.map((opt, j) => {
            const chosen = answers[i];
            let cls = "option";
            if (chosen !== undefined) {
              if (j === q.correct_index) cls += " correct";
              else if (j === chosen) cls += " wrong";
            }
            return (
              <button key={j} className={cls} disabled={chosen !== undefined} onClick={() => setAnswers({ ...answers, [i]: j })}>
                <span className="opt-letter">{String.fromCharCode(1040 + j)}</span>
                <span><MathText>{opt}</MathText></span>
              </button>
            );
          })}
          {answers[i] !== undefined && q.explanation && <div className="explanation"><div className="explanation-title">Розв’язок</div><Markdown>{q.explanation}</Markdown></div>}
        </div>
      ))}
      {answered === questions.length && (
        <div className="card score">
          <span>Правильно</span> <b>{correct} з {questions.length}</b>
          <span className="muted">{correct === questions.length ? "Чудово, тему засвоєно." : correct >= questions.length / 2 ? "Непогано. Переглянь розв’язки задач з помилками." : "Варто ще раз повторити тему в чаті або конспекті."}</span>
          {repeat && (
            <p className="repeat-note">Кристали за цей тест ти вже отримав. Щоб заробити ще, склади новий тест кнопкою «Почати тренування».</p>
          )}
          <div className="score-actions">
            {saved && <button className="link" onClick={() => goTo("progress")}>Результат додано в прогрес</button>}
            <button className="link" onClick={retry}>Пройти ще раз</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Flashcards({ cards }) {
  const [i, setI] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const go = (d) => {
    setFlipped(false);
    setI((i + d + cards.length) % cards.length);
  };
  const card = cards[i];
  return (
    <div className="flash-wrap">
      <div className={`flashcard ${flipped ? "flipped" : ""}`} onClick={() => setFlipped(!flipped)}>
        <div className="muted small">{flipped ? "Відповідь" : "Питання"}. Натисніть на картку, щоб перевернути.</div>
        <div className="flash-text"><MathText>{flipped ? card.back : card.front}</MathText></div>
      </div>
      <div className="flash-nav">
        <button onClick={() => go(-1)} aria-label="Попередня картка">←</button>
        <span>{i + 1} / {cards.length}</span>
        <button onClick={() => go(1)} aria-label="Наступна картка">→</button>
      </div>
    </div>
  );
}

export default function QuizPage({ allDocs: documents, preset, goTo, reward }) {
  const [docId, setDocId] = useState(preset?.documentId ?? null);
  const [kind, setKind] = useState("quiz");
  const [count, setCount] = useState(5);
  const [topic, setTopic] = useState(preset?.topic ?? "");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // перехід з «Прогресу»: тема і документ уже вибрані — одразу складаємо задачі
  const handledPreset = useRef(null); // захист від подвійного запуску ефекту в режимі розробки
  useEffect(() => {
    if (!preset?.autostart || !preset?.documentId || handledPreset.current === preset.at) return;
    if (!documents.some((d) => d.id === preset.documentId)) return;
    handledPreset.current = preset.at;
    generate();
  }, [preset?.at]);

  const generate = async () => {
    setError("");
    setLoading(true);
    setResult(null);
    try {
      setResult(await api.quiz(docId, kind, count, topic.trim()));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page quiz-page">
      <h2>Тренування</h2>
      <div className="toolbar">
        <DocSelect documents={documents} value={docId} onChange={setDocId} />
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Формат">
          <option value="quiz">Задачі з варіантами</option>
          <option value="flashcards">Картки з формулами</option>
        </select>
        <input
          type="number" min={1} max={20} value={count} aria-label="Кількість"
          onChange={(e) => setCount(Number(e.target.value))} style={{ width: 72 }}
        />
        <input className="topic-input" placeholder="Тема, наприклад: квадратні рівняння" value={topic} onChange={(e) => setTopic(e.target.value)} />
        <button className="primary" disabled={!docId || loading} onClick={generate}>
          {loading ? "Складаю задачі…" : "Почати тренування"}
        </button>
      </div>
      {!result && !loading && !error && (
        <div className="card empty-state">
          <div className="empty-title">Перевір, як засвоєна тема</div>
          <div className="muted small">Оберіть матеріал і формат. Задачі складаються за вашим конспектом, з розв’язком після відповіді.</div>
        </div>
      )}
      {error && <div className="error">{error}</div>}
      {result?.kind === "quiz" && result.questions.length > 0 && (
        <Quiz
          key={JSON.stringify(result)}
          questions={result.questions}
          quizId={result.quiz_id}
          documentId={docId}
          fallbackTopic={topic.trim() || documents.find((d) => d.id === docId)?.filename.replace(/\.[^.]+$/, "")}
          goTo={goTo}
          reward={reward}
        />
      )}
      {result?.kind === "flashcards" && result.flashcards.length > 0 && <Flashcards key={JSON.stringify(result)} cards={result.flashcards} />}
    </div>
  );
}
