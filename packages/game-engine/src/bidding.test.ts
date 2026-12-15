import { describe, expect, it } from "vitest";
import {
  createBiddingState,
  getWinningBid,
  isBiddingComplete,
  passBid,
  placeBid,
} from "./bidding.js";

describe("304 bidding", () => {
  it.each([4, 6] as const)("creates a bidding state for %i players", (playerCount) => {
    const state = createBiddingState(playerCount, 1);

    expect(state.playerCount).toBe(playerCount);
    expect(state.currentPlayerIndex).toBe(1);
    expect(state.highestBid).toBeNull();
    expect(state.status).toBe("active");
  });

  it("accepts the minimum bid and advances to the next player", () => {
    const state = placeBid(createBiddingState(4), 200);

    expect(state.highestBid).toEqual({ playerIndex: 0, amount: 200 });
    expect(state.currentPlayerIndex).toBe(1);
    expect(state.consecutivePasses).toBe(0);
  });

  it("accepts the maximum bid of 304, including after 300", () => {
    let state = placeBid(createBiddingState(4), 300);
    state = placeBid(state, 304);
    expect(state.highestBid?.amount).toBe(304);
  });

  it("rejects bids outside the allowed range or increment", () => {
    const state = createBiddingState(4);

    expect(() => placeBid(state, 190)).toThrow(/200–304/);
    expect(() => placeBid(state, 205)).toThrow(/200–304/);
    expect(() => placeBid(state, 310)).toThrow(/200–304/);
  });

  it("requires a bid to be at least 10 higher than the current bid", () => {
    const state = placeBid(createBiddingState(4), 200);

    expect(() => placeBid(state, 200)).toThrow(/at least 10 higher/);
    expect(() => placeBid(state, 209)).toThrow(/200–304/);
  });

  it("allows a player to bid after previously passing", () => {
    let state = createBiddingState(4);
    state = passBid(state); // Player 0 passes.
    state = placeBid(state, 200); // Player 1 bids.
    state = passBid(state); // Player 2 passes.
    state = passBid(state); // Player 3 passes.
    state = placeBid(state, 210); // Player 0 gets another turn and raises.

    expect(state.highestBid).toEqual({ playerIndex: 0, amount: 210 });
    expect(state.status).toBe("active");
    expect(state.consecutivePasses).toBe(0);
  });

  it("completes after every player other than the highest bidder passes", () => {
    let state = placeBid(createBiddingState(4), 220);
    state = passBid(state);
    state = passBid(state);
    state = passBid(state);

    expect(isBiddingComplete(state)).toBe(true);
    expect(getWinningBid(state)).toEqual({ playerIndex: 0, amount: 220 });
  });

  it("requires five consecutive passes to complete a six-player auction", () => {
    let state = placeBid(createBiddingState(6), 200);
    for (let i = 0; i < 5; i += 1) state = passBid(state);

    expect(isBiddingComplete(state)).toBe(true);
    expect(getWinningBid(state)?.playerIndex).toBe(0);
  });

  it("requests a redeal when everyone passes without bidding", () => {
    let state = createBiddingState(4);
    for (let i = 0; i < 4; i += 1) state = passBid(state);

    expect(state.status).toBe("redeal");
    expect(isBiddingComplete(state)).toBe(false);
    expect(getWinningBid(state)).toBeNull();
  });

  it("does not allow actions after the auction ends", () => {
    let state = placeBid(createBiddingState(4), 200);
    for (let i = 0; i < 3; i += 1) state = passBid(state);

    expect(() => passBid(state)).toThrow(/not active/);
    expect(() => placeBid(state, 210)).toThrow(/not active/);
  });
});
