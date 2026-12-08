import { Client, ErrorCode, Room, ServerError } from "colyseus";
import {
  Game,
  GameMember,
  PlayerResult,
} from "../backend/db/Games/Games.model.js";
import { RepositoryManager } from "../backend/db/RepositoryManager.js";
import { isGameCode } from "../backend/core/utils/gameCode.js";
import {
  TableTicket,
  verifyTableTicket,
} from "../backend/core/utils/tokens.js";
import { computeEloDeltas } from "./elo.js";
import { GameState, PlayerState } from "./schema/GameState.js";
import {
  PlayerAction,
  PokerError,
  PokerTable,
  TableConfig,
  TablePlayer,
} from "./poker/PokerTable.js";

export const GAME_CONFIG = {
  maxPlayers: 3,
  startingChips: 1000,
  smallBlind: 10,
  bigBlind: 20,
  turnDurationMs: 30_000,
  /** Pause entre la fin d'une main et la distribution suivante. */
  nextHandDelayMs: 5_000,
  reconnectionSeconds: 30,
  /** Délai laissé aux inscrits pour s'asseoir ; ensuite démarage sans les absents. */
  startWaitMs: 60_000,
} as const;

const NAME_MAX_LENGTH = 20;

export interface GameRoomOptions {
  /**
   * Code de la partie (lancée depuis le lobby).
   * Sert d'identifiant à la room et de critère de recherche pour joinOrCreate.
   */
  code?: unknown;
  /** Injectable pour les tests (paquet imposé). */
  deckFactory?: TableConfig["deckFactory"];
}

/** Accès de la room aux données : la base en production, un double dans les tests. */
export interface GameRoomBackend {
  findGame(code: string): Promise<Game | null>;
  findMembers(gameId: string): Promise<GameMember[]>;
  verifyTicket(token: unknown): TableTicket | null;
  saveResults(gameId: string, results: PlayerResult[]): Promise<boolean>;
}

const databaseBackend: GameRoomBackend = {
  findGame: (code) => RepositoryManager.getInstance().Games().findByCode(code),
  findMembers: (gameId) =>
    RepositoryManager.getInstance().Games().findMembers(gameId),
  verifyTicket: verifyTableTicket,
  saveResults: (gameId, results) =>
    RepositoryManager.getInstance().Games().saveResults(gameId, results),
};

/** Classement final envoyé par le message "gameOver". */
export interface RankingEntry {
  /** sessionId à la table. */
  id: string;
  userId: string;
  name: string;
  place: number;
  /** Élo avant la partie. */
  elo: number;
  eloDelta: number;
}

type Timer = ReturnType<Room["clock"]["setTimeout"]>;

const refuse = (message: string, code: number = ErrorCode.AUTH_FAILED) =>
  new ServerError(code, message);

export class GameRoom extends Room<{ state: GameState }> {
  /** Remplaçable dans les tests (pas de base de données ni de JWT). */
  static backend: GameRoomBackend = databaseBackend;
  /** Raccourci dans les tests. */
  static startWaitMs: number = GAME_CONFIG.startWaitMs;

  /**
   * Avant toute réservation de place : le ticket (POST /api/auth/games/:code/ticket),
   * passé par l'app dans client.auth.token, identifie l'utilisateur.
   */
  static async onAuth(token: string): Promise<TableTicket> {
    const ticket = GameRoom.backend.verifyTicket(token);
    if (!ticket) throw refuse("Accès à la table refusé");
    return ticket;
  }

  maxClients: number = GAME_CONFIG.maxPlayers;
  state = new GameState();

  /** Partie en base associée à la room. */
  gameId = "";

  private table!: PokerTable;
  /** Inscrits à la partie, figés au lancement depuis le lobby (clé : userId). */
  private members = new Map<string, GameMember>();
  private turnTimer: Timer | null = null;
  private nextHandTimer: Timer | null = null;
  private startDeadlineTimer: Timer | null = null;
  private startDeadlinePassed = false;
  private resultsSaved = false;

