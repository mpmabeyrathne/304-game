import { describe, expect, it } from "vitest";
import { createDeck } from "./deck.js";
import { createTrickState, getTrickView, playCard, resolveTrick } from "./trick.js";

function makeHands(playerCount: 4 | 6) {
  const deck = createDeck();
  const cardsPerPlayer = playerCount === 4 ? 6 : 4;
  return Array.from({ length: playerCount }, (_, player) =>
    Array.from({ length: cardsPerPlayer }, (_, round) => deck[round * playerCount + player]!),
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
    const hands = makeHands(4);
    const card = hands[0]![0]!;
    const next = playCard(createTrickState(4, hands, "spades", 0), 0, card.id);
    expect(next.hands[0]).toHaveLength(5);
    expect(next.hands[0]!.some((held) => held.id === card.id)).toBe(false);
  });

  it("requires players to follow suit when possible", () => {
    const hands = makeHands(4);
    const state = playCard(createTrickState(4, hands, "spades", 0), 0, hands[0]![0]!.id);
    const offSuit = state.hands[1]!.find((card) => card.suit !== state.leadSuit)!;
    expect(() => playCard(state, 1, offSuit.id)).toThrow(/follow the led suit/);
  });

  it("allows an unable player to play a non-led suit face-down before trump is revealed", () => {
    const hands = makeHands(4);
    const first = hands[0]![0]!;
    const trumpSuit = (["hearts", "diamonds", "clubs", "spades"] as const).find((suit) => suit !== first.suit)!;
    const state = playCard(createTrickState(4, hands, trumpSuit, 0), 0, first.id);
    const cannotFollowHands = state.hands[1]!.filter((card) => card.suit !== state.leadSuit);
    const adjustedState = { ...state, hands: state.hands.map((hand, index) => index === 1 ? cannotFollowHands : hand) };
    const next = playCard(adjustedState, 1, cannotFollowHands[0]!.id);
    expect(next.plays[1]!.faceDown).toBe(true);
  });

  it("hides face-down card identities from other players", () => {
    const hands = makeHands(4);
    const first = hands[0]![0]!;
    const trumpSuit = (["hearts", "diamonds", "clubs", "spades"] as const).find((suit) => suit !== first.suit)!;
    const afterLead = playCard(createTrickState(4, hands, trumpSuit, 0), 0, first.id);
    const playerOneCards = afterLead.hands[1]!.filter((card) => card.suit !== afterLead.leadSuit);
    const adjusted = { ...afterLead, hands: afterLead.hands.map((hand, index) => index === 1 ? playerOneCards : hand) };
    const hiddenCard = playerOneCards.find((card) => card.suit !== trumpSuit)!;
    const afterHiddenPlay = playCard(adjusted, 1, hiddenCard.id);
    expect(getTrickView(afterHiddenPlay, 2).plays[1]!.card).toBeNull();
    expect(getTrickView(afterHiddenPlay, 2).plays[1]!.faceDown).toBe(true);
    expect(getTrickView(afterHiddenPlay, 1).plays[1]!.card?.id).toBe(hiddenCard.id);
    expect(getTrickView(afterHiddenPlay, 2).trumpSuit).toBeNull();
  });

  it("reveals previously face-down cards once trump is revealed", () => {
    const hands = makeHands(4);
    const leadCard = hands[0]![0]!;
    const trumpSuit = (["hearts", "diamonds", "clubs", "spades"] as const).find((suit) => suit !== leadCard.suit)!;
    const afterLead = playCard(createTrickState(4, hands, trumpSuit, 0), 0, leadCard.id);
    const unableToFollow = afterLead.hands[1]!.filter((card) => card.suit !== afterLead.leadSuit);
    const adjusted = { ...afterLead, hands: afterLead.hands.map((hand, index) => index === 1 ? unableToFollow : hand) };
    const hiddenCard = unableToFollow.find((card) => card.suit !== trumpSuit)!;
    const hiddenState = playCard(adjusted, 1, hiddenCard.id);
    const revealedState = { ...hiddenState, trumpRevealed: true };

    expect(getTrickView(hiddenState, 2).plays[1]!.card).toBeNull();
    expect(getTrickView(revealedState, 2).plays[1]!.card?.id).toBe(hiddenCard.id);
    expect(getTrickView(revealedState, 2).plays[1]!.faceDown).toBe(false);
  });

  it("does not reveal trump when a player leads the trump suit normally", () => {
    const hands = makeHands(4);
    const trump = hands[0]!.find((card) => card.suit === "spades")!;
    const next = playCard(createTrickState(4, hands, "spades", 0), 0, trump.id);
    expect(next.trumpRevealed).toBe(false);
  });

  it("reveals trump when a player cuts a different led suit with trump", () => {
    const hands = makeHands(4);
    const leadCard = hands[0]!.find((card) => card.suit !== "spades")!;
    const initial = createTrickState(4, hands, "spades", 0);
    const afterLead = playCard(initial, 0, leadCard.id);
    const playerOneHand = afterLead.hands[1]!.filter((card) => card.suit !== leadCard.suit);
    const adjusted = {
      ...afterLead,
      hands: afterLead.hands.map((hand, index) => index === 1 ? playerOneHand : hand),
    };
    const trump = playerOneHand.find((card) => card.suit === "spades")!;
    const next = playCard(adjusted, 1, trump.id);
    expect(next.trumpRevealed).toBe(true);
  });

  it("requires the bidder to use the indicator card to cut before reveal", () => {
    const fullHands = makeHands(4);
    const bidder = 0;
    const indicator = fullHands[bidder]!.find((card) => card.suit === "spades")!;
    const hands = fullHands.map((hand, index) =>
      index === bidder ? hand.filter((card) => card.id !== indicator.id) : hand,
    );
    const initial = createTrickState(4, hands, "spades", 3, { playerIndex: bidder, card: indicator });
    const lead = hands[3]![0]!;
    const afterLead = playCard(initial, 3, lead.id);
    const bidderCannotFollow = afterLead.hands[bidder]!.filter((card) => card.suit !== afterLead.leadSuit);
    const adjusted = { ...afterLead, hands: afterLead.hands.map((hand, index) => index === bidder ? bidderCannotFollow : hand) };
    const otherTrump = bidderCannotFollow.find((card) => card.suit === "spades");
    if (otherTrump) {
      expect(() => playCard(adjusted, bidder, otherTrump.id)).toThrow(/must use the trump indicator/);
    }
    const cut = playCard(adjusted, bidder, indicator.id);
    expect(cut.plays[1]!.card.id).toBe(indicator.id);
    expect(cut.plays[1]!.faceDown).toBe(true);
    expect(cut.trumpRevealed).toBe(true);
    expect(cut.trumpIndicator).toBeNull();
  });

  it("still requires the bidder to use the indicator to cut on later tricks", () => {
    const fullHands = makeHands(4);
    const bidder = 0;
    const indicator = fullHands[bidder]!.find((card) => card.suit === "spades")!;
    const hands = fullHands.map((hand, index) =>
      index === bidder ? hand.filter((card) => card.id !== indicator.id) : hand,
    );
    const initial = createTrickState(4, hands, "spades", 3, { playerIndex: bidder, card: indicator }, false, false);
    const lead = hands[3]!.find((card) => card.suit !== "spades")!;
    const afterLead = playCard(initial, 3, lead.id);
    const bidderCannotFollow = afterLead.hands[bidder]!.filter((card) => card.suit !== afterLead.leadSuit);
    const adjusted = { ...afterLead, hands: afterLead.hands.map((hand, index) => index === bidder ? bidderCannotFollow : hand) };
    const otherTrump = bidderCannotFollow.find((card) => card.suit === "spades");

    if (otherTrump) {
      expect(() => playCard(adjusted, bidder, otherTrump.id)).toThrow(/must use the trump indicator/);
    }
    const cut = playCard(adjusted, bidder, indicator.id);
    expect(cut.trumpRevealed).toBe(true);
    expect(cut.trumpIndicator).toBeNull();
  });

  it("rejects an ordinary trump lead by the bidder on the first trick", () => {
    const fullHands = makeHands(4);
    const bidder = 0;
    const trumpSuit = (["hearts", "diamonds", "clubs", "spades"] as const)
      .find((suit) => fullHands[bidder]!.filter((card) => card.suit === suit).length >= 2)!;
    const bidderTrumpCards = fullHands[bidder]!.filter((card) => card.suit === trumpSuit);
    const indicator = bidderTrumpCards[0]!;
    const ordinaryTrump = bidderTrumpCards[1]!;
    const hands = fullHands.map((hand, index) =>
      index === bidder ? hand.filter((card) => card.id !== indicator.id) : hand,
    );
    const firstTrick = createTrickState(4, hands, trumpSuit, bidder, { playerIndex: bidder, card: indicator });
    expect(() => playCard(firstTrick, bidder, ordinaryTrump.id)).toThrow(/must use the trump indicator/);
  });

  it("allows the bidder to lead an ordinary trump card from the second trick", () => {
    const fullHands = makeHands(4);
    const bidder = 0;
    const trumpSuit = (["hearts", "diamonds", "clubs", "spades"] as const)
      .find((suit) => fullHands[bidder]!.filter((card) => card.suit === suit).length >= 2)!;
    const bidderTrumpCards = fullHands[bidder]!.filter((card) => card.suit === trumpSuit);
    const indicator = bidderTrumpCards[0]!;
    const ordinaryTrump = bidderTrumpCards[1]!;
    const hands = fullHands.map((hand, index) =>
      index === bidder ? hand.filter((card) => card.id !== indicator.id) : hand,
    );
    const secondTrick = createTrickState(
      4,
      hands,
      trumpSuit,
      bidder,
      { playerIndex: bidder, card: indicator },
      false,
      false,
    );

    const next = playCard(secondTrick, bidder, ordinaryTrump.id);

    expect(next.trumpRevealed).toBe(false);
    expect(next.trumpIndicator).toEqual({ playerIndex: bidder, card: indicator });
    expect(next.hands[bidder]!.some((card) => card.id === indicator.id)).toBe(false);
  });

  it("allows the bidder to lead the reserved indicator when every playable card is trump", () => {
    const fullHands = makeHands(6);
    const bidder = 0;
    const trumpSuit = "hearts";
    const trumpCards = createDeck().filter((card) => card.suit === trumpSuit);
    const indicator = trumpCards[0]!;
    const hands = fullHands.map((hand, index) => index === bidder
      ? trumpCards.slice(1, 4)
      : hand);
    const initial = createTrickState(6, hands, trumpSuit, bidder, { playerIndex: bidder, card: indicator });
    const next = playCard(initial, bidder, indicator.id);
    expect(next.trumpRevealed).toBe(true);
    expect(next.trumpIndicator).toBeNull();
    expect(next.plays[0]!.card.id).toBe(indicator.id);
  });

  it("returns the unused indicator to the bidder when another trump card reveals trump", () => {
    const fullHands = makeHands(4);
    const bidder = 0;
    const indicator = fullHands[bidder]!.find((card) => card.suit === "spades")!;
    const hands = fullHands.map((hand, index) => index === bidder ? hand.filter((card) => card.id !== indicator.id) : hand);
    const initial = createTrickState(4, hands, "spades", 1, { playerIndex: bidder, card: indicator });
    const leadCard = hands[1]!.find((card) => card.suit !== "spades")!;
    const afterLead = playCard(initial, 1, leadCard.id);
    const cutterHand = afterLead.hands[2]!.filter((card) => card.suit !== leadCard.suit);
    const adjusted = {
      ...afterLead,
      hands: afterLead.hands.map((hand, index) => index === 2 ? cutterHand : hand),
    };
    const trump = cutterHand.find((card) => card.suit === "spades")!;
    const next = playCard(adjusted, 2, trump.id);
    expect(next.trumpRevealed).toBe(true);
    expect(next.trumpIndicator).toBeNull();
    expect(next.hands[bidder]!.some((card) => card.id === indicator.id)).toBe(true);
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
    const state = createTrickState(4, makeHands(4), "spades", 0);
    expect(() => resolveTrick(state)).toThrow(/not complete/);
  });
});
