// Startseite: Countdown bis zum nächsten Anstoß (Eintrittskarte), Live-Ergebnisse, Tipper des letzten abgeschlossenen
// Spieltags und die Tippverteilung (Heimsieg / Remis / Auswärtssieg, häufigster Tipp) für den laufenden bzw. nächsten Spieltag.
import { getSeasonMatches, listRoundIndex, getTipping, listTippers, getTips } from '../db.js';
import { getRoundCached } from '../overview.js';
import { needsPolling, fetchLastChange, fetchSpieltag, mergeSpieltag, matchState, shownScore } from '../openliga.js';
import { nextKickoff, liveMatches, focusSpieltag, tipDistribution, dayWinners, countdownParts } from '../startseite.js';
import { resolveResults } from './table.js';
import { hasTips } from './spiele.js';
import { buildTable } from '../scoring.js';
import { shortName, officialName } from '../teams.js';
import { roundLabel } from '../halbserie.js';
import { esc, currentSeasonYear, focusKey, restoreFocus } from '../util.js';
import { nameHtml } from '../fans.js';
import { loadLogos, teamLogo } from '../logos.js';

const LIVE_MS = 20 * 1000; // während Live-Spielen: „letzte Änderung“ bei OpenLigaDB prüfen
const TZ = { timeZone: 'Europe/Berlin' };
const when = (ms) => `${new Date(ms).toLocaleString('de-DE', { ...TZ, weekday: 'long', hour: '2-digit', minute: '2-digit' }).replace(',', '')} Uhr`;
const whenShort = (ms) => new Date(ms).toLocaleString('de-DE', { ...TZ, weekday: 'short', hour: '2-digit', minute: '2-digit' }).replace(',', '');
const pad = (n) => String(n).padStart(2, '0');
const team = (name) => `<span class="full">${esc(officialName(name))}</span><span class="short">${esc(shortName(name))}</span>`;
const pct = (n, all) => (all ? Math.round((n / all) * 100) : 0);
const typOf = (spieltag) => (spieltag <= 17 ? 'hin' : 'rueck');
const isTipRound = (r) => r.kind !== 'chronik' && !r.liga;

/**
 * Tipps aller Mitspieler für eine Halbserie: aus der gespeicherten Halbserie, sonst aus der Tipprunde – dort erst ab dem
 * ersten Anstoß (vorher werden Tipps noch abgegeben und sollen nicht verraten werden).
 * players: Name und Tipps je Mitspieler (für die Liste beim Darüberfahren); round: die gespeicherte Halbserie, falls vorhanden.
 * @returns {Promise<{list:Array<object>, players:Array<{name:string,tips:object}>, round?:object, hidden?:boolean, skipped?:Set}>}
 */
async function tipsFor(rounds, jahr, typ) {
  const meta = rounds.find((r) => isTipRound(r) && r.jahr === jahr && r.typ === typ);
  if (meta) {
    const round = await getRoundCached(meta);
    const players = round.players.filter((p) => hasTips(round, p)).map((p) => ({ name: p.name, tips: p.tips }));
    if (players.length) return { list: players.map((p) => p.tips), players, round, skipped: new Set(round.skipped ?? []) };
  }
  const t = await getTipping().catch(() => null);
  if (t && t.jahr === jahr && t.typ === typ) {
    if (!(Number.isFinite(t.firstStart) && Date.now() >= t.firstStart)) return { list: [], players: [], hidden: true };
    const tippers = await listTippers({ onlyActive: true });
    const docs = await Promise.all(tippers.map((m) => getTips(m.id).catch(() => null)));
    const players = tippers.map((m, i) => (docs[i] ? { name: m.name, tips: docs[i].tips ?? {} } : null)).filter(Boolean);
    return { list: players.map((p) => p.tips), players };
  }
  return { list: [], players: [] };
}

/** Bestes Ergebnis am letzten abgeschlossenen Spieltag der neuesten Halbserie(n) mit Tipps. */
async function lastWinners(rounds, matchesOf) {
  for (const meta of rounds.filter(isTipRound).slice(0, 3)) {
    const [round, ms] = await Promise.all([getRoundCached(meta), matchesOf(meta.jahr)]);
    if (!round) continue;
    const { spieltage, results, doneDays } = resolveResults(round, ms);
    if (!doneDays?.length) continue;
    const w = dayWinners(buildTable(round.players, results, spieltage), Math.max(...doneDays));
    if (w) return { ...w, meta };
  }
  return null;
}

