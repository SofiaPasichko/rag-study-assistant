// «Лабораторія»: інтерактивні моделі — тягни точки й повзунки і дивись, що змінюється.
import { createContext, useContext, useEffect, useRef, useState } from "react";
import FunctionGraph from "../components/FunctionGraph.jsx";
import { api } from "../api";
import { MathText } from "../components/Markdown.jsx";

// нагорода за завдання лабораторії (передається з App, щоб не тягнути через кожну модель)
const RewardContext = createContext(null);

const INK = "#1d2550";
const PEN = "#2945c7";
const RED = "#d33a3f";
const GREEN = "#148a5b";

const deg = (rad) => (rad * 180) / Math.PI;
const r1 = (v) => (Math.round(v * 10) / 10).toString().replace(".", ",");
const r2 = (v) => (Math.round(v * 100) / 100).toString().replace(".", ",");
const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
// кут при вершині v між променями до a і b, у градусах
const angleAt = (v, a, b) => {
  const t = Math.atan2(a.y - v.y, a.x - v.x) - Math.atan2(b.y - v.y, b.x - v.x);
  let d = Math.abs(deg(t)) % 360;
  return d > 180 ? 360 - d : d;
};

// ---------- Дошка в клітинку з точками, які можна тягнути ----------
function Board({ xmin, xmax, ymin, ymax, width = 560, height = 420, children, onDrag, grid = 1 }) {
  const svgRef = useRef(null);
  const [drag, setDrag] = useState(null);
  const sx = (x) => ((x - xmin) / (xmax - xmin)) * width;
  const sy = (y) => height - ((y - ymin) / (ymax - ymin)) * height;
  const toWorld = (e) => {
    const pt = svgRef.current.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svgRef.current.getScreenCTM().inverse());
    return { x: xmin + (p.x / width) * (xmax - xmin), y: ymin + ((height - p.y) / height) * (ymax - ymin) };
  };
  const lines = [];
  for (let x = Math.ceil(xmin / grid) * grid; x <= xmax; x += grid) lines.push(<line key={`x${x}`} x1={sx(x)} x2={sx(x)} y1={0} y2={height} className="g-grid" />);
  for (let y = Math.ceil(ymin / grid) * grid; y <= ymax; y += grid) lines.push(<line key={`y${y}`} x1={0} x2={width} y1={sy(y)} y2={sy(y)} className="g-grid" />);

  // точка, яку можна перетягувати (мишкою або пальцем)
  // звичайна функція, а не компонент: інакше React перестворював би точку під час перетягування
  const handle = ({ id, p, color = PEN, label }) => (
    <g
      key={id}
      className="lab-handle"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag(id);
      }}
      onPointerMove={(e) => drag === id && onDrag(id, toWorld(e))}
      onPointerUp={() => setDrag(null)}
      tabIndex={0}
      role="slider"
      aria-label={`Точка ${label || id}: (${r1(p.x)}; ${r1(p.y)}). Стрілки рухають точку.`}
      onKeyDown={(e) => {
        const step = grid / 2;
        const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
        if (moves[e.key]) {
          e.preventDefault();
          onDrag(id, { x: p.x + moves[e.key][0], y: p.y + moves[e.key][1] });
        }
      }}
    >
      <circle cx={sx(p.x)} cy={sy(p.y)} r="16" fill="transparent" />
      <circle cx={sx(p.x)} cy={sy(p.y)} r={drag === id ? 8 : 6.5} fill="#fff" stroke={color} strokeWidth="3" />
    </g>
  );

  return (
    <svg ref={svgRef} viewBox={`0 0 ${width} ${height}`} className="lab-board" style={{ touchAction: "none" }}>
      <rect width={width} height={height} fill="#fff" />
      {lines}
      {children({ sx, sy, handle })}
    </svg>
  );
}

// дуга кута при вершині v (у пікселях екрана)
function AngleArc({ v, a, b, sx, sy, r = 26, color = RED, label }) {
  const V = { x: sx(v.x), y: sy(v.y) };
  const ua = Math.atan2(sy(a.y) - V.y, sx(a.x) - V.x);
  const ub = Math.atan2(sy(b.y) - V.y, sx(b.x) - V.x);
  let d = ub - ua;
  while (d <= -Math.PI) d += 2 * Math.PI;
  while (d > Math.PI) d -= 2 * Math.PI;
  const s = { x: V.x + r * Math.cos(ua), y: V.y + r * Math.sin(ua) };
  const e = { x: V.x + r * Math.cos(ua + d), y: V.y + r * Math.sin(ua + d) };
  const mid = ua + d / 2;
  const right = Math.abs(Math.abs(deg(d)) - 90) < 0.5;
  return (
    <g>
      {right ? (
        <path
          d={`M${V.x + 13 * Math.cos(ua)},${V.y + 13 * Math.sin(ua)} l${13 * Math.cos(ua + d)},${13 * Math.sin(ua + d)} l${-13 * Math.cos(ua)},${-13 * Math.sin(ua)}`}
          fill="none" stroke={color} strokeWidth="1.8"
        />
      ) : (
        <path d={`M${s.x},${s.y} A${r},${r} 0 0 ${d > 0 ? 1 : 0} ${e.x},${e.y}`} fill="none" stroke={color} strokeWidth="1.8" />
      )}
      {label && (
        <text x={V.x + (r + 18) * Math.cos(mid)} y={V.y + (r + 18) * Math.sin(mid) + 4} textAnchor="middle" className="lab-angle-label" fill={color}>
          {label}
        </text>
      )}
    </g>
  );
}

