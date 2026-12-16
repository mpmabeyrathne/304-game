import { useEffect, useMemo, useState } from "react";
import { PremiumCardBack, PremiumCardFace, PlayerAvatar, SeatedPlayerFigure } from "./PremiumVisuals";
import {
  bidInRound, chooseRoundTrump, createRoundFlow, passInRound, playInRound,
  CARD_POINTS, RANK_STRENGTH, type Card, type PlayerCount, type RoundFlowState, type Suit, type TrickResult,
} from "../../../packages/game-engine/src/index.js";

const SUITS: Suit[] = ["spades", "hearts", "diamonds", "clubs"];
const SYMBOL: Record<Suit, string> = { spades: "♠", hearts: "♥", diamonds: "♦", clubs: "♣" };
const LABEL: Record<Suit, string> = { spades: "Spades", hearts: "Hearts", diamonds: "Diamonds", clubs: "Clubs" };
const BOT_NAMES = ["You", "Alex", "Maya", "Noah", "Zara", "Leo"];
const name = (index: number) => BOT_NAMES[index] ?? `Bot ${index + 1}`;

function CardFace({ card, onClick, disabled = false }: { card: Card; onClick?: () => void; disabled?: boolean }) {
  return <PremiumCardFace card={card} onClick={onClick} disabled={disabled} className="local-card" size={onClick ? "hand" : "table"} />;
}

function CardBack() {
  return <PremiumCardBack className="local-card played-card" size="table" />;
}

function botStrength(hand: readonly Card[]) {
  const cardStrength = hand.reduce(
    (sum, card) => sum + RANK_STRENGTH[card.rank] * 4 + CARD_POINTS[card.rank] / 3,
    0,
  );
  const longestSuit = Math.max(...SUITS.map((suit) => hand.filter((card) => card.suit === suit).length));
  return cardStrength + Math.max(0, longestSuit - 1) * 7;
}

function botCard(state: Extract<RoundFlowState, { phase: "playing" }>, player: number): Card["id"] {
  const trick = state.currentTrick;
  const hand = trick.hands[player] ?? [];
  const indicator = trick.trumpIndicator?.playerIndex === player ? trick.trumpIndicator.card : null;
  const canFollow = Boolean(trick.leadSuit && hand.some((card) => card.suit === trick.leadSuit));
  let legal = hand.filter((card) => !canFollow || card.suit === trick.leadSuit);
  if (indicator && !trick.trumpRevealed && trick.isFirstTrick && trick.leadSuit === null) {
    // The bidder cannot lead an ordinary trump card on the first trick.
    // If no non-trump card remains, the reserved indicator is the forced lead.
    const nonTrumpLeads = legal.filter((card) => card.suit !== trick.trumpSuit);
    if (nonTrumpLeads.length === 0) return indicator.id;
    legal = nonTrumpLeads;
  }
  if (indicator && trick.leadSuit && trick.leadSuit !== trick.trumpSuit && !canFollow) {
    // The bidder must use the reserved indicator when cutting before trump is revealed.
    return indicator.id;
  }
  if (!legal.length) return hand[0]!.id;
  const value = (card: Card) => RANK_STRENGTH[card.rank] * 10 + CARD_POINTS[card.rank] / 10;
  const winner = trick.plays.reduce<typeof trick.plays[number] | null>((best, play) => {
    if (!best) return play;
    const a = play.card.suit === state.round.trumpSuit;
    const b = best.card.suit === state.round.trumpSuit;
    if (a !== b) return a ? play : best;
    if (play.card.suit !== best.card.suit) return best;
    return value(play.card) > value(best.card) ? play : best;
  }, null);
  const partnerWinning = winner !== null && winner.playerIndex % 2 === player % 2;
  if (partnerWinning || !winner) return [...legal].sort((a, b) => value(a) - value(b))[0]!.id;
  const winningCards = legal.filter((card) => {
    const a = card.suit === state.round.trumpSuit;
    const b = winner.card.suit === state.round.trumpSuit;
    if (a !== b) return a;
    return card.suit === winner.card.suit && value(card) > value(winner.card);
  });
  return [...(winningCards.length ? winningCards : legal)].sort((a, b) => value(a) - value(b))[0]!.id;
}

