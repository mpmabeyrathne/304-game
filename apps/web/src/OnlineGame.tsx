import { useEffect, useRef, useState } from "react";

type Card = { id: string; suit: string; rank: string };
type GamePlayer = { id: string; name: string; team: 0 | 1; isHost: boolean; isOnline?: boolean };
export type GameView = {
  phase: "bidding" | "trump-selection" | "playing" | "complete" | "redeal";
  roundNumber: number;
  playerCount: 4 | 6;
  yourPlayerIndex: number;
  currentPlayerIndex: number | null;
  players: GamePlayer[];
  hand: Card[];
  bidding: { currentPlayerIndex: number; highestBid: { playerIndex: number; amount: number } | null };
  winningBid: { playerIndex: number; amount: number } | null;
  trumpSuit: string | null;
  reservedTrumpCard: Card | null;
  trick: { leaderPlayerIndex: number; leadSuit: string | null; trumpRevealed: boolean; plays: { playerIndex: number; card: Card | null; faceDown: boolean }[] } | null;
  completedTricks: { winnerPlayerIndex: number; leadSuit: string | null; plays: { playerIndex: number; card: Card | null; faceDown: boolean }[] }[];
  score: { teamPoints: Record<0 | 1, number>; bidderTeam: 0 | 1; bidAmount: number; contractStatus: "success" | "failed" } | null;
  matchScore: Record<0 | 1, number>;
  roundHistory: { roundNumber: number; teamPoints: Record<0 | 1, number>; bidderTeam: 0 | 1; bidAmount: number; contractStatus: "success" | "failed" }[];
};
type Props = { roomCode: string; playerId: string; sessionToken: string; game: GameView | null; isHost: boolean; onExit: () => void; onGameUpdate: (game: GameView) => void };

const suitSymbols: Record<string, string> = { hearts: "♥", diamonds: "♦", clubs: "♣", spades: "♠" };
const suitNames: Record<string, string> = { hearts: "Hearts", diamonds: "Diamonds", clubs: "Clubs", spades: "Spades" };
const phaseNames: Record<GameView["phase"], string> = {
  bidding: "Bidding",
  "trump-selection": "Choose trump",
  playing: "Playing",
  complete: "Round complete",
  redeal: "Redeal",
};

function CardTile({ card, disabled, onClick, hint }: { card: Card; disabled: boolean; onClick: () => void; hint?: string }) {
  const red = card.suit === "hearts" || card.suit === "diamonds";
  return (
    <button type="button" className={`online-card ${red ? "is-red" : ""}`} disabled={disabled} onClick={onClick} aria-label={`${card.rank} of ${suitNames[card.suit] ?? card.suit}${hint ? `, ${hint}` : ""}`}>
      <span className="online-card-corner">{card.rank}<small>{suitSymbols[card.suit] ?? "?"}</small></span>
      <span className="online-card-suit" aria-hidden="true">{suitSymbols[card.suit] ?? "?"}</span>
      <span className="online-card-label">{hint ?? suitNames[card.suit] ?? card.suit}</span>
    </button>
  );
}

