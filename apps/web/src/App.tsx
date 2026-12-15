const features = [
  {
    number: "01",
    title: "Classic 304 rules",
    description: "Play with the familiar Sri Lankan 304 card rules and the 304-point scoring system.",
  },
  {
    number: "02",
    title: "Play as a team",
    description: "Bring your friends together for a 4-player or 6-player team match.",
  },
  {
    number: "03",
    title: "Your table, your game",
    description: "Create a private room, invite friends with a room code, and take your seat.",
  },
];

function App() {
  return (
    <main>
      <nav className="nav shell" aria-label="Main navigation">
        <a className="brand" href="#home" aria-label="Sri Lankan 304 home">
          <span className="brand-mark">304</span>
          <span>SRI LANKAN <strong>304</strong></span>
        </a>
        <a className="nav-link" href="#about">About the game <span aria-hidden="true">↗</span></a>
      </nav>

      <section className="hero shell" id="home">
        <div className="hero-copy">
          <div className="eyebrow"><span className="live-dot" /> A SRI LANKAN CLASSIC, REIMAGINED</div>
          <h1>Four suits.<br />One team.<br /><span>304 points.</span></h1>
          <p className="hero-description">
            The card game you know and love is coming online. Gather your team,
            call your bid, choose your trump, and play for 304.
          </p>
          <div className="hero-actions">
            <a className="primary-button" href="#about">Discover the game <span aria-hidden="true">→</span></a>
            <span className="coming-soon">ONLINE MULTIPLAYER · COMING SOON</span>
          </div>
          <div className="hero-meta">
            <div><strong>04 / 06</strong><span>PLAYER MATCHES</span></div>
            <i />
            <div><strong>304</strong><span>TOTAL POINTS</span></div>
            <i />
            <div><strong>2 TEAMS</strong><span>ONE WINNER</span></div>
          </div>
        </div>

        <div className="table-art" aria-label="Illustration of playing cards on a green card table">
          <div className="table-glow" />
          <div className="table-ring ring-one" />
          <div className="table-ring ring-two" />
          <div className="table-label">THE GAME IS ON</div>
          <div className="playing-card card-back"><span>304</span><small>SRI LANKAN</small></div>
          <div className="playing-card card-left"><span className="red-suit">♥</span><b>J</b><small>JACK</small></div>
          <div className="playing-card card-right"><span>♠</span><b>9</b><small>NINE</small></div>
          <div className="playing-card card-front"><span className="red-suit">♦</span><b>A</b><small>ACE</small></div>
          <div className="table-caption"><span />  THE NEXT HAND STARTS HERE</div>
        </div>
      </section>

      <section className="features-section" id="about">
        <div className="shell">
          <div className="section-heading">
            <div>
              <div className="eyebrow">MADE FOR THE 304 COMMUNITY</div>
              <h2>Same game. <span>New table.</span></h2>
            </div>
            <p>Everything that makes 304 special, built for playing together online.</p>
          </div>
          <div className="feature-grid">
            {features.map((feature) => (
              <article className="feature-card" key={feature.number}>
                <span className="feature-number">{feature.number}</span>
                <h3>{feature.title}</h3>
                <p>{feature.description}</p>
                <span className="feature-arrow" aria-hidden="true">↗</span>
              </article>
            ))}
          </div>
        </div>
      </section>

      <footer className="footer shell">
        <a className="brand footer-brand" href="#home"><span className="brand-mark">304</span><span>SRI LANKAN <strong>304</strong></span></a>
        <span>Built with care for the 304 community.</span>
        <span>© {new Date().getFullYear()} Sri Lankan 304</span>
      </footer>
    </main>
  );
}

export default App;
