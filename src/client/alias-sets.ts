/// <reference types="vite/client" />
import type { AliasData } from "./api.ts";

/** A named list of Aliases that comes with the app; the Host can copy one into a Quiz's Host-authored Aliases. */
export interface AliasSet {
  /** The folder name under predefined-aliases/, e.g. "allgaeu". */
  id: string;
  /** Shown as written, never translated. */
  name: string;
  aliases: AliasData[];
}

// Every predefined-aliases/<id>/aliases.json is an Alias Set: adding a folder adds a set, no code change needed.
const files = import.meta.glob<{ name: string; aliases: AliasData[] }>("./predefined-aliases/*/aliases.json", {
  eager: true,
  import: "default",
});

export const ALIAS_SETS: AliasSet[] = Object.entries(files)
  .map(([path, set]) => ({ id: path.split("/").at(-2)!, name: set.name, aliases: set.aliases }))
  .sort((a, b) => a.name.localeCompare(b.name));

/** `own` followed by every Alias of `set` whose name (ignoring case) is not among them yet. */
export function addAliasSet(own: AliasData[], set: AliasSet): AliasData[] {
  const taken = new Set(own.map((a) => a.name.toLowerCase()));
  return [...own, ...set.aliases.filter((a) => !taken.has(a.name.toLowerCase()))];
}
