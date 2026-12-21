import { randomInt } from "./random.ts";
import type { Language } from "./language.ts";

const ADJECTIVES = [
  "Sneaky", "Dancing", "Grumpy", "Sleepy", "Turbo", "Cosmic", "Fluffy", "Mighty", "Wobbly", "Sparkly",
  "Cheeky", "Giggling", "Fancy", "Brave", "Clumsy", "Jolly", "Mysterious", "Speedy", "Sassy", "Dizzy",
  "Lucky", "Noisy", "Peppy", "Quirky", "Rowdy", "Shiny", "Tipsy", "Wild", "Zany", "Bouncy",
];

const ANIMALS: [name: string, icon: string][] = [
  ["Walrus", "🦭"], ["Llama", "🦙"], ["Penguin", "🐧"], ["Hedgehog", "🦔"], ["Otter", "🦦"],
  ["Flamingo", "🦩"], ["Octopus", "🐙"], ["Sloth", "🦥"], ["Koala", "🐨"], ["Panda", "🐼"],
  ["Raccoon", "🦝"], ["Giraffe", "🦒"], ["Peacock", "🦚"], ["Dolphin", "🐬"], ["Owl", "🦉"],
  ["Fox", "🦊"], ["Frog", "🐸"], ["Hamster", "🐹"], ["Kangaroo", "🦘"], ["Lobster", "🦞"],
  ["Parrot", "🦜"], ["Rhino", "🦏"], ["Squirrel", "🐿️"], ["Turtle", "🐢"], ["Unicorn", "🦄"],
  ["Zebra", "🦓"], ["Badger", "🦡"], ["Camel", "🐫"], ["Duck", "🦆"], ["Moose", "🫎"],
];

export interface Alias {
  name: string;
  icon: string;
}

export const ENGLISH_POOL: Alias[] = ADJECTIVES.flatMap((adjective) =>
  ANIMALS.map(([animal, icon]) => ({ name: `${adjective} ${animal}`, icon })),
);

// German adjectives agree with the animal's grammatical gender: "Frecher Dachs", "Freche Eule", "Freches Faultier".
const GERMAN_ADJECTIVES = [
  "Frech", "Tanzend", "Mürrisch", "Schläfrig", "Flauschig", "Mächtig", "Wackelig", "Glitzernd", "Kichernd", "Vornehm",
  "Mutig", "Tollpatschig", "Fröhlich", "Geheimnisvoll", "Flink", "Kess", "Schwindelig", "Glücklich", "Laut", "Spritzig",
  "Schräg", "Glänzend", "Beschwipst", "Wild", "Verrückt", "Hüpfend", "Neugierig", "Listig", "Munter", "Pfiffig",
];

type Gender = "m" | "f" | "n";
export const GERMAN_ANIMALS: [name: string, icon: string, gender: Gender][] = [
  ["Walross", "🦭", "n"], ["Lama", "🦙", "n"], ["Pinguin", "🐧", "m"], ["Igel", "🦔", "m"], ["Otter", "🦦", "m"],
  ["Flamingo", "🦩", "m"], ["Krake", "🐙", "m"], ["Faultier", "🦥", "n"], ["Koala", "🐨", "m"], ["Panda", "🐼", "m"],
  ["Waschbär", "🦝", "m"], ["Giraffe", "🦒", "f"], ["Pfau", "🦚", "m"], ["Delfin", "🐬", "m"], ["Eule", "🦉", "f"],
  ["Fuchs", "🦊", "m"], ["Frosch", "🐸", "m"], ["Hamster", "🐹", "m"], ["Känguru", "🦘", "n"], ["Hummer", "🦞", "m"],
  ["Papagei", "🦜", "m"], ["Nashorn", "🦏", "n"], ["Eichhörnchen", "🐿️", "n"], ["Schildkröte", "🐢", "f"], ["Einhorn", "🦄", "n"],
  ["Zebra", "🦓", "n"], ["Dachs", "🦡", "m"], ["Kamel", "🐫", "n"], ["Ente", "🦆", "f"], ["Elch", "🫎", "m"],
];
const ENDING: Record<Gender, string> = { m: "er", f: "e", n: "es" };

export const GERMAN_POOL: Alias[] = GERMAN_ADJECTIVES.flatMap((adjective) =>
  GERMAN_ANIMALS.map(([animal, icon, gender]) => ({ name: `${adjective}${ENDING[gender]} ${animal}`, icon })),
);

const POOLS: Record<Language, Alias[]> = { en: ENGLISH_POOL, de: GERMAN_POOL };

const pickRandom = <T>(items: T[]): T => items[randomInt(items.length)];

/**
 * Picks a random Alias whose name is not in `taken`: first from the Host-authored ones, then from the built-in
 * pool. When even the pool is used up, a numbered copy ("Sneaky Walrus 2") is used, so a join is never refused.
 */
export function pickAlias(authored: Alias[], taken: Set<string>, language: Language = "en"): Alias {
  const pool = POOLS[language];
  const free = (list: Alias[]) => list.filter((a) => !taken.has(a.name));
  const fromAuthored = free(authored);
  if (fromAuthored.length > 0) return pickRandom(fromAuthored);
  const fromPool = free(pool);
  if (fromPool.length > 0) return pickRandom(fromPool);
  const base = pickRandom(pool);
  for (let n = 2; ; n++) {
    const name = `${base.name} ${n}`;
    if (!taken.has(name)) return { name, icon: base.icon };
  }
}
