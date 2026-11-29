import assert from "assert";
import { boot, ColyseusTestServer } from "@colyseus/testing";
import { defineRoom, defineServer } from "colyseus";

import { GameRoom } from "../src/rooms/GameRoom.js";
import { Card, createDeck } from "../src/rooms/poker/cards.js";

// Serveur minimal : uniquement la room, sans l'API ni la base de données
const testServer = defineServer({
  rooms: { game_room: defineRoom(GameRoom) },
});

/** Distribution tête-à-tête : 2 cartes au non-donneur, 2 au donneur, puis le tableau. */
const stackedDeck = (cards: string) => () => {
  const top = cards.split(" ") as Card[];
  return [...top, ...createDeck().filter((c) => !top.includes(c))];
};

describe("GameRoom", () => {
  let colyseus: ColyseusTestServer;

  before(async () => (colyseus = await boot(testServer)));
  after(async () => colyseus.shutdown());
  beforeEach(async () => colyseus.cleanup());

  const startHeadsUp = async () => {
    const room = await colyseus.createRoom<GameRoom>("game_room", {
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
    const room = await colyseus.createRoom<GameRoom>("game_room", {});
    for (let i = 0; i < 3; i++) await colyseus.connectTo(room);

    await assert.rejects(colyseus.connectTo(room));
    assert.strictEqual(room.state.players.size, 3);
  });
});
