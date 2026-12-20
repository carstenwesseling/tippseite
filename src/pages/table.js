import { getRound, getSeasonMatches, listRoundIndex } from '../db.js';
import { buildTable } from '../scoring.js';
import { esc, $, sortTh, focusKey, restoreFocus } from '../util.js';
import { nameHtml } from '../fans.js';
import { roundLabel, compareRounds } from '../halbserie.js';
import { matchState, currentSpieltag, needsPolling, liveSpieltage, mergeSpieltag, fetchSpieltag, fetchLastChange, dayComplete, isCancelled } from '../openliga.js';
import { hasTips, spieleHref } from './spiele.js';

/** Ergebnisse + Spieltage einer Halbserie aus API-Spielen ableiten (Fallback: Ergebnisse aus der Excel-Datei). */
/** Von der Verwaltung festgelegter letzter gewerteter Spieltag (Halbserie vorzeitig beendet) oder null. */
/** Von der Verwaltung aus der Wertung genommene Spiele (Spielschlüssel). */
export const skippedOf = (round) => new Set(round?.skipped ?? []);

export const endDayOf = (round) => (Number.isInteger(round?.endDay) && round.endDay > 0 ? round.endDay : null);

/**
 * Ergebnisse einer Halbserie aus OpenLigaDB (sonst Chronik bzw. Excel-Fallback).
 * `complete`: alle Spieltage abgeschlossen (Nachholspiele halten nicht auf); `openKeys`: noch erwartete, unbeendete Spiele;
 * `doneDays`: abgeschlossene Spieltage.
 * `completeDaysOnly` (Bestenliste): nur Ergebnisse abgeschlossener Spieltage; ein Nachholspiel zählt, sobald es beendet ist.
 * Hat die Verwaltung die Halbserie beendet (`endDay`), ist das endgültig: Es zählen nur die Spieltage bis dahin und nur die
 * Spiele, die beim Beenden schon beendet waren. Damals offene Spiele (`endExcluded`, z. B. die Sonntagsspiele) zählen
 * nie mehr, auch wenn sie später gespielt werden. Die Halbserie gilt als abgeschlossen, nichts ist mehr offen.
 */
export function resolveResults(round, apiMatches, opts = {}) {
  const out = resolveAll(round, apiMatches, opts);
  const end = endDayOf(round);
  if (end === null) return out;
  const keep = (d) => d <= end;
  const excluded = new Set(round.endExcluded ?? []);
  const matches = out.matches.filter((m) => keep(m.spieltag) && !excluded.has(m.key));
  // Bestenliste (OpenLigaDB): alle beim Beenden schon beendeten Spiele der gewerteten Spieltage
  const results = opts.completeDaysOnly && matches.length
    ? matches.filter((m) => m.finished).map((m) => ({ key: m.key, spieltag: m.spieltag, h: m.h, g: m.g }))
    : out.results.filter((r) => keep(r.spieltag) && !excluded.has(r.key));
  return {
    ...out,
    spieltage: out.spieltage.filter(keep),
    results,
    matches,
    complete: true,
    openKeys: [], // endgültig beendet: nichts wird mehr nachgetragen
    doneDays: out.doneDays.filter(keep),
    endDay: end,
  };
}

