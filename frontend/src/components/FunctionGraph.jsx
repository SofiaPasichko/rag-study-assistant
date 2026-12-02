// Інтерактивний графік функцій на «папері в клітинку».
// Модель вставляє у відповідь блок:
//   ```graph
//   y = x^2 - 4x + 3
//   y = 2x - 5
//   x: -2..6
//   ```
// Вирази розбираються безпечно (mathjs + білий список функцій), без виконання коду.
import { useId, useMemo, useRef, useState } from "react";
import { parse } from "mathjs";
import katex from "katex";

const COLORS = ["#2945c7", "#d33a3f", "#148a5b"];
const W = 640;
const H = 400;
const PAD = { l: 40, r: 16, t: 16, b: 30 };
const SAMPLES = 600;

const ALLOWED_FUNCS = new Set(["sin", "cos", "tan", "cot", "sqrt", "cbrt", "abs", "log", "log10", "log2", "exp", "nthRoot"]);
const ALLOWED_SYMBOLS = new Set(["x", "pi", "e"]);

// Шкільні позначення → mathjs
function toMathjs(expr) {
  return expr
    .replace(/\\cdot|·|×/g, "*")
    .replace(/−|–/g, "-")
    .replace(/\btg\b/g, "tan")
    .replace(/\bctg\b/g, "cot")
    .replace(/\bln\b/g, "log")
    .replace(/\blg\b/g, "log10")
    .replace(/√\s*\(/g, "sqrt(")
    .replace(/π/g, "pi")
    .replace(/(\d),(\d)/g, "$1.$2");
}

function checkTree(node) {
  let ok = true;
  node.traverse((n) => {
    if (n.type === "FunctionNode" && !ALLOWED_FUNCS.has(n.fn.name)) ok = false;
    else if (n.type === "SymbolNode" && !ALLOWED_SYMBOLS.has(n.name) && !ALLOWED_FUNCS.has(n.name)) ok = false;
    else if (!["FunctionNode", "SymbolNode", "OperatorNode", "ConstantNode", "ParenthesisNode"].includes(n.type)) ok = false;
  });
  return ok;
}

export function parseGraphSpec(text) {
  const fns = [];
  let xRange = null;
  let yRange = null;
  for (const raw of text.split("\n")) {
    const line = raw.trim().replace(/^\$|\$$/g, "");
    if (!line) continue;
    const range = line.match(/^([xy])\s*[:∈]\s*\[?\s*(-?[\d.,]+)\s*(?:\.\.|;|,)\s*(-?[\d.,]+)\s*\]?$/);
    if (range) {
      const r = [parseFloat(range[2].replace(",", ".")), parseFloat(range[3].replace(",", "."))];
      if (r[0] < r[1]) range[1] === "x" ? (xRange = r) : (yRange = r);
      continue;
    }
    const m = line.match(/^(?:y|[a-zA-Z]\s*\(\s*x\s*\))\s*=\s*(.+)$/);
    if (!m || fns.length >= COLORS.length) continue;
    try {
      const node = parse(toMathjs(m[1]));
      if (!checkTree(node)) continue;
      const label = line.split("=")[0].trim();
      fns.push({ label, node, fn: node.compile(), tex: node.toTex({ parenthesis: "auto", implicit: "hide" }) });
    } catch {
      /* рядок з помилкою просто пропускаємо */
    }
  }
  return { fns, xRange, yRange };
}

const evalAt = (f, x) => {
  try {
    const v = f.fn.evaluate({ x });
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
};

function niceStep(span) {
  const raw = span / 10;
  const p = 10 ** Math.floor(Math.log10(raw));
  const n = raw / p;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
}

const fmt = (v) => {
  const r = Math.round(v * 100) / 100;
  return (Object.is(r, -0) ? 0 : r).toString().replace(".", ",");
};

// Нулі функції (зміна знака + уточнення методом поділу навпіл) і перетин з Oy
function specialPoints(f, x0, x1) {
  const pts = [];
  const n = 400;
  let prevX = x0;
  let prevY = evalAt(f, x0);
  for (let i = 1; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    const y = evalAt(f, x);
    if (prevY !== null && y !== null) {
      if (prevY === 0) pts.push({ x: prevX, y: 0, kind: "zero" });
      else if (prevY * y < 0) {
        let a = prevX, b = x, fa = prevY;
        for (let k = 0; k < 40; k++) {
          const m = (a + b) / 2;
          const fm = evalAt(f, m);
          if (fm === null) break;
          if (fa * fm <= 0) b = m;
          else { a = m; fa = fm; }
        }
        const root = (a + b) / 2;
        // справжній нуль, а не розрив на кшталт tg x
        if (Math.abs(evalAt(f, root) ?? Infinity) < 1e-6 * Math.max(1, Math.abs(prevY), Math.abs(y))) {
          pts.push({ x: root, y: 0, kind: "zero" });
        }
      }
    }
    prevX = x;
    prevY = y;
  }
  const y0 = evalAt(f, 0);
  if (x0 < 0 && x1 > 0 && y0 !== null && !pts.some((p) => Math.abs(p.x) < 1e-9)) pts.push({ x: 0, y: y0, kind: "yint" });
  // однакові точки (нуль у самій точці 0) не дублюємо
  return pts.filter((p, i) => pts.findIndex((q) => Math.abs(q.x - p.x) < 1e-6) === i).slice(0, 6);
}

export default function FunctionGraph({ spec }) {
  const parsed = useMemo(() => parseGraphSpec(spec), [spec]);
  const [zoom, setZoom] = useState(1);
  const [hover, setHover] = useState(null);
  const svgRef = useRef(null);
  const clipId = `g-clip-${useId().replace(/[^a-zA-Z0-9]/g, "")}`; // кілька графіків на сторінці

  const view = useMemo(() => {
    const { fns, xRange, yRange } = parsed;
    if (!fns.length) return null;
    const [bx0, bx1] = xRange || [-10, 10];
    const cx = (bx0 + bx1) / 2;
    const half = ((bx1 - bx0) / 2) * zoom;
    const x0 = cx - half;
    const x1 = cx + half;

    const curves = fns.map((f) => {
      const pts = [];
      for (let i = 0; i <= SAMPLES; i++) {
        const x = x0 + ((x1 - x0) * i) / SAMPLES;
        pts.push([x, evalAt(f, x)]);
      }
      return pts;
    });

    let y0, y1;
    if (yRange && zoom === 1) [y0, y1] = yRange;
    else {
      // межі по осі y за значеннями функцій, без «вибухів» біля розривів
      const ys = curves.flat().map((p) => p[1]).filter((v) => v !== null).sort((a, b) => a - b);
      const lo = ys[Math.floor(ys.length * 0.03)] ?? -5;
      const hi = ys[Math.ceil(ys.length * 0.97) - 1] ?? 5;
      const span = Math.max(hi - lo, 2);
      y0 = Math.min(lo - span * 0.12, -1);
      y1 = Math.max(hi + span * 0.12, 1);
    }
    const sx = (x) => PAD.l + ((x - x0) / (x1 - x0)) * (W - PAD.l - PAD.r);
    const sy = (y) => PAD.t + ((y1 - y) / (y1 - y0)) * (H - PAD.t - PAD.b);

    const paths = curves.map((pts) => {
      let d = "";
      let pen = false;
      let prev = null;
      for (const [x, y] of pts) {
        const ok = y !== null && y > y0 - (y1 - y0) * 3 && y < y1 + (y1 - y0) * 3;
        const jump = prev !== null && ok && Math.abs(y - prev) > (y1 - y0) * 1.5; // розрив (tg x, 1/x)
        if (!ok || jump) {
          pen = false;
          prev = ok ? y : null;
          if (!ok) continue;
        }
        d += `${pen ? "L" : "M"}${sx(x).toFixed(1)},${sy(y).toFixed(1)}`;
        pen = true;
        prev = y;
      }
      return d;
    });

    const all = fns.flatMap((f, i) => specialPoints(f, x0, x1).map((p) => ({ ...p, color: COLORS[i] })));
    // точки перетину графіків (графічний розв'язок рівняння f(x) = g(x))
    for (let i = 0; i < fns.length; i++) {
      for (let j = i + 1; j < fns.length; j++) {
        const diff = { fn: { evaluate: ({ x }) => {
          const a = evalAt(fns[i], x), b = evalAt(fns[j], x);
          return a === null || b === null ? NaN : a - b;
        } } };
        for (const p of specialPoints(diff, x0, x1)) {
          if (p.kind === "zero") all.push({ x: p.x, y: evalAt(fns[i], p.x), kind: "cross", color: "#1d2550" });
        }
      }
    }
    // одна точка — один підпис (нулі двох функцій можуть збігатися)
    const near = (p, q) => Math.abs(p.x - q.x) < (x1 - x0) * 0.004 && Math.abs(p.y - q.y) < (y1 - y0) * 0.004;
    const specials = all
      .filter((p) => p.y !== null && p.y >= y0 && p.y <= y1)
      .filter((p, i, arr) => arr.findIndex((q) => near(p, q)) === i)
      .slice(0, 10);
    return { fns, x0, x1, y0, y1, sx, sy, paths, specials, xStep: niceStep(x1 - x0), yStep: niceStep(y1 - y0) };
  }, [parsed, zoom]);

  if (!view) {
    return <pre className="graph-error">Не вдалося побудувати графік: {spec}</pre>;
  }
  const { x0, x1, y0, y1, sx, sy, xStep, yStep } = view;

  const ticks = (a, b, step) => {
    const out = [];
    for (let v = Math.ceil(a / step) * step; v <= b + 1e-9; v += step) out.push(Math.round(v / step) * step);
    return out;
  };
  const xTicks = ticks(x0, x1, xStep);
  const yTicks = ticks(y0, y1, yStep);
  const axisY = Math.min(Math.max(sy(0), PAD.t), H - PAD.b);
  const axisX = Math.min(Math.max(sx(0), PAD.l), W - PAD.r);

  const onMove = (e) => {
    const rect = svgRef.current.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    if (px < PAD.l || px > W - PAD.r) return setHover(null);
    const x = x0 + ((px - PAD.l) / (W - PAD.l - PAD.r)) * (x1 - x0);
    setHover({ x, ys: view.fns.map((f) => evalAt(f, x)) });
  };

  return (
    <figure className="graph">
      <div className="graph-legend">
        {view.fns.map((f, i) => (
          <span key={i} className="graph-fn">
            <i style={{ background: COLORS[i] }} />
            <span
              dangerouslySetInnerHTML={{
                __html: katex.renderToString(`${f.label} = ${f.tex}`, { throwOnError: false }),
              }}
            />
          </span>
        ))}
        <span className="graph-zoom">
          <button type="button" aria-label="Наблизити" onClick={() => setZoom((z) => Math.max(z / 1.6, 0.05))}>+</button>
          <button type="button" aria-label="Віддалити" onClick={() => setZoom((z) => Math.min(z * 1.6, 50))}>−</button>
          {zoom !== 1 && <button type="button" onClick={() => setZoom(1)}>1:1</button>}
        </span>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Графік: ${view.fns.map((f) => `${f.label} = ${f.node.toString()}`).join("; ")}`}
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
      >
        <rect x={PAD.l} y={PAD.t} width={W - PAD.l - PAD.r} height={H - PAD.t - PAD.b} fill="#fff" />
        {xTicks.map((v) => <line key={`gx${v}`} x1={sx(v)} x2={sx(v)} y1={PAD.t} y2={H - PAD.b} className="g-grid" />)}
        {yTicks.map((v) => <line key={`gy${v}`} x1={PAD.l} x2={W - PAD.r} y1={sy(v)} y2={sy(v)} className="g-grid" />)}
        <line x1={PAD.l} x2={W - PAD.r} y1={axisY} y2={axisY} className="g-axis" />
        <line x1={axisX} x2={axisX} y1={PAD.t} y2={H - PAD.b} className="g-axis" />
        {xTicks.filter((v) => Math.abs(v) > 1e-9).map((v) => (
          <text key={`tx${v}`} x={sx(v)} y={Math.min(axisY + 14, H - PAD.b + 14)} className="g-tick" textAnchor="middle">{fmt(v)}</text>
        ))}
        {yTicks.filter((v) => Math.abs(v) > 1e-9).map((v) => (
          <text key={`ty${v}`} x={Math.max(axisX - 6, PAD.l - 6)} y={sy(v) + 4} className="g-tick" textAnchor="end">{fmt(v)}</text>
        ))}
        <text x={W - PAD.r - 4} y={axisY - 6} className="g-axis-label" textAnchor="end">x</text>
        <text x={axisX + 6} y={PAD.t + 12} className="g-axis-label">y</text>

        <clipPath id={clipId}><rect x={PAD.l} y={PAD.t} width={W - PAD.l - PAD.r} height={H - PAD.t - PAD.b} /></clipPath>
        <g clipPath={`url(#${clipId})`}>
          {view.paths.map((d, i) => <path key={i} d={d} stroke={COLORS[i]} className="g-curve" />)}
        </g>
        {view.specials.map((p, i) => (
          <g key={`sp${i}`}>
            <circle cx={sx(p.x)} cy={sy(p.y)} r="4.5" fill="#fff" stroke={p.color} strokeWidth="2" />
            <text x={sx(p.x) + 7} y={sy(p.y) - 7} className="g-point-label">({fmt(p.x)}; {fmt(p.y)})</text>
          </g>
        ))}
        {hover && (
          <g>
            <line x1={sx(hover.x)} x2={sx(hover.x)} y1={PAD.t} y2={H - PAD.b} className="g-hover-line" />
            {hover.ys.map((y, i) => y !== null && y >= y0 && y <= y1 && (
              <g key={`h${i}`}>
                <circle cx={sx(hover.x)} cy={sy(y)} r="4" fill={COLORS[i]} />
                <text x={sx(hover.x) + 8} y={sy(y) + 16} className="g-hover-label" fill={COLORS[i]}>
                  ({fmt(hover.x)}; {fmt(y)})
                </text>
              </g>
            ))}
          </g>
        )}
      </svg>
      <figcaption className="muted small">
        Наведіть курсор, щоб побачити координати. Кружечками позначено нулі функцій, перетин з віссю Oy{view.fns.length > 1 ? " і точки перетину графіків" : ""}.
      </figcaption>
    </figure>
  );
}
