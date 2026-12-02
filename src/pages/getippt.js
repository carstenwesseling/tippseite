// „Getippte Tabelle“: Bundesliga-Tabelle aus den Tipps eines Mitspielers (alle Spiele der Halbserie; bei der Rückrunde
// mit der echten Hinrunde als Basis), daneben der echte aktuelle Tabellenplatz.
import { getRound, getSeasonMatches } from '../db.js';
import { leagueTable, tippedGames, realTable } from '../ligatabelle.js';
import { hasTips, spieleHref } from './spiele.js';
import { shortName, officialName } from '../teams.js';
import { roundLabel } from '../halbserie.js';
import { nameHtml } from '../fans.js';
import { esc } from '../util.js';

const team = (name) => `<span class="full">${esc(officialName(name))}</span><span class="short">${esc(shortName(name))}</span>`;
const signed = (n) => (n > 0 ? `+${n}` : String(n));

export async function renderGetippt(app, session, roundId, name) {
  const round = await getRound(roundId);
  if (!round) { app.innerHTML = '<div class="msg err">Halbserie nicht gefunden.</div>'; return; }
  const back = spieleHref(roundId, name, 'alle');
  const player = round.players.find((p) => p.name === name);
  if (!player || !hasTips(round, player)) {
    app.innerHTML = `<div class="sp"><a class="back" href="#/runde/${encodeURIComponent(roundId)}">← Zur Tabelle</a><div class="msg">Für ${esc(name)} liegen in dieser Halbserie keine Einzeltipps vor.</div></div>`;
    return;
  }
  let matches = [];
  try { matches = (await getSeasonMatches(round.jahr, { canWrite: session.isAdmin })).matches ?? []; } catch { /* ohne OpenLigaDB: nur die Tipps */ }
  const rueck = round.typ === 'rueck';
  const { games, base, tipped, missing } = tippedGames(round, matches, player.tips);
  const table = leagueTable(games);
  const real = matches.length ? realTable(matches, round.typ) : [];
  const realRank = new Map(real.map((r) => [r.key, r.rank]));

  const notes = [
    `${roundLabel(round)} nach den Tipps von ${esc(name)} · ${tipped} getippte Spiele`,
    rueck && base ? `Basis: echte Hinrunde (Spieltag 1–17, ${base} Spiele)` : '',
  ].filter(Boolean).join(' · ');
  const warn = [
    missing ? `${missing} ${missing === 1 ? 'Spiel ohne gültigen Tipp zählt' : 'Spiele ohne gültigen Tipp zählen'} nicht mit.` : '',
    !matches.length ? 'OpenLigaDB ist nicht erreichbar: Die Tabelle enthält nur die Tipps, ohne Hinrunde und ohne Vergleich mit der echten Tabelle.' : '',
  ].filter(Boolean).join(' ');

  const delta = (r) => {
    const e = realRank.get(r.key);
    if (e == null) return '<td class="gt-e">–</td><td class="gt-d">–</td>';
    const d = e - r.rank; // positiv: getippt besser als echt
    return `<td class="gt-e">${e}.</td><td class="gt-d ${d > 0 ? 'up' : d < 0 ? 'dn' : ''}" aria-label="${d ? `${Math.abs(d)} ${d > 0 ? 'besser' : 'schlechter'} als echt` : 'wie echt'}">${d > 0 ? `▲ ${d}` : d < 0 ? `▼ ${-d}` : '–'}</td>`;
  };

  app.innerHTML = `<div class="sp gt">
    <a class="back" href="${back}" style="margin-inline:0">← Zu den Spielen von ${esc(name)}</a>
    <div class="gt-head"><h2>Getippte Tabelle</h2><div class="who">${nameHtml(name)}</div><p class="what">${notes}</p></div>
    ${warn ? `<div class="msg warn">${esc(warn)}</div>` : ''}
    <div class="gt-wrap"><table class="gt-tab">
      <thead><tr><th class="c1">Pl.</th><th class="tm">Verein</th><th>Sp.</th><th class="dt">S</th><th class="dt">U</th><th class="dt">N</th><th class="dt">Tore</th><th>Diff.</th><th class="pk">Pkt.</th>
        ${real.length ? '<th class="gt-e" title="Echter Tabellenplatz heute">Echt</th><th class="gt-d" title="Getippt gegenüber echt">±</th>' : ''}</tr></thead>
      <tbody>${table.map((r) => `<tr><td class="c1"><span class="rk">${r.rank}</span></td><td class="tm">${team(r.team)}</td><td>${r.sp}</td>
        <td class="dt">${r.s}</td><td class="dt">${r.u}</td><td class="dt">${r.n}</td><td class="dt">${r.tore}:${r.gegen}</td><td>${signed(r.diff)}</td><td class="pk">${r.pkt}</td>
        ${real.length ? delta(r) : ''}</tr>`).join('')}</tbody></table></div>
    ${real.length ? '<p class="sp-more">Echt = echter Tabellenplatz heute · ▲ getippt besser als echt, ▼ schlechter · Reihenfolge: Punkte, Tordifferenz, Tore</p>' : ''}
  </div>`;
  window.scrollTo(0, 0);
}