  messages = {
    ready: (client: Client) => this.handleReady(client),
    fold: (client: Client) => this.handleAction(client, { type: "fold" }),
    check: (client: Client) => this.handleAction(client, { type: "check" }),
    call: (client: Client) => this.handleAction(client, { type: "call" }),
    raise: (client: Client, message: unknown) => {
      const amount = (message as { amount?: unknown } | null)?.amount;
      if (typeof amount !== "number") {
        this.sendError(client, "Montant de relance manquant");
        return;
      }
      this.handleAction(client, { type: "raise", amount });
    },
  };

  /** Logs de suivi d'une partie. Coupés dans les tests (GAME_ROOM_LOGS=off). */
  private log(message: string) {
    if (process.env.GAME_ROOM_LOGS === "off") return;
    console.log(`[game_room ${this.roomId}] ${message}`);
  }

  async onCreate(options: GameRoomOptions = {}) {
    const game = await this.loadGame(options.code);
    const members = await GameRoom.backend.findMembers(game.id);
    this.members = new Map(members.map((m) => [m.user_id, m]));

    // Le code devient l'id de la room : une seule table par partie, même si
    // joinOrCreate en recrée une alors que la première est verrouillée (partie lancée).
    this.roomId = game.code;
    this.gameId = game.id;
    this.maxClients = Math.min(members.length, GAME_CONFIG.maxPlayers);
    this.log(
      `room créée pour la partie "${game.name}" (${this.maxClients} joueurs attendus)`,
    );

    this.table = new PokerTable({
      startingChips: GAME_CONFIG.startingChips,
      smallBlind: GAME_CONFIG.smallBlind,
      bigBlind: GAME_CONFIG.bigBlind,
      // Les options viennent du client : on n'accepte qu'une vraie fonction (tests serveur)
      deckFactory:
        typeof options.deckFactory === "function"
          ? options.deckFactory
          : undefined,
    });
    this.state.smallBlind = GAME_CONFIG.smallBlind;
    this.state.bigBlind = GAME_CONFIG.bigBlind;
    this.state.minRaise = GAME_CONFIG.bigBlind;
    this.state.expectedPlayers = this.maxClients;
    this.state.startDeadlineAt = Date.now() + GameRoom.startWaitMs;
    this.startDeadlineTimer = this.clock.setTimeout(() => {
      this.startDeadlinePassed = true;
      this.log("délai d'attente écoulé : démarrage possible sans les absents");
      this.tryStartGame();
    }, GameRoom.startWaitMs);
  }

  onJoin(client: Client) {
    const ticket = client.auth as TableTicket | undefined;
    if (!ticket || ticket.code !== this.roomId) {
      throw refuse("Ce ticket n'ouvre pas cette table");
    }
    const member = this.members.get(ticket.userId);
    if (!member) throw refuse("Vous n'êtes pas inscrit à cette partie");
    if (this.table.phase !== "waiting") {
      throw refuse("La partie a déjà commencé");
    }
    const seated = [...this.state.players.values()];
    if (seated.some((p) => p.userId === ticket.userId)) {
      throw refuse("Vous êtes déjà assis à cette table");
    }

    const seat = this.table.players.length;
    const name =
      `${member.first_name} ${member.last_name}`
        .trim()
        .slice(0, NAME_MAX_LENGTH) || `Joueur ${seat + 1}`;
    this.table.addPlayer(client.sessionId, name);

    const player = new PlayerState();
    player.sessionId = client.sessionId;
    player.userId = ticket.userId;
    player.name = name;
    player.seat = seat;
    this.state.players.set(client.sessionId, player);
    this.syncState();
    this.log(
      `${name} (${client.sessionId}) a rejoint, ${this.table.players.length}/${this.maxClients}`,
    );
  }

  onDrop(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (player) player.connected = false;
    this.log(`${client.sessionId} déconnecté, attente de reconnexion`);
    // Le minuteur de tour continue : un joueur absent se couche à l'expiration
    // Rejet attendu à l'expiration ou à la fermeture de la room : onLeave prend le relais
    this.allowReconnection(client, GAME_CONFIG.reconnectionSeconds).catch(
      () => undefined,
    );
  }

