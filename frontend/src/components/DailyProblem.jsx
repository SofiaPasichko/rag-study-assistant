// «Задача дня» на головній: одна задача на день для всіх, 3 спроби, +5 кристалів.
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import Markdown, { MathText } from "./Markdown.jsx";
import { Gem } from "./Crystals.jsx";

export default function DailyProblem({ reward, ready }) {
  const [data, setData] = useState(null);
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null); // "wrong" | "right"
  const [error, setError] = useState("");
  const cardRef = useRef(null);

  useEffect(() => {
    if (!ready) return;
    api.daily().then(setData).catch((e) => setError(e.message));
  }, [ready]);

  if (!ready || (!data && !error)) return null;
  if (error) return null; // задача дня — бонус; якщо не вийшло скласти, просто не показуємо

  const left = data.max_tries - data.tries;
  const finished = data.solved || left <= 0;

  const check = async (e) => {
    e.preventDefault();
    if (!answer.trim() || busy) return;
    setBusy(true);
    try {
      const res = await api.answerDaily(answer.trim());
      setData(res);
      setFeedback(res.correct ? "right" : "wrong");
      if (res.correct) reward?.(res.crystals, cardRef.current);
      else setAnswer("");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section ref={cardRef} className={`daily ${data.solved ? "solved" : ""}`}>
      <div className="daily-head">
        <div>
          <div className="daily-label">Задача дня</div>
          <div className="daily-topic">{data.topic}</div>
        </div>
        <div className="daily-reward" title="Нагорода за розв'язання">
          <Gem size={18} /> +{data.reward}
        </div>
      </div>
      <div className="daily-question"><Markdown>{data.question}</Markdown></div>

      {!finished && (
        <form className="daily-form" onSubmit={check}>
          <input
            inputMode="decimal"
            placeholder="Відповідь числом"
            value={answer}
            onChange={(e) => {
              setAnswer(e.target.value);
              setFeedback(null);
            }}
            aria-label="Відповідь на задачу дня"
            className={feedback === "wrong" ? "shake" : ""}
          />
          <button className="primary" disabled={busy || !answer.trim()}>Перевірити</button>
          <span className="muted small">
            {feedback === "wrong" ? `Не так. Залишилось спроб: ${left}` : `Спроб: ${left} з ${data.max_tries}`}
          </span>
        </form>
      )}

      {finished && (
        <div className="daily-result">
          <div className={`daily-verdict ${data.solved ? "ok" : "bad"}`}>
            {data.solved ? "Розв’язано! Повертайся завтра по нову задачу." : "Спроби закінчились. Ось розв’язок — завтра буде нова задача."}
          </div>
          <div className="daily-answer">Відповідь: <b><MathText>{data.answer}</MathText></b></div>
          <details open={!data.solved}>
            <summary>Розв’язок</summary>
            <Markdown>{data.explanation}</Markdown>
          </details>
        </div>
      )}
    </section>
  );
}
