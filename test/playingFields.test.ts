import assert from "assert";
import { distanceKm } from "../src/backend/core/utils/distance.js";
import { groupByLocation } from "../src/backend/packages/leaderboard/service.js";

describe("distanceKm", () => {
  it("vaut 0 pour un même point", () => {
    const paris = { latitude: 48.8566, longitude: 2.3522 };
    assert.strictEqual(distanceKm(paris, paris), 0);
  });

  it("Paris - Lyon : environ 392 km", () => {
    const d = distanceKm(
      { latitude: 48.8566, longitude: 2.3522 },
      { latitude: 45.764, longitude: 4.8357 },
    );
    assert.ok(Math.abs(d - 392) < 2, `distance obtenue : ${d}`);
  });
});

describe("groupByLocation", () => {
  const here = { x: 2.35, y: 48.85 };
  const there = { x: 4.83, y: 45.76 };

  it("regroupe par lieu : nom et dernière partie = la plus récente", () => {
    const fields = groupByLocation([
      { id: "c", name: "Récente", location: here },
      { id: "b", name: "Ailleurs", location: there },
      { id: "a", name: "Ancienne", location: here },
    ]);
    assert.deepStrictEqual(fields, [
      {
        id: "a",
        name: "Récente",
        lastGameId: "c",
        location: { latitude: 48.85, longitude: 2.35 },
        gamesCount: 2,
      },
      {
        id: "b",
        name: "Ailleurs",
        lastGameId: "b",
        location: { latitude: 45.76, longitude: 4.83 },
        gamesCount: 1,
      },
    ]);
  });

  it("aucune partie : aucun terrain", () => {
    assert.deepStrictEqual(groupByLocation([]), []);
  });
});
