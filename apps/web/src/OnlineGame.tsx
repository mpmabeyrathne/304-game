import { useState } from "react";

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
  trick: { leaderPlayerIndex: number; plays: { playerIndex: number; card: Card | null; faceDown: boolean }[] } | null;
  completedTricks: { winnerPlayerIndex: number }[];
  score: { teamPoints: Record<0 | 1, number>; bidderTeam: 0 | 1; bidAmount: number; contractStatus: "success" | "failed" } | null;
  matchScore: Record<0 | 1, number>;
  roundHistory: { roundNumber: number; teamPoints: Record<0 | 1, number>; bidderTeam: 0 | 1; bidAmount: number; contractStatus: "success" | "failed" }[];
};
type Props = { roomCode: string; playerId: string; sessionToken: string; game: GameView | null; isHost: boolean; onExit: () => void; onGameUpdate: (game: GameView) => void };

const suitSymbols: Record<string, string> = { hearts: "♥", diamonds: "♦", clubs: "♣", spades: "♠" };
const suitNames: Record<string, string> = { hearts: "Hearts", diamonds: "Diamonds", clubs: "Clubs", spades: "Spades" };

export default function OnlineGame({ roomCode, playerId, sessionToken, game, isHost, onExit, onGameUpdate }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function act(action: string, payload: Record<string, unknown> = {}) {
    setBusy(true); setError("");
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

  if (!game) return <section className="online-game shell"><p>Loading game state…</p></section>;
  const myTurn = game.currentPlayerIndex === game.yourPlayerIndex;
  const bids = [...Array.from({ length: 11 }, (_, index) => 200 + index * 10), 304]
    .filter((amount) => !game.winningBid || (amount === 304
      ? amount > game.winningBid.amount
      : amount >= game.winningBid.amount + 10));

  return <section className="online-game shell">
    <div className="online-game-header">
      <div><div className="eyebrow">LIVE MATCH · ROOM {roomCode}</div><h1>Round {game.roundNumber}</h1><p>You're Player {game.yourPlayerIndex + 1} · Team {game.players[game.yourPlayerIndex]?.team === 0 ? "A" : "B"}</p></div>
      <button className="text-button" disabled={game.phase !== "complete" && game.phase !== "redeal"} onClick={onExit}>{game.phase === "complete" || game.phase === "redeal" ? "Leave table" : "Finish round to leave"}</button>
    </div>
    <div className="online-game-layout">
      <div className="online-table">
        <div className="online-player-strip">
          {game.players.map((player, index) => <div className={index === game.currentPlayerIndex ? "online-player active-turn" : "online-player"} key={player.id}>
            <strong>{player.name}{index === game.yourPlayerIndex ? " (You)" : ""}</strong>
            <span>Team {player.team === 0 ? "A" : "B"}{player.isHost ? " · Host" : ""} · {player.isOnline ? "Online" : "Offline"}</span>
            {index === game.currentPlayerIndex && <small>YOUR TURN</small>}
          </div>)}
        </div>
        <div className="online-trick-area">
          <div className="online-phase">{game.phase === "bidding" ? "Bidding" : game.phase === "trump-selection" ? "Choose trump" : game.phase === "playing" ? "Playing tricks" : game.phase === "complete" ? "Round complete" : "Redeal required"}</div>
          {game.trick && <div className="online-trick-cards">
            {game.trick.plays.map((play) => <div className="online-played-card" key={play.playerIndex}>
              <small>{game.players[play.playerIndex]?.name}</small>
              <strong>{play.card ? `${play.card.rank} ${suitSymbols[play.card.suit] || ""}` : "Face down"}</strong>
            </div>)}
          </div>}
          {game.phase === "playing" && <p className="online-muted">Trump: {game.trumpSuit ? suitNames[game.trumpSuit] : "Closed"} · Completed tricks: {game.completedTricks.length} / {24 / game.playerCount}</p>}
          {game.phase === "bidding" && <p className="online-muted">{game.winningBid ? `Highest bid: ${game.winningBid.amount} by ${game.players[game.winningBid.playerIndex]?.name}` : "No bids yet"}</p>}
          {game.phase === "trump-selection" && <p className="online-muted">{game.players[game.winningBid?.playerIndex ?? 0]?.name} won the bid. Select a card to set the trump suit.</p>}
        </div>
        <div className="online-hand-heading"><h2>Your cards</h2><span>{game.hand.length} cards</span></div>
        <div className="online-hand">
          {game.hand.map((card) => <button className="online-card" key={card.id} disabled={busy || !myTurn || (game.phase !== "playing" && game.phase !== "trump-selection")} onClick={() => void act(game.phase === "trump-selection" ? "trump" : "play", { cardId: card.id })}>
            <strong>{card.rank}</strong><span className={card.suit === "hearts" || card.suit === "diamonds" ? "red-suit" : ""}>{suitSymbols[card.suit]}</span><small>{suitNames[card.suit]}</small>
          </button>)}
          {game.reservedTrumpCard && <button className="online-card reserved-card" key={game.reservedTrumpCard.id} disabled={busy || !myTurn || game.phase !== "playing"} onClick={() => void act("play", { cardId: game.reservedTrumpCard?.id })}>
            <strong>{game.reservedTrumpCard.rank}</strong><span className={game.reservedTrumpCard.suit === "hearts" || game.reservedTrumpCard.suit === "diamonds" ? "red-suit" : ""}>{suitSymbols[game.reservedTrumpCard.suit]}</span><small>Trump indicator</small>
          </button>}
          {game.hand.length === 0 && !game.reservedTrumpCard && <p className="online-muted">No cards to display.</p>}
        </div>
      </div>
      <aside className="online-actions">
        <h2>Game action</h2>
        <p>{myTurn ? "It's your turn." : game.currentPlayerIndex === null ? "Waiting for the next round." : `Waiting for ${game.players[game.currentPlayerIndex]?.name}…`}</p>
        {game.phase === "bidding" && myTurn && <div className="online-bid-options">
          {bids.map((amount) => <button key={amount} disabled={busy} onClick={() => void act("bid", { amount })}>{amount}</button>)}
          <button className="secondary-button" disabled={busy} onClick={() => void act("pass")}>Pass</button>
        </div>}
        {game.phase === "trump-selection" && myTurn && <p className="online-muted">Choose one card from your hand. Its suit becomes trump.</p>}
        {game.phase === "playing" && myTurn && <p className="online-muted">Select a legal card from your hand to play.</p>}
        {game.phase === "redeal" && isHost && <button className="primary-button full-button" disabled={busy} onClick={() => void act("next-round")}>Deal again →</button>}
        <div className="online-score"><div><span>Match · Team A</span><strong>{game.matchScore[0]}</strong></div><div><span>Match · Team B</span><strong>{game.matchScore[1]}</strong></div></div>
        {game.phase === "complete" && game.score && <>
          <p className="online-muted">This round: Team A {game.score.teamPoints[0]} · Team B {game.score.teamPoints[1]}</p>
          <p className={game.score.contractStatus === "success" ? "online-success" : "online-failed"}>Contract {game.score.contractStatus === "success" ? "successful" : "failed"} · Bid {game.score.bidAmount}</p>
          {isHost && <button className="primary-button full-button" disabled={busy} onClick={() => void act("next-round")}>Next round →</button>}
        </>}
        {error && <p className="form-error">{error}</p>}
        {game.roundHistory.length > 0 && <>
          <div className="online-round-info"><span>Completed rounds</span><strong>{game.roundHistory.length}</strong><span>Last contract</span><strong>{game.roundHistory[game.roundHistory.length - 1].contractStatus}</strong></div>
          <div className="online-history">
            <h3>Round history</h3>
            {game.roundHistory.map((round) => <div className="online-history-entry" key={round.roundNumber}>
              <strong>Round {round.roundNumber}</strong>
              <span>Team A {round.teamPoints[0]} · Team B {round.teamPoints[1]}</span>
              <small>Team {round.bidderTeam === 0 ? "A" : "B"} bid {round.bidAmount} · {round.contractStatus}</small>
            </div>)}
          </div>
        </>}
        <div className="online-round-info"><span>Winning bid</span><strong>{game.winningBid ? game.winningBid.amount : "—"}</strong><span>Trump</span><strong>{game.trumpSuit ? suitNames[game.trumpSuit] : "Not revealed"}</strong><span>Round tricks</span><strong>{game.completedTricks.length}</strong></div>
      </aside>
    </div>
  </section>;
}
