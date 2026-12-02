import { useEffect, useState } from "react";
import { api } from "../api";
import { Gem } from "../components/Crystals.jsx";

const LEVELS = {
  weak: { label: "Треба потренувати", cls: "weak" },
  learning: { label: "Вчу", cls: "learning" },
  mastered: { label: "Засвоєно", cls: "mastered" },
};

const WEEKDAYS = ["нд", "пн", "вт", "ср", "чт", "пт", "сб"];

function plural(n, one, few, many) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

// 14 клітинок — по одній на день; що темніша, то більше задач розв'язано
function ActivityCells({ days }) {
  const max = Math.max(1, ...days.map((d) => d.answers));
  return (
    <div className="cells" role="img" aria-label="Активність за останні 14 днів">
      {days.map((d) => {
        const date = new Date(d.day + "T12:00:00");
        const level = d.answers === 0 ? 0 : Math.ceil((d.answers / max) * 3);
        return (
          <div key={d.day} className="cell-col" title={`${date.toLocaleDateString("uk-UA")}: ${d.answers} ${plural(d.answers, "задача", "задачі", "задач")}`}>
            <div className={`cell lvl-${level}`} />
            <span>{WEEKDAYS[date.getDay()]}</span>
          </div>
        );
      })}
    </div>
  );
}

// Оформлення: мініатюра «паперу» для магазину
const THEME_PREVIEW = {
  grid: "linear-gradient(#e4eaf4 1px, transparent 1px) 0 0 / 10px 10px, linear-gradient(90deg, #e4eaf4 1px, transparent 1px) 0 0 / 10px 10px, #fbfcfe",
  lines: "linear-gradient(#d9e2f1 1px, transparent 1px) 0 0 / 100% 12px, #fbfcfe",
  millimeter: "linear-gradient(rgba(224,123,0,.45) 1px, transparent 1px) 0 0 / 25px 25px, linear-gradient(90deg, rgba(224,123,0,.45) 1px, transparent 1px) 0 0 / 25px 25px, linear-gradient(rgba(224,123,0,.18) 1px, transparent 1px) 0 0 / 5px 5px, linear-gradient(90deg, rgba(224,123,0,.18) 1px, transparent 1px) 0 0 / 5px 5px, #fffdf6",
  chalkboard: "linear-gradient(rgba(255,255,255,.07) 1px, transparent 1px) 0 0 / 12px 12px, linear-gradient(90deg, rgba(255,255,255,.07) 1px, transparent 1px) 0 0 / 12px 12px, #24402f",
};

