import { Card, createShuffledDeck } from "./cards.js";
import { compareHands, evaluateHand, HandValue } from "./handEvaluator.js";
import { buildPots } from "./pots.js";

export type Phase =
  "waiting" | "preflop" | "flop" | "turn" | "river" | "showdown" | "finished";

export type PlayerAction =
  | { type: "fold" }
  | { type: "check" }
  | { type: "call" }
  /** `amount` = mise totale visée sur ce tour d'enchères (« relancer à »). */
  | { type: "raise"; amount: number };

export interface TableConfig {
  startingChips: number;
  smallBlind: number;
  bigBlind: number;
  /** Fournit le paquet de chaque main (injectable pour les tests). */
  deckFactory?: () => Card[];
}

export interface TablePlayer {
  id: string;
  name: string;
  chips: number;
  /** Mise sur le tour d'enchères en cours. */
  bet: number;
  /** Mise totale sur la main. */
  totalBet: number;
  hand: Card[];
  folded: boolean;
  allIn: boolean;
  hasActed: boolean;
  /** Participe à la main en cours. */
  inHand: boolean;
  eliminated: boolean;
  /** Place finale (1 = vainqueur), 0 tant que le joueur est en lice. */
  finishedPlace: number;
}

export interface LegalActions {
  canCheck: boolean;
  canCall: boolean;
  callAmount: number;
  canRaise: boolean;
  minRaiseTo: number;
  maxRaiseTo: number;
}

export interface HandResult {
  board: Card[];
  winners: { id: string; amount: number; handName: string | null }[];
  /** Mains dévoilées à l'abattage (vide si tous les autres se sont couchés). */
  revealed: { id: string; cards: Card[]; handName: string }[];
  /** Joueurs éliminés à l'issue de cette main. */
  eliminatedIds: string[];
}

export class PokerError extends Error {}

const STREET_AFTER: Partial<Record<Phase, Phase>> = {
  preflop: "flop",
  flop: "turn",
  turn: "river",
  river: "showdown",
};
const CARDS_DEALT: Partial<Record<Phase, number>> = {
  flop: 3,
  turn: 1,
  river: 1,
};

/** Moteur de Texas Hold'em No Limit, indépendant de Colyseus. */
export class PokerTable {
  readonly players: TablePlayer[] = [];
  phase: Phase = "waiting";
  board: Card[] = [];
  dealerIndex = -1;
  currentIndex = -1;
  currentBet = 0;
  minRaise: number;
  handNumber = 0;
  lastResult: HandResult | null = null;

  private deck: Card[] = [];

  constructor(private readonly config: TableConfig) {
    this.minRaise = config.bigBlind;
  }

  // ---------------------------------------------------------------- joueurs

  addPlayer(id: string, name: string): TablePlayer {
    if (this.phase !== "waiting") {
      throw new PokerError("La partie a déjà commencé");
    }
    if (this.findPlayer(id)) throw new PokerError("Joueur déjà assis");

    const player: TablePlayer = {
      id,
      name,
      chips: this.config.startingChips,
      bet: 0,
      totalBet: 0,
      hand: [],
      folded: false,
      allIn: false,
      hasActed: false,
      inHand: false,
      eliminated: false,
      finishedPlace: 0,
    };
    this.players.push(player);
    return player;
  }

  /** Avant la partie : retire le joueur. Pendant : il se couche et perd ses jetons. */
  removePlayer(id: string): void {
    const index = this.players.findIndex((p) => p.id === id);
    if (index === -1) return;

    if (this.phase === "waiting") {
      this.players.splice(index, 1);
      return;
    }

    const player = this.players[index];
    if (player.eliminated || this.phase === "finished") return;

    if (this.isBetting() && player.inHand && !player.folded) {
      if (index === this.currentIndex) {
        this.act(id, { type: "fold" });
      } else {
        player.folded = true;
        if (this.contenders().length === 1) this.endHand();
      }
    }
    // Les jetons restants sont perdus : le joueur sera éliminé en fin de main
    player.chips = 0;
    if (!this.isBetting()) this.eliminateBusted();
  }

  findPlayer(id: string): TablePlayer | undefined {
    return this.players.find((p) => p.id === id);
  }

  get currentPlayer(): TablePlayer | null {
    return this.isBetting() ? (this.players[this.currentIndex] ?? null) : null;
  }

  get dealer(): TablePlayer | null {
    return this.players[this.dealerIndex] ?? null;
  }

  /** Jetons déjà ramassés au centre (hors mises du tour en cours). */
  get pot(): number {
    return this.players.reduce((sum, p) => sum + p.totalBet - p.bet, 0);
  }

  isBetting(): boolean {
    return (
      this.phase === "preflop" ||
      this.phase === "flop" ||
      this.phase === "turn" ||
      this.phase === "river"
    );
  }

  // ------------------------------------------------------------------- main

