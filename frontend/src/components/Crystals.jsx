// Кристали: значок, лічильник у меню, політ кристалів до лічильника, свято нового рівня.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";

let gemId = 0;
export function Gem({ size = 20, className = "" }) {
  const id = useRef(`gem${++gemId}`).current;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={`gem ${className}`} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}a`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8ff0ff" />
          <stop offset=".55" stopColor="#4f7dff" />
          <stop offset="1" stopColor="#8a4dff" />
        </linearGradient>
      </defs>
      <path d="M7 3h10l5 6-10 12L2 9l5-6Z" fill={`url(#${id}a)`} />
      <path d="M2 9h20M7 3l5 18M17 3l-5 18M7 3 9.5 9 12 3l2.5 6L17 3" fill="none" stroke="rgba(255,255,255,.55)" strokeWidth=".9" strokeLinejoin="round" />
      <path d="M7 3h10l5 6H2l5-6Z" fill="rgba(255,255,255,.22)" />
    </svg>
  );
}

const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// Шар з анімаціями поверх усього застосунку
export const CrystalFX = forwardRef(function CrystalFX({ targetRef, onTick }, ref) {
  const layer = useRef(null);
  const [toast, setToast] = useState(null);
  const [levelUp, setLevelUp] = useState(null);
  const toastTimer = useRef(null);

  useImperativeHandle(ref, () => ({
    // reward — відповідь сервера {awarded, reasons, balance, level, level_up}
    play(reward, origin) {
      if (!reward || !reward.awarded) return;
      setToast(reward);
      clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(null), 3200);
      const target = targetRef.current?.getBoundingClientRect();
      const from = origin?.getBoundingClientRect?.() || origin || { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
      const count = Math.min(reward.awarded, 14);
      if (!target || reduceMotion()) {
        onTick(reward.balance, true);
        if (reward.level_up) setLevelUp(reward.level);
        return;
      }
      const sx = from.left + from.width / 2;
      const sy = from.top + from.height / 2;
      const tx = target.left + target.width / 2;
      const ty = target.top + target.height / 2;
      const startBalance = reward.balance - reward.awarded;
      let arrived = 0;
      for (let i = 0; i < count; i++) {
        const el = document.createElement("div");
        el.className = "fly-gem";
        el.innerHTML = layer.current.querySelector(".gem-template").innerHTML;
        layer.current.appendChild(el);
        // старт — невеликий «вибух» навколо точки, потім дуга до лічильника
        const jx = sx + (Math.random() - 0.5) * 90;
        const jy = sy + (Math.random() - 0.5) * 60 - 20;
        const cx = (jx + tx) / 2 + (Math.random() - 0.5) * 200;
        const cy = Math.min(jy, ty) - 120 - Math.random() * 120;
        const frames = [{ transform: `translate(${sx}px, ${sy}px) scale(.2) rotate(0deg)`, opacity: 0 }];
        frames.push({ transform: `translate(${jx}px, ${jy}px) scale(1.15) rotate(${Math.random() * 90 - 45}deg)`, opacity: 1, offset: 0.18 });
        for (let k = 1; k <= 10; k++) {
          const t = k / 10;
          const x = (1 - t) ** 2 * jx + 2 * (1 - t) * t * cx + t * t * tx;
          const y = (1 - t) ** 2 * jy + 2 * (1 - t) * t * cy + t * t * ty;
          frames.push({ transform: `translate(${x}px, ${y}px) scale(${1.1 - t * 0.55}) rotate(${t * 360}deg)`, opacity: 1, offset: 0.18 + t * 0.82 });
        }
        const anim = el.animate(frames, { duration: 900 + Math.random() * 300, delay: i * 55, easing: "cubic-bezier(.45,0,.3,1)", fill: "forwards" });
        anim.onfinish = () => {
          el.remove();
          arrived++;
          onTick(Math.round(startBalance + (reward.awarded * arrived) / count), arrived === count);
          if (arrived === count && reward.level_up) setTimeout(() => setLevelUp(reward.level), 250);
        };
      }
    },
  }));

  return (
    <div ref={layer} className="crystal-layer" aria-live="polite">
      <div className="gem-template" hidden><Gem size={22} /></div>
      <div className={`reward-toast ${toast ? "show" : ""}`} role="status">
        {toast && (
          <>
            <Gem size={22} />
            <b>+{toast.awarded}</b>
            <span>{toast.reasons.map((r) => r.reason).join(" · ")}</span>
          </>
        )}
      </div>
      {levelUp && <LevelUp level={levelUp} onClose={() => setLevelUp(null)} />}
    </div>
  );
});

function LevelUp({ level, onClose }) {
  useEffect(() => {
    const t = setTimeout(onClose, 4200);
    const onKey = (e) => e.key === "Escape" && onClose();
    addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      removeEventListener("keydown", onKey);
    };
  }, []);
  const rain = Array.from({ length: reduceMotion() ? 0 : 26 }, (_, i) => i);
  return (
    <div className="levelup" onClick={onClose} role="dialog" aria-label={`Новий рівень: ${level.name}`}>
      {rain.map((i) => (
        <span key={i} className="rain-gem" style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 9) * 0.12}s`, animationDuration: `${1.6 + (i % 5) * 0.25}s` }}>
          <Gem size={14 + (i % 4) * 6} />
        </span>
      ))}
      <div className="levelup-card">
        <Gem size={64} className="levelup-gem" />
        <div className="levelup-small">Новий рівень {level.index}</div>
        <div className="levelup-name">{level.name}</div>
        {level.next_name && <div className="muted small">Наступний: {level.next_name}, з {level.next_at} кристалів</div>}
      </div>
    </div>
  );
}

// Лічильник у бічному меню
export const CrystalCounter = forwardRef(function CrystalCounter({ shown, info, bump, onClick }, ref) {
  const lvl = info?.level;
  const progress = lvl?.next_at ? ((info.earned - lvl.current_at) / (lvl.next_at - lvl.current_at)) * 100 : 100;
  return (
    <button ref={ref} className={`crystal-counter ${bump ? "bump" : ""}`} onClick={onClick} title="Мої кристали">
      <Gem size={26} className="counter-gem" />
      <span className="counter-body">
        <span className="counter-num">{shown ?? "…"}</span>
        <span className="counter-level">{lvl ? lvl.name : "кристали"}</span>
        <span className="counter-bar"><i style={{ width: `${Math.min(100, Math.max(4, progress))}%` }} /></span>
      </span>
    </button>
  );
});
