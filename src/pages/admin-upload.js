// Verwaltung: Upload von Excel-Tippdateien (ganze Datei oder einzelne Arbeitsblätter je Mitspieler).
import { parseWorkbook, mergeParsed } from '../excel.js';
import { planTeams, findNameGroups, findSpellingVariants, mergePlayers } from '../matching.js';
import { fetchTeams } from '../openliga.js';
import { BUNDESLIGA_FALLBACK } from '../teams.js';
import { saveRound, addPlayersToRound, ensureMembers } from '../db.js';
import { detectHalbserie, nameFromFilename, roundCode } from '../halbserie.js';
import { esc, $ } from '../util.js';
import { nameGroupsHtml, readMerges } from './namegroups.js';

/**
 * Liest die Dateien, schlägt Saison/Typ, Vereinsnamen und Namenszusammenführungen vor und speichert nach Bestätigung.
 * @param {File[]} files
 * @param {object} ctx { preview: Container, refreshTarget: () => void (Ziel-Auswahl aktualisieren), done: (Meldung) => Verwaltung neu zeigen }
 */
export async function excelUploadFlow(files, ctx) {
  const { preview, refreshTarget } = ctx;
  const parts = [];
  const errors = [];
  const sources = []; // { bytes, fallbackName } für das erneute Einlesen mit Umbenennung
  for (const f of files) {
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const fallbackName = nameFromFilename(f.name);
      parts.push(parseWorkbook(bytes, { fallbackName }));
      sources.push({ bytes, fallbackName });
    } catch (err) {
      errors.push(`${f.name}: ${err.message}`);
    }
  }
  if (!parts.length) {
    preview.innerHTML = errors.map((m) => `<div class="msg err">Datei nicht lesbar: ${esc(m)}</div>`).join('');
    return;
  }
  let parsed = mergeParsed(parts);

  // Saison/Typ aus den Dateinamen vorbelegen (manuell änderbar)
  const det = files.map((f) => detectHalbserie(f.name));
  const jahre = [...new Set(det.map((d) => d.jahr).filter((j) => j !== null))];
  const typen = [...new Set(det.map((d) => d.typ).filter(Boolean))];
  if (jahre.length) $('#jahr').value = jahre[0];
  if (typen.length) $('#typ').value = typen[0];
  refreshTarget();
  const hints = [];
  if (jahre.length && typen.length) hints.push(`<div class="msg ok">Erkannt aus Dateiname: ${esc(roundCode({ jahr: jahre[0], typ: typen[0] }))} – bitte kurz prüfen.</div>`);
  else hints.push('<div class="msg warn">Saison und/oder Typ konnten nicht eindeutig aus dem Dateinamen erkannt werden – bitte oben auswählen.</div>');
  if (jahre.length > 1 || typen.length > 1) hints.push('<div class="msg warn">Die Dateinamen deuten auf unterschiedliche Halbserien hin – bitte nur Dateien einer Halbserie gemeinsam hochladen.</div>');
  $('#detect').innerHTML = hints.join('');

  // Rückfrage: Vereine mit aktueller Bundesliga abgleichen, Mitspielernamen prüfen.
  let bundesliga = BUNDESLIGA_FALLBACK, teamSource = 'feste Liste (OpenLigaDB nicht erreichbar)';
  try {
    bundesliga = await fetchTeams(Number($('#jahr').value));
    teamSource = `OpenLigaDB, Saison ${$('#jahr').value}`;
  } catch { /* Fallback */ }
  const teamPlan = planTeams(parsed.teams, bundesliga).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const playerNames = parsed.players.map((p) => p.name);
  const nvariants = findSpellingVariants(playerNames);
  const nFrom = new Set(nvariants.map((v) => v.from));
  const nameGroups = [...nvariants.map((v) => [v.from, v.to]), ...findNameGroups(playerNames.filter((n) => !nFrom.has(n)))];
  const npre = new Map(nvariants.map((v, i) => [i, v.to]));
  const opts = (sel) => `<option value="">– unverändert lassen –</option>${[...bundesliga].sort((a, b) => a.localeCompare(b, 'de'))
    .map((t) => `<option ${t === sel ? 'selected' : ''}>${esc(t)}</option>`).join('')}`;
  preview.innerHTML = `
    ${errors.map((m) => `<div class="msg err">Datei nicht lesbar: ${esc(m)}</div>`).join('')}
    <div class="msg ok">${parsed.players.length} Spielerblätter gefunden. Bitte Zuordnung prüfen und bestätigen.</div>
    <h4>Vereine → aktuelle Bundesliga <span class="muted">(${esc(teamSource)})</span></h4>
    ${teamPlan.map((t, i) => `<div class="row"><span style="min-width:9rem">${esc(t.name)}</span> →
      <select data-team="${i}">${opts(t.suggestion)}</select>
      ${t.suggestion === null ? '<span class="msg err">Kein Vorschlag – bitte wählen</span>'
        : t.sure ? '' : '<span class="msg warn">Umbenennung vorgeschlagen</span>'}</div>`).join('')}
    ${nameGroups.length ? `<h4>Mitspielernamen – gehören diese zusammen?</h4>
      ${nameGroupsHtml(nameGroups, { id: 'g', pre: npre })}` : ''}
    <div class="row"><button id="confirm">Zuordnung bestätigen</button></div>`;

  $('#confirm').addEventListener('click', () => {
    const rename = {}, notes = [];
    teamPlan.forEach((t, i) => {
      const to = $(`[data-team="${i}"]`).value;
      if (to && to !== t.name) { rename[t.name] = to; notes.push(`Verein „${t.name}“ → „${to}“`); }
    });
    const merges = readMerges(preview, nameGroups, 'g');
    parsed = mergeParsed(sources.map((x) => parseWorkbook(x.bytes, { fallbackName: x.fallbackName, rename })));
    const merged = mergePlayers(parsed.players, merges);
    parsed.players = merged.players;
    merges.forEach((m) => notes.push(`Mitspieler zusammengeführt: ${m.names.join(' + ')} → „${m.into}“`));
    showFinal(parsed, errors, [...notes, ...merged.conflicts], ctx);
  });
}

