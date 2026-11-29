import { randomInt } from "node:crypto";

/** Rangs dans l'ordre croissant ; "T" = 10. */
export const RANKS = [
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "T",
  "J",
  "Q",
  "K",
  "A",
] as const;
/** s = pique, h = cœur, d = carreau, c = trèfle. */
export const SUITS = ["s", "h", "d", "c"] as const;

export type Rank = (typeof RANKS)[number];
export type Suit = (typeof SUITS)[number];
/** Carte encodée sur 2 caractères : rang + couleur (ex. "As", "Td", "2c"). */
export type Card = `${Rank}${Suit}`;

export const createDeck = (): Card[] =>
  SUITS.flatMap((suit) => RANKS.map((rank): Card => `${rank}${suit}`));

/** Mélange de Fisher-Yates avec un générateur cryptographique. */
export const shuffle = <T>(items: readonly T[]): T[] => {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
};

export const createShuffledDeck = (): Card[] => shuffle(createDeck());

/** Valeur numérique du rang : 2 → 2 … A → 14. */
export const rankValue = (card: Card): number =>
  RANKS.indexOf(card[0] as Rank) + 2;

export const suitOf = (card: Card): Suit => card[1] as Suit;