function resolveAll(round, apiMatches, { live = false, completeDaysOnly = false, now = Date.now() } = {}) {
  if (round.kind === 'chronik') { // Punkte je Spieltag stehen direkt bei den Spielern
    return { source: 'Chronik (Punkte je Spieltag)', spieltage: round.spieltage ?? [], results: [], matches: [], complete: true, openKeys: [], doneDays: round.spieltage ?? [] };
  }
  const byKey = new Map((apiMatches ?? []).map((m) => [m.key, m]));
  const skip = skippedOf(round); // aus der Wertung genommen: zählen nicht, die Halbserie wartet nicht auf sie
  const inRound = round.order.map((o) => byKey.get(o.key)).filter((m) => m && !skip.has(m.key));
  if (inRound.length) {
    const out = {
      source: 'OpenLigaDB',
      spieltage: [...new Set(inRound.map((m) => m.spieltag))].sort((a, b) => a - b),
      // live: laufende Spiele zählen mit ihrem Zwischenstand (vorläufig), beendete mit dem Endstand
      results: inRound.flatMap((m) => {
        if (m.finished) return [{ key: m.key, spieltag: m.spieltag, h: m.h, g: m.g }];
        // vorbei, aber Endstand von OpenLigaDB noch nicht bestätigt ('over'): zählt vorläufig, wird aber nicht mehr als live gezeigt
        const st = live ? matchState(m) : 'pending';
        if (st === 'live' || st === 'over') return [{ key: m.key, spieltag: m.spieltag, h: m.lh ?? 0, g: m.lg ?? 0, live: st === 'live' }];
        return [];
      }),
      matches: inRound,
    };
    const byDay = new Map();
    for (const m of inRound) byDay.set(m.spieltag, [...(byDay.get(m.spieltag) ?? []), m]);
    const doneDays = new Set([...byDay].filter(([, ms]) => dayComplete(ms, now)).map(([d]) => d));
    out.complete = out.spieltage.every((d) => doneDays.has(d));
    out.doneDays = out.spieltage.filter((d) => doneDays.has(d));
    out.openKeys = inRound.filter((m) => !m.finished && !isCancelled(m, now)).map((m) => m.key);
    // Bestenliste: erst nach einem abgeschlossenen Spieltag aktualisieren (Nachholspiele zählen, sobald sie beendet sind)
    if (completeDaysOnly) out.results = out.results.filter((r) => doneDays.has(r.spieltag));
    return out;
  }
  const blocks = [...new Set(round.order.map((o) => o.block))].sort((a, b) => a - b);
  return {
    source: 'Excel-Datei (Fallback, Spieltag = Block)',
    spieltage: blocks,
    results: round.excelResults.filter((r) => !skippedOf(round).has(r.key)).map((r) => ({ key: r.key, spieltag: r.block, h: r.h, g: r.g })),
    matches: [],
    complete: true,
    openKeys: [],
    doneDays: blocks,
  };
}

const VIEW_KEY = 'tipp-ansicht';
const getView = () => { try { return localStorage.getItem(VIEW_KEY) === 'platzierung' ? 'platzierung' : 'tabelle'; } catch { return 'tabelle'; } };
const saveView = (v) => { try { localStorage.setItem(VIEW_KEY, v); } catch { /* optional */ } };

const isMe = (session, name) => {
  const first = (session.user?.displayName || '').split(' ')[0].toLowerCase();
  return Boolean(first) && name.toLowerCase() === first;
};

let pollTimer = null;
let pollToken = 0;
/** Beendet die automatische Aktualisierung (beim Seitenwechsel). */
let resizeFn = null;
export function stopPolling() { if (resizeFn) window.removeEventListener('resize', resizeFn); resizeFn = null; clearTimeout(pollTimer); pollTimer = null; pollToken++; }

const POLL_MS = 10 * 1000; // laufender Spieltag: alle 10 Sekunden (nur „letzte Änderung“, Spieltag nur bei Änderung)
const FULL_MS = 60 * 1000; // Rückfall auf die ganze Saison höchstens jede Minute
const IDLE_MS = 5 * 60 * 1000; // Spiele stehen noch aus: nur die Anzeige neu bewerten

