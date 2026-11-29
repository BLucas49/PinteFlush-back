import assert from "assert";
import { Card } from "../src/rooms/poker/cards.js";
import {
  compareHands,
  evaluateHand,
  HandCategory,
} from "../src/rooms/poker/handEvaluator.js";
import { buildPots } from "../src/rooms/poker/pots.js";

const hand = (cards: string) => evaluateHand(cards.split(" ") as Card[]);

describe("évaluation des mains", () => {
  it("reconnaît chaque catégorie", () => {
    const cases: [string, HandCategory][] = [
      ["As Ks Qs Js Ts 2d 3c", HandCategory.StraightFlush],
      ["9h 9d 9s 9c 2d 3c 5h", HandCategory.FourOfAKind],
      ["Kh Kd Ks 4c 4d 3c 2h", HandCategory.FullHouse],
      ["2h 7h 9h Jh Kh 3c 4d", HandCategory.Flush],
      ["5h 6d 7s 8c 9d Kc 2h", HandCategory.Straight],
      ["Qh Qd Qs 8c 4d 3c 2h", HandCategory.ThreeOfAKind],
      ["Jh Jd 8s 8c 4d 3c 2h", HandCategory.TwoPair],
      ["Th Td 8s 6c 4d 3c 2h", HandCategory.Pair],
      ["Ah Jd 8s 6c 4d 3c 2h", HandCategory.HighCard],
    ];
    for (const [cards, category] of cases) {
      assert.strictEqual(hand(cards).category, category, cards);
    }
  });

  it("gère la quinte blanche (A-2-3-4-5)", () => {
    const wheel = hand("Ah 2d 3s 4c 5d Kc Qh");
    assert.strictEqual(wheel.category, HandCategory.Straight);
    assert.deepStrictEqual(wheel.tiebreakers, [5]);
    assert.ok(compareHands(hand("2h 3d 4s 5c 6d Kc Qh"), wheel) > 0);
  });

  it("départage avec les kickers", () => {
    const aceKicker = hand("Th Td As 6c 4d 3c 2h");
    const kingKicker = hand("Tc Ts Ks 6c 4d 3c 2h");
    assert.ok(compareHands(aceKicker, kingKicker) > 0);
  });

  it("détecte l'égalité quand le tableau joue", () => {
    const a = hand("2h 3d As Ks Qs Js Ts");
    const b = hand("4c 5c As Ks Qs Js Ts");
    assert.strictEqual(compareHands(a, b), 0);
  });
});

describe("découpage des pots", () => {
  it("crée un pot annexe pour un all-in court", () => {
    const pots = buildPots([
      { id: "a", amount: 50, folded: false },
      { id: "b", amount: 200, folded: false },
      { id: "c", amount: 200, folded: false },
    ]);
    assert.deepStrictEqual(pots, [
      { amount: 150, eligibleIds: ["a", "b", "c"] },
      { amount: 300, eligibleIds: ["b", "c"] },
    ]);
  });

  it("garde les jetons des joueurs couchés sans les rendre éligibles", () => {
    const pots = buildPots([
      { id: "a", amount: 20, folded: true },
      { id: "b", amount: 100, folded: false },
      { id: "c", amount: 100, folded: false },
    ]);
    assert.deepStrictEqual(pots, [{ amount: 220, eligibleIds: ["b", "c"] }]);
  });
});
