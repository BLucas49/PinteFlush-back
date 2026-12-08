import assert from "assert";
import { boot, ColyseusTestServer } from "@colyseus/testing";
import { defineRoom, defineServer } from "colyseus";

import {
  Game,
  GameMember,
  PlayerResult,
} from "../src/backend/db/Games/Games.model.js";
import {
  GAME_CONFIG,
  GameRoom,
  GameRoomBackend,
  RankingEntry,
} from "../src/rooms/GameRoom.js";
import { Card, createDeck } from "../src/rooms/poker/cards.js";

// Serveur minimal : uniquement la room, sans l'API ni la base de données
const testServer = defineServer({
  greet: false,
  rooms: { game_room: defineRoom(GameRoom).filterBy(["code"]) },
});

// ---------------------------------------------------------------- base simulée

const games = new Map<string, Game>();
const membersByGame = new Map<string, GameMember[]>();
const saved: { gameId: string; results: PlayerResult[] }[] = [];

const member = (userId: string, elo = 500): GameMember => ({
  user_id: userId,
  first_name: userId[0].toUpperCase() + userId.slice(1),
  last_name: "",
  elo,
  is_creator: false,
  joined_at: new Date(),
  avatar_updated_at: null,
});

/** Partie lancée depuis le lobby, avec ses inscrits. */
const addGame = (
  code: string,
  userIds: string[],
  overrides: Partial<Game> = {},
): Game => {
  const game: Game = {
    id: `id-${code}`,
    code,
    name: `Partie ${code}`,
    players: 3,
    location: { x: 0, y: 0 },
    created_at: new Date(),
    started_at: new Date(),
    ended_at: null,
    ...overrides,
  };
  games.set(code, game);
  membersByGame.set(
    game.id,
    userIds.map((id) => member(id)),
  );
  return game;
};

/** Ticket factice : "userId:code". */
const ticketFor = (userId: string, code: string) => `${userId}:${code}`;

const fakeBackend: GameRoomBackend = {
  findGame: async (code) => games.get(code) ?? null,
  findMembers: async (gameId) => membersByGame.get(gameId) ?? [],
  verifyTicket: (token) => {
    if (typeof token !== "string") return null;
    const [userId, code] = token.split(":");
    return userId && code ? { userId, code } : null;
  },
  saveResults: async (gameId, results) => {
    saved.push({ gameId, results });
    return true;
  },
};

const CODE = "ABC234";

/** Distribution tête-à-tête : 2 cartes au non-donneur, 2 au donneur, puis le tableau. */
const stackedDeck = (cards: string) => () => {
  const top = cards.split(" ") as Card[];
  return [...top, ...createDeck().filter((c) => !top.includes(c))];
};