const PointLabel = ({ p, name, sx, sy, center }) => {
  const dx = sx(p.x) - center.x;
  const dy = sy(p.y) - center.y;
  const l = Math.hypot(dx, dy) || 1;
  return (
    <text x={sx(p.x) + (dx / l) * 20} y={sy(p.y) + (dy / l) * 20 + 5} textAnchor="middle" className="geo-point-label">{name}</text>
  );
};

// ---------- 1. Трикутник ----------
const ANG_COLORS = { A: "#d33a3f", B: "#148a5b", C: "#2945c7" };
const OVERLAYS = [
  { id: "medians", label: "Медіани", color: "#148a5b", note: "Медіани перетинаються в одній точці G — центрі мас трикутника. Вона ділить кожну медіану у відношенні 2 : 1, рахуючи від вершини." },
  { id: "bisectors", label: "Бісектриси", color: "#8b3fd1", note: "Бісектриси перетинаються в точці I — центрі вписаного кола. Воно дотикається до всіх трьох сторін." },
  { id: "altitudes", label: "Висоти", color: "#e07b00", note: "Прямі, що містять висоти, перетинаються в точці H — ортоцентрі. У тупокутному трикутнику H лежить поза ним, у прямокутному — у вершині прямого кута." },
  { id: "perp", label: "Серединні перпендикуляри", color: "#0e8a9c", note: "Серединні перпендикуляри перетинаються в точці O — центрі описаного кола, що проходить через усі вершини. У прямокутному трикутнику O — середина гіпотенузи." },
  { id: "proof", label: "Доведення 180°", color: INK, note: "Через C проведено пряму, паралельну AB. Кути при ній, позначені тими самими кольорами, дорівнюють ∠A і ∠B як внутрішні різносторонні. Разом із ∠C вони утворюють розгорнутий кут — 180°." },
  { id: "sides", label: "Довжини сторін", color: INK, note: null },
];

const add = (p, q) => ({ x: p.x + q.x, y: p.y + q.y });
const sub = (p, q) => ({ x: p.x - q.x, y: p.y - q.y });
const mul = (p, k) => ({ x: p.x * k, y: p.y * k });
const mid = (p, q) => mul(add(p, q), 0.5);
// основа перпендикуляра з точки P на пряму QR
const foot = (P, Q, R) => {
  const d = sub(R, Q);
  const t = ((P.x - Q.x) * d.x + (P.y - Q.y) * d.y) / (d.x * d.x + d.y * d.y);
  return add(Q, mul(d, t));
};

function triangleCenters(A, B, C) {
  const a = dist(B, C), b = dist(A, C), c = dist(A, B);
  const G = mul(add(add(A, B), C), 1 / 3);
  const I = mul(add(add(mul(A, a), mul(B, b)), mul(C, c)), 1 / (a + b + c));
  const area = Math.abs((B.x - A.x) * (C.y - A.y) - (C.x - A.x) * (B.y - A.y)) / 2;
  const r = (2 * area) / (a + b + c);
  const d = 2 * (A.x * (B.y - C.y) + B.x * (C.y - A.y) + C.x * (A.y - B.y));
  const sq = (P) => P.x * P.x + P.y * P.y;
  const O = {
    x: (sq(A) * (B.y - C.y) + sq(B) * (C.y - A.y) + sq(C) * (A.y - B.y)) / d,
    y: (sq(A) * (C.x - B.x) + sq(B) * (A.x - C.x) + sq(C) * (B.x - A.x)) / d,
  };
  const H = sub(add(add(A, B), C), mul(O, 2));
  return { G, I, r, O, R: dist(O, A), H };
}