export async function renderTable(app, session, id) {
  stopPolling();
  const token = pollToken;
  const [round, rounds] = await Promise.all([getRound(id), listRoundIndex().catch(() => [])]);
  if (!round) { app.innerHTML = '<div class="msg err">Halbserie nicht gefunden.</div>'; return; }
  let api = null, info = '';
  const load = async (live) => {
    try {
      api = await getSeasonMatches(round.jahr, { canWrite: session.isAdmin, live });
      info = `Ergebnisse: ${api.source}, Stand ${new Date(api.updatedAt).toLocaleString('de-DE')}`;
    } catch (e) {
      info = `OpenLigaDB nicht erreichbar (${e.message})`;
    }
  };
  if (round.kind !== 'chronik') await load(false);

  let firstDraw = true;
  let scrollToEnd = true; // beim Öffnen ganz nach rechts scrollen, damit der letzte Spieltag und die Summen sichtbar sind
  const pick = { names: null, day: null, w: 0 }; // Auswahl in der Ansicht Platzierung bleibt bei Aktualisierung erhalten
  const sort = { key: 'rank', dir: 'asc' }; // bleibt bei automatischer Aktualisierung erhalten
  const draw = () => {
  const { source, spieltage, results, matches } = resolveResults(round, api?.matches, { live: true });
  const cur = currentSpieltag(matches); // Spieltag läuft: Spalte farbig markieren, bis das letzte Spiel beendet ist
  const liveCount = results.filter((r) => r.live).length;
  const table = buildTable(round.players, results, spieltage);

  const played = new Set(round.kind === 'chronik'
    ? round.players.flatMap((p) => Object.keys(p.perDay ?? {}).map(Number)) : results.map((r) => r.spieltag));
  // Nur gespielte Spieltage und den laufenden anzeigen; noch ausstehende werden ausgeblendet (mindestens ein Spieltag bleibt sichtbar).
  const shown = (() => { const v = spieltage.filter((d) => played.has(d) || d === cur); return v.length ? v : spieltage.slice(0, 1); })();
  const lastPlayed = played.size ? Math.max(...played) : null;
  const dayMax = Object.fromEntries(spieltage.map((d) => [d, played.has(d) ? Math.max(0, ...table.map((r) => r.perDay[d] ?? 0)) : -1]));
  const tipsOf = (name) => hasTips(round, round.players.find((p) => p.name === name));
  const val = (r, d) => (played.has(d) ? (r.perDay[d] ?? 0) : null);
  // Alleiniger Spieltagssieger (nur ein Spieler mit der Höchstzahl) an einem abgeschlossenen Spieltag
  const dayDone = (d) => { // Nachholspiele halten nicht auf; ohne Spiele (Chronik) gilt der Spieltag als abgeschlossen
    const ms = (matches ?? []).filter((m) => m.spieltag === d);
    return !ms.length || dayComplete(ms);
  };
  const isSolo = (v, d) => v != null && v > 0 && v === dayMax[d] && dayDone(d) && d !== cur && table.filter((x) => (x.perDay[d] ?? 0) === dayMax[d]).length === 1;
  const isBest = (v, d) => v != null && v > 0 && v === dayMax[d];
  const stand = round.kind === 'chronik' ? 'Chronik' : api ? new Date(api.updatedAt).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '–';
  const meta = round.kind === 'chronik'
    ? `Chronik · ${spieltage.length} Spieltage · ${round.players.length} Mitspieler`
    : lastPlayed
    ? `Stand ${stand} · ${results.length} Spiele · Spieltag ${lastPlayed} von ${Math.max(...spieltage)}${cur !== null ? ` · Spieltag ${cur} läuft${liveCount ? ` (${liveCount} live)` : ''}` : ''}`
    : `Stand ${stand} · noch keine Ergebnisse`;
  const endNote = endDayOf(round) ? ` · beendet nach Spieltag ${endDayOf(round)}` : '';

  const options = [...(rounds.length ? rounds : [round])].sort(compareRounds).map((r) => `<option value="${esc(r.id)}"${r.id === id ? ' selected' : ''}>${esc(roundLabel(r))}</option>`).join('');

  // Sortierung per Klick auf die Spaltenüberschrift. Der Rang (linke Spalte) bleibt immer an den Punkten orientiert.
  const sortVal = (r, key) => {
    if (key === 'name') return r.name;
    if (key === 'rank') return -r.total;
    if (key === 'zwei' || key === 'eins' || key === 'total') return r[key] ?? -1;
    const v = val(r, Number(key.slice(1)));
    return v == null ? -1 : v;
  };
  const sortedRows = () => {
    const sign = sort.dir === 'asc' ? 1 : -1;
    return [...table].sort((a, b) => {
      const x = sortVal(a, sort.key), y = sortVal(b, sort.key);
      const c = typeof x === 'string' ? x.localeCompare(y, 'de') : x - y;
      return sign * c || b.total - a.total || table.indexOf(a) - table.indexOf(b);
    });
  };
  const th = (key, label, cls) => sortTh({ key, label, cls, on: sort.key === key, asc: sort.dir === 'asc' });
  const tableHtml = () => `<table><thead><tr>${th('rank', '#', 'c1')}${th('name', 'Name', 'c2')}${shown.map((d) => th(`d${d}`, d, `day${d === cur ? ' cur' : ''}`)).join('')}
    ${th('zwei', '2er', 'stat sep')}${th('eins', '1er', 'stat')}${th('total', 'Pkt', 'ct')}</tr></thead><tbody>${sortedRows().map((r) => `
    <tr class="${r.rank <= 3 ? 'top' : ''} ${isMe(session, r.name) ? 'me' : ''}"><td class="c1"><span class="rk">${r.rank}</span></td><td class="c2">${tipsOf(r.name) ? `<a class="nl" href="${spieleHref(id, r.name, 'alle')}" title="Alle getippten Spieltage von ${esc(r.name)}">${nameHtml(r.name)}</a>` : nameHtml(r.name)}</td>
    ${shown.map((d) => { const v = val(r, d); const c = d === cur ? ' cur' : ''; return v == null ? `<td class="day pend${c}">${r.totalOnly ? '-' : '·'}</td>` : `<td class="day ${isSolo(v, d) ? 'solo' : isBest(v, d) ? 'best' : ''}${c}">${tipsOf(r.name) ? `<a class="dl" href="${spieleHref(id, r.name, d)}" aria-label="${esc(r.name)}, Spieltag ${d}: ${v} Punkte, Spiele anzeigen">${v}</a>` : v}</td>`; }).join('')}
    <td class="stat sep">${r.zwei ?? '–'}</td><td class="stat">${r.eins ?? '–'}</td><td class="ct">${r.total}</td></tr>`).join('')}</tbody></table>`;

  // ---- Ansicht Platzierung: Platz nach den bis dahin gesammelten Punkten, je gezeigtem Spieltag ----
  const n = shown.length, N = table.length;
  const hue = new Map([...table].sort((x, y) => x.name.localeCompare(y.name, 'de')).map((r, i) => [r.name, Math.round(i * 137.5) % 360]));
  const col = (name) => (isMe(session, name) ? 'var(--pitch)' : `hsl(${hue.get(name)} 60% var(--l))`);
  const cum = table.map((r) => { let sum = 0; return shown.map((d) => (sum += r.perDay[d] ?? 0)); });
  const ur = table.map(() => []); // eindeutiger Platz fürs Diagramm (Gleichstand: alphabetisch)
  const cr = table.map(() => []); // Platz mit Gleichständen für die Rangliste
  shown.forEach((_, k) => {
    table.map((_r, i) => i)
      .sort((a, b) => cum[b][k] - cum[a][k] || table[a].name.localeCompare(table[b].name, 'de'))
      .forEach((i, pos) => { ur[i][k] = pos + 1; });
    table.forEach((_r, i) => { cr[i][k] = 1 + cum.filter((c) => c[k] > cum[i][k]).length; });
  });
  const plHtml = () => {
    if (!played.size || table.every((r) => r.totalOnly)) {
      return `<div class="msg gut">${table.some((r) => r.totalOnly) ? 'Für diese Halbserie liegen keine Punkte je Spieltag vor, daher gibt es keinen Platzierungsverlauf.' : 'Noch keine Ergebnisse, daher gibt es noch keinen Platzierungsverlauf.'}</div>`;
    }
    if (!pick.names) pick.names = new Set([table[0].name, ...table.filter((r) => isMe(session, r.name)).map((r) => r.name)]);
    const sel0 = () => table.filter((r) => pick.names.has(r.name));
    const day = pick.day == null || pick.day >= n ? n - 1 : pick.day;
    const longest = Math.max(...sel0().map((r) => r.name.length), 4);
    const W = pick.w || 360, L = 26, R = Math.min(124, 20 + Math.ceil(longest * 6.8)), rh = 22, TOP = 48, H = TOP + (N - 1) * rh + 14;
    const span = n > 1 ? (W - L - R) / (n - 1) : 40;
    const x = (k) => (n > 1 ? L + k * span : (L + W - R) / 2), y = (r) => TOP + (r - 1) * rh;
    const sel = table.filter((r) => pick.names.has(r.name)), rest = table.filter((r) => !pick.names.has(r.name));
    const path = (r) => { const i = table.indexOf(r), pts = shown.map((_d, k) => [x(k), y(ur[i][k])]);
      return pts.map(([px, py], k) => { if (!k) return `M${px},${py}`; const [qx, qy] = pts[k - 1], m = (qx + px) / 2; return `C${m},${qy} ${m},${py} ${px},${py}`; }).join(' '); };
    const ticks = Array.from({ length: N }, (_, r) => `<line class="pl-gl" x1="${L - 4}" x2="${W - R + 8}" y1="${y(r + 1)}" y2="${y(r + 1)}"/>${r + 1 === 1 || (r + 1) % 5 === 0 || r + 1 === N ? `<text class="pl-yl" x="${L - 8}" y="${y(r + 1) + 4}">${r + 1}</text>` : ''}`).join('');
    const hits = shown.map((_d, k) => `<rect class="pl-hit${k === day ? ' sel' : ''}" data-k="${k}" x="${x(k) - span / 2}" y="0" width="${span}" height="${H}"/>`).join('');
    const lines = rest.map((r) => `<path class="pl-ln" d="${path(r)}"/>`).join('') + sel.map((r) => `<path class="pl-ln on" style="stroke:${col(r.name)}" d="${path(r)}"/>`).join('');
    const ends = sel.map((r) => { const i = table.indexOf(r); return `<circle class="pl-dot" cx="${x(n - 1)}" cy="${y(ur[i][n - 1])}" r="4" style="fill:${col(r.name)}"/><text x="${x(n - 1) + 8}" y="${y(ur[i][n - 1]) + 4}" class="pl-nm" style="fill:${col(r.name)}">${esc(r.name)}</text>`; }).join('');
    const hp = table.map((r, i) => `<path class="pl-hp" data-i="${i}" d="${path(r)}"/>`).join('');
    const marks = sel.map((r) => { const i = table.indexOf(r); return `<circle class="pl-dot" cx="${x(day)}" cy="${y(ur[i][day])}" r="3.5" style="fill:${col(r.name)}"/>`; }).join('');
    const dls = shown.map((d, k) => `<text class="pl-dl${d === cur ? ' cur' : ''}" x="${x(k)}" y="37">${d}</text>`).join('') + `<text class="pl-cap" x="${L - 4}" y="15">Spieltag</text>`;
    const rows = table.map((r, i) => i).sort((a, b) => ur[a][day] - ur[b][day]).map((i) => { const r = table[i], dl = day ? cr[i][day - 1] - cr[i][day] : 0;
      return `<div class="pl-row ${isMe(session, r.name) ? 'me' : ''}"><span class="pl-rk">${cr[i][day]}</span><span>${nameHtml(r.name)}</span><em class="${dl > 0 ? 'up' : dl < 0 ? 'dn' : ''}">${dl > 0 ? `▲ ${dl}` : dl < 0 ? `▼ ${-dl}` : '–'}</em></div>`; }).join('');
    const allOn = table.every((r) => pick.names.has(r.name));
    return `<div class="pl-bar"><button type="button" class="pl-arr l" data-dir="-1" aria-label="Chips nach links" hidden>‹</button><div class="pl-chips gut" role="group" aria-label="Mitspieler wählen"><button type="button" class="pl-chip pl-all" style="--c:var(--ink)" data-all="1" aria-pressed="${allOn}" title="Alle Mitspieler anzeigen bzw. zurück zur Standardauswahl"><i></i>Alle</button>${table.map((r) => `<button type="button" class="pl-chip" style="--c:${col(r.name)}" data-n="${esc(r.name)}" aria-pressed="${pick.names.has(r.name)}"><i></i>${nameHtml(r.name)}</button>`).join('')}</div><button type="button" class="pl-arr r" data-dir="1" aria-label="Chips nach rechts" hidden>›</button></div>
      <div class="pl-chart"><svg viewBox="0 0 ${W} ${H}" data-span="${span}" role="img" aria-label="Platzierungsverlauf je Spieltag">${hits}${ticks}${lines}${ends}${marks}${dls}${hp}</svg><div class="pl-tip" hidden></div></div>
      <section class="pl-day"><div class="pl-dayhead">
        <button type="button" class="pl-step" data-step="-1" aria-label="Vorheriger Spieltag"${day === 0 ? ' aria-disabled="true"' : ''}>‹</button>
        <h3>Spieltag ${shown[day]}${shown[day] === cur ? ' (läuft, vorläufig)' : ''} · Rangliste</h3>
        <button type="button" class="pl-step" data-step="1" aria-label="Nächster Spieltag"${day === n - 1 ? ' aria-disabled="true"' : ''}>›</button></div>
        <div class="pl-grid">${rows}</div></section>
      <div class="gut hint"><span>Oben = Platz 1, Platz nach den bis dahin gesammelten Punkten</span><span>Mitspieler per Chip wählen · Spieltag antippen oder mit ‹ › wechseln für dessen Rangliste</span></div>`;
  };

  const prev = {
    left: app.querySelector('.wrap')?.scrollLeft ?? 0,
    top: window.scrollY,
    focus: focusKey(app), // Tastaturfokus bleibt bei der Live-Aktualisierung erhalten
  };
  app.innerHTML = `
    <div class="gut head">
      <div class="hl">
        <label class="title"><select id="round" aria-label="Halbserie wählen">${options}</select></label>
        <div class="meta">${esc(meta + endNote)}</div>
      </div>
      <div class="seg" role="group" aria-label="Ansicht"><button data-v="tabelle" aria-pressed="true">Tabelle</button><button data-v="platzierung" aria-pressed="false">Platzierung</button></div>
    </div>
    <section class="view" id="tabelle" aria-label="Tabelle">
      <div class="wrap" tabindex="0" aria-label="Tabelle, seitlich scrollbar">${tableHtml()}</div>
      <div class="gut hint"><span><i></i>Tagesbester</span><span><i class="solokey"></i>Alleiniger Spieltagssieger</span>${cur !== null ? `<span><i class="curkey"></i>Spieltag ${cur} läuft – Punkte vorläufig, Aktualisierung alle 10 Sekunden</span>` : ''}<span>Seitlich wischen für alle Spieltage</span>${round.kind !== 'chronik' ? '<span><b>Auf einen Spieltagswert tippen</b> zeigt die Spiele dahinter: Tipp und Ergebnis</span>' : ''}</div>
    </section>
    <section class="view" id="platzierung" aria-label="Platzierung" hidden>${plHtml()}</section>
    <div class="gut foot">${esc(info)} · Quelle: ${esc(source)}</div>`;

  const setView = (v) => {
    app.querySelectorAll('.seg button').forEach((x) => x.setAttribute('aria-pressed', x.dataset.v === v));
    $('#tabelle').hidden = v !== 'tabelle';
    $('#platzierung').hidden = v !== 'platzierung';
    saveView(v);
  };
  const toEnd = () => {
    const w = app.querySelector('.wrap');
    if (!scrollToEnd || !w || $('#tabelle').hidden) return;
    scrollToEnd = false;
    // Auf dem Handy steht die endgültige Breite erst nach Layout/Schriftladen fest: mehrfach nachziehen,
    // solange die Person nicht selbst gewischt hat.
    let touched = false;
    const stop = () => { touched = true; };
    w.addEventListener('touchstart', stop, { once: true, passive: true });
    w.addEventListener('wheel', stop, { once: true, passive: true });
    const go = () => { if (!touched && w.isConnected) w.scrollLeft = w.scrollWidth; };
    go();
    requestAnimationFrame(() => { go(); requestAnimationFrame(go); });
    setTimeout(go, 150);
    setTimeout(go, 600);
    document.fonts?.ready.then(go).catch(() => {});
  };
  setView(getView());
  toEnd();
  app.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => { setView(b.dataset.v); toEnd(); fitPl(); }));
  app.querySelector('.wrap').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sort]'); if (!b) return;
    const key = b.dataset.sort;
    if (sort.key === key) sort.dir = sort.dir === 'asc' ? 'desc' : 'asc';
    else { sort.key = key; sort.dir = key === 'name' || key === 'rank' ? 'asc' : 'desc'; }
    const wrap = e.currentTarget, left = wrap.scrollLeft;
    wrap.innerHTML = tableHtml();
    wrap.scrollLeft = left;
  });
  $('#round').addEventListener('change', (e) => { location.hash = `#/runde/${e.target.value}`; });
  // Tooltip: Name und Platz an der Stelle der Linie unter der Maus
  const kAt = (e) => {
    const svg = e.target.closest('svg'), box = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal;
    const k = Math.round(((e.clientX - box.left) * (vb.width / box.width) - 22) / Number(svg.dataset.span || 1));
    return Math.min(n - 1, Math.max(0, k));
  };
  $('#platzierung').addEventListener('mousemove', (e) => {
    const sec = e.currentTarget, tip = sec.querySelector('.pl-tip'), hpath = e.target.closest?.('.pl-hp');
    if (!tip) return;
    if (!hpath) { tip.hidden = true; return; }
    const i = Number(hpath.dataset.i), k = kAt(e), box = tip.parentElement.getBoundingClientRect();
    tip.textContent = `${table[i].name} · Platz ${cr[i][k]} · Spieltag ${shown[k]}`;
    tip.hidden = false;
    tip.style.left = `${Math.min(e.clientX - box.left + 12, box.width - tip.offsetWidth - 4)}px`;
    tip.style.top = `${e.clientY - box.top - 30}px`;
  });
  $('#platzierung').addEventListener('mouseleave', (e) => { const tip = e.currentTarget.querySelector('.pl-tip'); if (tip) tip.hidden = true; });
  // Diagramm in echter Pixelbreite zeichnen, damit die Schrift überall gleich groß bleibt
  // Pfeile an der Chipleiste: nur dort sichtbar, wo es in der Richtung noch weitergeht
  const updArrows = () => {
    const sec = $('#platzierung'), c = sec?.querySelector('.pl-chips'); if (!c) return;
    sec.querySelector('.pl-arr.l').hidden = c.scrollLeft < 4;
    sec.querySelector('.pl-arr.r').hidden = c.scrollLeft + c.clientWidth >= c.scrollWidth - 4;
  };
  $('#platzierung').addEventListener('scroll', updArrows, true);
  const fitPl = () => {
    const sec = $('#platzierung'); if (!sec || sec.hidden) return;
    const w = Math.round(sec.querySelector('.pl-chart')?.clientWidth || sec.clientWidth);
    if (w && Math.abs(w - pick.w) > 2) { pick.w = w; sec.innerHTML = plHtml(); }
    updArrows();
  };
  if (token !== pollToken) return; // Seite inzwischen verlassen
  if (resizeFn) window.removeEventListener('resize', resizeFn); // draw() läuft bei Live-Spielen regelmäßig erneut
  resizeFn = fitPl; window.addEventListener('resize', fitPl);
  fitPl();
  $('#platzierung').addEventListener('click', (e) => {
    const c = e.target.closest('.pl-chip'), h = e.target.closest('.pl-hit'), arr = e.target.closest('.pl-arr'), st = e.target.closest('.pl-step');
    if (arr) { const ch = e.currentTarget.querySelector('.pl-chips'); ch.scrollBy({ left: Number(arr.dataset.dir) * ch.clientWidth * 0.7, behavior: 'smooth' }); return; }
    if (c?.dataset.all) {
      if (table.every((r) => pick.names.has(r.name))) pick.names = new Set([table[0].name, ...table.filter((r) => isMe(session, r.name)).map((r) => r.name)]);
      else pick.names = new Set(table.map((r) => r.name));
    } else if (c) { const nm = c.dataset.n; if (pick.names.has(nm)) pick.names.delete(nm); else pick.names.add(nm); }
    else if (h) pick.day = Number(h.dataset.k);
    else if (st) { const now = pick.day == null || pick.day >= n ? n - 1 : pick.day; pick.day = Math.min(n - 1, Math.max(0, now + Number(st.dataset.step))); }
    else if (e.target.closest('.pl-hp')) pick.day = kAt(e);
    else return;
    const sec = e.currentTarget, left = sec.querySelector('.pl-chips')?.scrollLeft ?? 0, fk = focusKey(sec);
    sec.innerHTML = plHtml();
    restoreFocus(sec, fk); // Tastaturbedienung: Fokus bleibt auf Chip bzw. ‹ ›
    const chips = sec.querySelector('.pl-chips'); if (chips) chips.scrollLeft = left;
    updArrows();
  });
  const wrap = app.querySelector('.wrap');
  if (wrap && !firstDraw) wrap.scrollLeft = prev.left;
  firstDraw = false;
  window.scrollTo(0, prev.top);
  restoreFocus(app, prev.focus);
  };

  draw();

  // Live: alle 10 Sekunden je laufendem Spieltag die „letzte Änderung“ bei OpenLigaDB prüfen und nur bei einer Änderung
  // die Spiele dieses Spieltags nachladen. Klappt das nicht, wird (höchstens jede Minute) die ganze Saison geladen.
  const lastChange = new Map(); // Spieltag -> letzte Änderung
  let lastFull = Date.now();
  const liveUpdate = async () => {
    if (!api?.matches) { await load(true); lastFull = Date.now(); return true; }
    let changed = false;
    try {
      for (const d of liveSpieltage(api.matches)) {
        const lc = await fetchLastChange(round.jahr, d);
        if (lastChange.get(d) === lc) continue;
        const fresh = await fetchSpieltag(round.jahr, d);
        api = { ...api, matches: mergeSpieltag(api.matches, d, fresh), updatedAt: Date.now(), source: 'live' };
        lastChange.set(d, lc);
        changed = true;
      }
      if (changed) info = `Ergebnisse: live, Stand ${new Date(api.updatedAt).toLocaleString('de-DE')}`;
    } catch (e) {
      console.warn('Live-Abfrage des Spieltags fehlgeschlagen, lade die Saison', e);
      if (Date.now() - lastFull < FULL_MS) return false;
      await load(true); lastFull = Date.now(); changed = true;
    }
    return changed;
  };
  let dirty = false; // neue Daten, noch nicht gezeichnet
  let lastDraw = Date.now();
  const schedule = () => {
    if (token !== pollToken || round.kind === 'chronik') return;
    const ms = resolveResults(round, api?.matches).matches;
    if (!ms.some((m) => !m.finished)) return; // alles beendet
    pollTimer = setTimeout(async () => {
      if (token !== pollToken) return;
      const live = needsPolling(resolveResults(round, api?.matches).matches);
      if (live ? await liveUpdate() : true) dirty = true;
      if (token !== pollToken) return;
      // Neu zeichnen bei neuen Daten, sonst höchstens jede Minute (Anpfiff/Zustand hängen auch an der Uhrzeit).
      // Nicht, solange das Halbserien-Dropdown den Fokus hat: es würde sich sonst schließen.
      if ((dirty || Date.now() - lastDraw >= FULL_MS) && document.activeElement?.id !== 'round') {
        draw(); dirty = false; lastDraw = Date.now();
      }
      schedule();
    }, needsPolling(ms) ? POLL_MS : IDLE_MS);
  };
  schedule();
}
