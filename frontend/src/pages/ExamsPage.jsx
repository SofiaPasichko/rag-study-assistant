// Контрольні та самостійні роботи: підготовка → виконання з таймером → оцінка і розбір.
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import Markdown, { MathText } from "../components/Markdown.jsx";

const KINDS = {
  independent: {
    title: "Самостійна",
    start: "Почати самостійну",
    about: "Одна тема, 5 завдань, підказки можна брати (завдання з підказкою дає половину балів).",
    count: 5,
    minutes: 15,
    maxTopics: 1,
  },
  control: {
    title: "Контрольна",
    start: "Почати контрольну",
    about: "До трьох тем, складність зростає до рівня НМТ, без підказок.",
    count: 8,
    minutes: 30,
    maxTopics: 3,
  },
};
const LETTERS = ["А", "Б", "В", "Г", "Д"];

const saveDraft = (id, answers) => {
  try {
    localStorage.setItem(`exam-draft-${id}`, JSON.stringify(answers));
  } catch {
    /* чернетка — лише зручність */
  }
};
const loadDraft = (id) => {
  try {
    return JSON.parse(localStorage.getItem(`exam-draft-${id}`) || "{}");
  } catch {
    return {};
  }
};

const fmtTime = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
const fmtPoints = (v) => String(Math.round(v * 10) / 10).replace(".", ",");
const pointsWord = (v) => (Number.isInteger(v) ? plural(v, "бал", "бали", "балів") : "бала"); // 0,5 бала
const plural = (n, one, few, many) => {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
};

