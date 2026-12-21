import { useEffect, useState } from "preact/hooks";
import type { AliasData } from "../../api.ts";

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
      <h2>Aliases</h2>
      <p class="hint">
        Funny names for your guests. Players get these first; when they run out, random built-in names are used.
      </p>
      <p data-testid="alias-count">
        {aliases.length} of {expectedPlayers} Aliases authored
        {expectedPlayers > 0 && (missing > 0 ? ` (${missing} more needed; the rest get built-in names)` : " (enough for everyone)")}
      </p>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (Number.isInteger(expected)) await onSaveExpected(expected);
        }}
      >
        <label>
          Expected Players
          <input
            type="number"
            min={0}
            max={200}
            value={expected}
            onInput={(e) => setExpected(Number(e.currentTarget.value))}
            required
          />
        </label>
        <button type="submit">Save expected Players</button>
      </form>

      <ul aria-label="Aliases" class="aliases">
        {aliases.map((a, i) => (
          <li key={a.name}>
            <span aria-hidden="true">{a.icon}</span> {a.name}{" "}
            <button
              type="button"
              aria-label={`Delete Alias ${a.name}`}
              disabled={saving}
              onClick={() => save(aliases.filter((_, j) => j !== i))}
            >
              Delete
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
          Alias name
          <input value={name} onInput={(e) => setName(e.currentTarget.value)} required maxLength={40} />
        </label>
        <label>
          Alias icon
          <input value={icon} onInput={(e) => setIcon(e.currentTarget.value)} required maxLength={16} />
        </label>
        <span role="group" aria-label="Pick an icon">
          {ICON_CHOICES.map((choice) => (
            <button type="button" key={choice} aria-label={`Use icon ${choice}`} aria-pressed={icon === choice} onClick={() => setIcon(choice)}>
              {choice}
            </button>
          ))}
        </span>
        <button type="submit" disabled={saving}>Add Alias</button>
      </form>
    </section>
  );
}