  onReconnect(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (player) player.connected = true;
    this.log(`${client.sessionId} reconnecté`);
    this.sendHand(client);
  }

  onLeave(client: Client) {
    this.log(`${client.sessionId} a quitté`);
    this.table.removePlayer(client.sessionId);

    if (this.table.phase === "waiting") {
      this.state.players.delete(client.sessionId);
      this.reseatPlayers();
      this.tryStartGame();
    } else {
      const player = this.state.players.get(client.sessionId);
      if (player) player.connected = false;
      this.afterTableChange();
    }
  }

  /**
   * Dernier joueur parti en pleine partie (ou arrêt du serveur) : on clôt la partie
   * avec le classement courant, pour qu'elle ne puisse pas reprendre de zéro.
   * Une room jamais démarrée ne touche pas à la base : la table pourra être rouverte.
   */
  async onDispose() {
    this.clearTimers();
    this.startDeadlineTimer?.clear();
    if (this.table?.handNumber > 0 && !this.resultsSaved) {
      this.log("room fermée en cours de partie : clôture");
      await this.saveResults(this.computeRanking());
    }
  }

  // ------------------------------------------------------------ création

  private async loadGame(code: unknown): Promise<Game> {
    const invalid = (message: string) =>
      refuse(message, ErrorCode.MATCHMAKE_INVALID_CRITERIA);

    if (!isGameCode(code)) throw invalid("Code de partie invalide");
    const game = await GameRoom.backend.findGame(code);
    if (!game) throw invalid("Partie introuvable");
    if (game.ended_at !== null) throw invalid("Cette partie est terminée");
    if (game.started_at === null) {
      throw invalid("L'hôte n'a pas encore lancé la partie");
    }
    return game;
  }

  // ------------------------------------------------------------ messages

  private handleReady(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (!player || this.table.phase !== "waiting") return;
    player.ready = true;
    this.log(`${player.name} est prêt`);
    this.tryStartGame();
  }

  private handleAction(client: Client, action: PlayerAction) {
    try {
      this.table.act(client.sessionId, action);
    } catch (err) {
      if (err instanceof PokerError) {
        this.log(
          `action ${action.type} refusée pour ${client.sessionId} : ${err.message}`,
        );
        this.sendError(client, err.message);
        return;
      }
      throw err;
    }
    this.log(
      `${client.sessionId} : ${action.type}${action.type === "raise" ? ` à ${action.amount}` : ""}`,
    );
    this.afterTableChange();
  }

  // ------------------------------------------------------------ déroulement

  /**
   * Démarre quand tous les joueurs assis sont prêts (2 minimum) et que tous les inscrits
   * sont là, ou, passé le délai d'attente, sans les absents.
   */
  private tryStartGame() {
    if (this.table.phase !== "waiting") return;
    const players = [...this.state.players.values()];
    if (players.length < 2 || !players.every((p) => p.ready)) return;
    if (players.length < this.maxClients && !this.startDeadlinePassed) return;

    this.startDeadlineTimer?.clear();
    this.state.startDeadlineAt = 0;
    void this.lock();
    this.startHand();
  }

  private startHand() {
    this.table.startHand();
    this.log(
      `main n°${this.table.handNumber}, donneur ${this.table.dealer?.name}`,
    );
    for (const client of this.clients) this.sendHand(client);
    this.afterTableChange();
  }

  /** À appeler après toute modification de la table. */
  private afterTableChange() {
    this.syncState();
    this.clearTimers();

    if (this.table.isBetting()) {
      this.startTurnTimer();
      return;
    }

    if (this.table.phase === "showdown" || this.table.phase === "finished") {
      const result = this.table.lastResult;
      if (result) {
        const winners = result.winners
          .map(
            (w) =>
              `${w.id} +${w.amount}${w.handName ? ` (${w.handName})` : ""}`,
          )
          .join(", ");
        this.log(`fin de main : ${winners}`);
        this.broadcast("showdown", result);
        // Le résultat n'est diffusé qu'une fois
        this.table.lastResult = null;
      }
    }

    if (this.table.phase === "showdown") {
      this.nextHandTimer = this.clock.setTimeout(
        () => this.startHand(),
        GAME_CONFIG.nextHandDelayMs,
      );
    } else if (this.table.phase === "finished" && !this.resultsSaved) {
      this.log("partie terminée");
      const ranking = this.computeRanking();
      this.broadcast("gameOver", ranking);
      void this.saveResults(ranking);
    }
  }