function TriangleLab({ ask }) {
  const [pts, setPts] = useState({ A: { x: 1, y: 1 }, B: { x: 9, y: 1 }, C: { x: 3, y: 6 } });
  const [snap, setSnap] = useState(true);
  const [show, setShow] = useState({});
  const [lastOn, setLastOn] = useState(null); // пояснення показуємо лише до останньої ввімкненої лінії
  const { A, B, C } = pts;
  const angA = angleAt(A, B, C);
  const angB = angleAt(B, A, C);
  const angC = angleAt(C, A, B);
  const a = dist(B, C), b = dist(A, C), c = dist(A, B);
  const area = Math.abs((B.x - A.x) * (C.y - A.y) - (C.x - A.x) * (B.y - A.y)) / 2;
  const maxAng = Math.max(angA, angB, angC);
  const isRight = Math.abs(maxAng - 90) < 0.5;
  const byAngles = isRight ? "прямокутний" : maxAng > 90 ? "тупокутний" : "гострокутний";
  const eq = (p, q) => Math.abs(p - q) < 0.05;
  const isosceles = eq(a, b) || eq(b, c) || eq(a, c);
  const nearEquilateral = [angA, angB, angC].every((x) => Math.abs(x - 60) <= 1);
  const bySides = eq(a, b) && eq(b, c) ? "рівносторонній" : isosceles ? "рівнобедрений" : "різносторонній";
  const degenerate = area < 0.05;
  const centers = degenerate ? null : triangleCenters(A, B, C);
  const on = (id) => show[id] && !degenerate;

  const move = (id, p) => {
    const q = snap ? { x: Math.round(p.x * 2) / 2, y: Math.round(p.y * 2) / 2 } : p;
    setPts((s) => ({ ...s, [id]: { x: Math.min(11, Math.max(0, q.x)), y: Math.min(8, Math.max(0, q.y)) } }));
  };

  const challenges = [
    { id: "right", text: "Зроби прямокутний трикутник", done: !degenerate && isRight },
    { id: "iso", text: "Зроби рівнобедрений трикутник", done: !degenerate && isosceles },
    { id: "obtuse120", text: "Зроби тупокутний трикутник з кутом понад 120°", done: !degenerate && maxAng > 120 },
    { id: "area12", text: "Зроби трикутник з площею рівно 12 клітинок", done: Math.abs(area - 12) < 0.01 },
    { id: "equi", text: "Зроби майже рівносторонній: усі кути від 59° до 61°", done: !degenerate && nearEquilateral },
    { id: "hout", text: "Увімкни висоти і виведи ортоцентр H за межі трикутника", done: !!show.altitudes && !degenerate && maxAng > 90.5 },
  ];

  const seg = (P, Q, color, dashed, key, width = 1.8) => (sx, sy) => (
    <line key={key} x1={sx(P.x)} y1={sy(P.y)} x2={sx(Q.x)} y2={sy(Q.y)} stroke={color} strokeWidth={width} strokeDasharray={dashed ? "6 5" : undefined} />
  );
  const dot = (P, name, color, sx, sy) => (
    <g key={name}>
      <circle cx={sx(P.x)} cy={sy(P.y)} r="4.5" fill={color} stroke="#fff" strokeWidth="1.5" />
      <text x={sx(P.x) + 8} y={sy(P.y) - 8} className="lab-center-label" fill={color}>{name}</text>
    </g>
  );

  return (
    <LabLayout
      board={
        <Board xmin={-0.5} xmax={11.5} ymin={-0.5} ymax={8.5} onDrag={move}>
          {({ sx, sy, handle }) => {
            const center = { x: (sx(A.x) + sx(B.x) + sx(C.x)) / 3, y: (sy(A.y) + sy(B.y) + sy(C.y)) / 3 };
            const scale = sx(1) - sx(0);
            const ov = Object.fromEntries(OVERLAYS.map((o) => [o.id, o.color]));
            const layers = [];
            if (on("perp")) {
              const { O, R } = centers;
              layers.push(<circle key="cc" cx={sx(O.x)} cy={sy(O.y)} r={R * scale} fill="none" stroke={ov.perp} strokeWidth="1.6" strokeDasharray="4 4" />);
              [[A, B], [B, C], [A, C]].forEach(([P, Q], i) => layers.push(seg(mid(P, Q), O, ov.perp, false, `pb${i}`)(sx, sy)));
            }
            if (on("bisectors")) {
              const { I, r } = centers;
              layers.push(<circle key="ic" cx={sx(I.x)} cy={sy(I.y)} r={r * scale} fill="rgba(139,63,209,0.06)" stroke={ov.bisectors} strokeWidth="1.6" />);
              [[A, B, C, b, c], [B, A, C, a, c], [C, A, B, a, b]].forEach(([V, P, Q, lp, lq], i) => {
                // основа бісектриси ділить протилежну сторону у відношенні прилеглих сторін
                const D = mul(add(mul(P, lp), mul(Q, lq)), 1 / (lp + lq));
                layers.push(seg(V, D, ov.bisectors, false, `bi${i}`)(sx, sy));
              });
            }
            if (on("medians")) [[A, B, C], [B, A, C], [C, A, B]].forEach(([V, P, Q], i) => layers.push(seg(V, mid(P, Q), ov.medians, false, `me${i}`)(sx, sy)));
            if (on("altitudes")) {
              [[A, B, C], [B, A, C], [C, A, B]].forEach(([V, P, Q], i) => {
                const F = foot(V, P, Q);
                layers.push(seg(V, F, ov.altitudes, false, `al${i}`)(sx, sy));
                // у тупокутному трикутнику основа висоти — на продовженні сторони
                const t = ((F.x - P.x) * (Q.x - P.x) + (F.y - P.y) * (Q.y - P.y)) / (dist(P, Q) ** 2);
                if (t < 0 || t > 1) layers.push(seg(t < 0 ? P : Q, F, ov.altitudes, true, `ale${i}`, 1.2)(sx, sy));
                if (dist(V, F) > 0.3) layers.push(<AngleArc key={`ar${i}`} v={F} a={V} b={dist(F, P) > 0.01 ? P : Q} sx={sx} sy={sy} color={ov.altitudes} r={10} />);
              });
            }
            if (on("proof")) {
              const u = mul(sub(B, A), 3 / dist(A, B));
              layers.push(seg(sub(C, mul(u, 3)), add(C, mul(u, 3)), INK, true, "par", 1.4)(sx, sy));
            }
            return (
              <>
                {layers}
                <polygon points={[A, B, C].map((p) => `${sx(p.x)},${sy(p.y)}`).join(" ")} fill="rgba(41,69,199,0.07)" stroke={INK} strokeWidth="2.4" strokeLinejoin="round" />
                {!degenerate && (
                  <>
                    <AngleArc v={A} a={B} b={C} sx={sx} sy={sy} color={ANG_COLORS.A} label={`${r1(angA)}°`} />
                    <AngleArc v={B} a={C} b={A} sx={sx} sy={sy} color={ANG_COLORS.B} label={`${r1(angB)}°`} />
                    <AngleArc v={C} a={A} b={B} sx={sx} sy={sy} color={ANG_COLORS.C} label={`${r1(angC)}°`} />
                  </>
                )}
                {on("proof") && (() => {
                  const u = sub(B, A);
                  return (
                    <>
                      <AngleArc v={C} a={sub(C, u)} b={A} sx={sx} sy={sy} color={ANG_COLORS.A} r={34} label={`${r1(angA)}°`} />
                      <AngleArc v={C} a={B} b={add(C, u)} sx={sx} sy={sy} color={ANG_COLORS.B} r={34} label={`${r1(angB)}°`} />
                    </>
                  );
                })()}
                {on("sides") && [[A, B, `${r2(c)}`], [B, C, `${r2(a)}`], [A, C, `${r2(b)}`]].map(([P, Q, t], i) => {
                  const m = mid(P, Q);
                  let n = { x: -(sy(Q.y) - sy(P.y)), y: sx(Q.x) - sx(P.x) };
                  const l = Math.hypot(n.x, n.y) || 1;
                  n = { x: n.x / l, y: n.y / l };
                  if ((sx(m.x) - center.x) * n.x + (sy(m.y) - center.y) * n.y < 0) n = { x: -n.x, y: -n.y };
                  return <text key={`sd${i}`} x={sx(m.x) + n.x * 16} y={sy(m.y) + n.y * 16 + 4} textAnchor="middle" className="geo-seg-label">{t}</text>;
                })}
                {on("medians") && dot(centers.G, "G", ov.medians, sx, sy)}
                {on("bisectors") && dot(centers.I, "I", ov.bisectors, sx, sy)}
                {on("altitudes") && dot(centers.H, "H", ov.altitudes, sx, sy)}
                {on("perp") && dot(centers.O, "O", ov.perp, sx, sy)}
                {Object.entries(pts).map(([n, p]) => <PointLabel key={n} p={p} name={n} sx={sx} sy={sy} center={center} />)}
                {Object.entries(pts).map(([n, p]) => handle({ id: n, p, color: ANG_COLORS[n] }))}
              </>
            );
          }}
        </Board>
      }
      side={
        <>
          <p className="lab-hint">Перетягуй вершини A, B і C. Кути змінюються, а їхня сума завжди 180°.</p>
          <div className="lab-sum">
            {degenerate ? (
              <span>Точки на одній прямій — це вже не трикутник.</span>
            ) : (
              <MathText>{`$\\textcolor{${ANG_COLORS.A}}{${r1(angA)}^\\circ} + \\textcolor{${ANG_COLORS.B}}{${r1(angB)}^\\circ} + \\textcolor{${ANG_COLORS.C}}{${r1(angC)}^\\circ} = ${r1(angA + angB + angC)}^\\circ$`}</MathText>
            )}
          </div>
          <dl className="lab-stats">
            <dt>Периметр</dt><dd>{r2(a + b + c)}</dd>
            <dt>Площа</dt><dd>{r2(area)} клітинок</dd>
            <dt>Вид</dt><dd>{degenerate ? "—" : `${byAngles}, ${bySides}`}</dd>
          </dl>
          <div className="lab-toggles" role="group" aria-label="Що показати на кресленні">
            {OVERLAYS.map((o) => (
              <button
                key={o.id}
                className={`lab-toggle ${show[o.id] ? "on" : ""}`}
                style={{ "--c": o.color }}
                aria-pressed={!!show[o.id]}
                onClick={() => {
                  setShow((s) => ({ ...s, [o.id]: !s[o.id] }));
                  setLastOn(show[o.id] ? null : o.id);
                }}
              >
                <i />{o.label}
              </button>
            ))}
          </div>
          {OVERLAYS.filter((o) => o.id === lastOn && show[o.id] && o.note).map((o) => (
            <p key={o.id} className="lab-note" style={{ "--c": o.color }}>{o.note}</p>
          ))}
          <label className="lab-check"><input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> Прилипати до клітинок</label>
          <Challenges labId="triangle" items={challenges} />
          <button className="link" onClick={() => ask("Чому медіани, бісектриси і висоти трикутника перетинаються в одній точці? Поясни з кресленням.")}>Чому всі три лінії перетинаються в одній точці?</button>
        </>
      }
    />
  );
}

