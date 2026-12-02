/* Beispieldaten für die Startseiten-Vorschläge (nicht die echten Tipps).
   Szenarien: "fr" = Freitag 18:00 (vor dem Spieltag), "sa" = Samstag 16:10 (fünf Spiele laufen).
   Die Uhrzeit läuft ab dem Laden mit, damit der Countdown tickt. */
(function () {
  const D = 864e5, H = 36e5, M = 6e4;
  // Spieltag 14 der Saison 2026/27 (Freitag = Tag 0)
  const fri = (h, m) => h * H + m * M, sat = (h, m) => D + h * H + m * M, sun = (h, m) => 2 * D + h * H + m * M;
  const matches = [
    { at: fri(20, 30), home: 'Dortmund', away: 'Leipzig', homeFull: 'Borussia Dortmund', awayFull: 'RB Leipzig', dist: [31, 14, 11], top: '2:1', topN: 12, sa: { final: [2, 2] } },
    { at: sat(15, 30), home: 'Bayern', away: 'Freiburg', homeFull: 'FC Bayern München', awayFull: 'SC Freiburg', dist: [49, 5, 2], top: '3:0', topN: 17, sa: { live: [1, 0] } },
    { at: sat(15, 30), home: 'Leverkusen', away: 'Mainz', homeFull: 'Bayer 04 Leverkusen', awayFull: '1. FSV Mainz 05', dist: [42, 9, 5], top: '2:0', topN: 15, sa: { live: [0, 0] } },
    { at: sat(15, 30), home: 'Stuttgart', away: 'Augsburg', homeFull: 'VfB Stuttgart', awayFull: 'FC Augsburg', dist: [37, 12, 7], top: '2:1', topN: 16, sa: { live: [1, 2] } },
    { at: sat(15, 30), home: 'Frankfurt', away: 'Union', homeFull: 'Eintracht Frankfurt', awayFull: '1. FC Union Berlin', dist: [30, 17, 9], top: '1:1', topN: 13, sa: { live: [2, 1] } },
    { at: sat(15, 30), home: 'Bremen', away: 'Gladbach', homeFull: 'SV Werder Bremen', awayFull: 'Borussia Mönchengladbach', dist: [21, 18, 17], top: '1:1', topN: 15, sa: { live: [0, 1] } },
    { at: sat(18, 30), home: 'Wolfsburg', away: 'Hoffenheim', homeFull: 'VfL Wolfsburg', awayFull: 'TSG Hoffenheim', dist: [24, 16, 16], top: '1:1', topN: 14, sa: {} },
    { at: sun(15, 30), home: 'Hamburg', away: 'St. Pauli', homeFull: 'Hamburger SV', awayFull: 'FC St. Pauli', dist: [33, 15, 8], top: '2:1', topN: 18, sa: {} },
    { at: sun(17, 30), home: 'Köln', away: 'Heidenheim', homeFull: '1. FC Köln', awayFull: '1. FC Heidenheim 1846', dist: [35, 13, 8], top: '2:0', topN: 13, sa: {} },
  ];
  // Spieltag beginnt am kommenden Freitag (bezogen auf die Uhrzeit beim Laden): Szenario-Startzeiten relativ dazu
  const base = new Date(); base.setHours(0, 0, 0, 0);
  base.setDate(base.getDate() + ((5 - base.getDay() + 7) % 7)); // kommender Freitag (oder heute, wenn Freitag)
  const start = { fr: base.getTime() + fri(18, 0), sa: base.getTime() + sat(16, 10) };
  const loaded = Date.now();
  const params = new URLSearchParams(location.search);
  let scenario = params.get('s') === 'sa' ? 'sa' : 'fr';
  let solo = params.get('w') !== 'multi';
  const now = () => start[scenario] + (Date.now() - loaded);
  const abs = (m) => base.getTime() + m.at;

  window.START = {
    title: 'Hinrunde 26/27', spieltag: 14, tipper: 56,
    get scenario() { return scenario; }, get solo() { return solo; },
    setScenario(s) { scenario = s; }, setSolo(v) { solo = v; },
    now,
    matches: () => matches.map((m) => {
      const s = scenario === 'sa' ? m.sa : {};
      return { ...m, kickoff: abs(m), state: s.final ? 'done' : s.live ? 'live' : 'pending', score: s.final ?? s.live ?? null };
    }),
    /** Nächster Anstoß (Zeitpunkt + Spiele), danach der übernächste usw. */
    next() {
      const t = now();
      const future = this.matches().filter((m) => m.kickoff > t && m.state === 'pending');
      if (!future.length) return null;
      const at = Math.min(...future.map((m) => m.kickoff));
      return { at, matches: future.filter((m) => m.kickoff === at) };
    },
    live() { return this.matches().filter((m) => m.state === 'live'); },
    winners: () => (solo
      ? { day: 13, points: 13, names: ['Markus'], solo: true, second: 10 }
      : { day: 13, points: 11, names: ['Jürgen', 'Markus', 'Uwe'], solo: false }),
    tippfete: { datum: 'Samstag, 16. Januar 2027', uhrzeit: '19:00', ort: 'Vereinsheim SV Werries' },
  };

  // Hilfsfunktionen für alle drei Entwürfe
  window.fmt = {
    parts(ms) { const s = Math.max(0, Math.floor(ms / 1000)); return { d: Math.floor(s / 86400), h: Math.floor(s / 3600) % 24, m: Math.floor(s / 60) % 60, s: s % 60 }; },
    pad: (n) => String(n).padStart(2, '0'),
    when(ts) { return new Date(ts).toLocaleString('de-DE', { weekday: 'long', hour: '2-digit', minute: '2-digit' }).replace(',', ''); },
    whenShort(ts) { return new Date(ts).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' }).replace(',', ''); },
    time(ts) { return new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); },
    day(ts) { return new Date(ts).toLocaleDateString('de-DE', { weekday: 'long' }); },
    pct: (n, all) => Math.round((n / all) * 100),
  };

  /** Schalter oben (nur für den Vergleich): Vorschlag, Szenario, Sieger. Ruft render() beim Umschalten. */
  window.switcher = (current, render) => {
    const el = document.querySelector('.vs div');
    const q = (s, w) => `?s=${s}&w=${w}`;
    const draw = () => {
      const w = solo ? 'solo' : 'multi';
      el.innerHTML = `<span>Startseite:</span>${['a', 'b', 'c'].map((x) => `<a href="start-${x}.html${q(scenario, w)}"${x === current ? ' aria-current="page"' : ''}>Vorschlag ${x.toUpperCase()} – ${{ a: 'Anstoß', b: 'Flutlicht', c: 'Spieltagsheft' }[x]}</a>`).join('')}
        <span>·</span><button data-s="fr"${scenario === 'fr' ? ' aria-current="true"' : ''}>Fr 18:00</button><button data-s="sa"${scenario === 'sa' ? ' aria-current="true"' : ''}>Sa 16:10 (live)</button>
        <span>·</span><button data-w="solo"${solo ? ' aria-current="true"' : ''}>alleiniger Sieger</button><button data-w="multi"${!solo ? ' aria-current="true"' : ''}>mehrere Sieger</button>`;
      el.querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', () => { scenario = b.dataset.s; draw(); render(); }));
      el.querySelectorAll('[data-w]').forEach((b) => b.addEventListener('click', () => { solo = b.dataset.w === 'solo'; draw(); render(); }));
    };
    draw();
  };
})();
