import assert from "assert";
import { Card, createDeck } from "../src/rooms/poker/cards.js";
import { PokerError, PokerTable } from "../src/rooms/poker/PokerTable.js";

/** Paquet dont les premières cartes sont imposées (2 cartes par joueur à partir de la gauche du donneur, puis le tableau). */
const stackedDeck = (cards: string) => {
  const top = cards.split(" ") as Card[];
  return () => [...top, ...createDeck().filter((c) => !top.includes(c))];
};

const createTable = (ids: string[], deck?: string) => {
  const table = new PokerTable({
    startingChips: 1000,
    smallBlind: 10,
    bigBlind: 20,
    deckFactory: deck ? stackedDeck(deck) : undefined,
  });
  for (const id of ids) table.addPlayer(id, id.toUpperCase());
  return table;
};

const chips = (table: PokerTable) =>
  Object.fromEntries(table.players.map((p) => [p.id, p.chips]));

describe("PokerTable", () => {
  it("tête-à-tête : le donneur paie la petite blinde et parle en premier", () => {
    const table = createTable(["a", "b"]);
    table.startHand();

    assert.strictEqual(table.dealer?.id, "a");
    assert.deepStrictEqual(
      table.players.map((p) => p.bet),
      [10, 20],
    );
    assert.strictEqual(table.currentPlayer?.id, "a");
    assert.strictEqual(table.legalActions("a").callAmount, 10);
    assert.strictEqual(table.players[0].hand.length, 2);
  });

  it("le dernier joueur en lice remporte le pot sans abattage", () => {
    const table = createTable(["a", "b"]);
    table.startHand();
    table.act("a", { type: "fold" });

    assert.strictEqual(table.phase, "showdown");
    assert.deepStrictEqual(chips(table), { a: 990, b: 1010 });
    assert.deepStrictEqual(table.lastResult?.revealed, []);
  });

  it("à 3 joueurs : ordre de parole avant et après le flop", () => {
    const table = createTable(["a", "b", "c"]);
    table.startHand();

    assert.strictEqual(table.currentPlayer?.id, "a");
    table.act("a", { type: "call" });
    table.act("b", { type: "call" });
    // La grosse blinde garde la parole même si tout le monde a suivi
    assert.strictEqual(table.currentPlayer?.id, "c");
    table.act("c", { type: "check" });

    assert.strictEqual(table.phase, "flop");
    assert.strictEqual(table.board.length, 3);
    assert.strictEqual(table.pot, 60);
    assert.strictEqual(table.currentPlayer?.id, "b");
  });

  it("refuse une action hors tour ou une relance trop faible", () => {
    const table = createTable(["a", "b"]);
    table.startHand();

    assert.throws(() => table.act("b", { type: "check" }), PokerError);
    assert.throws(
      () => table.act("a", { type: "raise", amount: 30 }),
      /Relance minimum à 40/,
    );
    table.act("a", { type: "raise", amount: 40 });
    assert.strictEqual(table.currentBet, 40);
    assert.strictEqual(table.legalActions("b").minRaiseTo, 60);
  });

  it("partage pot principal et pot annexe à l'abattage", () => {
    // Distribution : b, c, a puis le tableau
    const table = createTable(
      ["a", "b", "c"],
      "Ks Kh Qs Qh As Ah 2c 7d 9h Jc 3d",
    );
    table.players[0].chips = 100;
    table.startHand();

    table.act("a", { type: "raise", amount: 100 }); // all-in
    table.act("b", { type: "call" });
    table.act("c", { type: "call" });
    // Flop : a est all-in, b et c alimentent un pot annexe
    table.act("b", { type: "raise", amount: 200 });
    table.act("c", { type: "call" });
    for (let i = 0; i < 2; i++) {
      table.act("b", { type: "check" });
      table.act("c", { type: "check" });
    }

    assert.strictEqual(table.phase, "showdown");
    assert.deepStrictEqual(chips(table), { a: 300, b: 1100, c: 700 });
    assert.strictEqual(table.lastResult?.revealed.length, 3);
  });

  it("élimine le perdant et termine la partie", () => {
    // Distribution : b, a puis le tableau
    const table = createTable(["a", "b"], "As Ah 7c 2d Kc Qd 9h 5s 3c");
    table.players[0].chips = 100;
    table.startHand();

    table.act("a", { type: "raise", amount: 100 });
    table.act("b", { type: "call" });

    assert.strictEqual(table.phase, "finished");
    assert.strictEqual(table.board.length, 5);
    assert.deepStrictEqual(table.lastResult?.eliminatedIds, ["a"]);
    assert.deepStrictEqual(
      table.players.map((p) => p.finishedPlace),
      [2, 1],
    );
  });

  it("un joueur qui quitte pendant son tour se couche et est éliminé", () => {
    const table = createTable(["a", "b"]);
    table.startHand();
    table.removePlayer("a");

    assert.strictEqual(table.phase, "finished");
    assert.strictEqual(table.findPlayer("b")?.finishedPlace, 1);
    assert.strictEqual(table.findPlayer("a")?.finishedPlace, 2);
  });
});