// ---------- 2. Теорема Піфагора ----------
function PythagorasLab({ ask }) {
  const [a, setA] = useState(3);
  const [b, setB] = useState(4);
  const c = Math.hypot(a, b);
  // C у початку координат, катети вздовж осей; квадрати — назовні
  const C = { x: 0, y: 0 }, A = { x: 0, y: b }, B = { x: a, y: 0 };
  const sqA = [C, B, { x: a, y: -a }, { x: 0, y: -a }]; // на катеті CB (довжина a) — донизу
  const sqB = [C, A, { x: -b, y: b }, { x: -b, y: 0 }]; // на катеті CA (довжина b) — ліворуч
  const n = { x: b / c, y: a / c }; // нормаль назовні від гіпотенузи
  const sqC = [A, B, { x: B.x + n.x * c, y: B.y + n.y * c }, { x: A.x + n.x * c, y: A.y + n.y * c }];
  const span = Math.max(a, b) + Math.max(a, b) + 1;
  const poly = (pts, sx, sy) => pts.map((p) => `${sx(p.x)},${sy(p.y)}`).join(" ");
  const centroid = (pts) => ({ x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length });
  return (
    <LabLayout
      board={
        <Board xmin={-span * 0.75} xmax={span * 1.05} ymin={-span * 0.62} ymax={span * 0.95} onDrag={() => {}}>
          {({ sx, sy }) => (
            <>
              <polygon points={poly(sqA, sx, sy)} fill="rgba(41,69,199,0.12)" stroke={PEN} strokeWidth="2" />
              <polygon points={poly(sqB, sx, sy)} fill="rgba(20,138,91,0.12)" stroke={GREEN} strokeWidth="2" />
              <polygon points={poly(sqC, sx, sy)} fill="rgba(211,58,63,0.10)" stroke={RED} strokeWidth="2" />
              <polygon points={poly([A, B, C], sx, sy)} fill="#fff" stroke={INK} strokeWidth="2.4" />
              <AngleArc v={C} a={B} b={A} sx={sx} sy={sy} color={INK} />
              {[[sqA, `a² = ${r2(a * a)}`, PEN], [sqB, `b² = ${r2(b * b)}`, GREEN], [sqC, `c² = ${r2(c * c)}`, RED]].map(([pts, t, col]) => {
                const m = centroid(pts);
                return <text key={t} x={sx(m.x)} y={sy(m.y) + 5} textAnchor="middle" className="lab-area-label" fill={col}>{t}</text>;
              })}
            </>
          )}
        </Board>
      }
      side={
        <>
          <p className="lab-hint">Змінюй катети. Площа червоного квадрата на гіпотенузі завжди дорівнює сумі площ синього й зеленого.</p>
          <Slider label="Катет a" value={a} min={1} max={6} step={0.5} onChange={setA} />
          <Slider label="Катет b" value={b} min={1} max={6} step={0.5} onChange={setB} />
          <div className="lab-sum">
            <MathText>{`$a^2 + b^2 = ${r2(a * a)} + ${r2(b * b)} = ${r2(a * a + b * b)} = c^2$`}</MathText>
          </div>
          <dl className="lab-stats">
            <dt>Гіпотенуза</dt><dd>c = √{r2(a * a + b * b)} ≈ {r2(c)}</dd>
          </dl>
          <Challenges
            labId="pythagoras"
            items={[
              { id: "c25", text: "Знайди трикутник з гіпотенузою рівно 2,5", done: Math.abs(c - 2.5) < 1e-9 },
              { id: "c65", text: "Знайди трикутник з гіпотенузою рівно 6,5", done: Math.abs(c - 6.5) < 1e-9 },
              { id: "c75", text: "Знайди трикутник з гіпотенузою рівно 7,5", done: Math.abs(c - 7.5) < 1e-9 },
              { id: "iso", text: "Зроби рівнобедрений прямокутний трикутник. Чому тоді c = a√2?", done: a === b },
            ]}
          />
          <button className="link" onClick={() => ask("Доведи теорему Піфагора простими словами, з кресленням.")}>Чому це правда?</button>
        </>
      }
    />
  );
}