  private startTurnTimer() {
    const current = this.table.currentPlayer;
    if (!current) return;

    this.state.turnEndsAt = Date.now() + GAME_CONFIG.turnDurationMs;
    this.turnTimer = this.clock.setTimeout(() => {
      // Temps écoulé : check si possible, sinon on se couche
      const legal = this.table.legalActions(current.id);
      this.table.act(current.id, { type: legal.canCheck ? "check" : "fold" });
      this.afterTableChange();
    }, GAME_CONFIG.turnDurationMs);
  }

  private clearTimers() {
    this.turnTimer?.clear();
    this.nextHandTimer?.clear();
    this.turnTimer = null;
    this.nextHandTimer = null;
    this.state.turnEndsAt = 0;
  }

  // ------------------------------------------------------------ résultats

  /**
   * Classement de ceux qui ont joué, avec leur variation d'élo.
   * Partie interrompue : les joueurs encore en lice sont départagés par leurs jetons.
   */
  private computeRanking(): RankingEntry[] {
    const alive = this.table.players.filter((p) => p.finishedPlace === 0);
    const placeOf = (player: TablePlayer): number =>
      player.finishedPlace > 0
        ? player.finishedPlace
        : 1 + alive.filter((p) => p.chips > player.chips).length;

    const entries = this.table.players.map((player) => {
      const userId = this.state.players.get(player.id)?.userId ?? "";
      return {
        id: player.id,
        userId,
        name: player.name,
        place: placeOf(player),
        elo: this.members.get(userId)?.elo ?? 0,
      };
    });
    const deltas = computeEloDeltas(entries);

    return entries
      .map((entry) => ({ ...entry, eloDelta: deltas.get(entry.id) ?? 0 }))
      .sort((a, b) => a.place - b.place);
  }

  /** Une seule fois par room ; un échec est journalisé sans interrompre la partie. */
  private async saveResults(ranking: RankingEntry[]): Promise<void> {
    if (this.resultsSaved) return;
    this.resultsSaved = true;
    try {
      await GameRoom.backend.saveResults(
        this.gameId,
        ranking
          .filter((entry) => entry.userId !== "")
          .map(({ userId, place, eloDelta }) => ({ userId, place, eloDelta })),
      );
      this.log("résultats enregistrés");
    } catch (err) {
      console.error(
        `[game_room ${this.roomId}] échec de l'enregistrement des résultats`,
        err,
      );
    }
  }

  // ------------------------------------------------------------ état

  private syncState() {
    const { table, state } = this;
    state.phase = table.phase;
    state.handNumber = table.handNumber;
    state.pot = table.pot;
    state.currentBet = table.currentBet;
    state.minRaise = table.minRaise;
    state.dealerId = table.dealer?.id ?? "";
    state.currentPlayerId = table.currentPlayer?.id ?? "";

    if (state.board.length > table.board.length) state.board.clear();
    for (let i = state.board.length; i < table.board.length; i++) {
      state.board.push(table.board[i]);
    }

    for (const player of table.players) {
      const synced = state.players.get(player.id);
      if (!synced) continue;
      synced.chips = player.chips;
      synced.bet = player.bet;
      synced.folded = player.folded;
      synced.allIn = player.allIn;
      synced.inHand = player.inHand;
      synced.eliminated = player.eliminated;
      synced.finishedPlace = player.finishedPlace;
    }
  }

  private sendHand(client: Client) {
    const player = this.table.findPlayer(client.sessionId);
    if (player?.inHand) client.send("hand", { cards: player.hand });
  }

  private sendError(client: Client, message: string) {
    client.send("error", { message });
  }

  private reseatPlayers() {
    this.table.players.forEach((p, seat) => {
      const synced = this.state.players.get(p.id);
      if (synced) synced.seat = seat;
    });
  }
}
