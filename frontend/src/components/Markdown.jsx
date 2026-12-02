// Відображення відповідей моделі: заголовки, списки, таблиці і формули (KaTeX)
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import FunctionGraph from "./FunctionGraph.jsx";
import GeometryFigure from "./GeometryFigure.jsx";

// Моделі часто пишуть формули як \( ... \) і \[ ... \], а remark-math розуміє лише $ і $$
// і показує $$...$$ в один рядок як дрібну формулу в тексті — робимо з неї окремий блок
const block = (f) => `\n\n$$\n${f.trim()}\n$$\n\n`;

export function normalizeMath(text = "") {
  return text
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, f) => block(f))
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, f) => block(f))
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, f) => `$${f.trim()}$`)
    // дроби в рядку KaTeX робить дрібними; для школярів показуємо їх повнорозмірними
    .replace(/(?<!\$)\$(?!\$)([^$\n]+?)\$(?!\$)/g, (_, f) => `$${f.replace(/\\frac/g, "\\dfrac")}$`);
}

// Для коротких текстів (варіанти відповідей, картки) блоки не потрібні: $$x$$ → $x$
const inlineOnly = (text = "") => normalizeMath(text).replace(/\n*\$\$\n([\s\S]+?)\n\$\$\n*/g, (_, f) => ` $${f}$ `).trim();

const plugins = { remarkPlugins: [remarkGfm, remarkMath], rehypePlugins: [[rehypeKatex, { throwOnError: false }]] };

// Блоки ```graph``` і ```geometry``` у відповіді моделі малюємо як графік функції чи креслення
function Pre({ children, node, ...props }) {
  const child = Array.isArray(children) ? children[0] : children;
  const cls = child?.props?.className || "";
  const spec = String(child?.props?.children ?? "").trim();
  if (cls.includes("language-graph")) return <FunctionGraph spec={spec} />;
  if (cls.includes("language-geometry")) return <GeometryFigure spec={spec} />;
  return <pre {...props}>{children}</pre>;
}

export default function Markdown({ children }) {
  return (
    <div className="md">
      <ReactMarkdown {...plugins} components={{ pre: Pre }}>{normalizeMath(children)}</ReactMarkdown>
    </div>
  );
}

// Короткий текст у рядку (варіант відповіді, картка): формули є, абзаців немає
export function MathText({ children }) {
  return (
    <ReactMarkdown {...plugins} components={{ p: ({ children }) => <>{children}</> }}>
      {inlineOnly(children)}
    </ReactMarkdown>
  );
}