// ---------- 3. Вписаний і центральний кут ----------
function InscribedLab({ ask }) {
  const R = 4;
  const [t, setT] = useState({ A: deg(Math.PI * 1.15), B: deg(Math.PI * 1.85), P: 90 });
  const on = (d) => ({ x: R * Math.cos((d * Math.PI) / 180), y: R * Math.sin((d * Math.PI) / 180) });
  const O = { x: 0, y: 0 };
  const A = on(t.A), B = on(t.B), P = on(t.P);
  const inscribed = angleAt(P, A, B);
  // центральний кут на ту дугу AB, що не містить P
  const norm = (d) => ((d % 360) + 360) % 360;
  const arcAB = norm(t.B - t.A); // дуга від A до B проти годинникової
  const pOnArc = norm(t.P - t.A) < arcAB;
  const central = pOnArc ? 360 - arcAB : arcAB;
  const move = (id, p) => setT((s) => ({ ...s, [id]: deg(Math.atan2(p.y, p.x)) }));
  const arcStart = pOnArc ? t.B : t.A;
  const arcSweep = central;
  return (
    <LabLayout
      board={
        <Board xmin={-6.5} xmax={6.5} ymin={-5} ymax={5} onDrag={move}>
          {({ sx, sy, handle }) => {
            const s = on(arcStart), e = on(arcStart + arcSweep);
            const rr = sx(R) - sx(0);
            const center = { x: sx(0), y: sy(0) };
            return (
              <>
                <circle cx={sx(0)} cy={sy(0)} r={rr} fill="none" stroke={INK} strokeWidth="2" />
                <path d={`M${sx(s.x)},${sy(s.y)} A${rr},${rr} 0 ${arcSweep > 180 ? 1 : 0} 0 ${sx(e.x)},${sy(e.y)}`} fill="none" stroke={GREEN} strokeWidth="6" strokeLinecap="round" opacity="0.55" />
                <polyline points={[A, O, B].map((p) => `${sx(p.x)},${sy(p.y)}`).join(" ")} fill="none" stroke={PEN} strokeWidth="2.2" />
                <polyline points={[A, P, B].map((p) => `${sx(p.x)},${sy(p.y)}`).join(" ")} fill="none" stroke={RED} strokeWidth="2.2" />
                <AngleArc v={P} a={A} b={B} sx={sx} sy={sy} color={RED} label={`${r1(inscribed)}°`} />
                {central < 180 && <AngleArc v={O} a={A} b={B} sx={sx} sy={sy} color={PEN} r={30} label={`${r1(central)}°`} />}
                <circle cx={sx(0)} cy={sy(0)} r="3.5" fill={INK} />
                <PointLabel p={{ x: 0, y: -0.01 }} name="O" sx={sx} sy={sy} center={{ x: center.x, y: center.y - 1 }} />
                {[["A", A], ["B", B], ["P", P]].map(([n, p]) => <PointLabel key={n} p={p} name={n} sx={sx} sy={sy} center={center} />)}
                {handle({ id: "A", p: A, color: PEN })}
                {handle({ id: "B", p: B, color: PEN })}
                {handle({ id: "P", p: P, color: RED })}
              </>
            );
          }}
        </Board>
      }
      side={
        <>
          <p className="lab-hint">Тягни точку P по колу: вписаний кут APB не змінюється. Він завжди дорівнює половині центрального кута AOB, що спирається на ту саму (зелену) дугу.</p>
          <dl className="lab-stats">
            <dt style={{ color: RED }}>Вписаний ∠APB</dt><dd>{r1(inscribed)}°</dd>
            <dt style={{ color: PEN }}>Центральний ∠AOB</dt><dd>{r1(central)}°</dd>
          </dl>
          <div className="lab-sum"><MathText>{`$${r1(central)}^\\circ : 2 = ${r1(central / 2)}^\\circ$`}</MathText></div>
          <Challenges
            labId="inscribed"
            items={[
              { id: "right", text: "Зроби AB діаметром — вписаний кут стане прямим", done: Math.abs(inscribed - 90) < 1 },
              { id: "c120", text: "Зроби центральний кут 120°. Яким буде вписаний?", done: Math.abs(central - 120) < 1.5 },
              { id: "obtuse", text: "Отримай тупий вписаний кут", done: inscribed > 91 },
            ]}
          />
          <button className="link" onClick={() => ask("Чому вписаний кут дорівнює половині центрального? Поясни з кресленням.")}>Поясни, чому так</button>
        </>
      }
    />
  );
}