// ---------- 1. Підготовка ----------
function Setup({ allDocs, onStart, history, onOpen }) {
  const [kind, setKind] = useState("independent");
  const [selected, setSelected] = useState([]);
  const [count, setCount] = useState(KINDS.independent.count);
  const [minutes, setMinutes] = useState(KINDS.independent.minutes);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const cfg = KINDS[kind];

  const switchKind = (k) => {
    setKind(k);
    setCount(KINDS[k].count);
    setMinutes(KINDS[k].minutes);
    setSelected((s) => s.slice(0, KINDS[k].maxTopics));
  };
  const toggle = (id) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : cfg.maxTopics === 1 ? [id] : s.length < cfg.maxTopics ? [...s, id] : s));

  const groups = useMemo(() => {
    const own = allDocs.filter((d) => !d.builtin);
    // Map, а не об'єкт: у звичайному об'єкті ключі «6», «7» стали б перед «5–6»
    const byGrade = new Map();
    allDocs.filter((d) => d.builtin).forEach((d) => byGrade.set(d.grade, [...(byGrade.get(d.grade) || []), d]));
    const gradeOrder = (g) => parseInt(g, 10) + (g.includes("–") ? 0.5 : 0);
    const grades = [...byGrade.entries()].sort((x, y) => gradeOrder(x[0]) - gradeOrder(y[0]));
    return [...(own.length ? [["Мої матеріали", own]] : []), ...grades.map(([g, list]) => [`${g} клас`, list])];
  }, [allDocs]);

  const start = async () => {
    setError("");
    setLoading(true);
    try {
      onStart(await api.createExam(kind, selected, count, minutes || null));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="kind-switch" role="radiogroup" aria-label="Вид роботи">
        {Object.entries(KINDS).map(([k, v]) => (
          <button key={k} role="radio" aria-checked={kind === k} className={`kind-card ${kind === k ? "active" : ""}`} onClick={() => switchKind(k)}>
            <span className="kind-title">{v.title} робота</span>
            <span className="kind-about">{v.about}</span>
          </button>
        ))}
      </div>

      <section className="card exam-setup">
        <h3>{cfg.maxTopics === 1 ? "Тема" : `Теми (до ${cfg.maxTopics})`}</h3>
        <div className="topic-picker">
          {groups.map(([label, list]) => (
            <div key={label} className="picker-group">
              <div className="picker-label">{label}</div>
              <div className="picker-items">
                {list.map((d) => {
                  const on = selected.includes(d.id);
                  const full = !on && cfg.maxTopics > 1 && selected.length >= cfg.maxTopics;
                  return (
                    <button key={d.id} className={`chip ${on ? "active" : ""}`} disabled={full} aria-pressed={on} onClick={() => toggle(d.id)}>
                      {d.filename}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="exam-options">
          <label>
            Завдань
            <select value={count} onChange={(e) => setCount(Number(e.target.value))}>
              {(kind === "independent" ? [3, 4, 5, 6] : [6, 8, 10, 12]).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label>
            Час
            <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
              {[10, 15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>{m} хв</option>)}
              <option value={0}>без обмеження</option>
            </select>
          </label>
          <button className="primary" disabled={!selected.length || loading} onClick={start}>
            {loading ? "Складаю завдання…" : cfg.start}
          </button>
        </div>
        {loading && <p className="muted small">Асистент складає завдання і перевіряє відповіді. Це може тривати до хвилини.</p>}
        {error && <div className="error">{error}</div>}
      </section>

      {history.length > 0 && (
        <section className="card exam-history">
          <h3>Мої роботи</h3>
          <table>
            <thead>
              <tr><th>Дата</th><th>Робота</th><th>Бали</th><th>Оцінка</th><th /></tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id}>
                  <td>{new Date(h.started_at).toLocaleDateString("uk-UA")}</td>
                  <td>{h.title}</td>
                  <td>{h.finished ? `${fmtPoints(h.score)} з ${fmtPoints(h.max_score)}` : "—"}</td>
                  <td>{h.finished ? <span className={`mini-grade g${Math.ceil(h.grade / 3)}`}>{h.grade}</span> : <span className="muted">не здано</span>}</td>
                  <td><button className="link" onClick={() => onOpen(h.id)}>{h.finished ? "Розбір" : "Продовжити"}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}

// ---------- 2. Виконання ----------
function Taking({ exam, onSubmitted }) {
  const [answers, setAnswers] = useState(() => loadDraft(exam.id));
  const [hints, setHints] = useState(exam.hints || {});
  const [now, setNow] = useState(Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const submittedRef = useRef(false);

  const deadline = exam.deadline ? new Date(exam.deadline).getTime() : null;
  const left = deadline ? Math.max(0, Math.round((deadline - now) / 1000)) : null;
  const answered = exam.tasks.filter((t) => answers[t.n] !== undefined && String(answers[t.n]).trim() !== "").length;

  useEffect(() => {
    if (!deadline) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [deadline]);

  const submit = async (auto = false) => {
    if (submittedRef.current) return;
    if (!auto && answered < exam.tasks.length && !confirm(`Без відповіді ${exam.tasks.length - answered} ${plural(exam.tasks.length - answered, "завдання", "завдання", "завдань")}. Здати роботу?`)) return;
    submittedRef.current = true;
    setSubmitting(true);
    try {
      const res = await api.submitExam(exam.id, answers);
      try {
        localStorage.removeItem(`exam-draft-${exam.id}`);
      } catch {}
      onSubmitted(res);
    } catch (e) {
      submittedRef.current = false;
      setError(e.message);
      setSubmitting(false);
    }
  };

  // час вийшов — здаємо автоматично
  useEffect(() => {
    if (left === 0) submit(true);
  }, [left === 0]);

  const setAnswer = (n, v) => {
    const next = { ...answers, [n]: v };
    setAnswers(next);
    saveDraft(exam.id, next);
  };
  const takeHint = async (n) => {
    if (!confirm("Із підказкою це завдання дасть лише половину балів. Відкрити підказку?")) return;
    try {
      const { hint } = await api.examHint(exam.id, n);
      setHints((h) => ({ ...h, [n]: hint }));
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <div className="exam-taking">
      <div className="exam-bar">
        <div className="exam-bar-title">{exam.title}</div>
        <div className="exam-bar-progress">
          Відповіді: <b>{answered}</b> з {exam.tasks.length}
          <div className="exam-progress"><i style={{ width: `${(answered / exam.tasks.length) * 100}%` }} /></div>
        </div>
        {left !== null && (
          <div className={`exam-timer ${left < 120 ? "urgent" : ""}`} role="timer" aria-label={`Залишилось ${fmtTime(left)}`}>
            {fmtTime(left)}
          </div>
        )}
      </div>

      <ol className="exam-tasks">
        {exam.tasks.map((t) => (
          <li key={t.n} className="sheet exam-task">
            <div className="task-head">
              <span className="task-num">{t.n}</span>
              <span className="task-points">
                {fmtPoints(hints[t.n] ? t.points / 2 : t.points)} {pointsWord(hints[t.n] ? t.points / 2 : t.points)}
                {hints[t.n] && " (з підказкою)"}
              </span>
            </div>
            <div className="task-question"><Markdown>{t.question}</Markdown></div>
            {t.type === "choice" ? (
              <div className="task-options" role="radiogroup">
                {t.options.map((opt, j) => (
                  <button
                    key={j}
                    role="radio"
                    aria-checked={answers[t.n] === j}
                    className={`option ${answers[t.n] === j ? "picked" : ""}`}
                    onClick={() => setAnswer(t.n, j)}
                  >
                    <span className="opt-letter">{LETTERS[j]}</span>
                    <span><MathText>{opt}</MathText></span>
                  </button>
                ))}
              </div>
            ) : (
              <label className="open-answer">
                <span>Відповідь:</span>
                <input
                  inputMode="decimal"
                  placeholder="наприклад, 2,5"
                  value={answers[t.n] ?? ""}
                  onChange={(e) => setAnswer(t.n, e.target.value)}
                  aria-label={`Відповідь до завдання ${t.n}`}
                />
              </label>
            )}
            {t.has_hint && (hints[t.n] ? (
              <div className="task-hint"><b>Підказка.</b> <MathText>{hints[t.n]}</MathText></div>
            ) : (
              <button className="link small hint-btn" onClick={() => takeHint(t.n)}>Підказка</button>
            ))}
          </li>
        ))}
      </ol>

      {error && <div className="error">{error}</div>}
      <div className="exam-submit">
        <button className="primary" disabled={submitting} onClick={() => submit(false)}>
          {submitting ? "Перевіряю…" : "Здати роботу"}
        </button>
        <span className="muted small">Після здачі змінити відповіді не можна.</span>
      </div>
    </div>
  );
}

// ---------- 3. Результат ----------
function Result({ exam, open, onNew }) {
  const wrong = exam.review.filter((t) => !t.correct);
  const userAnswerText = (t) => {
    if (t.user_answer === null || t.user_answer === undefined || t.user_answer === "") return "немає відповіді";
    return t.type === "choice" ? `${LETTERS[t.user_answer]}) ${t.options[t.user_answer] ?? ""}` : String(t.user_answer);
  };
  const askAboutMistakes = () => {
    const list = wrong.map((t) => `${t.n}) ${t.question}`).join("\n");
    open("chat", { question: `Я помилився в цих завданнях:\n${list}\nПоясни по кроках, як їх розв'язувати і де типова помилка.` });
  };

  return (
    <div className="exam-result">
      <section className="sheet result-head">
        <div className={`grade-stamp g${Math.ceil(exam.grade / 3)}`} aria-label={`Оцінка ${exam.grade} з 12`}>
          <span className="grade-num">{exam.grade}</span>
        </div>
        <div className="result-info">
          <div className="result-title">{exam.title}</div>
          <div className="result-score">
            {fmtPoints(exam.score)} з {fmtPoints(exam.max_score)} балів, рівень <b>{exam.level}</b>
          </div>
          <div className="muted small">
            Правильно {exam.review.length - wrong.length} з {exam.review.length}
            {exam.minutes ? `, час на роботу ${exam.minutes} хв` : ""}
          </div>
          <div className="result-actions no-print">
            {wrong.length > 0 && <button className="primary" onClick={askAboutMistakes}>Розібрати помилки в чаті</button>}
            <button onClick={onNew}>Нова робота</button>
            <button onClick={() => window.print()}>Друк</button>
          </div>
        </div>
      </section>

      <ol className="exam-tasks">
        {exam.review.map((t) => (
          <li key={t.n} className={`card exam-task review ${t.correct ? "ok" : "bad"}`}>
            <div className="task-head">
              <span className="task-num">{t.n}</span>
              <span className={`task-verdict ${t.correct ? "ok" : "bad"}`}>{t.correct ? "Правильно" : "Помилка"}</span>
              <span className="task-points">{fmtPoints(t.earned)} з {fmtPoints(t.points)}{t.hint_used ? ", з підказкою" : ""}</span>
            </div>
            <div className="task-question"><Markdown>{t.question}</Markdown></div>
            <dl className="task-answers">
              <dt>Твоя відповідь</dt>
              <dd className={t.correct ? "ok" : "bad"}><MathText>{userAnswerText(t)}</MathText></dd>
              {!t.correct && (
                <>
                  <dt>Правильна</dt>
                  <dd className="ok"><MathText>{t.type === "choice" ? `${LETTERS[t.correct_index]}) ${t.answer}` : t.answer}</MathText></dd>
                </>
              )}
            </dl>
            <details className="task-solution" open={!t.correct}>
              <summary>Розв’язок</summary>
              <Markdown>{t.explanation}</Markdown>
            </details>
          </li>
        ))}
      </ol>
    </div>
  );
}

export default function ExamsPage({ allDocs, open, reward }) {
  const [exam, setExam] = useState(null);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState("");

  const loadHistory = () => api.listExams().then(setHistory).catch(() => {});
  useEffect(() => {
    loadHistory();
  }, []);

  const openExam = async (id) => {
    setError("");
    try {
      setExam(await api.getExam(id));
      window.scrollTo(0, 0);
    } catch (e) {
      setError(e.message);
    }
  };
  const back = () => {
    setExam(null);
    loadHistory();
  };

  return (
    <div className="page exams-page">
      <div className="exams-head no-print">
        <h2>Контрольні й самостійні</h2>
        {exam && !exam.finished && <span className="muted small">Відповіді зберігаються автоматично — можна перезавантажити сторінку.</span>}
        {exam?.finished && <button className="link" onClick={back}>← До списку робіт</button>}
      </div>
      {error && <div className="error">{error}</div>}
      {!exam && <Setup allDocs={allDocs} history={history} onStart={(e) => { setExam(e); window.scrollTo(0, 0); }} onOpen={openExam} />}
      {exam && !exam.finished && (
        <Taking
          key={exam.id}
          exam={exam}
          onSubmitted={(res) => {
            setExam(res);
            window.scrollTo(0, 0);
            // кристали вилітають з оцінки, коли вона «пришпилиться»
            setTimeout(() => reward?.(res.crystals, document.querySelector(".grade-stamp")), 650);
          }}
        />
      )}
      {exam?.finished && <Result exam={exam} open={open} onNew={back} />}
    </div>
  );
}
