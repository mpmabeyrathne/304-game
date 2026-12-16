import { useEffect, useMemo, useState } from "react";
import LocalGame from "./LocalGame";
import BotGame from "./BotGame";
import OnlineGame, { type GameView } from "./OnlineGame";
type Screen = "home" | "create" | "join" | "lobby" | "game" | "local" | "bot";
type Player = { id: string; name: string; team: 0 | 1; ready: boolean; isHost: boolean; isOnline?: boolean };
type Room = { code: string; playerCount: 4 | 6; hostPlayerId: string; players: Player[] };
type RoomResponse = { room: Room; playerId: string; sessionToken: string };
const API = "/api";
const SESSION_KEY = "sri-lankan-304-session";
type SavedSession = { roomCode: string; playerId: string; playerName: string; sessionToken: string };
async function request<T>(path: string, body?: unknown): Promise<T> {
  let payload = body;
  if (body && typeof body === "object" && "playerId" in body) {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      const session = raw ? JSON.parse(raw) as SavedSession : null;
      if (session?.sessionToken) payload = { ...body, sessionToken: session.sessionToken };
    } catch { /* Invalid local session is handled by reconnect. */ }
  }
  const response = await fetch(`${API}${path}`, { method: body === undefined ? "GET" : "POST", headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(payload) });
  const data = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}