// ---------- 4. Одиничне коло ----------
function UnitCircleLab({ ask }) {
  const [alpha, setAlpha] = useState(40);
  const rad = (alpha * Math.PI) / 180;
  const P = { x: Math.cos(rad), y: Math.sin(rad) };
  const quarter = alpha < 90 ? "I" : alpha < 180 ? "II" : alpha < 270 ? "III" : "IV";
  const tg = Math.abs(Math.cos(rad)) < 1e-9 ? null : Math.tan(rad);
  const move = (_id, p) => {
    let d = Math.round(deg(Math.atan2(p.y, p.x)));
    if (d < 0) d += 360;
    setAlpha(d % 360);
  };
  const special = { 0: "0", 30: "π/6", 45: "π/4", 60: "π/3", 90: "π/2", 180: "π", 270: "3π/2" };
  return (
    <LabLayout
      board={
        <Board xmin={-1.6} xmax={1.6} ymin={-1.25} ymax={1.25} grid={0.25} onDrag={move}>
          {({ sx, sy, handle }) => {
            const rr = sx(1) - sx(0);
            return (
              <>
                <line x1={sx(-1.6)} x2={sx(1.6)} y1={sy(0)} y2={sy(0)} className="g-axis" />
                <line x1={sx(0)} x2={sx(0)} y1={sy(-1.25)} y2={sy(1.25)} className="g-axis" />
                <circle cx={sx(0)} cy={sy(0)} r={rr} fill="none" stroke={INK} strokeWidth="2" />
                <path d={`M${sx(0.25)},${sy(0)} A${rr * 0.25},${rr * 0.25} 0 ${alpha > 180 ? 1 : 0} 0 ${sx(0.25 * P.x)},${sy(0.25 * P.y)}`} fill="none" stroke={INK} strokeWidth="1.5" />
                <line x1={sx(0)} y1={sy(0)} x2={sx(P.x)} y2={sy(P.y)} stroke={INK} strokeWidth="2" />
                <line x1={sx(P.x)} y1={sy(0)} x2={sx(P.x)} y2={sy(P.y)} stroke={RED} strokeWidth="4" strokeLinecap="round" />
                <line x1={sx(0)} y1={sy(0)} x2={sx(P.x)} y2={sy(0)} stroke={PEN} strokeWidth="4" strokeLinecap="round" />
                <text x={sx(P.x) + (P.x >= 0 ? 8 : -8)} y={sy(P.y / 2) + 4} textAnchor={P.x >= 0 ? "start" : "end"} className="lab-angle-label" fill={RED}>sin</text>
                <text x={sx(P.x / 2)} y={sy(0) + (P.y >= 0 ? 18 : -8)} textAnchor="middle" className="lab-angle-label" fill={PEN}>cos</text>
                {handle({ id: "P", p: P, color: INK })}
              </>
            );
          }}
        </Board>
      }
      side={
        <>
          <p className="lab-hint">Тягни точку по колу або рухай повзунок. Червоний відрізок — це sin α (висота точки), синій — cos α (зсув по горизонталі).</p>
          <Slider label="Кут α" value={alpha} min={0} max={359} step={1} onChange={setAlpha} unit="°" />
          <dl className="lab-stats">
            <dt>α</dt><dd>{alpha}°{special[alpha] ? ` = ${special[alpha]}` : ` ≈ ${r2(rad)} рад`}, {quarter} чверть</dd>
            <dt style={{ color: RED }}>sin α</dt><dd>{r2(P.y)}</dd>
            <dt style={{ color: PEN }}>cos α</dt><dd>{r2(P.x)}</dd>
            <dt>tg α</dt><dd>{tg === null ? "не існує" : r2(tg)}</dd>
          </dl>
          <div className="lab-sum"><MathText>{`$\\sin^2\\alpha + \\cos^2\\alpha = ${r2(P.y ** 2)} + ${r2(P.x ** 2)} = 1$`}</MathText></div>
          <div className="lab-presets">
            {[0, 30, 45, 60, 90, 180].map((d) => <button key={d} className="chip" onClick={() => setAlpha(d)}>{d}°</button>)}
          </div>
          <Challenges
            labId="unit"
            items={[
              { id: "m1", text: "Знайди кут, де sin α = −1", done: alpha === 270 },
              { id: "tg", text: "Знайди кут, де tg α не існує", done: alpha === 90 || alpha === 270 },
              { id: "c120", text: "Знайди кут у II чверті, де cos α = −0,5", done: alpha === 120 },
              { id: "eq3", text: "Знайди кут у III чверті, де sin α = cos α", done: alpha === 225 },
            ]}
          />
          <button className="link" onClick={() => ask("Як за одиничним колом визначати знаки sin і cos у різних чвертях?")}>Як визначати знаки?</button>
        </>
      }
    />
  );
}

