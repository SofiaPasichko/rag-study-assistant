// Випадаючий список: теми шкільної програми + власні матеріали учня
export default function DocSelect({ documents, value, onChange, emptyLabel = "Оберіть тему або матеріал", ariaLabel }) {
  const topics = documents.filter((d) => d.builtin);
  const own = documents.filter((d) => !d.builtin);
  return (
    <select
      aria-label={ariaLabel || emptyLabel}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
    >
      <option value="">{emptyLabel}</option>
      {own.length > 0 && (
        <optgroup label="Мої матеріали">
          {own.map((d) => <option key={d.id} value={d.id}>{d.filename}</option>)}
        </optgroup>
      )}
      {topics.length > 0 && (
        <optgroup label="Теми шкільної програми">
          {topics.map((d) => <option key={d.id} value={d.id}>{d.filename} ({d.grade} клас)</option>)}
        </optgroup>
      )}
    </select>
  );
}
