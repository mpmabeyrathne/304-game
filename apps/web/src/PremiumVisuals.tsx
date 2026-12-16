type CardLike = { id?: string; suit: string; rank: string };

const SUITS: Record<string, string> = {
  hearts: "♥",
  diamonds: "♦",
  clubs: "♣",
  spades: "♠",
};
const SUIT_NAMES: Record<string, string> = {
  hearts: "Hearts",
  diamonds: "Diamonds",
  clubs: "Clubs",
  spades: "Spades",
};
const PIP_COUNTS: Record<string, number> = { "7": 7, "8": 8, "9": 9, "10": 10, A: 1 };

export function PremiumCardFace({
  card,
  onClick,
  disabled = false,
  selected = false,
  className = "premium-card",
  size = "hand",
  hint,
}: {
  card: CardLike;
  onClick?: () => void;
  disabled?: boolean;
  selected?: boolean;
  className?: string;
  size?: "hand" | "table" | "mini";
  hint?: string;
}) {
  const red = card.suit === "hearts" || card.suit === "diamonds";
  const symbol = SUITS[card.suit] ?? "✦";
  const face = ["J", "Q", "K"].includes(card.rank);
  const content = (
    <>
      <span className="premium-card-corner premium-card-corner-top"><b>{card.rank}</b><i>{symbol}</i></span>
      {face ? (
        <span className={`premium-card-portrait portrait-${card.rank.toLowerCase()}`} aria-hidden="true">
          <i className="portrait-crown">✦</i>
          <b>{card.rank}</b>
          <i className="portrait-ornament">❧</i>
          <small>{card.rank === "J" ? "KNIGHT" : card.rank === "Q" ? "QUEEN" : "KING"}</small>
        </span>
      ) : (
        <span className={`premium-card-pips pips-${card.rank}`} aria-hidden="true">
          {Array.from({ length: PIP_COUNTS[card.rank] ?? 1 }, (_, index) => <i key={index}>{symbol}</i>)}
        </span>
      )}
      <span className="premium-card-corner premium-card-corner-bottom"><b>{card.rank}</b><i>{symbol}</i></span>
      {hint && <span className="premium-card-hint">{hint}</span>}
    </>
  );
  const classes = `premium-card ${className} ${red ? "is-red" : "is-black"} ${face ? "is-face-card" : ""} ${selected ? "is-selected" : ""} size-${size}`;
  const label = `${card.rank} of ${SUIT_NAMES[card.suit] ?? card.suit}${hint ? `, ${hint}` : ""}`;
  return onClick ? (
    <button type="button" className={classes} onClick={onClick} disabled={disabled} aria-label={label}>{content}</button>
  ) : (
    <div className={classes} role="img" aria-label={label}>{content}</div>
  );
}

export function PremiumCardBack({ className = "premium-card-back", size = "table" }: { className?: string; size?: "hand" | "table" | "mini" }) {
  return (
    <div className={`premium-card premium-card-back ${className} size-${size}`} role="img" aria-label="Face-down card">
      <span className="premium-back-frame"><i>✦</i><b>304</b><small>SRI LANKAN</small><i>✦</i></span>
    </div>
  );
}

export function PlayerAvatar({ name, team, host = false }: { name: string; team: 0 | 1; host?: boolean }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";
  return (
    <span className={`premium-avatar-art team-${team === 0 ? "a" : "b"}`} aria-hidden="true">
      <span className="premium-avatar-initials">{initials}</span>
      <span className="premium-avatar-seal">{team === 0 ? "A" : "B"}</span>
      {host && <span className="premium-avatar-crown">♛</span>}
    </span>
  );
}


export function SeatedPlayerFigure({ team }: { team: 0 | 1 }) {
  return (
    <span className={`premium-seated-person team-${team === 0 ? "a" : "b"}`} aria-hidden="true">
      <i className="person-head" />
      <b className="person-body" />
      <em className="person-arm" />
      <small className="person-leg" />
    </span>
  );
}