// ---------- 5. Парабола ----------
function ParabolaLab({ ask }) {
  const [a, setA] = useState(1);
  const [b, setB] = useState(-2);
  const [c, setC] = useState(-3);
  const sign = (v) => (v < 0 ? `- ${Math.abs(v)}` : `+ ${v}`);
  const spec = `y = ${a}x^2 ${sign(b)}x ${sign(c)}\nx: -8..8`;
  // запис для людини: x² замість 1x², без «+ 0x»
  const coef = (k, first) => (k === 1 ? (first ? "" : "+ ") : k === -1 ? (first ? "-" : "- ") : first ? `${k}` : sign(k) + "");
  const human = [`${coef(a, true)}x²`, b ? `${coef(b)}x` : "", c ? sign(c) : ""].filter(Boolean).join(" ").replace(/\./g, ",");
  const D = b * b - 4 * a * c;
  const xv = -b / (2 * a);
  const yv = a * xv * xv + b * xv + c;
  const roots = D < 0 ? "немає" : D === 0 ? `x = ${r2(xv)}` : `x₁ = ${r2((-b - Math.sqrt(D)) / (2 * a))}, x₂ = ${r2((-b + Math.sqrt(D)) / (2 * a))}`;
  return (
    <LabLayout
      board={<FunctionGraph spec={spec} />}
      side={
        <>
          <p className="lab-hint">Рухай повзунки й дивись, як змінюється парабола: a — ширина і напрям гілок, c — точка перетину з віссю Oy.</p>
          <Slider label="a" value={a} min={-3} max={3} step={0.5} onChange={(v) => setA(v === 0 ? 0.5 : v)} />
          <Slider label="b" value={b} min={-6} max={6} step={1} onChange={setB} />
          <Slider label="c" value={c} min={-6} max={6} step={1} onChange={setC} />
          <dl className="lab-stats">
            <dt>Гілки</dt><dd>{a > 0 ? "вгору" : "вниз"}</dd>
            <dt>Вершина</dt><dd>({r2(xv)}; {r2(yv)})</dd>
            <dt>D</dt><dd>{r2(D)}</dd>
            <dt>Корені</dt><dd>{roots}</dd>
          </dl>
          <Challenges
            labId="parabola"
            items={[
              { id: "none", text: "Зроби так, щоб коренів не було", done: D < 0 },
              { id: "one", text: "Зроби рівно один корінь", done: D === 0 },
              { id: "vertex", text: "Постав вершину в точку (2; −1)", done: Math.abs(xv - 2) < 1e-9 && Math.abs(yv + 1) < 1e-9 },
              { id: "down", text: "Гілки вниз і два корені", done: a < 0 && D > 0 },
            ]}
          />
          <button className="link" onClick={() => ask(`Розв'яжи рівняння ${human} = 0 по кроках і поясни зв'язок з графіком.`)}>Розв'язати це рівняння в чаті</button>
        </>
      }
    />
  );
}

