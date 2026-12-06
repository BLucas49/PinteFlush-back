import assert from "assert";
import { computeEloDeltas } from "../src/rooms/elo.js";

describe("computeEloDeltas", () => {
  it("duel à élo égal : +16 / -16", () => {
    const deltas = computeEloDeltas([
      { id: "a", elo: 500, place: 1 },
      { id: "b", elo: 500, place: 2 },
    ]);
    assert.deepStrictEqual(
      [...deltas],
      [
        ["a", 16],
        ["b", -16],
      ],
    );
  });

  it("battre un joueur plus fort rapporte davantage", () => {
    const upset = computeEloDeltas([
      { id: "faible", elo: 400, place: 1 },
      { id: "fort", elo: 800, place: 2 },
    ]);
    const expected = computeEloDeltas([
      { id: "fort", elo: 800, place: 1 },
      { id: "faible", elo: 400, place: 2 },
    ]);
    assert.ok(upset.get("faible")! > expected.get("fort")!);
    assert.strictEqual(upset.get("faible"), 29);
  });

  it("à 3 joueurs : le vainqueur gagne, le dernier perd, le total reste nul", () => {
    const deltas = computeEloDeltas([
      { id: "a", elo: 500, place: 1 },
      { id: "b", elo: 500, place: 2 },
      { id: "c", elo: 500, place: 3 },
    ]);
    assert.deepStrictEqual([...deltas.values()], [16, 0, -16]);
  });

  it("deux joueurs éliminés ensemble font match nul entre eux", () => {
    const deltas = computeEloDeltas([
      { id: "a", elo: 500, place: 1 },
      { id: "b", elo: 500, place: 2 },
      { id: "c", elo: 500, place: 2 },
    ]);
    assert.strictEqual(deltas.get("b"), deltas.get("c"));
    assert.strictEqual(deltas.get("b"), -8);
  });

  it("un joueur seul ne bouge pas", () => {
    assert.deepStrictEqual(
      [...computeEloDeltas([{ id: "a", elo: 500, place: 1 }])],
      [["a", 0]],
    );
  });
});
