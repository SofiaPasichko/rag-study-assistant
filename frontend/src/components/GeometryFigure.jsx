// Геометричне креслення на «папері в клітинку».
// Модель вставляє у відповідь блок:
//   ```geometry
//   A = (0, 0)
//   B = (4, 0)
//   C = (0, 3)
//   polygon A B C
//   angle B A C right
//   label A B "4"
//   label B C "5"
//   segment C H dashed
//   circle O 2.5          (центр O, радіус 2,5)   або   circle O A   (через точку A)
//   angle A B C "37°"
//   ```
import { useId, useMemo } from "react";

const W = 520;
const H = 360;
const PAD = 34;
const COLORS = { stroke: "#1d2550", fill: "rgba(41, 69, 199, 0.07)", accent: "#2945c7", mark: "#d33a3f" };

const num = (s) => parseFloat(String(s).replace(",", "."));

export function parseGeometry(text) {
  const points = {};
  const items = [];
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  // спершу всі точки — щоб порядок рядків не мав значення
  for (const line of lines) {
    const m = line.match(/^([A-Z][A-Za-z0-9_']*)\s*(?:=\s*)?\(\s*(-?[\d.,]+)\s*[;,]\s*(-?[\d.,]+)\s*\)$/);
    if (m) {
      const [x, y] = [num(m[2]), num(m[3])];
      if (Number.isFinite(x) && Number.isFinite(y)) points[m[1]] = { x, y };
    }
  }
  const has = (...names) => names.every((n) => points[n]);

  for (const line of lines) {
    const label = (line.match(/"([^"]*)"/) || [])[1];
    const words = line.replace(/"[^"]*"/g, "").trim().split(/\s+/);
    const [cmd, ...args] = words;
    switch (cmd?.toLowerCase()) {
      case "polygon":
      case "triangle":
        if (args.length >= 3 && has(...args)) items.push({ type: "polygon", pts: args });
        break;
      case "segment": {
        const [a, b, style] = args;
        if (has(a, b)) items.push({ type: "segment", a, b, dashed: style === "dashed", label });
        break;
      }
      case "circle": {
        const [c, r] = args;
        if (!has(c)) break;
        const radius = points[r] ? Math.hypot(points[r].x - points[c].x, points[r].y - points[c].y) : num(r);
        if (radius > 0) items.push({ type: "circle", c, r: radius });
        break;
      }
      case "angle": {
        const [a, v, b, kind] = args;
        if (has(a, v, b)) items.push({ type: "angle", a, v, b, right: kind === "right", label });
        break;
      }
      case "label": {
        const [a, b] = args;
        if (label && has(a, b)) items.push({ type: "label", a, b, text: label });
        break;
      }
      default:
        break;
    }
  }
  return { points, items };
}

export default function GeometryFigure({ spec }) {
  const { points, items } = useMemo(() => parseGeometry(spec), [spec]);
  const clipId = `geo-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const names = Object.keys(points);

  const layout = useMemo(() => {
    if (names.length < 2) return null;
    // межі креслення: усі точки і кола
    let xs = names.map((n) => points[n].x);
    let ys = names.map((n) => points[n].y);
    for (const it of items) {
      if (it.type === "circle") {
        const c = points[it.c];
        xs = xs.concat([c.x - it.r, c.x + it.r]);
        ys = ys.concat([c.y - it.r, c.y + it.r]);
      }
    }
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const spanX = Math.max(maxX - minX, 1);
    const spanY = Math.max(maxY - minY, 1);
    const scale = Math.min((W - 2 * PAD) / spanX, (H - 2 * PAD) / spanY);
    const offX = (W - spanX * scale) / 2;
    const offY = (H - spanY * scale) / 2;
    const sx = (x) => offX + (x - minX) * scale;
    const sy = (y) => H - offY - (y - minY) * scale;
    const P = (n) => ({ x: sx(points[n].x), y: sy(points[n].y) });
    const center = names.reduce((acc, n) => ({ x: acc.x + P(n).x / names.length, y: acc.y + P(n).y / names.length }), { x: 0, y: 0 });

    // клітинки зошита: крок 1 одиниця, якщо їх не забагато
    let cell = 1;
    while ((W / scale) / cell > 40) cell *= 2;
    const gx = [];
    for (let v = Math.floor((minX - W / scale) / cell) * cell; sx(v) <= W; v += cell) if (sx(v) >= 0) gx.push(sx(v));
    const gy = [];
    for (let v = Math.floor((minY - H / scale) / cell) * cell; sy(v) >= 0; v += cell) if (sy(v) <= H) gy.push(sy(v));
    return { P, center, scale, gx, gy };
  }, [points, items]);

  if (!layout) return <pre className="graph-error">Не вдалося побудувати креслення: {spec}</pre>;
  const { P, center, scale, gx, gy } = layout;

  const away = (p, dist) => {
    const dx = p.x - center.x;
    const dy = p.y - center.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: p.x + (dx / len) * dist, y: p.y + (dy / len) * dist };
  };

  const angleMark = (it, key) => {
    const v = P(it.v);
    const a = P(it.a);
    const b = P(it.b);
    const ua = { x: a.x - v.x, y: a.y - v.y };
    const ub = { x: b.x - v.x, y: b.y - v.y };
    const la = Math.hypot(ua.x, ua.y) || 1;
    const lb = Math.hypot(ub.x, ub.y) || 1;
    ua.x /= la; ua.y /= la; ub.x /= lb; ub.y /= lb;
    if (it.right) {
      const s = 12;
      const p1 = { x: v.x + ua.x * s, y: v.y + ua.y * s };
      const p2 = { x: v.x + (ua.x + ub.x) * s, y: v.y + (ua.y + ub.y) * s };
      const p3 = { x: v.x + ub.x * s, y: v.y + ub.y * s };
      return <path key={key} d={`M${p1.x},${p1.y} L${p2.x},${p2.y} L${p3.x},${p3.y}`} className="geo-mark" />;
    }
    const r = 22;
    const s = { x: v.x + ua.x * r, y: v.y + ua.y * r };
    const e = { x: v.x + ub.x * r, y: v.y + ub.y * r };
    const cross = ua.x * ub.y - ua.y * ub.x;
    const mid = { x: ua.x + ub.x, y: ua.y + ub.y };
    const ml = Math.hypot(mid.x, mid.y) || 1;
    return (
      <g key={key}>
        <path d={`M${s.x},${s.y} A${r},${r} 0 0 ${cross > 0 ? 1 : 0} ${e.x},${e.y}`} className="geo-mark" />
        {it.label && (
          <text x={v.x + (mid.x / ml) * (r + 14)} y={v.y + (mid.y / ml) * (r + 14) + 4} className="geo-angle-label" textAnchor="middle">
            {it.label}
          </text>
        )}
      </g>
    );
  };

  const segLabel = (a, b, text, key) => {
    const A = P(a);
    const B = P(b);
    const m = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
    let n = { x: -(B.y - A.y), y: B.x - A.x };
    const len = Math.hypot(n.x, n.y) || 1;
    n = { x: n.x / len, y: n.y / len };
    // підпис — з того боку відрізка, що дальший від центру фігури
    if ((m.x - center.x) * n.x + (m.y - center.y) * n.y < 0) n = { x: -n.x, y: -n.y };
    return (
      <text key={key} x={m.x + n.x * 14} y={m.y + n.y * 14 + 4} className="geo-seg-label" textAnchor="middle">{text}</text>
    );
  };

  return (
    <figure className="graph geometry">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Креслення: ${spec.replace(/\n/g, "; ")}`}>
        <clipPath id={clipId}><rect width={W} height={H} rx="6" /></clipPath>
        <g clipPath={`url(#${clipId})`}>
          <rect width={W} height={H} fill="#fff" />
          {gx.map((x, i) => <line key={`x${i}`} x1={x} x2={x} y1={0} y2={H} className="g-grid" />)}
          {gy.map((y, i) => <line key={`y${i}`} x1={0} x2={W} y1={y} y2={y} className="g-grid" />)}
        </g>
        {items.filter((it) => it.type === "polygon").map((it, i) => (
          <polygon key={`p${i}`} points={it.pts.map((n) => `${P(n).x},${P(n).y}`).join(" ")} fill={COLORS.fill} stroke={COLORS.stroke} className="geo-line" />
        ))}
        {items.filter((it) => it.type === "circle").map((it, i) => (
          <circle key={`c${i}`} cx={P(it.c).x} cy={P(it.c).y} r={it.r * scale} fill="none" stroke={COLORS.accent} className="geo-line" />
        ))}
        {items.filter((it) => it.type === "segment").map((it, i) => (
          <g key={`s${i}`}>
            <line x1={P(it.a).x} y1={P(it.a).y} x2={P(it.b).x} y2={P(it.b).y} stroke={COLORS.stroke} strokeDasharray={it.dashed ? "6 5" : undefined} className="geo-line" />
            {it.label && segLabel(it.a, it.b, it.label, `sl${i}`)}
          </g>
        ))}
        {items.filter((it) => it.type === "angle").map((it, i) => angleMark(it, `a${i}`))}
        {items.filter((it) => it.type === "label").map((it, i) => segLabel(it.a, it.b, it.text, `l${i}`))}
        {names.map((n) => {
          const p = P(n);
          const t = away(p, 15);
          return (
            <g key={n}>
              <circle cx={p.x} cy={p.y} r="3.2" fill={COLORS.stroke} />
              <text x={t.x} y={t.y + 5} className="geo-point-label" textAnchor="middle">{n}</text>
            </g>
          );
        })}
      </svg>
      <figcaption className="muted small">Креслення схематичне: пропорції близькі до справжніх, але міряти лінійкою не варто.</figcaption>
    </figure>
  );
}
