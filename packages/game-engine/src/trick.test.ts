import { describe, expect, it } from "vitest";
import { createDeck } from "./deck.js";
import { createTrickState, getTrickView, playCard, resolveTrick } from "./trick.js";

function makeHands(playerCount: 4 | 6) {
  const deck = createDeck();
  const cardsPerPlayer = playerCount === 4 ? 6 : 4;
  return Array.from({ length: playerCount }, (_, player) =>
    Array.from({ length: cardsPerPlayer }, (_, round) =>
      deck[round * playerCount + player]!,
    ),
  );
}

describe("304 trick play", () => {
  it("starts with the selected leader and complete hands", () => {
    const state = createTrickState(4, makeHands(4), "spades", 2);
    expect(state.leaderPlayerIndex).toBe(2);
    expect(state.status).toBe("active");
    expect(state.plays).toHaveLength(0);
  });

  it("enforces turn order", () => {
    const state = createTrickState(4, makeHands(4), "spades", 2);
    expect(() => playCard(state, 0, state.hands[0]![0]!.id)).toThrow(/not this player's turn/);
  });

  it("removes the played card from the player's hand", () => {
    const state = createTrickState(4, makeHands(4), "spades", 0);
    const card = state.hands[0]![0]!;
    const next = playCard(state, 0, card.id);
    expect(next.hands[0]).toHaveLength(5);
    expect(next.hands[0]!.some((held) => held.id === card.id)).toBe(false);
  });

  it("requires players to follow suit when possible", () => {
    const hands = makeHands(4);
    const state = playCard(
      createTrickState(4, hands, "spades", 0),
      0,
      hands[0]![0]!.id,
    );
    const nextPlayer = 1;
    const offSuit = state.hands[nextPlayer]!.find((card) => card.suit !== state.leadSuit)!;
    expect(() => playCard(state, nextPlayer, offSuit.id)).toThrow(/follow the led suit/);
  });

  it("allows an unable player to play a non-led suit face-down before trump is revealed", () => {
    const hands = makeHands(4);
    const first = hands[0]![0]!;
    const trumpSuit = (["hearts", "diamonds", "clubs", "spades"] as const)
      .find((suit) => suit !== first.suit)!;
    const state = playCard(
      createTrickState(4, hands, trumpSuit, 0),
      0,
      first.id,
    );
    const playerHand = state.hands[1]!;
    const cannotFollowHands = playerHand.filter((card) => card.suit !== state.leadSuit);
    // Build a legal state in which player 1 has no card of the led suit.
    const adjustedHands = state.hands.map((hand, index) =>
      index === 1 ? cannotFollowHands : hand,
    );
    const adjustedState = { ...state, hands: adjustedHands };
    const selected = cannotFollowHands[0]!;
    const next = playCard(adjustedState, 1, selected.id);
    expect(next.plays[1]!.faceDown).toBe(true);
  });

  it("hides face-down card identities from other players", () => {
    const hands = makeHands(4);
    const first = hands[0]![0]!;
    const trumpSuit = (["hearts", "diamonds", "clubs", "spades"] as const)
      .find((suit) => suit !== first.suit)!;
    const afterLead = playCard(
      createTrickState(4, hands, trumpSuit, 0),
      0,
      first.id,
    );
    const playerOneCards = afterLead.hands[1]!.filter((card) => card.suit !== afterLead.leadSuit);
    const adjusted = {
      ...afterLead,
      hands: afterLead.hands.map((hand, index) => index === 1 ? playerOneCards : hand),
    };
    const hiddenCard = playerOneCards.find((card) => card.suit !== trumpSuit)!;
    const afterHiddenPlay = playCard(adjusted, 1, hiddenCard.id);

    expect(getTrickView(afterHiddenPlay, 2).plays[1]!.card).toBeNull();
    expect(getTrickView(afterHiddenPlay, 2).plays[1]!.faceDown).toBe(true);
    expect(getTrickView(afterHiddenPlay, 1).plays[1]!.card?.id).toBe(hiddenCard.id);
    expect(getTrickView(afterHiddenPlay, 2).trumpSuit).toBeNull();
  });

  it("reveals trump when a trump card is played", () => {
    const hands = makeHands(4);
    const trump = hands[0]!.find((card) => card.suit === "spades")!;
    const state = createTrickState(4, hands, "spades", 0);
    const next = playCard(state, 0, trump.id);
    expect(next.trumpRevealed).toBe(true);
  });

  it("resolves the highest trump as the trick winner", () => {
    const hands = makeHands(4);
    let state = createTrickState(4, hands, "spades", 0);
    for (let i = 0; i < 4; i += 1) {
      const hand = state.hands[i]!;
      const card = hand.find((held) => held.suit === "spades") ?? hand[0]!;
      state = playCard(state, i, card.id);
    }
    expect(state.status).toBe("complete");
    expect(resolveTrick(state).winningCard.suit).toBe("spades");
  });

  it("rejects resolving an incomplete trick", () => {
    const hands = makeHands(4);
    const state = createTrickState(4, hands, "spades", 0);
    expect(() => resolveTrick(state)).toThrow(/not complete/);
  });
});
