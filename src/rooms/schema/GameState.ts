import { schema, t, type SchemaType } from "@colyseus/schema";

/** Joueur tel que vu par tous les clients (les cartes privées passent par le message "hand"). */
export const PlayerState = schema(
  {
    sessionId: t.string().default(""),
    /** Utilisateur (compte) assis à ce siège. */
    userId: t.string().default(""),
    name: t.string().default(""),
    seat: t.uint8().default(0),
    chips: t.uint32().default(0),
    /** Mise sur le tour d'enchères en cours. */
    bet: t.uint32().default(0),
    folded: t.boolean().default(false),
    allIn: t.boolean().default(false),
    inHand: t.boolean().default(false),
    ready: t.boolean().default(false),
    connected: t.boolean().default(true),
    eliminated: t.boolean().default(false),
    /** 1 = vainqueur, 0 tant que la partie n'est pas jouée pour ce joueur. */
    finishedPlace: t.uint8().default(0),
  },
  "PlayerState",
);
export type PlayerState = SchemaType<typeof PlayerState>;

export const GameState = schema(
  {
    /** waiting | preflop | flop | turn | river | showdown | finished */
    phase: t.string().default("waiting"),
    handNumber: t.uint16().default(0),
    board: t.array("string"),
    /** Jetons ramassés au centre, hors mises du tour en cours. */
    pot: t.uint32().default(0),
    currentBet: t.uint32().default(0),
    minRaise: t.uint32().default(0),
    smallBlind: t.uint32().default(0),
    bigBlind: t.uint32().default(0),
    dealerId: t.string().default(""),
    currentPlayerId: t.string().default(""),
    /** Nombre d'inscrits attendus à la table (figé au lancement depuis le lobby). */
    expectedPlayers: t.uint8().default(0),
    /**
     * Passé ce moment (timestamp ms), la partie démarre sans les absents
     * dès que 2 joueurs assis sont prêts. 0 une fois la partie démarrée.
     */
    startDeadlineAt: t.float64().default(0),
    /** Fin du tour du joueur courant (timestamp ms, horloge serveur). */
    turnEndsAt: t.float64().default(0),
    /** Clé : sessionId. */
    players: t.map(PlayerState),
  },
  "GameState",
);
export type GameState = SchemaType<typeof GameState>;
