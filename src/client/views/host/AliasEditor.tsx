import { useState } from "preact/hooks";
import { ALIAS_SETS, addAliasSet } from "../../alias-sets.ts";
import { api, type AliasData } from "../../api.ts";
import { useT } from "../../i18n.tsx";
import { SaveStatus, useAutosave } from "./autosave.tsx";
import type { Editor } from "./editor.ts";

const ICON_CHOICES = ["🎂", "🍷", "🎈", "🎸", "🦄", "🚀", "👑", "🍕", "🐙", "🎩", "🕺", "🧙"];

interface Props {
  aliases: AliasData[];
  expectedPlayers: number;
  /** Resolves true when the list was saved. */
  onSaveAliases: (aliases: AliasData[]) => Promise<boolean>;
  /** Saves the number of expected Players; throws when the server refuses it. */
  onSaveExpected: (count: number) => Promise<void>;
}

/** The Host's own funny names for the Players; Players get these before any built-in name. */
export function AliasEditor({ aliases, expectedPlayers, onSaveAliases, onSaveExpected }: Props) {
  const t = useT();
  const [name, setName] = useState("");
  const [icon, setIcon] = useState(ICON_CHOICES[0]);
  const [aliasSetId, setAliasSetId] = useState(ALIAS_SETS[0]?.id ?? "");
  const [expected, setExpected] = useState(expectedPlayers);
  // Only this field changes the number, so it is not synced back from the Quiz (a late sync could undo typing).
  const [expectedState, commitExpected] = useAutosave();
  const saveExpected = () => {
    if (expected !== expectedPlayers && Number.isInteger(expected)) void commitExpected(() => onSaveExpected(expected));
  };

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
    <>
      <h2>{t.aliases}</h2>
      <p class="hint">{t.aliasesHint}</p>
      <p data-testid="alias-count">
        {t.aliasCount(aliases.length, expectedPlayers)}
        {expectedPlayers > 0 && (missing > 0 ? t.aliasMissing(missing) : t.aliasEnough)}
      </p>

      <div class="field">
        <label>
          {t.expectedPlayers}
          <input
            type="number"
            min={0}
            max={200}
            value={expected}
            onInput={(e) => setExpected(Number(e.currentTarget.value))}
            onBlur={saveExpected}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            required
          />
        </label>
        <SaveStatus state={expectedState} testId="expected-status" />
      </div>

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

      {ALIAS_SETS.length > 0 && (
        <form
          class="alias-set"
          onSubmit={(e) => {
            e.preventDefault();
            const set = ALIAS_SETS.find((s) => s.id === aliasSetId);
            if (set) void save(addAliasSet(aliases, set));
          }}
        >
          <label>
            {t.aliasSet}
            <select value={aliasSetId} onChange={(e) => setAliasSetId(e.currentTarget.value)}>
              {ALIAS_SETS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={saving}>{t.addAliasSet}</button>
        </form>
      )}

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
    </>
  );
}

/** The Aliases tab and wizard step: the Alias editor working on the loaded Quiz. */
export function AliasesPanel({ editor }: { editor: Editor }) {
  const { quiz, quizId, run, attempt, update } = editor;
  return (
    <AliasEditor
      aliases={quiz.aliases}
      expectedPlayers={quiz.expectedPlayers}
      onSaveAliases={async (aliases) => {
        const saved = await run((t) => api.setAliases(quizId, t, aliases));
        if (saved) update((q) => ({ ...q, aliases: saved }));
        return !!saved;
      }}
      onSaveExpected={async (count) => {
        await attempt((t) => api.setExpectedPlayers(quizId, t, count));
        update((q) => ({ ...q, expectedPlayers: count }));
      }}
    />
  );
}