describe("GameRoom", () => {
  let colyseus: ColyseusTestServer;
  const originalBackend = GameRoom.backend;

  before(async () => {
    GameRoom.backend = fakeBackend;
    colyseus = await boot(testServer);
  });
  after(async () => {
    // D'abord fermer les rooms : leur clôture doit encore passer par la base simulée
    await colyseus.shutdown();
    GameRoom.backend = originalBackend;
    GameRoom.startWaitMs = GAME_CONFIG.startWaitMs;
  });
  beforeEach(async () => {
    // D'abord fermer les rooms du test précédent : leur clôture peut enregistrer des résultats
    await colyseus.cleanup();
    games.clear();
    membersByGame.clear();
    saved.length = 0;
    GameRoom.startWaitMs = GAME_CONFIG.startWaitMs;
    addGame(CODE, ["alice", "bob"]);
  });

  /** Connexion avec le ticket de `userId`, comme l'app (client.auth.token). */
  const connectAs = (room: GameRoom, userId: string, code = room.roomId) => {
    colyseus.sdk.auth.token = ticketFor(userId, code);
    return colyseus.connectTo(room, { code });
  };

  const joinOrCreateAs = (userId: string, code: unknown) => {
    colyseus.sdk.auth.token = ticketFor(userId, String(code));
    return colyseus.sdk.joinOrCreate("game_room", { code });
  };

  const startHeadsUp = async () => {
    const room = await colyseus.createRoom<GameRoom>("game_room", {
      code: CODE,
      deckFactory: stackedDeck("As Ah Kd Kc 2c 7d 9h Js 3d"),
    });
    const alice = await connectAs(room, "alice");
    const bob = await connectAs(room, "bob");

    const aliceHand = alice.waitForMessage("hand");
    const bobHand = bob.waitForMessage("hand");
    alice.send("ready");
    bob.send("ready");
    await room.waitForNextPatch();

    return {
      room,
      alice,
      bob,
      aliceHand: await aliceHand,
      bobHand: await bobHand,
    };
  };

  describe("déroulement", () => {
    it("démarre quand tous les inscrits sont assis et prêts", async () => {
      const { room, alice, aliceHand, bobHand } = await startHeadsUp();

      assert.strictEqual(room.state.phase, "preflop");
      assert.strictEqual(room.locked, true);
      assert.strictEqual(room.state.startDeadlineAt, 0);
      // Alice (siège 0) est donneuse : elle reçoit ses cartes en second
      assert.deepStrictEqual(aliceHand.cards, ["Kd", "Kc"]);
      assert.deepStrictEqual(bobHand.cards, ["As", "Ah"]);
      assert.strictEqual(room.state.currentPlayerId, alice.sessionId);
      assert.ok(room.state.turnEndsAt > Date.now());
    });

    it("prend le nom et l'identifiant du compte", async () => {
      const { room, alice } = await startHeadsUp();
      const player = room.state.players.get(alice.sessionId);

      assert.strictEqual(player?.name, "Alice");
      assert.strictEqual(player?.userId, "alice");
    });

    it("renvoie une erreur pour une action hors tour", async () => {
      const { bob } = await startHeadsUp();

      const error = bob.waitForMessage("error");
      bob.send("check");
      assert.match((await error).message, /pas votre tour/);
    });

    it("diffuse le résultat quand un joueur se couche", async () => {
      const { room, alice, bob } = await startHeadsUp();

      const showdown = bob.waitForMessage("showdown");
      alice.send("fold");
      const result = await showdown;
      await room.waitForNextPatch();

      assert.deepStrictEqual(result.winners, [
        { id: bob.sessionId, amount: 30, handName: null },
      ]);
      assert.strictEqual(room.state.phase, "showdown");
      assert.strictEqual(room.state.players.get(bob.sessionId)?.chips, 1010);
    });

    it("attend les inscrits absents, puis démarre sans eux passé le délai", async () => {
      addGame("TRX234", ["alice", "bob", "carol"]);
      GameRoom.startWaitMs = 300;
      const room = await colyseus.createRoom<GameRoom>("game_room", {
        code: "TRX234",
      });
      const alice = await connectAs(room, "alice");
      const bob = await connectAs(room, "bob");
      alice.send("ready");
      bob.send("ready");
      await room.waitForNextPatch();

      assert.strictEqual(room.state.expectedPlayers, 3);
      assert.strictEqual(room.state.phase, "waiting");

      await new Promise((resolve) => setTimeout(resolve, 400));
      assert.strictEqual(room.state.phase, "preflop");
      assert.strictEqual(room.locked, true);
    });
  });

  describe("fin de partie", () => {
    it("diffuse le classement avec l'élo et l'enregistre", async () => {
      const { room, alice, bob } = await startHeadsUp();

      const gameOver = alice.waitForMessage("gameOver");
      alice.send("raise", { amount: 1000 });
      await room.waitForNextPatch();
      bob.send("call");

      const ranking: RankingEntry[] = await gameOver;
      await room.waitForNextPatch();
      assert.strictEqual(room.state.phase, "finished");
      assert.deepStrictEqual(
        ranking.map((r) => [r.name, r.userId, r.place, r.elo, r.eloDelta]),
        [
          ["Bob", "bob", 1, 500, 16],
          ["Alice", "alice", 2, 500, -16],
        ],
      );
      assert.deepStrictEqual(saved, [
        {
          gameId: `id-${CODE}`,
          results: [
            { userId: "bob", place: 1, eloDelta: 16 },
            { userId: "alice", place: 2, eloDelta: -16 },
          ],
        },
      ]);
    });

    it("clôt la partie si la room ferme en cours de jeu", async () => {
      const { room } = await startHeadsUp();
      await room.disconnect();

      assert.strictEqual(saved.length, 1);
      assert.strictEqual(saved[0].gameId, `id-${CODE}`);
      assert.deepStrictEqual(saved[0].results.map((r) => r.userId).sort(), [
        "alice",
        "bob",
      ]);
    });

    it("ne touche pas à la base si la partie n'a pas démarré", async () => {
      const room = await colyseus.createRoom<GameRoom>("game_room", {
        code: CODE,
      });
      await connectAs(room, "alice");
      await room.disconnect();

      assert.deepStrictEqual(saved, []);
    });
  });

  describe("accès à la table", () => {
    it("refuse une connexion sans ticket valide", async () => {
      const room = await colyseus.createRoom<GameRoom>("game_room", {
        code: CODE,
      });
      colyseus.sdk.auth.token = "";
      await assert.rejects(colyseus.connectTo(room, { code: CODE }));
      colyseus.sdk.auth.token = "n'importe quoi";
      await assert.rejects(colyseus.connectTo(room, { code: CODE }));
      assert.strictEqual(room.state.players.size, 0);
    });

    it("refuse le ticket d'une autre partie, un non-inscrit ou un double siège", async () => {
      const room = await colyseus.createRoom<GameRoom>("game_room", {
        code: CODE,
      });
      // Room occupée : un refus ne la ferme pas
      await connectAs(room, "alice");
      await assert.rejects(connectAs(room, "bob", "ZZZ234"), /cette table/);
      await assert.rejects(connectAs(room, "mallory"), /pas inscrit/);
      await assert.rejects(connectAs(room, "alice"), /déjà assis/);
      assert.strictEqual(room.state.players.size, 1);
    });
  });

  describe("liaison avec la partie en base", () => {
    it("utilise le code comme id de room et les inscrits comme places", async () => {
      const game = addGame("DUX234", ["alice", "bob", "carol"], {
        players: 3,
      });
      const room = await colyseus.createRoom<GameRoom>("game_room", {
        code: game.code,
      });

      assert.strictEqual(room.roomId, game.code);
      assert.strictEqual(room.gameId, game.id);
      assert.strictEqual(room.maxClients, 3);
      assert.strictEqual(room.state.expectedPlayers, 3);
    });

    it("refuse un code invalide, inconnu, une partie non lancée ou terminée", async () => {
      addGame("FNX234", ["alice", "bob"], { ended_at: new Date() });
      addGame("WTX234", ["alice", "bob"], { started_at: null });

      for (const [code, message] of [
        [undefined, /Code de partie invalide/],
        ["abc234", /Code de partie invalide/],
        ["ZZZ234", /Partie introuvable/],
        ["WTX234", /pas encore lancé/],
        ["FNX234", /terminée/],
      ] as const) {
        await assert.rejects(joinOrCreateAs("alice", code), message);
      }
    });

    it("regroupe les joueurs d'un même code dans la même room", async () => {
      addGame("AUT234", ["carol", "dave"]);
      const alice = await joinOrCreateAs("alice", CODE);
      const bob = await joinOrCreateAs("bob", CODE);
      const carol = await joinOrCreateAs("carol", "AUT234");

      assert.strictEqual(alice.roomId, CODE);
      assert.strictEqual(bob.roomId, CODE);
      assert.strictEqual(carol.roomId, "AUT234");
    });

    it("refuse un inscrit arrivé après le démarrage, sans recréer de table", async () => {
      addGame("TRX234", ["alice", "bob", "carol"]);
      GameRoom.startWaitMs = 100;
      const room = await colyseus.createRoom<GameRoom>("game_room", {
        code: "TRX234",
      });
      const alice = await connectAs(room, "alice");
      const bob = await connectAs(room, "bob");
      alice.send("ready");
      bob.send("ready");
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.strictEqual(room.state.phase, "preflop");

      await assert.rejects(joinOrCreateAs("carol", "TRX234"));
      // La table en cours est intacte
      assert.strictEqual(colyseus.getRoomById("TRX234"), room);
      assert.strictEqual(room.state.players.size, 2);
    });
  });
});