export async function renderStart(app, session) {
  const seasons = new Map();
  const matchesOf = (jahr) => {
    if (!seasons.has(jahr)) seasons.set(jahr, getSeasonMatches(jahr, { canWrite: session.isAdmin }).then((r) => r.matches ?? []).catch(() => []));
    return seasons.get(jahr);
  };
  let jahr = currentSeasonYear();
  const [first, rounds] = await Promise.all([matchesOf(jahr), listRoundIndex().catch(() => [])]);
  let matches = first;
  // Sommerpause: Nichts läuft und nichts steht mehr an – dann zählt die neue Saison
  if (!nextKickoff(matches) && !liveMatches(matches).length) {
    const nm = await matchesOf(jahr + 1);
    if (nextKickoff(nm)) { jahr += 1; matches = nm; }
  }
  const day = focusSpieltag(matches);
  await loadLogos(matches.flatMap((m) => [m.home, m.away])); // Vereinslogos (nur 18 Vereine): Karten, nächster Anstoß, live
  const [tips, winners] = await Promise.all([
    day === null ? { list: [], players: [] } : tipsFor(rounds, jahr, typOf(day)),
    lastWinners(rounds, matchesOf),
  ]);
  const tableRound = rounds.find((r) => isTipRound(r) && r.jahr === jahr && day !== null && r.typ === typOf(day)) ?? rounds.find(isTipRound);

  let shownAt = null; // Anstoß, auf den der Countdown gerade zählt

  const stub = (n) => {
    if (!n) return '<span>Saison</span><b>Pause</b>';
    const p = countdownParts(n.at - Date.now());
    return p.d
      ? `<span>noch</span><b>${p.d} ${p.d === 1 ? 'Tag' : 'Tage'}</b><span class="num">${pad(p.h)}:${pad(p.m)}:${pad(p.s)}</span>`
      : `<span>noch</span><b class="num">${pad(p.h)}:${pad(p.m)}</b><span class="num">${pad(p.s)} Sek</span>`;
  };

  const banner = () => {
    if (!winners) return '';
    const w = winners;
    return w.solo
      ? `<section class="st-win solo" aria-label="Tipper des Spieltags"><div class="eyebrow">Tipper des ${w.day}. Spieltags</div>
          <div class="who">${nameHtml(w.names[0])}</div><div class="why">${w.points} Punkte · alleiniger Spieltagssieger${w.second ? ` (Zweitbester: ${w.second})` : ''}</div></section>`
      : `<section class="st-win multi" aria-label="Bestes Ergebnis des Spieltags"><span class="pts">${w.points} Punkte</span>
          bestes Ergebnis am ${w.day}. Spieltag: <b>${w.names.map(nameHtml).join(', ')}</b></section>`;
  };

  // Mitspieler in der Reihenfolge ihrer aktuellen Tippplatzierung (laufende Spiele mit Zwischenstand; ohne gespeicherte
  // Halbserie alphabetisch). Wird bei jedem Neuzeichnen neu berechnet, damit sie live mitwandert.
  const ranking = () => {
    if (!tips.round) return { order: [...tips.players].sort((a, b) => a.name.localeCompare(b.name, 'de')), rank: new Map() };
    const { spieltage, results } = resolveResults(tips.round, matches, { live: true });
    const table = buildTable(tips.round.players.filter((p) => tips.players.some((x) => x.name === p.name)), results, spieltage);
    const pos = new Map(table.map((r, i) => [r.name, i]));
    return { order: [...tips.players].sort((a, b) => (pos.get(a.name) ?? 1e9) - (pos.get(b.name) ?? 1e9)), rank: new Map(table.map((r) => [r.name, r.rank])) };
  };
  let rk = { order: [], rank: new Map() };
  const tend = (t) => Math.sign(t.h - t.g);
  // Liste beim Darüberfahren bzw. Antippen: Platz, Name, Tipp; Treffer (exakt / Tendenz) beim aktuellen Stand markiert
  const tipList = (m, res) => `<div class="st-tips" role="tooltip"><div class="st-tips-h">Tipps nach Platzierung</div><ol>${rk.order.map((p) => {
    const t = p.tips?.[m.key], ok = t && Number.isInteger(t.h) && Number.isInteger(t.g);
    const cls = !ok || !res ? '' : t.h === res.h && t.g === res.g ? ' p2' : tend(t) === tend(res) ? ' p1' : ' p0';
    return `<li class="${cls.trim()}"><span class="r">${rk.rank.get(p.name) ?? ''}${rk.rank.has(p.name) ? '.' : ''}</span><span class="n">${esc(p.name)}</span><b class="num">${ok ? `${t.h}:${t.g}` : '–'}</b></li>`;
  }).join('')}</ol></div>`;

  const card = (m) => {
    const live = matchesLive.has(m.key);
    const sk = tips.skipped?.has(m.key); // aus der Wertung genommen
    const shown = shownScore(m), over = matchState(m) === 'over'; // over: vorbei, Endstand noch nicht bestätigt
    const score = shown ? `${shown.h}:${shown.g}` : '–:–';
    const d = tipDistribution(tips.list, m.key);
    const mx = Math.max(d.h, d.x, d.a);
    const col = (v) => `<div class="col${d.total && v === mx ? ' max' : ''}"><b>${pct(v, d.total)} %</b><i style="height:${Math.max(3, Math.round((d.total ? v / d.total : 0) * 64))}px"></i><span>${v}</span></div>`;
    return `<article class="st-c${live ? ' live' : ''}${sk ? ' sk' : ''}">
      <div class="hd"><span>${whenShort(m.kickoff)}</span>${sk ? '<span>zählt nicht</span>' : live ? '<span class="lv"><span class="live-dot" aria-hidden="true"></span>läuft</span>' : m.finished || over ? '<span>beendet</span>' : ''}</div>
      <div class="tm"><span class="h"><span class="nm">${team(m.home)}</span>${teamLogo(m.home)}</span><span class="sc num">${score}</span><span class="a">${teamLogo(m.away)}<span class="nm">${team(m.away)}</span></span></div>
      ${d.total ? `<div class="st-dist" tabindex="0" data-k="${esc(m.key)}" aria-label="Tippverteilung, zeigt die Tipps aller Mitspieler"><div class="cols" role="img" aria-label="${d.h} Heimsieg, ${d.x} Remis, ${d.a} Auswärtssieg">${col(d.h)}${col(d.x)}${col(d.a)}</div>
        <div class="fav"><span>häufigster Tipp</span><span><b>${d.top.join(' / ')}</b> · ${d.top.length > 1 ? 'je ' : ''}${d.topN}×</span></div>
        ${rk.order.length ? tipList(m, shown) : ''}</div>` : ''}
    </article>`;
  };

  // Paarung mit Logos innen, wie bei den Karten: Heim · Logo – Logo · Gast
  const pair = (m) => `<span class="nm">${esc(shortName(m.home))}</span>${teamLogo(m.home)}<span>–</span>${teamLogo(m.away)}<span class="nm">${esc(shortName(m.away))}</span>`;

  let matchesLive = new Set();
  const draw = () => {
    const now = Date.now();
    const n = nextKickoff(matches, now), live = liveMatches(matches, now);
    matchesLive = new Set(live.map((m) => m.key));
    rk = ranking();
    shownAt = n?.at ?? null;
    const dayMatches = day === null ? [] : matches.filter((m) => m.spieltag === day).sort((a, b) => a.kickoff - b.kickoff);
    const note = tips.hidden ? 'Die Tipps für diese Halbserie werden gerade abgegeben. Die Verteilung erscheint mit dem ersten Anstoß.'
      : !tips.list.length ? 'Für diesen Spieltag liegen noch keine Tipps vor.' : '';
    const fk = focusKey(app);
    app.innerHTML = `<div class="st">
      <h1 class="sr">Start</h1>
      <div class="st-top">
        <section class="ticket st-kick" aria-label="Nächster Anstoß"><div class="main"><div class="eyebrow">Nächster Anstoß</div>
          <h2>${n ? esc(when(n.at)) : 'Saisonpause'}</h2>
          <div class="games">${n ? n.matches.map((m) => `<span class="pr">${pair(m)}</span>`).join('') : '<span>Der nächste Spielplan steht noch nicht fest.</span>'}</div></div>
          <div class="stub" id="st-cd" role="timer" aria-live="off">${stub(n)}</div></section>
        ${live.length ? `<section class="st-live" aria-label="Laufende Spiele"><h3><span class="live-dot" aria-hidden="true"></span>Jetzt live</h3>
          ${live.map((m) => `<div class="lm"><span class="h"><span class="nm">${esc(shortName(m.home))}</span>${teamLogo(m.home)}</span><b class="num">${m.lh ?? 0}:${m.lg ?? 0}</b><span class="a">${teamLogo(m.away)}<span class="nm">${esc(shortName(m.away))}</span></span></div>`).join('')}</section>` : ''}
      </div>
      ${banner()}
      ${day === null ? '' : `<div class="st-h"><h2>${day}. Spieltag – Tipps</h2>${tips.list.length ? `<span>${tips.list.length} Tipper</span>` : ''}</div>
      ${note ? `<div class="msg">${esc(note)}</div>` : ''}
      <div class="st-cards">${dayMatches.map(card).join('')}</div>`}
      ${tableRound ? `<p class="st-more"><a href="#/tabelle">Zur Tabelle der ${esc(roundLabel(tableRound))} →</a></p>` : ''}
    </div>`;
    restoreFocus(app, fk);
  };
  draw();

  // Countdown jede Sekunde; ist der Anstoß erreicht, springt er zum nächsten (die Seite wird neu gezeichnet)
  const tick = setInterval(() => {
    if (!app.isConnected) { clearInterval(tick); return; }
    const n = nextKickoff(matches);
    if ((n?.at ?? null) !== shownAt) { draw(); return; }
    const el = app.querySelector('#st-cd');
    if (el) el.innerHTML = stub(n);
  }, 1000);

  // Live: Ergebnisse des Spieltags nachladen, wenn OpenLigaDB eine Änderung meldet
  let lastChange = null;
  const poll = async () => {
    if (!app.isConnected) return;
    if (day !== null && needsPolling(matches)) {
      try {
        const lc = await fetchLastChange(jahr, day);
        if (lc !== lastChange) {
          matches = mergeSpieltag(matches, day, await fetchSpieltag(jahr, day));
          lastChange = lc;
          if (app.isConnected) draw();
        }
      } catch (e) { console.warn('Startseite: Live-Abfrage fehlgeschlagen', e); }
    }
    if (app.isConnected) setTimeout(poll, LIVE_MS);
  };
  setTimeout(poll, LIVE_MS);
}