function App() {
  const [screen, setScreen] = useState<Screen>("home");
  const [playerName, setPlayerName] = useState("");
  const [roomCodeInput, setRoomCodeInput] = useState("");
  const [room, setRoom] = useState<Room | null>(null);
  const [game, setGame] = useState<GameView | null>(null);
  const [playerId, setPlayerId] = useState("");
  const [sessionToken, setSessionToken] = useState("");
  const [playerCount, setPlayerCount] = useState<4 | 6>(4);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const displayName = playerName.trim();
  useEffect(() => {
    let session: SavedSession | null = null;
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (raw) session = JSON.parse(raw) as SavedSession;
    } catch { localStorage.removeItem(SESSION_KEY); }
    const savedSession = session;
    if (!savedSession?.roomCode || !savedSession.playerId || !savedSession.sessionToken) { localStorage.removeItem(SESSION_KEY); return; }
    setSessionToken(savedSession.sessionToken);
    void request<{ room: Room; playerId: string; game: GameView | null }>(`/rooms/${savedSession.roomCode}/reconnect`, { playerId: savedSession.playerId })
      .then((result) => {
        setPlayerName(savedSession.playerName || "");
        setRoom(result.room);
        setPlayerId(result.playerId);
        setGame(result.game);
        setScreen(result.game ? "game" : "lobby");
      })
      .catch(() => localStorage.removeItem(SESSION_KEY));
  }, []);
  useEffect(() => {
    if ((screen !== "lobby" && screen !== "game") || !room || !playerId) return;
    const events = new EventSource(`${API}/rooms/${room.code}/events?playerId=${encodeURIComponent(playerId)}&sessionToken=${encodeURIComponent(sessionToken)}`);
    events.onopen = () => setError("");
    events.addEventListener("room", (event) => setRoom(JSON.parse((event as MessageEvent<string>).data) as Room));
    events.addEventListener("game", (event) => { setGame(JSON.parse((event as MessageEvent<string>).data) as GameView); setScreen("game"); });
    events.addEventListener("room-closed", () => {
      events.close();
      localStorage.removeItem(SESSION_KEY);
      setRoom(null); setGame(null); setPlayerId(""); setSessionToken("");
      setScreen("home");
      setError("This room has closed because it became inactive.");
    });
    events.onerror = () => setError("Connection interrupted. Reconnecting to the room…");
    return () => events.close();
  }, [screen, room?.code, playerId, sessionToken]);
  async function createRoom() {
    if (!displayName) { setError("Please enter your display name."); return; }
    setLoading(true); setError("");
    try { const result = await request<RoomResponse>("/rooms", { name: displayName, playerCount }); setRoom(result.room); setPlayerId(result.playerId); setSessionToken(result.sessionToken); localStorage.setItem(SESSION_KEY, JSON.stringify({ roomCode: result.room.code, playerId: result.playerId, playerName: displayName, sessionToken: result.sessionToken })); setScreen("lobby"); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to create room."); } finally { setLoading(false); }
  }
  async function joinRoom() {
    if (!displayName) { setError("Please enter your display name."); return; }
    const code = roomCodeInput.trim().toUpperCase();
    if (code.length !== 6) { setError("Enter a valid six-character room code."); return; }
    setLoading(true); setError("");
    try { const result = await request<RoomResponse>(`/rooms/${code}/join`, { name: displayName }); setRoom(result.room); setPlayerId(result.playerId); setSessionToken(result.sessionToken); localStorage.setItem(SESSION_KEY, JSON.stringify({ roomCode: result.room.code, playerId: result.playerId, playerName: displayName, sessionToken: result.sessionToken })); setScreen("lobby"); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to join room."); } finally { setLoading(false); }
  }
  async function toggleReady() {
    if (!room || !playerId) return;
    const current = room.players.find((player) => player.id === playerId);
    try { const result = await request<{ room: Room }>(`/rooms/${room.code}/ready`, { playerId, ready: !current?.ready }); setRoom(result.room); setError(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to update ready status."); }
  }
  async function startGame() {
    if (!room || !playerId) return;
    setLoading(true); setError("");
    try {
      const result = await request<{ game: GameView }>(`/rooms/${room.code}/start`, { playerId });
      setGame(result.game); setScreen("game");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to start the game."); }
    finally { setLoading(false); }
  }
  async function leaveRoom() {
    if (room && playerId) { try { await request(`/rooms/${room.code}/leave`, { playerId }); } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to leave the room."); return; } }
    localStorage.removeItem(SESSION_KEY); setRoom(null); setGame(null); setPlayerId(""); setSessionToken(""); setScreen("home"); setError("");
  }
  async function copyCode() {
    if (!room) return;
    try { await navigator.clipboard.writeText(room.code); setCopied(true); window.setTimeout(() => setCopied(false), 1800); }
    catch { setError("Could not copy the room code. Please copy it manually."); }
  }
  const seats = useMemo(() => Array.from({ length: room?.playerCount ?? playerCount }, (_, index) => index), [room?.playerCount, playerCount]);
  const me = room?.players.find((player) => player.id === playerId);
  return <main>
    {screen !== "local" && screen !== "bot" && screen !== "game" && <nav className="nav shell" aria-label="Main navigation"><button className="brand brand-button" onClick={() => { void leaveRoom(); }} aria-label="Sri Lankan 304 home"><span className="brand-mark">304</span><span>SRI LANKAN <strong>304</strong></span></button><button className="nav-link" onClick={() => setScreen("home")}>Home <span aria-hidden="true">↗</span></button></nav>}
    {screen === "home" && <>
      <section className="hero shell" id="home"><div className="hero-copy"><div className="eyebrow"><span className="live-dot" /> A SRI LANKAN CLASSIC, REIMAGINED</div><h1>Four suits.<br />One team.<br /><span>304 points.</span></h1><p className="hero-description">The card game you know and love is coming online. Gather your team, call your bid, choose your trump, and play for 304.</p><div className="hero-actions"><button className="primary-button" onClick={() => { setError(""); setScreen("bot"); }}>Play with bots <span>→</span></button><button className="secondary-button" onClick={() => { setError(""); setScreen("local"); }}>Pass and play</button><button className="secondary-button" onClick={() => { setError(""); setScreen("create"); }}>Create a room</button><button className="secondary-button" onClick={() => { setError(""); setScreen("join"); }}>Join a room</button></div><div className="hero-meta"><div><strong>04 / 06</strong><span>PLAYER MATCHES</span></div><i /><div><strong>304</strong><span>TOTAL POINTS</span></div><i /><div><strong>2 TEAMS</strong><span>ONE WINNER</span></div></div></div>
      <div className="table-art" aria-label="Playing cards on a green card table"><div className="table-glow" /><div className="table-ring ring-one" /><div className="table-ring ring-two" /><div className="table-label">THE GAME IS ON</div><div className="playing-card card-back"><span>304</span><small>SRI LANKAN</small></div><div className="playing-card card-left"><span className="red-suit">♥</span><b>J</b><small>JACK</small></div><div className="playing-card card-right"><span>♠</span><b>9</b><small>NINE</small></div><div className="playing-card card-front"><span className="red-suit">♦</span><b>A</b><small>ACE</small></div><div className="table-caption"><span /> THE NEXT HAND STARTS HERE</div></div></section>
      <section className="features-section"><div className="shell"><div className="section-heading"><div><div className="eyebrow">MADE FOR THE 304 COMMUNITY</div><h2>Same game. <span>New table.</span></h2></div><p>Everything that makes 304 special, built for playing together online.</p></div><div className="feature-grid"><article className="feature-card"><span className="feature-number">01</span><h3>Classic 304 rules</h3><p>Play with the familiar Sri Lankan 304 card rules and the 304-point scoring system.</p><span className="feature-arrow">↗</span></article><article className="feature-card"><span className="feature-number">02</span><h3>Play as a team</h3><p>Bring your friends together for a 4-player or 6-player team match.</p><span className="feature-arrow">↗</span></article><article className="feature-card"><span className="feature-number">03</span><h3>Your table, your game</h3><p>Create a private room, invite friends with a room code, and take your seat.</p><span className="feature-arrow">↗</span></article></div></div></section>
    </>}
    {screen === "create" && <section className="lobby-page shell"><button className="back-link" onClick={() => setScreen("home")}>← Back to home</button><div className="lobby-heading"><div className="eyebrow">SET UP YOUR TABLE</div><h1>Create a <span>room.</span></h1><p>Choose your match size and invite your friends.</p></div><div className="setup-card"><label className="field-label" htmlFor="player-name">YOUR DISPLAY NAME</label><input id="player-name" className="text-input" maxLength={18} placeholder="Enter your name" value={playerName} onChange={(event) => setPlayerName(event.target.value)} /><div className="field-label player-count-label">NUMBER OF PLAYERS</div><div className="choice-grid"><button className={playerCount === 4 ? "choice-card selected" : "choice-card"} onClick={() => setPlayerCount(4)}><strong>4 Players</strong><span>2 teams · 2 players each</span></button><button className={playerCount === 6 ? "choice-card selected" : "choice-card"} onClick={() => setPlayerCount(6)}><strong>6 Players</strong><span>2 teams · 3 players each</span></button></div><button className="primary-button full-button" disabled={loading} onClick={() => void createRoom()}>{loading ? "Creating…" : "Create room"} <span>→</span></button>{error && <p className="form-error">{error}</p>}</div></section>}
    {screen === "join" && <section className="lobby-page shell"><button className="back-link" onClick={() => setScreen("home")}>← Back to home</button><div className="lobby-heading"><div className="eyebrow">YOUR FRIENDS ARE WAITING</div><h1>Join a <span>room.</span></h1><p>Enter the six-character room code shared by the host.</p></div><div className="setup-card join-card"><label className="field-label" htmlFor="join-name">YOUR DISPLAY NAME</label><input id="join-name" className="text-input" maxLength={18} placeholder="Enter your name" value={playerName} onChange={(event) => setPlayerName(event.target.value)} /><label className="field-label code-label" htmlFor="room-code">ROOM CODE</label><input id="room-code" className="text-input room-code-input" maxLength={6} placeholder="ABC123" value={roomCodeInput} onChange={(event) => setRoomCodeInput(event.target.value.replace(/[^a-z0-9]/gi, "").toUpperCase())} /><button className="primary-button full-button" disabled={loading || roomCodeInput.length !== 6} onClick={() => void joinRoom()}>{loading ? "Joining…" : "Join room"} <span>→</span></button>{error && <p className="form-error">{error}</p>}</div></section>}
    {screen === "lobby" && room && <section className="lobby-page shell"><button className="back-link" onClick={() => void leaveRoom()}>← Leave room</button><div className="room-topline"><div><div className="eyebrow"><span className="live-dot" /> LIVE WAITING LOBBY</div><h1>Your table is <span>ready.</span></h1><p>Share the room code with your friends to fill the seats.</p></div><div className="room-code-box"><span className="field-label">ROOM CODE</span><strong>{room.code}</strong><button onClick={() => void copyCode()}>{copied ? "Copied!" : "Copy code"}</button></div></div><div className="lobby-content"><div className="seats-panel"><div className="panel-heading"><h2>Players</h2><span>{room.players.length} / {room.playerCount} joined</span></div><div className="team-grid">{[0,1].map((team) => <div className="team-card" key={team}><div className="team-title"><span className={team === 0 ? "team-dot team-a" : "team-dot team-b"} />Team {team === 0 ? "A" : "B"}<small>{room.playerCount / 2} seats</small></div>{seats.filter((seat) => seat % 2 === team).map((seat) => { const player = room.players[seat]; return <div className={player ? "player-seat occupied" : "player-seat"} key={seat}><span className="seat-avatar">{player ? player.name.slice(0,1).toUpperCase() : "?"}</span><span className="seat-name">{player ? player.name + (player.id === playerId ? " (You)" : "") : "Waiting for player"}</span><span className={player?.ready ? "seat-status joined" : "seat-status"}>{player ? !player.isOnline ? "Offline" : player.ready ? "Ready" : player.isHost ? "Host" : "Joined" : "Open"}</span></div>;})}</div>)}</div><div className="lobby-note"><span>ⓘ</span><p>Players join this room live. Share the code to invite friends. The room closes when everyone leaves.</p></div></div><aside className="room-settings"><div className="panel-heading"><h2>Match settings</h2></div><div className="setting-row"><span>Players</span><strong>{room.playerCount} players</strong></div><div className="setting-row"><span>Teams</span><strong>2 teams</strong></div><div className="setting-row"><span>Players per team</span><strong>{room.playerCount / 2}</strong></div><div className="setting-row"><span>Room host</span><strong>{room.players.find((player) => player.isHost)?.name ?? "—"}</strong></div><div className="setting-divider" /><button className={me?.ready ? "ready-button is-ready" : "ready-button"} onClick={() => void toggleReady()}>{me?.ready ? "✓ You're ready" : "I'm ready"}</button>{me?.isHost && <button className="primary-button full-button" disabled={loading || room.players.length !== room.playerCount || room.players.some((player) => !player.ready)} onClick={() => void startGame()}>{loading ? "Starting…" : "Start game →"}</button>}<button className="text-button" onClick={() => void leaveRoom()}>Exit room</button></aside></div>{error && <p className="form-error connection-error">{error}</p>}</section>}
    {screen === "game" && room && <OnlineGame roomCode={room.code} playerId={playerId} sessionToken={sessionToken} game={game} isHost={Boolean(me?.isHost)} onGameUpdate={setGame} onExit={() => void leaveRoom()} />}
    {screen === "local" && <LocalGame onExit={() => setScreen("home")} />}
    {screen === "bot" && <BotGame onExit={() => setScreen("home")} />}
    {screen !== "local" && screen !== "bot" && screen !== "game" && <footer className="footer shell"><a className="brand footer-brand" href="#home" onClick={(event) => { event.preventDefault(); setScreen("home"); }}><span className="brand-mark">304</span><span>SRI LANKAN <strong>304</strong></span></a><span>Built with care for the 304 community.</span><span>© {new Date().getFullYear()} Sri Lankan 304</span></footer>}
  </main>;
}
export default App;
