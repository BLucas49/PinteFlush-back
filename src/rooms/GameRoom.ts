import { Client, ErrorCode, Room, ServerError } from "colyseus";
import { Game } from "../backend/db/Games/Games.model.js";
import { RepositoryManager } from "../backend/db/RepositoryManager.js";
import { isGameCode } from "../backend/core/utils/gameCode.js";
import { GameState, PlayerState } from "./schema/GameState.js";
import {
  PlayerAction,
  PokerError,
  PokerTable,
  TableConfig,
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
} as const;

const NAME_MAX_LENGTH = 20;

export interface GameRoomOptions {
  /**
   * Code de la partie créée via l'API (POST /api/auth/games).
   * Sert d'identifiant à la room et de critère de recherche pour joinOrCreate.
   */
  code?: unknown;
  /** Injectable pour les tests (paquet imposé). */
  deckFactory?: TableConfig["deckFactory"];
}

export interface JoinOptions {
  name?: unknown;
}

type Timer = ReturnType<Room["clock"]["setTimeout"]>;

export class GameRoom extends Room<{ state: GameState }> {
  /**
   * Recherche de la partie en base, remplaçable dans les tests (pas de base de données).
   * La base n'est lue qu'à la création de la room, pas à chaque join.
   */
  static findGame = (code: string): Promise<Game | null> =>
    RepositoryManager.getInstance().Games().findByCode(code);

  maxClients: number = GAME_CONFIG.maxPlayers;
  state = new GameState();

  /** Partie en base associée à la room. */
  gameId = "";

  private table!: PokerTable;
  private turnTimer: Timer | null = null;
  private nextHandTimer: Timer | null = null;
  private gameOverSent = false;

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

  /** TEMPORAIRE : logs de suivi pour le débogage de la liaison avec l'app. */
  private log(message: string) {
    console.log(`[game_room ${this.roomId}] ${message}`);
  }

  async onCreate(options: GameRoomOptions = {}) {
    const game = await this.loadGame(options.code);
    // Le code devient l'id de la room : une seule table par partie, même si
    // joinOrCreate en recrée une alors que la première est verrouillée (partie lancée).
    this.roomId = game.code;
    this.gameId = game.id;
    this.maxClients = Math.min(game.players, GAME_CONFIG.maxPlayers);
    this.log(
      `room créée pour la partie "${game.name}" (${this.maxClients} places)`,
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
  }

  onJoin(client: Client, options: JoinOptions = {}) {
    if (this.table.phase !== "waiting") {
      throw new Error("La partie a déjà commencé");
    }

    const seat = this.table.players.length;
    const name = this.parseName(options.name, seat);
    this.table.addPlayer(client.sessionId, name);

    const player = new PlayerState();
    player.sessionId = client.sessionId;
    player.name = name;
    player.seat = seat;
    this.state.players.set(client.sessionId, player);
    this.syncState();
    this.log(
      `${name} (${client.sessionId}) a rejoint, ${this.table.players.length}/${GAME_CONFIG.maxPlayers}`,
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

  onDispose() {
    this.clearTimers();
  }

  // ------------------------------------------------------------ création

  private async loadGame(code: unknown): Promise<Game> {
    if (!isGameCode(code)) {
      throw new ServerError(
        ErrorCode.MATCHMAKE_INVALID_CRITERIA,
        "Code de partie invalide",
      );
    }
    const game = await GameRoom.findGame(code);
    if (!game) {
      throw new ServerError(
        ErrorCode.MATCHMAKE_INVALID_CRITERIA,
        "Partie introuvable",
      );
    }
    if (game.ended_at !== null) {
      throw new ServerError(
        ErrorCode.MATCHMAKE_INVALID_CRITERIA,
        "Cette partie est terminée",
      );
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

  private tryStartGame() {
    const players = [...this.state.players.values()];
    const allReady = players.every((p) => p.ready);
    if (players.length < 2 || !allReady) return;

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
    } else if (this.table.phase === "finished" && !this.gameOverSent) {
      this.gameOverSent = true;
      this.log("partie terminée");
      this.broadcast("gameOver", this.ranking());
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

  private ranking() {
    return [...this.table.players]
      .sort((a, b) => a.finishedPlace - b.finishedPlace)
      .map((p) => ({ id: p.id, name: p.name, place: p.finishedPlace }));
  }

  private reseatPlayers() {
    this.table.players.forEach((p, seat) => {
      const synced = this.state.players.get(p.id);
      if (synced) synced.seat = seat;
    });
  }

  private parseName(raw: unknown, seat: number): string {
    const name = typeof raw === "string" ? raw.trim() : "";
    return name.length > 0
      ? name.slice(0, NAME_MAX_LENGTH)
      : `Joueur ${seat + 1}`;
  }
}
