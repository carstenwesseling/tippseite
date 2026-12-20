// Seite „Bundesliga“: echte Tabelle der laufenden Saison (Logo vor dem Verein, Form) und alle gespielten Spieltage der
// aktuellen Halbserie. Umschalter wie bei den Halbserien; Gestaltung wie Halbserien-Tabelle bzw. Spiele-Seite.
import { getSeasonMatches } from '../db.js';
import { realTable } from '../ligatabelle.js';
import { currentHalf, playedDays, formOf } from '../bundesliga.js';
import { matchState, shownScore, needsPolling, liveSpieltage, fetchLastChange, fetchSpieltag, mergeSpieltag } from '../openliga.js';
import { loadLogos, teamLogo } from '../logos.js';
import { shortName, officialName, teamKey } from '../teams.js';
import { esc, currentSeasonYear, focusKey, restoreFocus, enableSort } from '../util.js';

const TZ = { timeZone: 'Europe/Berlin' };
const day = (ms) => new Date(ms).toLocaleDateString('de-DE', { ...TZ, weekday: 'short', day: '2-digit', month: '2-digit' });
const time = (ms) => new Date(ms).toLocaleString('de-DE', { ...TZ, weekday: 'short', hour: '2-digit', minute: '2-digit' }).replace(',', '');
const nm = (name) => `<span class="nm"><span class="full">${esc(officialName(name))}</span><span class="short">${esc(shortName(name))}</span></span>`;
const signed = (n) => (n > 0 ? `+${n}` : String(n));
const FORM = { S: 'Sieg', U: 'Unentschieden', N: 'Niederlage' };
const LIVE_MS = 20 * 1000; // während Live-Spielen: „letzte Änderung“ bei OpenLigaDB prüfen
const REDRAW_MS = 60 * 1000; // sonst höchstens jede Minute neu zeichnen (Anpfiff hängt an der Uhrzeit)
let pollToken = 0; // neue Seite bzw. Ansicht beendet die alte Aktualisierung