function showFinal(parsed, errors, notes, { preview, done }) {
  preview.innerHTML = `
    ${errors.map((m) => `<div class="msg err">Datei nicht lesbar: ${esc(m)}</div>`).join('')}
    <div class="msg ok">${parsed.players.length} Spielerblätter, ${parsed.order.length} Spiele je Blatt.
      ${parsed.excelResults ? `${parsed.excelResults.length} Ergebnisse im Blatt „Ergebnisse“ (Fallback).` : ''}</div>
    ${[...notes, ...parsed.warnings].map((w) => `<div class="msg warn">${esc(w)}</div>`).join('')}
    <div class="muted">Übersprungene Blätter: ${esc(parsed.ignored.join(', ') || '–')}</div>
    <details ${parsed.players.length <= 10 ? 'open' : ''}><summary>Mitspieler auswählen</summary>${parsed.players.map((p, i) =>
      `<label style="display:block"><input type="checkbox" data-p="${i}" checked /> ${esc(p.name)}
        <span class="muted">(${p.tipCount}/${p.matchCount} Tipps)</span></label>`).join('')}</details>
    <div class="row"><button id="save">Speichern</button><span id="savemsg"></span></div>
    <div class="muted">Bei „Zu vorhandener Halbserie hinzufügen“ werden Mitspieler mit gleichem Namen überschrieben.</div>`;

  $('#save').addEventListener('click', async () => {
    const chosen = parsed.players.filter((_, i) => $(`[data-p="${i}"]`).checked);
    const jahr = Number($('#jahr').value);
    const typ = $('#typ').value;
    if (!chosen.length) { $('#savemsg').innerHTML = '<span class="msg err">Kein Mitspieler ausgewählt.</span>'; return; }
    if (!Number.isInteger(jahr) || jahr < 1990 || jahr > 2100) { $('#savemsg').innerHTML = '<span class="msg err">Ungültige Saison.</span>'; return; }
    $('#save').disabled = true;
    try {
      const target = $('#target').value;
      const code = roundCode({ jahr, typ });
      let id;
      if (target === 'new') {
        id = await saveRound({ jahr, typ, order: parsed.order, excelResults: parsed.excelResults, players: chosen });
      } else {
        id = target;
        await addPlayersToRound(id, { players: chosen, order: parsed.order, excelResults: parsed.excelResults });
      }
      const added = await ensureMembers(chosen.map((p) => p.name));
      const memberMsg = added.length
        ? `Neue Mitglieder (${added.length}): ${added.map(esc).join('; ')}.`
        : 'Keine neuen Mitglieder.';
      done(`<div class="msg ok">${chosen.length} Mitspieler in ${esc(code)} gespeichert.
        ${memberMsg} <a href="#/runde/${esc(id)}">Zur Tabelle</a> · <a href="#/admin/mitglieder">Mitglieder</a></div>`);
    } catch (err) {
      $('#savemsg').innerHTML = `<span class="msg err">${esc(err.message)}</span>`;
      $('#save').disabled = false;
    }
  });
}