export default function BotGame({ onExit }: { onExit: () => void }) {
  const [playerCount, setPlayerCount] = useState<PlayerCount>(4);
  const [dealer, setDealer] = useState(0);
  const [state, setState] = useState<RoundFlowState | null>(null);
  const [selectedCard, setSelectedCard] = useState<Card["id"] | null>(null);
  const [error, setError] = useState("");
  const [recentTrick, setRecentTrick] = useState<TrickResult | null>(null);
  const teams = useMemo(() => Array.from({ length: playerCount }, (_, i) => (i % 2) as 0 | 1), [playerCount]);
  const currentPlayer = recentTrick ? null : state?.phase === "bidding" ? state.bidding.currentPlayerIndex
    : state?.phase === "trump-selection" ? state.bidding.highestBid?.playerIndex ?? null
    : state?.phase === "playing" ? (state.currentTrick.leaderPlayerIndex + state.currentTrick.plays.length) % state.playerCount
    : null;

  function deal(nextDealer = dealer) {
    setDealer(nextDealer);
    setSelectedCard(null);
    setError("");
    setRecentTrick(null);
    setState(createRoundFlow(playerCount, nextDealer, teams));
  }
  function humanAction(action: () => RoundFlowState) {
    try {
      setError("");
      setSelectedCard(null);
      const next = action();
      if (state?.phase === "playing" && state.currentTrick.plays.length + 1 === state.playerCount &&
          (next.phase === "playing" || next.phase === "complete")) {
        setRecentTrick(next.completedTricks[next.completedTricks.length - 1] ?? null);
      }
      setState(next);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "That move is not allowed."); }
  }

  useEffect(() => {
    if (!recentTrick) return;
    const timer = window.setTimeout(() => setRecentTrick(null), 1400);
    return () => window.clearTimeout(timer);
  }, [recentTrick]);

  useEffect(() => {
    if (!state || recentTrick || currentPlayer === null || currentPlayer === 0) return;
    const timer = window.setTimeout(() => {
      try {
        if (state.phase === "bidding") {
          const player = state.bidding.currentPlayerIndex;
          const highest = state.bidding.highestBid;
          const partnerHasBid = highest !== null && highest.playerIndex % 2 === player % 2;
          const strength = botStrength(state.initialDeal.hands[player] ?? []);
          const threshold = playerCount === 4 ? 30 : 20;
          const minimum = highest ? highest.amount + 10 : 200;
          const desired = Math.min(304, 200 + Math.floor(Math.max(0, strength - threshold) / 4) * 10);
          setState(partnerHasBid || strength < threshold || desired < minimum ? passInRound(state) : bidInRound(state, Math.max(minimum, desired)));
        } else if (state.phase === "trump-selection") {
          const bidder = state.bidding.highestBid?.playerIndex ?? 0;
          const hand = state.initialDeal.hands[bidder] ?? [];
          const ranked = SUITS.map((suit) => {
            const cards = hand.filter((card) => card.suit === suit);
            return { cards, score: cards.length * 12 + cards.reduce((sum, card) => sum + RANK_STRENGTH[card.rank], 0) };
          }).sort((a, b) => b.score - a.score);
          const card = ranked[0]?.cards.slice().sort((a, b) => RANK_STRENGTH[a.rank] - RANK_STRENGTH[b.rank])[0];
          if (!card) throw new Error("Bot could not select a trump card.");
          setState(chooseRoundTrump(state, bidder, card.id));
        } else if (state.phase === "playing") {
          const player = (state.currentTrick.leaderPlayerIndex + state.currentTrick.plays.length) % state.playerCount;
          const next = playInRound(state, player, botCard(state, player));
          if (next.completedTricks.length > state.completedTricks.length) {
            setRecentTrick(next.completedTricks[next.completedTricks.length - 1] ?? null);
          }
          setState(next);
        }
        setSelectedCard(null);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Bot action failed.");
      }
    }, 650);
    return () => window.clearTimeout(timer);
  }, [state, currentPlayer, playerCount]);

  if (!state) return <div className="local-game-shell"><header className="local-game-header"><button className="local-brand" onClick={onExit}><span>304</span> SRI LANKAN 304</button><span>BOT MATCH SETUP</span><button className="local-back" onClick={onExit}>Back</button></header><main className="local-game-content"><section className="local-setup"><div className="local-eyebrow">SINGLE PLAYER · VS BOTS</div><h1>Your table. <span>Your match.</span></h1><p>Play as Player 1. AI bots will fill the remaining seats, bid, choose trump and play their cards automatically.</p><div className="local-setup-panel"><span className="local-field-label">MATCH SIZE</span><div className="local-player-options"><button className={playerCount === 4 ? "active" : ""} onClick={() => setPlayerCount(4)}><strong>4 Players</strong><small>2 teams · 3 bots</small></button><button className={playerCount === 6 ? "active" : ""} onClick={() => setPlayerCount(6)}><strong>6 Players</strong><small>2 teams · 5 bots</small></button></div><span className="local-field-label">DEALER</span><select value={dealer} onChange={(event) => setDealer(Number(event.target.value))}>{Array.from({ length: playerCount }, (_, i) => <option key={i} value={i}>{name(i)}</option>)}</select><button className="local-primary" onClick={() => deal()}>Start bot match <span>→</span></button></div><button className="local-back" onClick={onExit}>← Back to home</button></section></main></div>;

  const bidder = state.bidding.highestBid?.playerIndex;
  const trick = state.phase === "playing" ? state.currentTrick : null;
  const cards = trick ? [...(trick.hands[0] ?? []), ...(trick.trumpIndicator?.playerIndex === 0 ? [trick.trumpIndicator.card] : [])] : [];
  const mustUseIndicatorToCut = Boolean(
    trick && !trick.trumpRevealed &&
    trick.trumpIndicator?.playerIndex === 0 &&
    trick.leadSuit !== null &&
    trick.leadSuit !== trick.trumpSuit &&
    !(trick.hands[0] ?? []).some((card) => card.suit === trick.leadSuit)
  );
  const firstTrickBidderLead = Boolean(
    trick && !trick.trumpRevealed && trick.isFirstTrick &&
    trick.trumpIndicator?.playerIndex === 0 && trick.leadSuit === null
  );
  const hasNonTrumpLead = Boolean(
    firstTrickBidderLead && (trick?.hands[0] ?? []).some((card) => card.suit !== trick?.trumpSuit)
  );
  const mustLeadIndicator = Boolean(firstTrickBidderLead && !hasNonTrumpLead);
  const botTurn = currentPlayer !== null && currentPlayer !== 0;
  const trickCount = state.phase === "playing" || state.phase === "complete" ? state.completedTricks.length : 0;
  const visiblePlays = recentTrick?.plays ?? trick?.plays ?? [];
  const trumpRevealed = state.phase === "playing" ? state.currentTrick.trumpRevealed : state.phase === "complete";
  const historyTrumpRevealed = state.phase === "playing" ? state.currentTrick.trumpRevealed : true;
  const currentTrumpSuit = state.phase === "playing" ? state.round.trumpSuit : recentTrick?.trumpSuit ?? null;
  const revealedIndicator = state.phase === "playing" || state.phase === "complete"
    ? state.round.trumpIndicator.card
    : null;

  return <div className="local-game-shell"><header className="local-game-header"><button className="local-brand" onClick={onExit}><span>304</span> SRI LANKAN 304</button><div><span className="local-live-dot" /> BOT MATCH · YOU VS AI</div><button className="local-back" onClick={onExit}>Exit match</button></header><main className="local-game-content"><div className="local-game-heading"><div><div className="local-eyebrow">ROUND IN PROGRESS</div><h1>Sri Lankan <span>304</span></h1></div><button className="local-secondary" onClick={() => deal()}>Restart round</button></div>
    <div className={`premium-game-scene players-${playerCount}`}>
    <div className={`local-player-strip players-${playerCount}`}>{Array.from({ length: playerCount }, (_, i) => { const count = trick ? trick.hands[i]?.length ?? 0 : state.initialDeal.hands[i]?.length ?? 0; return <div key={i} className={`local-player-chip ${i === currentPlayer ? "turn" : ""} ${teams[i] === 0 ? "team-a" : "team-b"}`} data-seat={`seat-${i}`}><span className="local-player-avatar"><PlayerAvatar name={name(i)} team={teams[i]} /></span>{i !== 0 && <span className="opponent-card-fan" aria-label={`${count} cards`}>{Array.from({ length: Math.min(count, 5) }, (_, cardIndex) => <i key={cardIndex} />)}</span>}<SeatedPlayerFigure team={teams[i]} /><span><strong>{name(i)}</strong><small className={`local-team-badge team-badge-${teams[i] === 0 ? "a" : "b"}`}>TEAM {teams[i] === 0 ? "A" : "B"}{i === bidder ? " · BIDDER" : ""}</small></span>{i === currentPlayer && <em>{state.phase === "bidding" ? "Bidding" : state.phase === "trump-selection" ? "Trump" : "Playing"}</em>}<small className="local-card-count">{count} cards</small></div>; })}</div>
    {state.phase === "bidding" && <section className="local-action-panel"><div className="local-eyebrow">BIDDING · {name(state.bidding.currentPlayerIndex).toUpperCase()}</div><div className="local-hand" aria-label="Your initial cards">{(state.initialDeal.hands[0] ?? []).map((card) => <CardFace key={card.id} card={card} />)}</div>{botTurn ? <><h2>{name(currentPlayer!)} is thinking…</h2><p>Your initial cards stay visible while the bots complete their bids.</p><span className="local-thinking-dots">● ● ●</span></> : <><h2>Your turn to bid</h2><p>Review your initial cards before placing your bid. {state.bidding.highestBid ? `Highest bid: ${state.bidding.highestBid.amount} by ${name(state.bidding.highestBid.playerIndex)}` : "Minimum bid is 200 points."}</p><div className="local-bid-grid">{Array.from({ length: Math.max(0, Math.floor((300 - (state.bidding.highestBid ? state.bidding.highestBid.amount + 10 : 200)) / 10) + 1) }, (_, i) => (state.bidding.highestBid ? state.bidding.highestBid.amount + 10 : 200) + i * 10).filter((v) => v <= 300).concat((state.bidding.highestBid?.amount ?? 190) < 304 ? [304] : []).map((amount) => <button key={amount} onClick={() => humanAction(() => bidInRound(state, amount))}>{amount}</button>)}</div><button className="local-secondary" onClick={() => humanAction(() => passInRound(state))}>Pass</button></>}</section>}
    {state.phase === "trump-selection" && <section className="local-action-panel"><div className="local-eyebrow">TRUMP SELECTION</div>{botTurn ? <><h2>{name(currentPlayer!)} is choosing trump…</h2><p>Bot is checking its strongest suit.</p><span className="local-thinking-dots">● ● ●</span></> : <><h2>Choose your trump indicator</h2><p>Select one card. Its suit becomes trump for the round.</p><div className="local-hand">{(state.initialDeal.hands[0] ?? []).map((card) => <CardFace key={card.id} card={card} onClick={() => humanAction(() => chooseRoundTrump(state, 0, card.id))} />)}</div></>}</section>}
    {(state.phase === "playing" || recentTrick) && <><section className="local-table"><div className="local-table-topline"><span>TRICK {recentTrick ? trickCount : trickCount + 1} / {24 / playerCount}</span><span>{trumpRevealed && currentTrumpSuit ? `TRUMP · ${LABEL[currentTrumpSuit].toUpperCase()}` : "TRUMP · CLOSED"}</span></div>
        {trumpRevealed && revealedIndicator && <div className="trump-reveal-panel">
          <div className="trump-reveal-suit"><span className="trump-reveal-label">TRUMP SUIT</span><strong>{SYMBOL[currentTrumpSuit!]} {LABEL[currentTrumpSuit!]}</strong></div>
          <div className="trump-reveal-indicator"><span className="trump-reveal-label">WINNING BIDDER’S FACE-DOWN CARD</span><CardFace card={revealedIndicator} /></div>
        </div>}<div className="local-trick-area">{Array.from({ length: playerCount }, (_, i) => { const play = visiblePlays.find((entry) => entry.playerIndex === i); return <div className={`local-play-slot slot-${i}`} key={i}><small>{name(i)}</small>{play ? (play.faceDown && !trumpRevealed ? <CardBack /> : <CardFace card={play.card} />) : <div className="local-empty-slot">—</div>}</div>; })}{visiblePlays.length === 0 && <div className="local-table-center">304</div>}</div><div className="local-trick-meta"><span>Lead: {recentTrick?.leadSuit ? LABEL[recentTrick.leadSuit] : trick?.leadSuit ? LABEL[trick.leadSuit] : "Waiting"}</span><span>Completed tricks: {trickCount}</span></div></section>{recentTrick ? <section className="local-action-panel"><div className="local-eyebrow">TRICK COMPLETE</div><h2>Trick won by {name(recentTrick.winnerPlayerIndex)}</h2><p>Next turn starts shortly…</p></section> : state.phase === "playing" ? <section className="local-action-panel"><div className="local-eyebrow">PLAYING · {name(currentPlayer ?? 0).toUpperCase()}</div>{botTurn ? <><h2>{name(currentPlayer!)} is choosing a card…</h2><p>Bot is following suit and deciding its move.</p><span className="local-thinking-dots">● ● ●</span></> : <><h2>Your turn — play a card</h2><p>{mustUseIndicatorToCut ? "You cannot follow suit. Use your reserved trump indicator to cut and reveal trump." : mustLeadIndicator ? "All your playable cards are trump. Lead with your reserved trump indicator." : hasNonTrumpLead ? "On the first trick, lead a non-trump card. Keep the trump indicator reserved." : state.currentTrick.leadSuit ? `Follow ${LABEL[state.currentTrick.leadSuit]} if possible.` : "Choose a card to lead the trick."}</p><div className="local-hand">{cards.map((card) => <CardFace key={card.id} card={card} onClick={() => setSelectedCard(card.id)} disabled={botTurn || Boolean((mustUseIndicatorToCut || hasNonTrumpLead || mustLeadIndicator) && card.suit === trick?.trumpSuit && card.id !== trick?.trumpIndicator?.card.id)} />)}</div><button className="local-primary" disabled={!selectedCard} onClick={() => { if (selectedCard) humanAction(() => playInRound(state, 0, selectedCard)); }}>Play selected card <span>→</span></button></>}</section> : null}</>}
    </div>
    {(state.phase === "playing" || state.phase === "complete") && state.completedTricks.length > 0 && <section className="local-action-panel local-trick-history">
      <div className="local-eyebrow">TRICK HISTORY</div><h2>Completed tricks</h2>
      {state.completedTricks.map((completed, index) => <div className="local-history-trick" key={index}>
        <strong>Trick {index + 1} · Won by {name(completed.winnerPlayerIndex)}</strong>
        <div className="local-history-cards">{completed.plays.map((play) => <span key={play.playerIndex}><small>{name(play.playerIndex)}</small><b className={`${play.card.suit === "hearts" || play.card.suit === "diamonds" ? "red" : ""} ${play.faceDown && !historyTrumpRevealed ? "is-hidden" : ""}`}>{play.faceDown && !historyTrumpRevealed ? "304" : `${play.card.rank}${SYMBOL[play.card.suit]}`}</b></span>)}</div>
      </div>)}
    </section>}
    {state.phase === "complete" && !recentTrick && <section className="local-action-panel local-result"><div className="local-eyebrow">ROUND COMPLETE</div><h2>{state.score.contractStatus === "success" ? "Contract made." : "Contract defeated."}</h2><p>Team {state.score.bidderTeam === 0 ? "A" : "B"} bid {state.score.bidAmount} · {state.score.contractStatus.toUpperCase()}</p><div className="local-score-grid"><div><small>TEAM A</small><strong>{state.score.teamPoints[0]}</strong></div><div><small>TEAM B</small><strong>{state.score.teamPoints[1]}</strong></div></div><button className="local-primary" onClick={() => deal((dealer + 1) % playerCount)}>Next round <span>→</span></button><button className="local-secondary" onClick={onExit}>Back home</button></section>}
    {state.phase === "redeal" && <section className="local-action-panel"><div className="local-eyebrow">ALL PLAYERS PASSED</div><h2>No bid — deal again</h2><p>Every player passed. The dealer stays the same.</p><button className="local-primary" onClick={() => deal()}>Deal again <span>→</span></button></section>}
    {error && <p className="local-error" role="alert">{error}</p>}<footer className="local-footer"><span>24 cards · 304 total points</span><span>{playerCount} players · You + {playerCount - 1} bots</span></footer></main></div>;
}