export default function OnlineGame({ roomCode, playerId, sessionToken, game, isHost, onExit, onGameUpdate }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showRecentTrick, setShowRecentTrick] = useState(false);
  const previousTrickCount = useRef(game?.completedTricks.length ?? 0);
  const revealTimer = useRef<number | null>(null);

  useEffect(() => {
    const count = game?.completedTricks.length ?? 0;
    if (count > previousTrickCount.current) {
      previousTrickCount.current = count;
      setShowRecentTrick(true);
      if (revealTimer.current !== null) window.clearTimeout(revealTimer.current);
      revealTimer.current = window.setTimeout(() => {
        setShowRecentTrick(false);
        revealTimer.current = null;
      }, 1400);
    } else if (count < previousTrickCount.current) {
      previousTrickCount.current = count;
      setShowRecentTrick(false);
    }
    return () => {
      if (revealTimer.current !== null) window.clearTimeout(revealTimer.current);
    };
  }, [game?.completedTricks.length]);

  async function act(action: string, payload: Record<string, unknown> = {}) {
    if (showRecentTrick) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/rooms/${roomCode}/game/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId, sessionToken, actionId: crypto.randomUUID(), ...payload }),
      });
      const result = await response.json() as { game?: GameView; error?: string };
      if (!response.ok) throw new Error(result.error || "Unable to update the game.");
      if (result.game) onGameUpdate(result.game);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update the game.");
    } finally {
      setBusy(false);
    }
  }

  if (!game) return <section className="online-game shell"><div className="online-loading"><span className="online-loading-mark">304</span><p>Preparing your table…</p></div></section>;

  const myTurn = game.currentPlayerIndex === game.yourPlayerIndex;
  const myPlayer = game.players[game.yourPlayerIndex];
  const currentPlayer = game.currentPlayerIndex === null ? null : game.players[game.currentPlayerIndex];
  const bids = [...Array.from({ length: 11 }, (_, index) => 200 + index * 10), 304]
    .filter((amount) => !game.winningBid || (amount === 304 ? amount > game.winningBid.amount : amount >= game.winningBid.amount + 10));
  const tricksTotal = 24 / game.playerCount;
  const recentTrick = showRecentTrick ? game.completedTricks[game.completedTricks.length - 1] ?? null : null;
  const visiblePlays = recentTrick?.plays ?? game.trick?.plays ?? [];
  const isRoundOver = game.phase === "complete" || game.phase === "redeal";
  const mustUseIndicatorToCut = Boolean(
    game.phase === "playing" &&
    myTurn &&
    game.winningBid?.playerIndex === game.yourPlayerIndex &&
    game.reservedTrumpCard &&
    game.trick?.leadSuit &&
    !game.trick.trumpRevealed &&
    game.trick.leadSuit !== game.reservedTrumpCard.suit &&
    !game.hand.some((card) => card.suit === game.trick?.leadSuit)
  );

  return (
    <section className="online-game shell">
      <header className="online-game-header">
        <div className="online-heading-main">
          <div className="online-kicker"><span className="online-live-indicator" /> LIVE MATCH <span className="online-kicker-divider">/</span> ROOM {roomCode}</div>
          <h1>Round <span>{game.roundNumber}</span></h1>
          <p>You’re playing for <strong>Team {myPlayer?.team === 0 ? "A" : "B"}</strong>. {myPlayer?.name ?? "Player"}’s seat is #{game.yourPlayerIndex + 1}.</p>
        </div>
        <div className="online-header-actions">
          <div className={`online-phase-pill phase-${game.phase}`}><span />{phaseNames[game.phase]}</div>
          <button className="online-exit-button" disabled={!isRoundOver} onClick={onExit}>{isRoundOver ? "Leave table" : "Exit after round"}</button>
        </div>
      </header>

      <div className="online-match-bar">
        <div className="online-match-team team-a-score">
          <span className="online-team-symbol">A</span><span><small>TEAM A</small><strong>{game.matchScore[0]}</strong></span>
        </div>
        <div className="online-match-center"><small>MATCH SCORE</small><span>First to win the match</span></div>
        <div className="online-match-team team-b-score">
          <span className="online-team-symbol">B</span><span><small>TEAM B</small><strong>{game.matchScore[1]}</strong></span>
        </div>
      </div>

      <div className="online-game-layout">
        <div className="online-main-column">
          <section className="online-table" aria-label="Game table">
            <div className="online-table-heading">
              <div><span className="online-section-eyebrow">THE TABLE</span><h2>Players</h2></div>
              <span className="online-player-count">{game.players.filter((player) => player.isOnline).length} / {game.playerCount} online</span>
            </div>
            <div className={`online-player-strip players-${game.playerCount}`}>
              {game.players.map((player, index) => {
                const active = index === game.currentPlayerIndex;
                const isYou = index === game.yourPlayerIndex;
                return (
                  <div className={`online-player team-${player.team === 0 ? "a" : "b"} ${active ? "active-turn" : ""} ${isYou ? "is-you" : ""}`} key={player.id}>
                    <span className="online-player-avatar">{player.name.slice(0, 1).toUpperCase()}</span>
                    <span className="online-player-details"><strong>{player.name}{isYou ? " (You)" : ""}</strong><small>Team {player.team === 0 ? "A" : "B"}{player.isHost ? " · Host" : ""}</small></span>
                    <span className={`online-player-presence ${player.isOnline ? "online" : "offline"}`}>{player.isOnline ? "Online" : "Offline"}</span>
                    {active && <span className="online-turn-tag">NOW PLAYING</span>}
                  </div>
                );
              })}
            </div>

            <div className="online-felt-table">
              <div className="online-felt-topline"><span>ROUND {game.roundNumber}</span><span>{game.completedTricks.length} / {tricksTotal} TRICKS</span></div>
              <div className="online-trick-area">
                <div className="online-table-watermark">304</div>
                {visiblePlays.length > 0 ? (
                  <div className="online-trick-cards">
                    {visiblePlays.map((play) => (
                      <div className="online-played-card" key={play.playerIndex}>
                        <small>{game.players[play.playerIndex]?.name ?? `Player ${play.playerIndex + 1}`}</small>
                        <div className={`online-played-face ${play.card && (play.card.suit === "hearts" || play.card.suit === "diamonds") ? "is-red" : ""} ${!play.card && play.faceDown ? "is-hidden" : ""}`}>
                          {play.card ? <><strong>{play.card.rank}</strong><span>{suitSymbols[play.card.suit] ?? "?"}</span></> : <span>{play.faceDown ? "304" : "?"}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="online-empty-trick"><span className="online-empty-suits">♠ ♥ ♣ ♦</span><strong>{game.phase === "bidding" ? "The table is open" : "New trick"}</strong><small>{game.phase === "bidding" ? "Place your bid to take the lead." : "Waiting for the first card."}</small></div>
                )}
              </div>
              <div className="online-felt-footer">
                <span>{game.phase === "playing" ? `Trump · ${game.trumpSuit ? suitNames[game.trumpSuit] : "Closed"}` : game.winningBid ? `Winning bid · ${game.winningBid.amount}` : "304 points on the table"}</span>
                <span>{showRecentTrick ? "Trick complete" : currentPlayer ? `${currentPlayer.name}’s turn` : phaseNames[game.phase]}</span>
              </div>
            </div>

            {game.completedTricks.length > 0 && <section className="online-trick-history">
              <div className="online-history-heading"><span className="online-section-eyebrow">TRICK HISTORY</span><h3>Completed tricks</h3></div>
              {game.completedTricks.map((completed, index) => <div className="online-history-trick" key={index}>
                <strong>Trick {index + 1} · Won by {game.players[completed.winnerPlayerIndex]?.name ?? `Player ${completed.winnerPlayerIndex + 1}`}</strong>
                <div className="online-history-cards">{completed.plays.map((play) => <span key={play.playerIndex}>
                  <small>{game.players[play.playerIndex]?.name ?? `Player ${play.playerIndex + 1}`}</small>
                  {play.card ? <b className={play.card.suit === "hearts" || play.card.suit === "diamonds" ? "is-red" : ""}>{play.card.rank}{suitSymbols[play.card.suit] ?? "?"}</b> : <b className="is-hidden">Face-down</b>}
                </span>)}</div>
              </div>)}
            </section>}
            <div className="online-hand-section">
              <div className="online-hand-heading"><div><span className="online-section-eyebrow">YOUR HAND</span><h2>Your cards <span>{game.hand.length + (game.reservedTrumpCard ? 1 : 0)}</span></h2></div><span>{myTurn ? "Your move" : "Cards hidden from other players"}</span></div>
              <div className="online-hand">
                {game.hand.map((card) => <CardTile key={card.id} card={card} disabled={busy || showRecentTrick || !myTurn || (game.phase !== "playing" && game.phase !== "trump-selection") || Boolean(mustUseIndicatorToCut && card.suit === game.reservedTrumpCard?.suit)} onClick={() => void act(game.phase === "trump-selection" ? "trump" : "play", { cardId: card.id })} />)}
                {game.reservedTrumpCard && <CardTile card={game.reservedTrumpCard} disabled={busy || showRecentTrick || !myTurn || game.phase !== "playing"} hint="Trump indicator" onClick={() => void act("play", { cardId: game.reservedTrumpCard?.id })} />}
                {game.hand.length === 0 && !game.reservedTrumpCard && <p className="online-muted">No cards remaining in your hand.</p>}
              </div>
              {game.phase === "trump-selection" && myTurn && <p className="online-hand-hint">Choose one card. Its suit will become trump for this round.</p>}
              {game.phase === "playing" && myTurn && <p className="online-hand-hint">{mustUseIndicatorToCut ? "You cannot follow suit. Use your reserved trump indicator to cut and reveal trump." : "Select a card to play. Follow the lead suit when possible."}</p>}
            </div>
          </section>
        </div>

        <aside className="online-actions">
          <div className="online-action-heading"><span className="online-section-eyebrow">YOUR NEXT MOVE</span><h2>{myTurn ? "You’re up." : "Hold your hand."}</h2></div>
          <p className="online-action-description">{myTurn ? game.phase === "bidding" ? "Choose a bid or pass. Make it count." : game.phase === "trump-selection" ? "Pick a card to decide the trump suit." : game.phase === "playing" ? "Choose a legal card from your hand." : "This round is complete." : currentPlayer ? `Waiting for ${currentPlayer.name} to play. You can follow the table below.` : "Waiting for the next round to begin."}</p>
          {game.phase === "bidding" && myTurn && <div className="online-bid-section"><div className="online-action-label">SELECT YOUR BID</div><div className="online-bid-options">{bids.map((amount) => <button key={amount} disabled={busy || showRecentTrick} onClick={() => void act("bid", { amount })}>{amount}</button>)}<button className="online-pass-button" disabled={busy || showRecentTrick} onClick={() => void act("pass")}>Pass</button></div></div>}
          {game.phase === "trump-selection" && myTurn && <div className="online-action-callout"><span>♣</span><div><strong>Choose your trump</strong><small>Tap any card in your hand to set its suit.</small></div></div>}
          {game.phase === "playing" && myTurn && <div className="online-action-callout"><span>↗</span><div><strong>Play a card</strong><small>Your playable cards are shown below the table.</small></div></div>}
          {game.phase === "redeal" && isHost && <button className="primary-button full-button" disabled={busy} onClick={() => void act("next-round")}>Deal again <span>→</span></button>}
          <div className="online-round-score">
            <div><span>TEAM A · THIS ROUND</span><strong>{game.score?.teamPoints[0] ?? "—"}</strong></div>
            <div><span>TEAM B · THIS ROUND</span><strong>{game.score?.teamPoints[1] ?? "—"}</strong></div>
          </div>
          {game.phase === "complete" && game.score && <div className="online-result-panel">
            <span className={game.score.contractStatus === "success" ? "online-success" : "online-failed"}>{game.score.contractStatus === "success" ? "✓ CONTRACT MADE" : "× CONTRACT MISSED"}</span>
            <strong>Team {game.score.bidderTeam === 0 ? "A" : "B"} bid {game.score.bidAmount}</strong>
            <small>{game.score.contractStatus === "success" ? "The bidding team made their contract." : "The defending team stopped the contract."}</small>
            {isHost && <button className="primary-button full-button" disabled={busy} onClick={() => void act("next-round")}>Next round <span>→</span></button>}
          </div>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="online-round-info"><span>Highest bid</span><strong>{game.winningBid?.amount ?? "—"}</strong><span>Trump suit</span><strong>{game.trumpSuit ? suitNames[game.trumpSuit] : "Not set"}</strong><span>Tricks played</span><strong>{game.completedTricks.length} / {tricksTotal}</strong></div>
          {game.roundHistory.length > 0 && <div className="online-history"><div className="online-history-heading"><span className="online-section-eyebrow">MATCH RECAP</span><h3>Round history</h3></div>{game.roundHistory.map((round) => <div className="online-history-entry" key={round.roundNumber}><strong>Round {round.roundNumber}</strong><span>Team A {round.teamPoints[0]} · Team B {round.teamPoints[1]}</span><small>Team {round.bidderTeam === 0 ? "A" : "B"} bid {round.bidAmount} · {round.contractStatus}</small></div>)}</div>}
        </aside>
      </div>
    </section>
  );
}
