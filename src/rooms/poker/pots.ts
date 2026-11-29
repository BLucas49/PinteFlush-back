export interface Contribution {
  id: string;
  /** Total misé sur la main entière. */
  amount: number;
  folded: boolean;
}

export interface Pot {
  amount: number;
  /** Joueurs pouvant remporter ce pot (non couchés, ayant assez misé). */
  eligibleIds: string[];
}

/**
 * Découpe les mises en pot principal + pots annexes (all-in).
 * Les jetons des joueurs couchés restent dans les pots sans les rendre éligibles.
 */
export const buildPots = (contributions: Contribution[]): Pot[] => {
  const levels = [
    ...new Set(
      contributions
        .filter((c) => !c.folded && c.amount > 0)
        .map((c) => c.amount),
    ),
  ].sort((a, b) => a - b);

  const pots: Pot[] = [];
  let previous = 0;
  for (const level of levels) {
    const amount = contributions.reduce(
      (sum, c) =>
        sum + Math.min(c.amount, level) - Math.min(c.amount, previous),
      0,
    );
    const eligibleIds = contributions
      .filter((c) => !c.folded && c.amount >= level)
      .map((c) => c.id);

    // Même ensemble d'éligibles que le pot précédent : on fusionne
    const last = pots.at(-1);
    if (last && last.eligibleIds.join() === eligibleIds.join()) {
      last.amount += amount;
    } else if (amount > 0) {
      pots.push({ amount, eligibleIds });
    }
    previous = level;
  }

  // Mises de joueurs couchés au-delà du plus haut niveau encore en jeu
  const leftover = contributions.reduce(
    (sum, c) => sum + Math.max(0, c.amount - previous),
    0,
  );
  if (leftover > 0 && pots.length > 0) pots[pots.length - 1].amount += leftover;

  return pots;
};
