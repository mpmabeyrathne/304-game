import { useMemo, useState } from "react";
import { PremiumCardFace, PlayerAvatar, SeatedPlayerFigure } from "./PremiumVisuals";
import {
  bidInRound,
  chooseRoundTrump,
  createRoundFlow,
  passInRound,
  playInRound,
  type Card,
  type PlayerCount,
  type RoundFlowState,
  type Suit,
} from "../../../packages/game-engine/src/index.js";

const SUIT_SYMBOL: Record<Suit, string> = {
  hearts: "♥",
  diamonds: "♦",
  clubs: "♣",
  spades: "♠",
};
const SUIT_LABEL: Record<Suit, string> = {
  hearts: "Hearts",
  diamonds: "Diamonds",
  clubs: "Clubs",
  spades: "Spades",
};
const SUIT_ORDER: Record<Suit, number> = {
  spades: 0,
  hearts: 1,
  diamonds: 2,
  clubs: 3,
};

function CardFace({ card, onClick, disabled = false, selected = false }: {
  card: Card;
  onClick?: () => void;
  disabled?: boolean;
  selected?: boolean;
}) {
  return <PremiumCardFace card={card} onClick={onClick} disabled={disabled} selected={selected} className="local-card" size={onClick ? "hand" : "table"} />;
}

function playerName(index: number): string {
  return `Player ${index + 1}`;
}