  startHand(): void {
    if (this.isBetting()) throw new PokerError("Une main est déjà en cours");
    if (this.phase === "finished") throw new PokerError("Partie terminée");

    const seated = this.players.filter((p) => !p.eliminated && p.chips > 0);
    if (seated.length < 2) throw new PokerError("Il faut au moins 2 joueurs");

    this.handNumber++;
    this.board = [];
    this.lastResult = null;
    this.deck = this.config.deckFactory?.() ?? createShuffledDeck();
    for (const player of this.players) {
      Object.assign(player, {
        bet: 0,
        totalBet: 0,
        hand: [],
        folded: false,
        allIn: false,
        hasActed: false,
        inHand: !player.eliminated && player.chips > 0,
      });
    }

    this.dealerIndex = this.nextIndex(this.dealerIndex, (p) => p.inHand);
    // Tête-à-tête : le donneur est petite blinde et parle en premier avant le flop
    const headsUp = seated.length === 2;
    const sbIndex = headsUp
      ? this.dealerIndex
      : this.nextIndex(this.dealerIndex, (p) => p.inHand);
    const bbIndex = this.nextIndex(sbIndex, (p) => p.inHand);

    this.placeBet(this.players[sbIndex], this.config.smallBlind);
    this.placeBet(this.players[bbIndex], this.config.bigBlind);
    this.currentBet = Math.max(...this.players.map((p) => p.bet));
    this.minRaise = this.config.bigBlind;

    // Distribution à partir de la gauche du donneur
    for (let i = 1; i <= this.players.length; i++) {
      const player = this.players[(this.dealerIndex + i) % this.players.length];
      if (player.inHand) player.hand = this.draw(2);
    }

    this.phase = "preflop";
    this.currentIndex = bbIndex;
    this.advanceTurn();
  }

  legalActions(id: string): LegalActions {
    const player = this.findPlayer(id);
    const none: LegalActions = {
      canCheck: false,
      canCall: false,
      callAmount: 0,
      canRaise: false,
      minRaiseTo: 0,
      maxRaiseTo: 0,
    };
    if (!player || player !== this.currentPlayer) return none;

    const toCall = this.currentBet - player.bet;
    const maxRaiseTo = player.bet + player.chips;
    return {
      canCheck: toCall === 0,
      canCall: toCall > 0,
      callAmount: Math.min(toCall, player.chips),
      canRaise: maxRaiseTo > this.currentBet,
      minRaiseTo: Math.min(this.currentBet + this.minRaise, maxRaiseTo),
      maxRaiseTo,
    };
  }

  act(id: string, action: PlayerAction): void {
    const player = this.currentPlayer;
    if (!player) throw new PokerError("Aucune enchère en cours");
    if (player.id !== id) throw new PokerError("Ce n'est pas votre tour");

    const legal = this.legalActions(id);
    switch (action.type) {
      case "fold":
        player.folded = true;
        break;
      case "check":
        if (!legal.canCheck) throw new PokerError("Impossible de checker");
        break;
      case "call":
        if (!legal.canCall) throw new PokerError("Rien à suivre");
        this.placeBet(player, legal.callAmount);
        break;
      case "raise":
        this.raise(player, action.amount, legal);
        break;
    }
    player.hasActed = true;

    if (this.contenders().length === 1) {
      this.endHand();
      return;
    }
    this.advanceTurn();
  }

  private raise(player: TablePlayer, amount: number, legal: LegalActions) {
    if (!Number.isInteger(amount)) throw new PokerError("Montant invalide");
    if (!legal.canRaise) throw new PokerError("Relance impossible");
    if (amount > legal.maxRaiseTo) throw new PokerError("Jetons insuffisants");
    const isAllIn = amount === legal.maxRaiseTo;
    if (amount < legal.minRaiseTo && !isAllIn) {
      throw new PokerError(`Relance minimum à ${legal.minRaiseTo}`);
    }

    // Une relance all-in incomplète ne modifie pas la relance minimale
    const raiseSize = amount - this.currentBet;
    if (raiseSize >= this.minRaise) this.minRaise = raiseSize;
    this.currentBet = amount;
    this.placeBet(player, amount - player.bet);
  }

  // ------------------------------------------------------------ déroulement

  /** Passe au prochain joueur devant parler, ou à la rue suivante. */
  private advanceTurn(): void {
    const next = this.nextIndex(this.currentIndex, (p) => this.needsToAct(p));
    if (next !== -1) {
      this.currentIndex = next;
      return;
    }
    this.nextStreet();
  }

  private nextStreet(): void {
    const following = STREET_AFTER[this.phase];
    if (!following) return;

    for (const player of this.players) {
      player.bet = 0;
      player.hasActed = false;
    }
    this.currentBet = 0;
    this.minRaise = this.config.bigBlind;

    if (following === "showdown") {
      this.endHand();
      return;
    }

    this.phase = following;
    this.board.push(...this.draw(CARDS_DEALT[following] ?? 0));
    // Après le flop, le premier joueur actif à gauche du donneur parle
    this.currentIndex = this.dealerIndex;
    this.advanceTurn();
  }