export async function renderBundesliga(app, session, view) {
  const jahr = currentSeasonYear();
  let api = null;
  try { api = await getSeasonMatches(jahr, { canWrite: session.isAdmin, live: true }); } catch { /* unten Hinweis */ }
  let matches = api?.matches ?? [];
  let stand = api?.updatedAt ?? Date.now();
  const seg = `<div class="seg" role="group" aria-label="Ansicht"><button type="button" data-v="tabelle" aria-pressed="${view !== 'spieltage'}">Tabelle</button><button type="button" data-v="spieltage" aria-pressed="${view === 'spieltage'}">Spieltage</button></div>`;
  const saison = `${jahr}/${String(jahr + 1).slice(2)}`;
  const head = (meta) => `<div class="gut head"><div class="hl"><h1 class="bl-t">Bundesliga ${saison}</h1><div class="meta">${esc(meta)}</div></div>${seg}</div>`;
  const draw = () => {
    const fk = focusKey(app);
    if (!matches.length) {
      app.innerHTML = `${head('')}<div class="msg">Die Daten von OpenLigaDB sind gerade nicht erreichbar.</div>`;
    } else if (view === 'spieltage') {
      const half = currentHalf(matches), days = playedDays(matches, half);
      // aktuellster Spieltag oben
      const byDay = [...days].reverse().map((d) => ({ d, ms: matches.filter((m) => m.spieltag === d).sort((a, b) => (a.kickoff ?? 0) - (b.kickoff ?? 0)) }));
      const row = (m) => {
        const st = matchState(m), live = st === 'live';
        const s = shownScore(m), res = s ? `${s.h}:${s.g}` : '–:–'; // 'over': vorbei, letzter Stand schwarz
        return `<div class="sp-m bl-m${live ? ' live' : ''}${st === 'pending' ? ' px' : ''}" title="${esc(time(m.kickoff))}">
          <span class="h">${nm(m.home)}${teamLogo(m.home)}</span><span class="res"${live ? ' aria-label="läuft"' : ''}>${res}</span><span class="a">${teamLogo(m.away)}${nm(m.away)}</span></div>`;
      };
      const span = (ms) => { const a = day(ms[0].kickoff), b = day(ms[ms.length - 1].kickoff); return a === b ? a : `${a} – ${b}`; };
      app.innerHTML = `${head(`${half === 'rueck' ? 'Rückrunde' : 'Hinrunde'} · ${days.length} ${days.length === 1 ? 'Spieltag' : 'Spieltage'} gespielt`)}
        <div class="sp">${byDay.length ? byDay.map((g) => `<div class="sp-dh"><span class="dn">Spieltag ${g.d}</span><span>${esc(span(g.ms))}</span></div>
          <div class="sp-ms"><div class="sp-mh bl-m" aria-hidden="true"><span style="text-align:right">Heim</span><span>Erg.</span><span style="text-align:left">Gast</span></div>${g.ms.map(row).join('')}</div>`).join('')
          : '<div class="msg">In dieser Halbserie wurde noch kein Spieltag gespielt.</div>'}
        <p class="sp-more">Laufende Spiele mit Zwischenstand (rot), noch nicht angepfiffene grau.</p></div>`;
    } else {
      const table = realTable(matches, 'rueck', { live: true }); // alle beendeten Spiele der Saison, laufende mit Zwischenstand

      const liveKeys = new Set(matches.filter((m) => matchState(m) === 'live').flatMap((m) => [teamKey(m.home), teamKey(m.away)]));
      const lv = (r) => (liveKeys.has(r.key) ? '<span class="bl-lv"><span class="live-dot" aria-hidden="true"></span>live</span>' : '');
      const lastDay = Math.max(0, ...matches.filter((m) => m.finished).map((m) => m.spieltag));
      const form = (r) => formOf(matches, r.team).map((x) => `<i class="f${x}" title="${FORM[x]}">${x}</i>`).join('');
      app.innerHTML = `${head(`Stand ${standText()} · nach ${lastDay}. Spieltag${liveKeys.size ? ' · laufende Spiele mit Zwischenstand' : ''}`)}
        <div class="wrap bl-wrap" tabindex="0" aria-label="Bundesliga-Tabelle, seitlich scrollbar"><table class="bl-tab">
          <thead><tr><th class="c1">#</th><th class="c2">Verein</th><th>Sp.</th><th>S</th><th>U</th><th>N</th><th>Tore</th><th>Diff.</th><th class="fm">Form</th><th class="ct">Pkt</th></tr></thead>
          <tbody>${table.map((r) => `<tr><td class="c1"><span class="rk">${r.rank}</span></td><td class="c2"><span class="tmi">${teamLogo(r.team)}${nm(r.team)}${lv(r)}</span></td>
            <td>${r.sp}</td><td>${r.s}</td><td>${r.u}</td><td>${r.n}</td><td>${r.tore}:${r.gegen}</td><td>${signed(r.diff)}</td>
            <td class="fm" aria-label="Form: ${formOf(matches, r.team).map((x) => FORM[x]).join(', ')}">${form(r)}</td><td class="ct">${r.pkt}</td></tr>`).join('')}</tbody></table></div>
        <div class="gut hint"><span>Form: letzte 5 Spiele, ältestes links (S = Sieg, U = Unentschieden, N = Niederlage)</span><span>Reihenfolge: Punkte, Tordifferenz, Tore</span></div>`;
    }
    app.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => { location.hash = b.dataset.v === 'spieltage' ? '#/bundesliga/spieltage' : '#/bundesliga'; }));
    restoreFocus(app, fk);
  };

  // Uhrzeit nur während eines Spieltags, sonst reicht das Datum
  const standText = () => (needsPolling(matches) ? new Date(stand).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }).replace(',', '') : new Date(stand).toLocaleDateString('de-DE'));

  await loadLogos(matches.flatMap((m) => [m.home, m.away])); // nur 18 Vereine
  draw();

  // Live: alle 20 Sekunden je laufendem Spieltag die „letzte Änderung“ bei OpenLigaDB prüfen und nur bei einer Änderung
  // die Spiele dieses Spieltags nachladen; ohne Änderung höchstens jede Minute neu zeichnen. Endet beim Seitenwechsel.
  const token = ++pollToken;
  const lastChange = new Map(); // Spieltag -> letzte Änderung
  let lastDraw = Date.now();
  const alive = () => token === pollToken && location.hash.startsWith('#/bundesliga');
  const poll = async () => {
    if (!alive()) return;
    let changed = false;
    if (needsPolling(matches)) {
      try {
        for (const d of liveSpieltage(matches)) {
          const lc = await fetchLastChange(jahr, d);
          if (lastChange.get(d) === lc) continue;
          matches = mergeSpieltag(matches, d, await fetchSpieltag(jahr, d));
          lastChange.set(d, lc);
          changed = true;
        }
        if (changed) stand = Date.now();
      } catch (e) { console.warn('Bundesliga: Live-Abfrage fehlgeschlagen', e); }
    }
    if (!alive()) return;
    if (changed || Date.now() - lastDraw >= REDRAW_MS) { draw(); enableSort(app); lastDraw = Date.now(); } // Spaltensortierung wie beim ersten Aufbau
    if (matches.some((m) => !m.finished)) setTimeout(poll, needsPolling(matches) ? LIVE_MS : REDRAW_MS);
  };
  if (matches.length) setTimeout(poll, LIVE_MS);
}