function CrystalsSection({ gems, reloadGems, theme, setTheme }) {
  const [error, setError] = useState("");
  if (!gems) return null;
  const { level } = gems;
  const progress = level.next_at ? ((gems.earned - level.current_at) / (level.next_at - level.current_at)) * 100 : 100;

  const buy = async (t) => {
    setError("");
    try {
      await api.unlockTheme(t.id);
      await reloadGems();
      setTheme(t.id);
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <section className="card gems-card">
      <div className="gems-top">
        <Gem size={54} className="gems-big" />
        <div className="gems-main">
          <div className="gems-balance">{gems.balance} <span>{plural(gems.balance, "кристал", "кристали", "кристалів")}</span></div>
          <div className="gems-level">Рівень {level.index}: <b>{level.name}</b></div>
          <div className="gems-bar"><i style={{ width: `${Math.max(3, Math.min(100, progress))}%` }} /></div>
          <div className="muted small">
            {level.next_at ? `До рівня «${level.next_name}» — ще ${level.next_at - gems.earned}` : "Найвищий рівень досягнуто!"}
          </div>
        </div>
      </div>

      <div className="gems-how">
        <h3>Як заробити</h3>
        <ul>
          <li><Gem size={14} /> +1 за кожну правильну відповідь у тренуванні</li>
          <li><Gem size={14} /> стільки, яка оцінка за контрольну чи самостійну (за «12» ще +5)</li>
          <li><Gem size={14} /> +3 за завдання в лабораторії</li>
          <li><Gem size={14} /> +5 за задачу дня і +2 за перше заняття щодня</li>
        </ul>
      </div>

      <h3>Оформлення</h3>
      <div className="theme-shop">
        {gems.themes.map((t) => {
          const owned = gems.unlocked.includes(t.id);
          const active = theme === t.id;
          return (
            <div key={t.id} className={`theme-item ${active ? "active" : ""}`}>
              <div className="theme-preview" style={{ background: THEME_PREVIEW[t.id] }} />
              <div className="theme-name">{t.title}</div>
              {active ? (
                <span className="theme-state">Увімкнено</span>
              ) : owned ? (
                <button className="link" onClick={() => setTheme(t.id)}>Увімкнути</button>
              ) : (
                <button className="theme-buy" disabled={gems.balance < t.price} onClick={() => buy(t)}>
                  <Gem size={14} /> {t.price}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {error && <div className="error">{error}</div>}

      {gems.events.length > 0 && (
        <details className="gems-history">
          <summary>Історія нагород</summary>
          <ul>
            {gems.events.map((e, i) => (
              <li key={i}>
                <span className={e.amount > 0 ? "plus" : "minus"}>{e.amount > 0 ? `+${e.amount}` : e.amount}</span>
                <span>{e.reason}</span>
                <span className="muted small">{new Date(e.at).toLocaleDateString("uk-UA")}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

export default function ProgressPage({ allDocs: documents, goTo, trainTopic, gems, reloadGems, theme, setTheme }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const load = () => api.progress().then(setData).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const reset = async () => {
    if (!confirm("Стерти всю статистику тренувань? Це не можна скасувати.")) return;
    await api.resetProgress();
    load();
  };

  const train = (t) => {
    const docExists = documents.some((d) => d.id === t.document_id);
    trainTopic({ topic: t.topic, documentId: docExists ? t.document_id : documents[0]?.id ?? null });
  };

  const crystalsBlock = <CrystalsSection gems={gems} reloadGems={reloadGems} theme={theme} setTheme={setTheme} />;
  if (error) return <div className="page"><h2>Прогрес</h2><div className="error">{error}</div></div>;
  if (!data) return <div className="page"><h2>Прогрес</h2><p className="muted">Завантаження…</p></div>;

  if (data.total_answers === 0) {
    return (
      <div className="page">
        <h2>Прогрес</h2>
        <div className="card empty-state">
          <div className="empty-title">Тут з’явиться твій прогрес</div>
          <div className="muted small">Пройди перше тренування, і ми покажемо, які теми вже засвоєні, а які варто повторити.</div>
          <button className="primary" style={{ marginTop: 10 }} onClick={() => goTo("quiz")}>Почати тренування</button>
        </div>
        {crystalsBlock}
      </div>
    );
  }

  return (
    <div className="page progress-page">
      <h2>Прогрес</h2>

      <section className="sheet progress-summary">
        <div className="stat">
          <div className="stat-value">{data.streak_days}</div>
          <div className="stat-label">{plural(data.streak_days, "день", "дні", "днів")} поспіль</div>
        </div>
        <div className="stat">
          <div className="stat-value">{data.total_answers}</div>
          <div className="stat-label">{plural(data.total_answers, "задача розв’язана", "задачі розв’язано", "задач розв’язано")}</div>
        </div>
        <div className="stat">
          <div className="stat-value">{data.accuracy}%</div>
          <div className="stat-label">правильних відповідей</div>
        </div>
        <div className="activity">
          <div className="activity-title">Останні два тижні</div>
          <ActivityCells days={data.last_days} />
        </div>
      </section>

      {data.weak_topics.length > 0 && (
        <section className="weak-box">
          <h3>Варто повторити</h3>
          {data.weak_topics.map((t) => (
            <div key={t.topic} className="weak-row">
              <div>
                <div className="topic-name">{t.topic}</div>
                <div className="muted small">Правильно {t.accuracy}% в останніх спробах</div>
              </div>
              <button className="outline-btn" onClick={() => train(t)}>Потренувати</button>
            </div>
          ))}
        </section>
      )}

      <section className="card topics-card">
        <h3>Усі теми</h3>
        <div className="topics">
          {data.topics.map((t) => (
            <div key={t.topic} className="topic-row">
              <div className="topic-main">
                <div className="topic-name">{t.topic}</div>
                <div className="bar" aria-hidden="true">
                  <div className={`bar-fill ${LEVELS[t.level].cls}`} style={{ width: `${Math.max(t.accuracy, 3)}%` }} />
                </div>
              </div>
              <div className="topic-meta">
                <span className={`level ${LEVELS[t.level].cls}`}>{LEVELS[t.level].label}</span>
                <span className="muted small">{t.correct} з {t.total}</span>
              </div>
              <button className="link small" onClick={() => train(t)}>Ще задачі</button>
            </div>
          ))}
        </div>
      </section>

      {crystalsBlock}

      <button className="link small danger reset-link" onClick={reset}>Стерти статистику</button>
    </div>
  );
}
