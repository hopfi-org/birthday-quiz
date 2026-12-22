import { LANGUAGES, LANGUAGE_NAMES, type Language, useT } from "../../i18n.tsx";

/** The Language picker of a Quiz (Basics and the Settings tab); names are shown in their own language. */
export function LanguageSelect({ value, onChange }: { value: Language; onChange: (language: Language) => void }) {
  const t = useT();
  return (
    <label>
      {t.language}
      <select value={value} onChange={(e) => onChange(e.currentTarget.value as Language)}>
        {LANGUAGES.map((l) => (
          <option key={l} value={l}>
            {LANGUAGE_NAMES[l]}
          </option>
        ))}
      </select>
    </label>
  );
}
