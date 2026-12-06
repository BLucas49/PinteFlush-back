import assert from "assert";
import { boot, ColyseusTestServer } from "@colyseus/testing";
import { defineRoom, defineServer } from "colyseus";

import { Game } from "../src/backend/db/Games/Games.model.js";
import { GameRoom } from "../src/rooms/GameRoom.js";
import { Card, createDeck } from "../src/rooms/poker/cards.js";

// Serveur minimal : uniquement la room, sans l'API ni la base de données
const testServer = defineServer({
  rooms: { game_room: defineRoom(GameRoom).filterBy(["code"]) },
});

/** Parties "en base" pour les tests, indexées par code. */
const games = new Map<string, Game>();

const addGame = (code: string, overrides: Partial<Game> = {}): Game => {
  const game: Game = {
    id: `id-${code}`,
    code,
    name: `Partie ${code}`,
    players: 3,
    location: { x: 0, y: 0 },
    created_at: new Date(),
    ended_at: null,
    ...overrides,
  };
  games.set(code, game);
  return game;
};

const CODE = "ABC234";

/** Distribution tête-à-tête : 2 cartes au non-donneur, 2 au donneur, puis le tableau. */
const stackedDeck = (cards: string) => () => {
  const top = cards.split(" ") as Card[];
  return [...top, ...createDeck().filter((c) => !top.includes(c))];
};

describe("GameRoom", () => {
  let colyseus: ColyseusTestServer;

  const originalFindGame = GameRoom.findGame;

  before(async () => {
    GameRoom.findGame = async (code) => games.get(code) ?? null;
    colyseus = await boot(testServer);
  });
  after(async () => {
    GameRoom.findGame = originalFindGame;
    await colyseus.shutdown();
  });
  beforeEach(async () => {
    games.clear();
    addGame(CODE);
    await colyseus.cleanup();
  });

  const startHeadsUp = async () => {
    const room = await colyseus.createRoom<GameRoom>("game_room", {
      code: CODE,
      deckFactory: stackedDeck("As Ah Kd Kc 2c 7d 9h Js 3d"),
    });
    const alice = await colyseus.connectTo(room, { name: "Alice" });
    const bob = await colyseus.connectTo(room, { name: "Bob" });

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

  it("démarre la partie quand tous les joueurs sont prêts", async () => {
    const { room, alice, aliceHand, bobHand } = await startHeadsUp();

    assert.strictEqual(room.state.phase, "preflop");
    assert.strictEqual(room.locked, true);
    // Alice (siège 0) est donneuse : elle reçoit ses cartes en second
    assert.deepStrictEqual(aliceHand.cards, ["Kd", "Kc"]);
    assert.deepStrictEqual(bobHand.cards, ["As", "Ah"]);
    assert.strictEqual(room.state.currentPlayerId, alice.sessionId);
    assert.ok(room.state.turnEndsAt > Date.now());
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

  it("termine la partie après un all-in perdant", async () => {
    const { room, alice, bob } = await startHeadsUp();

    const gameOver = alice.waitForMessage("gameOver");
    alice.send("raise", { amount: 1000 });
    await room.waitForNextPatch();
    bob.send("call");

    const ranking = await gameOver;
    await room.waitForNextPatch();
    assert.strictEqual(room.state.phase, "finished");
    assert.deepStrictEqual(
      ranking.map((r: { name: string; place: number }) => [r.name, r.place]),
      [
        ["Bob", 1],
        ["Alice", 2],
      ],
    );
  });

  it("limite la table à 3 joueurs", async () => {
    const room = await colyseus.createRoom<GameRoom>("game_room", {
      code: CODE,
    });
    for (let i = 0; i < 3; i++) await colyseus.connectTo(room);

    await assert.rejects(colyseus.connectTo(room));
    assert.strictEqual(room.state.players.size, 3);
  });

  describe("liaison avec la partie en base", () => {
    it("utilise le code comme id de room et le nombre de places de la partie", async () => {
      const game = addGame("DUX234", { players: 2 });
      const room = await colyseus.createRoom<GameRoom>("game_room", {
        code: game.code,
      });

      assert.strictEqual(room.roomId, game.code);
      assert.strictEqual(room.gameId, game.id);
      assert.strictEqual(room.maxClients, 2);
    });

    it("refuse un code invalide, inconnu ou une partie terminée", async () => {
      addGame("FNX234", { ended_at: new Date() });

      for (const [code, message] of [
        [undefined, /Code de partie invalide/],
        ["abc234", /Code de partie invalide/],
        ["ZZZ234", /Partie introuvable/],
        ["FNX234", /terminée/],
      ] as const) {
        await assert.rejects(
          colyseus.sdk.joinOrCreate("game_room", { code }),
          message,
        );
      }
    });

    it("regroupe les joueurs d'un même code dans la même room", async () => {
      addGame("AUT234");
      const alice = await colyseus.sdk.joinOrCreate("game_room", {
        code: CODE,
      });
      const bob = await colyseus.sdk.joinOrCreate("game_room", { code: CODE });
      const other = await colyseus.sdk.joinOrCreate("game_room", {
        code: "AUT234",
      });

      assert.strictEqual(alice.roomId, CODE);
      assert.strictEqual(bob.roomId, CODE);
      assert.strictEqual(other.roomId, "AUT234");
    });

    it("ne recrée pas de table quand la partie est lancée", async () => {
      const { room } = await startHeadsUp();

      await assert.rejects(
        colyseus.sdk.joinOrCreate("game_room", { code: CODE }),
      );
      // La table en cours est intacte
      assert.strictEqual(colyseus.getRoomById(CODE), room);
      assert.strictEqual(room.state.phase, "preflop");
      assert.strictEqual(room.state.players.size, 2);
    });
  });
});