// ---------- спільне ----------
function Slider({ label, value, min, max, step, onChange, unit = "" }) {
  return (
    <label className="lab-slider">
      <span>{label} = <b>{String(value).replace(".", ",")}{unit}</b></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

// ---------- Завдання-челенджі ----------
const STORE_KEY = "lab-challenges";
const loadDone = () => {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
  } catch {
    return {};
  }
};

function Challenges({ labId, items }) {
  const [done, setDone] = useState(() => loadDone()[labId] || []);
  const [toast, setToast] = useState(null);
  const reward = useContext(RewardContext);
  const boxRef = useRef(null);
  useEffect(() => {
    const fresh = items.filter((it) => it.done && !done.includes(it.id));
    if (!fresh.length) return;
    const next = [...done, ...fresh.map((f) => f.id)];
    setDone(next);
    setToast(fresh[0].text);
    // кристали нараховує сервер (кожне завдання — один раз)
    fresh.forEach((f, i) =>
      api.labReward(labId, f.id).then((r) => setTimeout(() => reward?.(r, boxRef.current), i * 400)).catch(() => {})
    );
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ ...loadDone(), [labId]: next }));
    } catch {
      /* без збереження теж працює */
    }
  }, [items.map((it) => (it.done ? 1 : 0)).join("")]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <section ref={boxRef} className="challenges" aria-label="Завдання">
      <div className="challenges-head">
        <h3>Завдання</h3>
        <span className="challenges-count">{done.length} з {items.length}</span>
      </div>
      <ul>
        {items.map((it) => (
          <li key={it.id} className={done.includes(it.id) ? "done" : ""}>
            <span className="check" aria-hidden="true" />
            <span>{it.text}</span>
          </li>
        ))}
      </ul>
      {done.length === items.length && <p className="challenges-all">Усі завдання виконано. Ти розібрався в цій темі!</p>}
      <div className={`challenge-toast ${toast ? "show" : ""}`} role="status" aria-live="polite">
        {toast && <><b>Виконано!</b> {toast}</>}
      </div>
    </section>
  );
}

function LabLayout({ board, side }) {
  return (
    <div className="lab-layout">
      <div className="lab-board-wrap">{board}</div>
      <aside className="lab-side">{side}</aside>
    </div>
  );
}

const LABS = [
  { id: "triangle", title: "Трикутник", grade: "7 клас", C: TriangleLab },
  { id: "pythagoras", title: "Теорема Піфагора", grade: "8 клас", C: PythagorasLab },
  { id: "inscribed", title: "Вписаний кут", grade: "8 клас", C: InscribedLab },
  { id: "unit", title: "Одиничне коло", grade: "10 клас", C: UnitCircleLab },
  { id: "parabola", title: "Парабола", grade: "9 клас", C: ParabolaLab },
];

export default function LabPage({ open, reward }) {
  const [active, setActive] = useState("triangle");
  const lab = LABS.find((l) => l.id === active);
  const ask = (question) => open("chat", { question });
  return (
    <div className="page lab-page">
      <h2>Лабораторія</h2>
      <p className="muted lab-intro">Інтерактивні моделі: тягни точки й повзунки і дивись, що змінюється, а що лишається незмінним.</p>
      <div className="lab-tabs" role="tablist">
        {LABS.map((l) => (
          <button key={l.id} role="tab" aria-selected={active === l.id} className={`lab-tab ${active === l.id ? "active" : ""}`} onClick={() => setActive(l.id)}>
            <span className="lab-tab-title">{l.title}</span>
            <span className="lab-tab-grade">{l.grade}</span>
          </button>
        ))}
      </div>
      <section className="sheet lab-sheet">
        <RewardContext.Provider value={reward}>
          <lab.C ask={ask} />
        </RewardContext.Provider>
      </section>
    </div>
  );
}