export default function LocalGame({ onExit }: { onExit: () => void }) {
  const [playerCount, setPlayerCount] = useState<PlayerCount>(4);
  const [dealer, setDealer] = useState(0);
  const [state, setState] = useState<RoundFlowState | null>(null);
  const [selectedCard, setSelectedCard] = useState<Card["id"] | null>(null);
  const [turnReady, setTurnReady] = useState(false);
  const [error, setError] = useState("");

  const teams = useMemo(
    () => Array.from({ length: playerCount }, (_, index) => (index % 2) as 0 | 1),
    [playerCount],
  );

  function startRound(nextDealer = dealer) {
    setError("");
    setSelectedCard(null);
    setTurnReady(false);
    setDealer(nextDealer);
    setState(createRoundFlow(playerCount, nextDealer, teams));
  }

  function runAction(action: () => RoundFlowState) {
    try {
      setError("");
      setSelectedCard(null);
      setTurnReady(false);
      setState(action());
    } catch (cause) {
      setTurnReady(true);
      setError(cause instanceof Error ? cause.message : "That action is not allowed.");
    }
  }

  const currentPlayer = state?.phase === "bidding"
    ? state.bidding.currentPlayerIndex
    : state?.phase === "playing"
      ? (state.currentTrick.leaderPlayerIndex + state.currentTrick.plays.length) % state.playerCount
      : state?.phase === "trump-selection"
        ? state.bidding.highestBid?.playerIndex ?? null
        : null;

  function renderSetup() {
    return <section className="local-setup">
      <div className="local-eyebrow">LOCAL PASS-AND-PLAY</div>
      <h1>Take your <span>seat.</span></h1>
      <p>Play a complete round on this device. Pass the device to the player whose turn it is.</p>
      <div className="local-setup-panel">
        <span className="local-field-label">NUMBER OF PLAYERS</span>
        <div className="local-player-options">
          <button className={playerCount === 4 ? "active" : ""} onClick={() => setPlayerCount(4)}><strong>4 Players</strong><small>2 teams · 2 players each</small></button>
          <button className={playerCount === 6 ? "active" : ""} onClick={() => setPlayerCount(6)}><strong>6 Players</strong><small>2 teams · 3 players each</small></button>
        </div>
        <span className="local-field-label">DEALER</span>
        <select value={dealer} onChange={(event) => setDealer(Number(event.target.value))}>
          {Array.from({ length: playerCount }, (_, index) => <option value={index} key={index}>{playerName(index)}</option>)}
        </select>
        <button className="local-primary" onClick={() => startRound()}>Deal cards <span>→</span></button>
      </div>
      <button className="local-back" onClick={onExit}>← Back to home</button>
    </section>;
  }

  function renderPlayers() {
    if (!state) return null;
    const active = state.phase === "playing" ? state.currentTrick : null;
    const biddingPlayer = state.phase === "bidding" ? state.bidding.currentPlayerIndex : null;
    const bidder = state.bidding.highestBid?.playerIndex;
    return <div className={`local-player-strip players-${state.playerCount}`}>
      {Array.from({ length: state.playerCount }, (_, index) => {
        const isTurn = index === currentPlayer;
        const isBidder = index === bidder;
        const count = active ? active.hands[index]?.length ?? 0 : state.initialDeal.hands[index]?.length ?? 0;
        return <div className={`local-player-chip ${isTurn ? "turn" : ""} ${teams[index] === 0 ? "team-a" : "team-b"}`} data-seat={`seat-${index}`} key={index}>
          <span className="local-player-avatar"><PlayerAvatar name={playerName(index)} team={teams[index]} /></span>{index !== currentPlayer && <span className="opponent-card-fan" aria-label={`${count} cards`}>{Array.from({ length: Math.min(count, 5) }, (_, cardIndex) => <i key={cardIndex} />)}</span>}<SeatedPlayerFigure team={teams[index]} />
          <span><strong>{playerName(index)}</strong><small>Team {teams[index] === 0 ? "A" : "B"}{isBidder ? " · Bidder" : ""}</small></span>
          {isTurn && <em>{biddingPlayer !== null ? "Bidding" : "Playing"}</em>}
          <small className="local-card-count">{count} cards</small>
        </div>;
      })}
    </div>;
  }

  function renderBidding() {
    if (!state || state.phase !== "bidding") return null;
    const bid = state.bidding.highestBid;
    const current = state.bidding.currentPlayerIndex;
    const minimum = bid ? Math.min(304, bid.amount + 10) : 200;
    const bids = Array.from({ length: Math.max(0, Math.floor((300 - minimum) / 10) + 1) }, (_, index) => minimum + index * 10).filter((amount) => amount <= 300);
    if (minimum <= 304) bids.push(304);
    return <section className="local-action-panel">
      <div className="local-eyebrow">BIDDING · PLAYER {current + 1}'S TURN</div>
      <h2>{playerName(current)}, place your bid</h2>
      <p>{bid ? `Current highest bid: ${bid.amount} by ${playerName(bid.playerIndex)}` : "The minimum bid is 200 points."}</p>
      <div className="local-bid-grid">{bids.map((amount) => <button key={amount} onClick={() => runAction(() => bidInRound(state, amount))}>{amount}</button>)}</div>
      <button className="local-secondary" onClick={() => runAction(() => passInRound(state))}>Pass</button>
    </section>;
  }

  function renderTrumpSelection() {
    if (!state || state.phase !== "trump-selection") return null;
    const bidder = state.bidding.highestBid?.playerIndex ?? 0;
    const hand = state.initialDeal.hands[bidder] ?? [];
    return <section className="local-action-panel">
      <div className="local-eyebrow">TRUMP SELECTION</div>
      <h2>{playerName(bidder)}, choose the trump indicator</h2>
      <p>Select one card from your initial hand. Its suit becomes trump.</p>
      <div className="local-hand">{hand.map((card) => <CardFace key={card.id} card={card} onClick={() => runAction(() => chooseRoundTrump(state, bidder, card.id))} />)}</div>
    </section>;
  }

  function renderPlaying() {
    if (!state || state.phase !== "playing") return null;
    const trick = state.currentTrick;
    const player = (trick.leaderPlayerIndex + trick.plays.length) % state.playerCount;
    const hand = trick.hands[player] ?? [];
    const indicator = trick.trumpIndicator?.playerIndex === player ? trick.trumpIndicator.card : null;
    const cards = [...hand, ...(indicator ? [indicator] : [])].sort((a, b) => SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit]);
    const trickCompleteCount = state.completedTricks.length;
    return <>
      <section className="local-table">
        <div className="local-table-topline"><span>TRICK {trickCompleteCount + 1} / {24 / state.playerCount}</span><span>{trick.trumpRevealed ? `TRUMP · ${SUIT_LABEL[state.round.trumpSuit].toUpperCase()}` : "TRUMP · CLOSED"}</span></div>
        {trick.trumpRevealed && <div className="trump-reveal-panel">
          <div className="trump-reveal-suit"><span className="trump-reveal-label">TRUMP SUIT</span><strong>{SUIT_SYMBOL[state.round.trumpSuit]} {SUIT_LABEL[state.round.trumpSuit]}</strong></div>
          <div className="trump-reveal-indicator"><span className="trump-reveal-label">WINNING BIDDER’S FACE-DOWN CARD</span><CardFace card={state.round.trumpIndicator.card} /></div>
        </div>}
        <div className="local-trick-area">
          {Array.from({ length: state.playerCount }, (_, index) => {
            const play = trick.plays.find((entry) => entry.playerIndex === index);
            return <div className={`local-play-slot slot-${index}`} key={index}>
              <small>{playerName(index)}</small>
              {play ? <CardFace card={play.card} /> : <div className="local-empty-slot">—</div>}
            </div>;
          })}
          {trick.plays.length === 0 && <div className="local-table-center">304</div>}
        </div>
        <div className="local-trick-meta"><span>Lead: {trick.leadSuit ? SUIT_LABEL[trick.leadSuit] : "Waiting"}</span><span>Completed tricks: {trickCompleteCount}</span></div>
      </section>
      {state.completedTricks.length > 0 && <section className="local-action-panel local-trick-history">
        <div className="local-eyebrow">TRICK HISTORY</div><h2>Completed tricks</h2>
        {state.completedTricks.map((completed, index) => <div className="local-history-trick" key={index}>
          <strong>Trick {index + 1} · Won by {playerName(completed.winnerPlayerIndex)}</strong>
          <div className="local-history-cards">{completed.plays.map((play) => <span key={play.playerIndex}><small>{playerName(play.playerIndex)}</small><b className={play.card.suit === "hearts" || play.card.suit === "diamonds" ? "red" : ""}>{play.card.rank}{SUIT_SYMBOL[play.card.suit]}</b></span>)}</div>
        </div>)}
      </section>}
      <section className="local-action-panel">
        <div className="local-eyebrow">PLAYER {player + 1}'S TURN</div>
        <h2>{playerName(player)}, play a card</h2>
        <p>{trick.leadSuit ? `Follow ${SUIT_LABEL[trick.leadSuit]} if you can.` : "Choose a card to lead the trick."} {indicator ? "Your trump indicator is also available." : ""}</p>
        <div className="local-hand">{cards.map((card) => <CardFace key={card.id} card={card} selected={selectedCard === card.id} onClick={() => setSelectedCard(card.id)} />)}</div>
        <button className="local-primary" disabled={!selectedCard} onClick={() => {
          if (selectedCard) runAction(() => playInRound(state, player, selectedCard));
        }}>Play selected card <span>→</span></button>
      </section>
    </>;
  }

  function renderComplete() {
    if (!state || state.phase !== "complete") return null;
    const score = state.score;
    const winningTeam = score.teamPoints[0] === score.teamPoints[1] ? null : score.teamPoints[0] > score.teamPoints[1] ? 0 : 1;
    return <>{state.completedTricks.length > 0 && <section className="local-action-panel local-trick-history">
        <div className="local-eyebrow">TRICK HISTORY</div><h2>Completed tricks</h2>
        {state.completedTricks.map((completed, index) => <div className="local-history-trick" key={index}>
          <strong>Trick {index + 1} · Won by {playerName(completed.winnerPlayerIndex)}</strong>
          <div className="local-history-cards">{completed.plays.map((play) => <span key={play.playerIndex}><small>{playerName(play.playerIndex)}</small><b className={play.card.suit === "hearts" || play.card.suit === "diamonds" ? "red" : ""}>{play.card.rank}{SUIT_SYMBOL[play.card.suit]}</b></span>)}</div>
        </div>)}
      </section>}
    <section className="local-action-panel local-result">
      <div className="local-eyebrow">ROUND COMPLETE</div>
      <h2>{score.contractStatus === "success" ? "Contract made." : "Contract defeated."}</h2>
      <p>Team {score.bidderTeam === 0 ? "A" : "B"} bid {score.bidAmount}. They scored {score.bidderTeamPoints} points.</p>
      <div className="local-score-grid">
        <div><small>TEAM A</small><strong>{score.teamPoints[0]}</strong>{winningTeam === 0 && <em>Round winner</em>}</div>
        <div><small>TEAM B</small><strong>{score.teamPoints[1]}</strong>{winningTeam === 1 && <em>Round winner</em>}</div>
      </div>
      <div className={score.contractStatus === "success" ? "local-contract success" : "local-contract failed"}>Bidder's contract: {score.contractStatus.toUpperCase()}</div>
      <button className="local-primary" onClick={() => startRound((dealer + 1) % playerCount)}>Next round <span>→</span></button>
      <button className="local-secondary" onClick={onExit}>Back to home</button>
    </section></>;
  }

  if (!state) return renderSetup();

  return <div className="local-game-shell">
    <header className="local-game-header">
      <button className="local-brand" onClick={onExit}><span>304</span> SRI LANKAN 304</button>
      <div><span className="local-live-dot" /> LOCAL GAME · PASS THE DEVICE</div>
      <button className="local-back" onClick={onExit}>Exit game</button>
    </header>
    <div className="local-game-content">
      <div className="local-game-heading"><div><div className="local-eyebrow">THE TABLE IS LIVE</div><h1>Sri Lankan <span>304</span></h1></div><button className="local-secondary" onClick={() => startRound()}>Restart round</button></div>
      <div className={`premium-game-scene players-${state?.playerCount ?? 4}`}>{renderPlayers()}
      {currentPlayer !== null && !turnReady ? <section className="local-action-panel local-pass-screen"><div className="local-eyebrow">PASS THE DEVICE</div><h2>Hand over to {playerName(currentPlayer)}</h2><p>Make sure the previous player cannot see your cards. Continue when you are ready.</p><button className="local-primary" onClick={() => setTurnReady(true)}>I'm ready — show my turn <span>→</span></button></section> : <>
        {state.phase === "bidding" && renderBidding()}
        {state.phase === "trump-selection" && renderTrumpSelection()}
        {state.phase === "playing" && renderPlaying()}
        {state.phase === "complete" && renderComplete()}
        {state.phase === "redeal" && <section className="local-action-panel"><div className="local-eyebrow">ALL PLAYERS PASSED</div><h2>Redeal the cards</h2><p>No bid was placed. Start a fresh deal.</p><button className="local-primary" onClick={() => startRound()}>Deal again <span>→</span></button></section>}
      </>}</div>
      {error && <p className="local-error" role="alert">{error}</p>}
      <footer className="local-footer"><span>24 cards · 304 total points</span><span>4-player and 6-player rules</span></footer>
    </div>
  </div>;
}
