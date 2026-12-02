import { useEffect, useState } from "react";
import { api, getToken, setToken } from "./api";
import AuthPage from "./pages/AuthPage.jsx";
import LibraryPage from "./pages/LibraryPage.jsx";
import ChatPage from "./pages/ChatPage.jsx";
import { IconChat, IconLibrary, IconLogout, Logo } from "./components/Icons.jsx";

const TABS = [
  { id: "library", label: "Матеріали", Icon: IconLibrary },
  { id: "chat", label: "Чат", Icon: IconChat },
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
  useEffect(() => {
    if (!getToken()) return;
    api.me().then(setUser).catch(() => setToken(null)).finally(() => setChecking(false));
  }, []);

  const refreshDocs = () => api.listDocuments().then(setDocuments).catch(() => {});
  useEffect(() => {
    if (user) refreshDocs();
  }, [user]);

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
    preset: preset?.tab === tab ? preset : null,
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
      <main className="content">
        {tab === "library" && <LibraryPage {...props} />}
        {tab === "chat" && <ChatPage {...props} />}
      </main>
    </div>
  );
}
