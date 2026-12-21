import { useEffect, useState } from "preact/hooks";
import type { AliasData } from "../../api.ts";
import { useT } from "../../i18n.tsx";

const ICON_CHOICES = ["🎂", "🍷", "🎈", "🎸", "🦄", "🚀", "👑", "🍕", "🐙", "🎩", "🕺", "🧙"];

interface Props {
  aliases: AliasData[];
  expectedPlayers: number;
  /** Resolves true when the list was saved. */
  onSaveAliases: (aliases: AliasData[]) => Promise<boolean>;
  onSaveExpected: (count: number) => Promise<void>;
}

/** The Host's own funny names for the Players; Players get these before any built-in name. */
export function AliasEditor({ aliases, expectedPlayers, onSaveAliases, onSaveExpected }: Props) {
  const t = useT();
  const [name, setName] = useState("");
  const [icon, setIcon] = useState(ICON_CHOICES[0]);
  const [expected, setExpected] = useState(expectedPlayers);
  useEffect(() => setExpected(expectedPlayers), [expectedPlayers]);

  const [saving, setSaving] = useState(false);
  /** One save at a time: each save replaces the whole list, so overlapping ones would undo each other. */
  const save = async (list: AliasData[]) => {
    setSaving(true);
    try {
      return await onSaveAliases(list);
    } finally {
      setSaving(false);
    }
  };

  const missing = expectedPlayers - aliases.length;

  return (
    <section>
      <h2>{t.aliases}</h2>
      <p class="hint">{t.aliasesHint}</p>
      <p data-testid="alias-count">
        {t.aliasCount(aliases.length, expectedPlayers)}
        {expectedPlayers > 0 && (missing > 0 ? t.aliasMissing(missing) : t.aliasEnough)}
      </p>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (Number.isInteger(expected)) await onSaveExpected(expected);
        }}
      >
        <label>
          {t.expectedPlayers}
          <input
            type="number"
            min={0}
            max={200}
            value={expected}
            onInput={(e) => setExpected(Number(e.currentTarget.value))}
            required
          />
        </label>
        <button type="submit">{t.saveExpected}</button>
      </form>

      <ul aria-label={t.aliases} class="aliases">
        {aliases.map((a, i) => (
          <li key={a.name}>
            <span aria-hidden="true">{a.icon}</span> {a.name}{" "}
            <button
              type="button"
              aria-label={t.deleteAlias(a.name)}
              disabled={saving}
              onClick={() => save(aliases.filter((_, j) => j !== i))}
            >
              {t.delete}
            </button>
          </li>
        ))}
      </ul>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (await save([...aliases, { name: name.trim(), icon: icon.trim() }])) setName("");
        }}
      >
        <label>
          {t.aliasName}
          <input value={name} onInput={(e) => setName(e.currentTarget.value)} required maxLength={40} />
        </label>
        <label>
          {t.aliasIcon}
          <input value={icon} onInput={(e) => setIcon(e.currentTarget.value)} required maxLength={16} />
        </label>
        <span role="group" aria-label={t.pickIcon}>
          {ICON_CHOICES.map((choice) => (
            <button type="button" key={choice} aria-label={t.useIcon(choice)} aria-pressed={icon === choice} onClick={() => setIcon(choice)}>
              {choice}
            </button>
          ))}
        </span>
        <button type="submit" disabled={saving}>{t.addAlias}</button>
      </form>
    </section>
  );
}