  private needsToAct(player: TablePlayer): boolean {
    if (!this.canAct(player)) return false;
    if (player.bet < this.currentBet) return true;
    // Seul joueur encore capable de miser : rien à décider s'il a égalisé
    const othersCanAct = this.players.some(
      (p) => p !== player && this.canAct(p),
    );
    return !player.hasActed && othersCanAct;
  }

  private canAct(player: TablePlayer): boolean {
    return player.inHand && !player.folded && !player.allIn;
  }

  private contenders(): TablePlayer[] {
    return this.players.filter((p) => p.inHand && !p.folded);
  }

  private endHand(): void {
    const contenders = this.contenders();
    const result: HandResult = {
      board: [],
      winners: [],
      revealed: [],
      eliminatedIds: [],
    };

    if (contenders.length > 1) {
      // Abattage : on complète le tableau si tout le monde est all-in
      this.board.push(...this.draw(5 - this.board.length));
    }
    result.board = [...this.board];

    const values = new Map<string, HandValue>();
    if (contenders.length > 1) {
      for (const player of contenders) {
        const value = evaluateHand([...player.hand, ...this.board]);
        values.set(player.id, value);
        result.revealed.push({
          id: player.id,
          cards: [...player.hand],
          handName: value.name,
        });
      }
    }

    const pots = buildPots(
      this.players.map((p) => ({
        id: p.id,
        amount: p.totalBet,
        folded: !p.inHand || p.folded,
      })),
    );
    const winnings = new Map<string, number>();
    for (const pot of pots) {
      const winnerIds = this.potWinners(pot.eligibleIds, values);
      const share = Math.floor(pot.amount / winnerIds.length);
      let remainder = pot.amount - share * winnerIds.length;
      for (const winnerId of winnerIds) {
        // Les jetons indivisibles vont au premier gagnant à gauche du donneur
        const extra = remainder > 0 ? 1 : 0;
        remainder -= extra;
        winnings.set(winnerId, (winnings.get(winnerId) ?? 0) + share + extra);
      }
    }

    for (const [id, amount] of winnings) {
      const player = this.findPlayer(id);
      if (!player) continue;
      player.chips += amount;
      result.winners.push({
        id,
        amount,
        handName: values.get(id)?.name ?? null,
      });
    }

    for (const player of this.players) player.bet = 0;
    this.currentIndex = -1;
    this.currentBet = 0;
    this.phase = "showdown";
    result.eliminatedIds = this.eliminateBusted();
    this.lastResult = result;
  }

  /** Gagnants d'un pot, triés à partir de la gauche du donneur. */
  private potWinners(
    eligibleIds: string[],
    values: Map<string, HandValue>,
  ): string[] {
    const ordered = this.orderFromDealer().filter((p) =>
      eligibleIds.includes(p.id),
    );
    if (values.size === 0) return ordered.map((p) => p.id);

    let best: HandValue | null = null;
    let winners: string[] = [];
    for (const player of ordered) {
      const value = values.get(player.id);
      if (!value) continue;
      const diff = best ? compareHands(value, best) : 1;
      if (diff > 0) {
        best = value;
        winners = [player.id];
      } else if (diff === 0) {
        winners.push(player.id);
      }
    }
    return winners;
  }

  /** Élimine les joueurs sans jetons et termine la partie s'il n'en reste qu'un. */
  private eliminateBusted(): string[] {
    const busted = this.players.filter((p) => !p.eliminated && p.chips === 0);
    const remaining = this.players.filter(
      (p) => !p.eliminated && p.chips > 0,
    ).length;

    // Éliminés ensemble : même place
    for (const player of busted) {
      player.eliminated = true;
      player.inHand = false;
      player.finishedPlace = remaining + 1;
    }

    if (remaining <= 1 && this.phase !== "waiting") {
      const winner = this.players.find((p) => !p.eliminated);
      if (winner) winner.finishedPlace = 1;
      this.phase = "finished";
    }
    return busted.map((p) => p.id);
  }

  // ---------------------------------------------------------------- outils

  private placeBet(player: TablePlayer, amount: number): void {
    const paid = Math.min(amount, player.chips);
    player.chips -= paid;
    player.bet += paid;
    player.totalBet += paid;
    if (player.chips === 0) player.allIn = true;
  }

  private draw(count: number): Card[] {
    if (this.deck.length < count) throw new Error("Paquet épuisé");
    return this.deck.splice(0, count);
  }

  /** Index du prochain joueur (après `from`) qui satisfait `predicate`, ou -1. */
  private nextIndex(
    from: number,
    predicate: (player: TablePlayer) => boolean,
  ): number {
    const count = this.players.length;
    for (let step = 1; step <= count; step++) {
      const index = (((from + step) % count) + count) % count;
      if (predicate(this.players[index])) return index;
    }
    return -1;
  }

  private orderFromDealer(): TablePlayer[] {
    const count = this.players.length;
    return Array.from(
      { length: count },
      (_, i) => this.players[(this.dealerIndex + 1 + i) % count],
    );
  }
}
