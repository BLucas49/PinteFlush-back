import { Card, rankValue, suitOf } from "./cards.js";

export const HandCategory = {
  HighCard: 0,
  Pair: 1,
  TwoPair: 2,
  ThreeOfAKind: 3,
  Straight: 4,
  Flush: 5,
  FullHouse: 6,
  FourOfAKind: 7,
  StraightFlush: 8,
} as const;
export type HandCategory = (typeof HandCategory)[keyof typeof HandCategory];

const CATEGORY_NAMES: Record<HandCategory, string> = {
  [HandCategory.HighCard]: "Carte haute",
  [HandCategory.Pair]: "Paire",
  [HandCategory.TwoPair]: "Double paire",
  [HandCategory.ThreeOfAKind]: "Brelan",
  [HandCategory.Straight]: "Quinte",
  [HandCategory.Flush]: "Couleur",
  [HandCategory.FullHouse]: "Full",
  [HandCategory.FourOfAKind]: "Carré",
  [HandCategory.StraightFlush]: "Quinte flush",
};

export interface HandValue {
  category: HandCategory;
  /** Départage, du critère le plus fort au plus faible. */
  tiebreakers: number[];
  /** Les 5 cartes retenues. */
  cards: Card[];
  name: string;
}

/** Hauteur de la quinte, ou null. Gère la quinte blanche (A-2-3-4-5 → 5). */
const straightHigh = (sortedUniqueDesc: number[]): number | null => {
  if (sortedUniqueDesc.length !== 5) return null;
  const [first, , , , last] = sortedUniqueDesc;
  if (first - last === 4) return first;
  const isWheel = sortedUniqueDesc.join() === "14,5,4,3,2";
  return isWheel ? 5 : null;
};

const evaluateFive = (cards: Card[]): HandValue => {
  const values = cards.map(rankValue).sort((a, b) => b - a);
  const isFlush = cards.every((card) => suitOf(card) === suitOf(cards[0]));

  // Groupes de rangs triés par taille puis par rang
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  const groups = [...counts.entries()].sort(
    ([rankA, countA], [rankB, countB]) => countB - countA || rankB - rankA,
  );
  const groupRanks = groups.map(([rank]) => rank);
  const groupSizes = groups.map(([, count]) => count).join("");

  const high = straightHigh([...counts.keys()].sort((a, b) => b - a));

  const build = (category: HandCategory, tiebreakers: number[]): HandValue => ({
    category,
    tiebreakers,
    cards,
    name: CATEGORY_NAMES[category],
  });

  if (high !== null && isFlush)
    return build(HandCategory.StraightFlush, [high]);
  if (groupSizes === "41") return build(HandCategory.FourOfAKind, groupRanks);
  if (groupSizes === "32") return build(HandCategory.FullHouse, groupRanks);
  if (isFlush) return build(HandCategory.Flush, values);
  if (high !== null) return build(HandCategory.Straight, [high]);
  if (groupSizes === "311") return build(HandCategory.ThreeOfAKind, groupRanks);
  if (groupSizes === "221") return build(HandCategory.TwoPair, groupRanks);
  if (groupSizes === "2111") return build(HandCategory.Pair, groupRanks);
  return build(HandCategory.HighCard, values);
};

/** > 0 si a bat b, < 0 si b bat a, 0 en cas d'égalité. */
export const compareHands = (a: HandValue, b: HandValue): number => {
  if (a.category !== b.category) return a.category - b.category;
  for (let i = 0; i < a.tiebreakers.length; i++) {
    const diff = a.tiebreakers[i] - (b.tiebreakers[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
};

const combinations = <T>(items: T[], size: number): T[][] => {
  if (size === 0) return [[]];
  if (items.length < size) return [];
  const [head, ...tail] = items;
  return [
    ...combinations(tail, size - 1).map((combo) => [head, ...combo]),
    ...combinations(tail, size),
  ];
};

/** Meilleure main de 5 cartes parmi 5 à 7 cartes. */
export const evaluateHand = (cards: Card[]): HandValue => {
  if (cards.length < 5 || cards.length > 7) {
    throw new Error(`Main invalide : ${cards.length} cartes`);
  }
  return combinations(cards, 5)
    .map(evaluateFive)
    .reduce((best, current) =>
      compareHands(current, best) > 0 ? current : best,
    );
};
