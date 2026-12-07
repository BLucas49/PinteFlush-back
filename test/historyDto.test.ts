import assert from "assert";
import { BadRequestError } from "../src/backend/core/types/errors.js";
import {
  getHistoryCursors,
  HISTORY_PAGE_SIZE,
  parseGameId,
  parseHistoryTo,
} from "../src/backend/packages/history/dto.js";
import { toGameSummary } from "../src/backend/packages/history/service.js";

describe("parseHistoryTo", () => {
  it("vaut 0 sans paramètre (première page)", () => {
    assert.strictEqual(parseHistoryTo(undefined), 0);
  });

  it("accepte un entier positif ou nul", () => {
    assert.strictEqual(parseHistoryTo("5"), 5);
    assert.strictEqual(parseHistoryTo(" 10 "), 10);
  });

  it("refuse un nombre négatif, décimal, du texte ou un paramètre répété", () => {
    for (const value of ["-5", "2.5", "abc", "", ["0", "5"]]) {
      assert.throws(() => parseHistoryTo(value), BadRequestError);
    }
  });
});

describe("parseGameId", () => {
  it("accepte un UUID", () => {
    const id = "01936b2e-7c4a-7d3e-9f1a-2b3c4d5e6f70";
    assert.strictEqual(parseGameId(id), id);
  });

  it("refuse autre chose", () => {
    for (const value of [undefined, "", "ABC123", 42]) {
      assert.throws(() => parseGameId(value), BadRequestError);
    }
  });
});

describe("getHistoryCursors", () => {
  it("première page : pas de précédente", () => {
    assert.deepStrictEqual(getHistoryCursors(0, 8), {
      prevTo: null,
      nextTo: HISTORY_PAGE_SIZE,
    });
  });

  it("dernière page : pas de suivante", () => {
    assert.deepStrictEqual(getHistoryCursors(5, 8), {
      prevTo: 0,
      nextTo: null,
    });
  });

  it("une seule page ou aucune partie", () => {
    assert.deepStrictEqual(getHistoryCursors(0, 5), {
      prevTo: null,
      nextTo: null,
    });
    assert.deepStrictEqual(getHistoryCursors(0, 0), {
      prevTo: null,
      nextTo: null,
    });
  });

  it("position hors grille : la précédente ne descend pas sous 0", () => {
    assert.deepStrictEqual(getHistoryCursors(3, 20), { prevTo: 0, nextTo: 8 });
  });
});

describe("toGameSummary", () => {
  const row = {
    id: "g1",
    name: "Le Friday Deepstack",
    ended_at: new Date("2026-10-24T18:30:00.000Z"),
    players_count: 3,
    my_place: 1,
    my_elo_delta: 16,
  };
  const winner = { id: "u1", first_name: "Jean", last_name: "Dupont" };

  it("expose le vainqueur et mon résultat", () => {
    assert.deepStrictEqual(toGameSummary(row, winner), {
      id: "g1",
      name: "Le Friday Deepstack",
      endedAt: "2026-10-24T18:30:00.000Z",
      playersCount: 3,
      winner: { id: "u1", firstName: "Jean", lastName: "Dupont" },
      me: { place: 1, eloDelta: 16 },
    });
  });

  it("sans participation ni vainqueur : null", () => {
    const summary = toGameSummary(
      { ...row, my_place: null, my_elo_delta: null },
      null,
    );
    assert.strictEqual(summary.winner, null);
    assert.strictEqual(summary.me, null);
  });
});
