import { useEffect, useRef, useState } from "react";
import { api, getToken, setToken } from "./api";
import AuthPage from "./pages/AuthPage.jsx";
import LibraryPage from "./pages/LibraryPage.jsx";
import ChatPage from "./pages/ChatPage.jsx";
import SummaryPage from "./pages/SummaryPage.jsx";
import QuizPage from "./pages/QuizPage.jsx";
import ProgressPage from "./pages/ProgressPage.jsx";
import LabPage from "./pages/LabPage.jsx";
import ExamsPage from "./pages/ExamsPage.jsx";
import { CrystalCounter, CrystalFX } from "./components/Crystals.jsx";
import { IconChat, IconExam, IconLab, IconLibrary, IconLogout, IconNotes, IconProgress, IconQuiz, Logo } from "./components/Icons.jsx";

const TABS = [
  { id: "library", label: "Матеріали", Icon: IconLibrary },
  { id: "chat", label: "Чат", Icon: IconChat },
  { id: "summary", label: "Конспект", Icon: IconNotes },
  { id: "quiz", label: "Тренування", Icon: IconQuiz },
  { id: "exams", label: "Контрольні", Icon: IconExam },
  { id: "lab", label: "Лабораторія", Icon: IconLab },
  { id: "progress", label: "Прогрес", Icon: IconProgress },
];

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(!!getToken());
  const [tab, setTab] = useState("library");
  const [documents, setDocuments] = useState([]);
  const [topics, setTopics] = useState([]); // вбудовані теми шкільної програми
  const [libraryReady, setLibraryReady] = useState(false);
  // «Пояснити / Конспект / Тренування» з бібліотеки чи «Прогресу» відкривають сторінку з уже вибраною темою
  const [preset, setPreset] = useState(null);
  // кристали: дані з сервера, число на лічильнику (росте разом з анімацією), «підскок» лічильника
  const [gems, setGems] = useState(null);
  const [shownGems, setShownGems] = useState(null);
  const [bump, setBump] = useState(false);
  const counterRef = useRef(null);
  const fxRef = useRef(null);
  const [theme, setThemeState] = useState(() => {
    try {
      return localStorage.getItem("theme") || "grid";
    } catch {
      return "grid";
    }
  });

  useEffect(() => {
    if (!getToken()) return;
    api.me().then(setUser).catch(() => setToken(null)).finally(() => setChecking(false));
  }, []);

  const refreshDocs = () => api.listDocuments().then(setDocuments).catch(() => {});
  useEffect(() => {
    if (user) refreshDocs();
  }, [user]);

  const loadGems = () =>
    api.crystals().then((g) => {
      setGems(g);
      setShownGems(g.balance);
    }).catch(() => {});
  useEffect(() => {
    if (user) loadGems();
  }, [user]);

  // оформлення (тему) застосовуємо до всієї сторінки
  useEffect(() => {
    document.documentElement.className = user ? `theme-${theme}` : "";
  }, [theme, user]);
  const setTheme = (t) => {
    setThemeState(t);
    try {
      localStorage.setItem("theme", t);
    } catch {}
  };

  // нагорода з сервера → політ кристалів від місця події до лічильника
  const reward = (r, origin) => {
    if (!r?.awarded) return;
    fxRef.current?.play(r, origin);
    setTimeout(loadGems, 1800);
  };
  const onGemTick = (value) => {
    setShownGems(value);
    setBump(true);
    setTimeout(() => setBump(false), 180);
  };

  // теми індексуються при першому запуску сервера — поки не готові, перепитуємо
  useEffect(() => {
    if (!user) return;
    let timer;
    // якщо сервер саме перезапускається або ще індексує теми — пробуємо знову, а не здаємося
    const load = () =>
      api
        .library()
        .then((lib) => {
          setTopics(lib.topics);
          setLibraryReady(lib.ready && lib.topics.length > 0);
          if (!lib.ready || lib.topics.length === 0) timer = setTimeout(load, 4000);
        })
        .catch(() => {
          timer = setTimeout(load, 4000);
        });
    load();
    return () => clearTimeout(timer);
  }, [user]);

  const onAuth = ({ access_token, user }) => {
    setToken(access_token);
    setUser(user);
  };
  const logout = () => {
    setToken(null);
    setUser(null);
    setDocuments([]);
  };

  if (checking) return <div className="center muted">Завантаження…</div>;
  if (!user) return <AuthPage onAuth={onAuth} />;

  const open = (target, opts) => {
    setPreset({ ...opts, tab: target, at: Date.now() });
    setTab(target);
  };
  const trainTopic = (opts) => open("quiz", { ...opts, autostart: true });
  // усе, з чим можна працювати: свої матеріали + теми програми
  const allDocs = [
    ...documents,
    ...topics.map((t) => ({ id: t.id, filename: t.title, builtin: true, grade: t.grade, section: t.section })),
  ];
  const props = {
    documents,
    allDocs,
    topics,
    libraryReady,
    refreshDocs,
    goTo: setTab,
    open,
    trainTopic,
    preset: preset?.tab === tab ? preset : null,
    reward,
    gems,
    reloadGems: loadGems,
    theme,
    setTheme,
  };

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <Logo />
          <span className="brand-text">
            <span className="brand-name">Формулка</span>
            <span className="brand-sub">помічник з математики</span>
          </span>
        </div>
        <CrystalCounter
          ref={counterRef}
          shown={shownGems}
          info={gems}
          bump={bump}
          onClick={() => {
            setPreset(null);
            setTab("progress");
          }}
        />
        <nav>
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              className={`nav-btn ${tab === id ? "active" : ""}`}
              aria-current={tab === id ? "page" : undefined}
              onClick={() => {
                setPreset(null); // перехід через меню — без автозапуску
                setTab(id);
              }}
            >
              <Icon />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className="avatar" aria-hidden="true">{(user.name || user.email)[0].toUpperCase()}</div>
          <div className="who">
            <div className="who-name">{user.name || user.email.split("@")[0]}</div>
            <button className="link small logout" onClick={logout}><IconLogout /> Вийти</button>
          </div>
        </div>
      </aside>
      <CrystalFX ref={fxRef} targetRef={counterRef} onTick={onGemTick} />
      <main className="content">
        {tab === "library" && <LibraryPage {...props} />}
        {tab === "chat" && <ChatPage {...props} />}
        {tab === "summary" && <SummaryPage {...props} />}
        {tab === "quiz" && <QuizPage {...props} />}
        {tab === "progress" && <ProgressPage {...props} />}
        {tab === "lab" && <LabPage {...props} />}
        {tab === "exams" && <ExamsPage {...props} />}
      </main>
    </div>
  );
}
