/** Élo multijoueur : chaque partie compte comme un duel contre chacun des autres joueurs. */

export const ELO_K_FACTOR = 32;

export interface EloEntry {
  id: string;
  elo: number;
  /** 1 = vainqueur ; deux joueurs à la même place font match nul. */
  place: number;
}

const expectedScore = (elo: number, opponentElo: number): number =>
  1 / (1 + 10 ** ((opponentElo - elo) / 400));

/**
 * Variation d'élo de chaque joueur (arrondie), indexée par id.
 * Le facteur K est réparti sur les adversaires : une partie à 3 pèse autant qu'un duel.
 */
export function computeEloDeltas(
  entries: EloEntry[],
  k = ELO_K_FACTOR,
): Map<string, number> {
  const deltas = new Map<string, number>();
  const opponents = entries.length - 1;

  for (const player of entries) {
    if (opponents === 0) {
      deltas.set(player.id, 0);
      continue;
    }
    let total = 0;
    for (const opponent of entries) {
      if (opponent === player) continue;
      const score =
        player.place < opponent.place
          ? 1
          : player.place === opponent.place
            ? 0.5
            : 0;
      total += score - expectedScore(player.elo, opponent.elo);
    }
    deltas.set(player.id, Math.round((k / opponents) * total));
  }
  return deltas;
}
