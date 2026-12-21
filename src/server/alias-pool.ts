import { randomInt } from "node:crypto";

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

const pool: Alias[] = ADJECTIVES.flatMap((adjective) =>
  ANIMALS.map(([animal, icon]) => ({ name: `${adjective} ${animal}`, icon })),
);

const pickRandom = <T>(items: T[]): T => items[randomInt(items.length)];

/**
 * Picks a random Alias whose name is not in `taken`: first from the Host-authored ones, then from the built-in
 * pool. When even the pool is used up, a numbered copy ("Sneaky Walrus 2") is used, so a join is never refused.
 */
export function pickAlias(authored: Alias[], taken: Set<string>): Alias {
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
