/* Platzierungsverlauf aus den Beispieldaten (data.js): Rang je Spieltag nach den bis dahin gesammelten Punkten. */
(function () {
  const T = window.TIPP, n = T.played, P = T.players;
  const cum = P.map((p) => { let s = 0; return p.perDay.slice(0, n).map((v) => (s += v)); });
  const rank = P.map((_, i) => cum[i].map((c, d) => 1 + cum.filter((o) => o[d] > c).length));
  // eindeutige Plätze für das Diagramm (Gleichstand: zuerst der, der am Vortag vorne lag, dann alphabetisch)
  const ur = P.map(() => []);
  for (let d = 0; d < n; d++) {
    P.map((p, i) => i).sort((a, b) => cum[b][d] - cum[a][d] || (d ? ur[a][d - 1] - ur[b][d - 1] : 0) || P[a].name.localeCompare(P[b].name, 'de')).forEach((i, k) => { ur[i][d] = k + 1; });
  }
  P.forEach((p, i) => { p.ur = ur[i]; });
  P.forEach((p, i) => { p.cum = cum[i]; p.rk = rank[i]; p.hue = Math.round((i * 137.5) % 360); });
  const E = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  /** Weicher Linienzug mit waagerechten Tangenten (wie ein Bump-Chart). */
  const curve = (pts) => pts.map(([x, y], i) => {
    if (!i) return `M${x},${y}`;
    const [px, py] = pts[i - 1], m = (px + x) / 2;
    return `C${m},${py} ${m},${y} ${x},${y}`;
  }).join(' ');
  /** Kopf: Halbserien-Dropdown und Ansichtsschalter mit dem neuen Punkt „Platzierung“. */
  const head = () => `<header class="bar"><div class="bar-in gut"><span class="brand"><i></i>Tippspiel</span><nav><a>Halbserie</a><a>Bestenliste</a></nav></div></header>
  <div class="gut head"><div class="hl"><select aria-label="Halbserie wählen">${T.rounds.map((r) => `<option>${E(r)}</option>`).join('')}</select>
  <div class="meta">Stand ${T.stand} · Spieltag ${T.days[n - 1]} von ${T.days[T.count - 1]} · ${P.length} Mitspieler</div></div>
  <div class="seg" role="group" aria-label="Ansicht"><button>Tabelle</button><button>Liste</button><button aria-pressed="true">Platzierung</button></div></div>`;
  window.PLATZ = { T, n, P, E, curve, head };
})();
