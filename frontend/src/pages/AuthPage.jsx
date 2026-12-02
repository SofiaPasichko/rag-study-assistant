import { useState } from "react";
import { api } from "../api";
import { Logo } from "../components/Icons.jsx";

export default function AuthPage({ onAuth }) {
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = mode === "login" ? await api.login(email, password) : await api.register(email, password, name);
      onAuth(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth">
      <section className="auth-hero">
        <div className="brand">
          <Logo size={44} />
          <span className="brand-text">
            <span className="brand-name">Формулка</span>
            <span className="brand-sub">помічник з математики</span>
          </span>
        </div>
        <h1>Математика, пояснена по клітинках</h1>
        <ul className="auth-points">
          <li><b>Завантаж свій матеріал.</b> Конспект, параграф підручника чи збірник задач.</li>
          <li><b>Розбирай задачі по кроках.</b> Можна попросити лише підказку, щоб дійти до відповіді самому.</li>
          <li><b>Тренуйся.</b> Задачі з варіантами відповідей і картки з формулами за твоєю темою.</li>
        </ul>
      </section>

      <form className="sheet auth-card" onSubmit={submit}>
        <h2>{mode === "login" ? "Вхід" : "Новий акаунт"}</h2>
        {mode === "register" && (
          <label>
            Ім'я
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" />
          </label>
        )}
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        </label>
        <label>
          Пароль
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={6}
            required
            autoComplete={mode === "login" ? "current-password" : "new-password"}
          />
          {mode === "register" && <span className="hint">Щонайменше 6 символів</span>}
        </label>
        {error && <div className="error">{error}</div>}
        <button className="primary" disabled={loading}>
          {loading ? "Зачекайте…" : mode === "login" ? "Увійти" : "Створити акаунт"}
        </button>
        <button type="button" className="link" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}>
          {mode === "login" ? "Ще немає акаунта? Зареєструватися" : "Вже є акаунт? Увійти"}
        </button>
      </form>
    </div>
  );
}
