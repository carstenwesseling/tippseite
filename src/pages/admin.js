// Verwaltung, Reiter „Halbserien & Upload“: vorhandene Halbserien, Excel-/Chronik-Upload, PDF und Werkzeuge.
import { parseChronik } from '../chronik.js';
import { getRound, deleteRound, deleteAllData, listRounds, syncRoundIndex, getSeasonMatches, setRoundEnd, setRoundSkipped, saveRoundSummary } from '../db.js';
import { roundCode, roundLabel, sameHalbserie, seasonShort } from '../halbserie.js';
import { buildTable } from '../scoring.js';
import { resolveResults } from './table.js';
import { buildTablePdf } from '../pdf.js';
import { esc, $, currentSeasonYear, downloadBlob, withBusy } from '../util.js';
import { confirmDialog } from '../dialog.js';
import { backfillSummaries, computeSummary } from '../overview.js';
import { adminGate, adminNav } from './adminshell.js';
import { excelUploadFlow } from './admin-upload.js';
import { chronikFlow } from './admin-chronik.js';

/**
 * Halbserie vorzeitig beenden: bei laufenden Halbserien (noch keine fertige Tabelle oder offene Nachholspiele) „Beenden …“,
 * bei beendeten der letzte gewertete Spieltag und „Wieder öffnen“. Chronik-Halbserien sind immer abgeschlossen.
 */
const endControls = (r) => {
  if (r.endDay) return `<span class="muted">beendet nach Spieltag ${esc(r.endDay)}</span><button data-reopen="${esc(r.id)}">Wieder öffnen</button>`;
  if (r.kind === 'chronik' || (r.summary && !r.summaryOpen?.length)) return '';
  const n = r.skipped?.length ?? 0;
  return `<button data-end="${esc(r.id)}">Beenden …</button><button data-skip="${esc(r.id)}">Spiele aus der Wertung nehmen …</button>${n ? `<span class="muted">${n} ${n === 1 ? 'Spiel zählt' : 'Spiele zählen'} nicht</span>` : ''}`;
};

/** Abgeschlossen (beendet, Chronik oder fertige Tabelle ohne offene Spiele): kann nicht gelöscht werden. */
const isClosed = (r) => Boolean(r.endDay) || r.kind === 'chronik' || Boolean(r.summary && !r.summaryOpen?.length);
let listOpen = false; // Aufklappliste „Vorhandene Halbserien“ bleibt nach Aktionen offen

export async function renderAdmin(app, session, flash = '') {
  if (!adminGate(app, session)) return;
  const rounds = await listRounds({ fresh: true });
  syncRoundIndex(rounds).catch((e) => console.error('Halbserien-Index nicht aktualisiert:', e)); // legt den Index beim ersten Besuch an
  const thisYear = currentSeasonYear();
  app.innerHTML = `
    ${adminNav('upload', session)}
    ${flash}
    <div class="row"><button class="primary" id="pdf"${rounds.length ? '' : ' disabled'}>Aktuelle Halbserie als PDF</button><button class="primary" id="pdfshare"${rounds.length ? '' : ' disabled'}>PDF teilen (WhatsApp)</button><span id="pdfmsg" class="muted" role="status"></span></div>
    <div class="card"><h3>Excel hochladen</h3>
      <p class="muted">Eine ganze Tippdatei <em>oder</em> einzelne Arbeitsblätter (je Mitspieler eine Datei, auch mehrere auf einmal).
        Saison und Hin-/Rückrunde werden aus dem Dateinamen erkannt (z. B. „Rückrunde 2526“, „22-23 H“) und können geändert werden.</p>
      <div class="row">
        <input type="file" id="file" accept=".xlsx,.xlsm,.xls" multiple />
      </div>
      <div class="row">
        <label>Saison (Startjahr) <input id="jahr" type="number" value="${thisYear}" style="width:6rem" /></label>
        <label>Typ <select id="typ"><option value="hin">Hinrunde (H)</option><option value="rueck">Rückrunde (R)</option></select></label>
        <label>Ziel <select id="target"></select></label>
        <span class="muted">Benennung: <strong id="code"></strong></span>
      </div>
      <div id="detect"></div>
      <div id="preview"></div>
    </div>
    <div class="card"><details class="rlist" id="rlist"${listOpen ? ' open' : ''}><summary><h3>Vorhandene Halbserien <span class="muted">(${rounds.length})</span></h3></summary>
      ${rounds.map((r) => `<div class="row${r.liga === 2 ? ' liga2' : ''}"><a href="#/runde/${esc(r.id)}">${esc(roundLabel(r))} · ${r.playerCount} Mitspieler</a>
        ${endControls(r)}${isClosed(r) ? '<span class="muted" title="Abgeschlossene Halbserien können nicht gelöscht werden.">abgeschlossen</span>' : `<button data-del="${esc(r.id)}">Löschen</button>`}</div><div class="endbox" data-endbox="${esc(r.id)}" hidden></div>`).join('') || '<span class="muted">Keine</span>'}
      </details>
      <div class="row"><button id="refresh">Ergebnisse von OpenLigaDB jetzt aktualisieren</button><span id="refmsg" class="muted" role="status"></span></div>
      <div class="row"><button id="summ" title="Speichert die Tabellen abgeschlossener Halbserien, damit die Bestenliste schnell lädt.">Tabellen für die Bestenliste berechnen</button><span id="summmsg" class="muted" role="status"></span></div>
      <div class="row"><button id="logos" title="Holt die Logos aller Vereine der 1.–3. Liga (aktuelle Saison) neu. Fehlende werden beim Öffnen der Verwaltung automatisch nachgeladen.">Vereinslogos aktualisieren</button><span id="logomsg" class="muted" role="status"></span></div>
    </div>
    ${session.isOwner ? `<div class="card"><h3>Alle Daten löschen</h3>
      <p class="muted">Löscht alle Halbserien samt Mitspielern, alle Mitglieder und die zwischengespeicherten Ergebnisse. Admin-Zugänge bleiben bestehen.
        Das kann nicht rückgängig gemacht werden.</p>
      <div class="row"><label>Zur Bestätigung <strong>LÖSCHEN</strong> eingeben <input id="wipeconfirm" autocomplete="off" style="width:8rem" /></label>
        <button id="wipe" disabled>Alle Daten löschen</button><span id="wipemsg"></span></div>
    </div>` : ''}`;

  const preview = $('#preview');

  // Ziel: vorhandene Halbserie (gleiche Saison + Typ) oder neu anlegen.
  const refreshTarget = () => {
    const jahr = Number($('#jahr').value);
    const typ = $('#typ').value;
    const code = roundCode({ jahr, typ });
    const existing = rounds.find((r) => sameHalbserie(r, { jahr, typ }));
    $('#code').textContent = code;
    $('#target').innerHTML = existing
      ? `<option value="${esc(existing.id)}">Zu vorhandener Halbserie ${esc(code)} hinzufügen (${existing.playerCount} Mitspieler)</option>
         <option value="new">Zusätzliche neue Halbserie ${esc(code)} anlegen</option>`
      : `<option value="new">Neue Halbserie ${esc(code)} anlegen</option>`;
  };
  $('#jahr').addEventListener('input', refreshTarget);
  $('#typ').addEventListener('change', refreshTarget);
  refreshTarget();

  const ctx = { preview, rounds, refreshTarget, done: (flash) => renderAdmin(app, session, flash) };
  $('#file').addEventListener('change', async (e) => {
    const files = [...e.target.files];
    if (!files.length) return;
    if (files.length === 1) { // eine Chronik-Datei (je Blatt eine Halbserie) wird gesondert importiert
      let bytes = null, isChronik = false;
      try {
        bytes = new Uint8Array(await files[0].arrayBuffer());
        isChronik = !!parseChronik(bytes);
      } catch { /* kein lesbares Chronik-Format */ }
      if (isChronik) { $('#detect').innerHTML = ''; await chronikFlow(bytes, files[0].name, ctx); return; }
    }
    await excelUploadFlow(files, ctx);
  });

  // Halbserie vorzeitig beenden: letzten gewerteten Spieltag wählen (vorbelegt mit dem zuletzt abgeschlossenen)
  const endFail = (e) => renderAdmin(app, session, `<div class="msg err" role="alert">Fehlgeschlagen: ${esc(e.message)}</div>`);
  app.querySelectorAll('[data-end]').forEach((b) => b.addEventListener('click', () => withBusy(b, async () => {
    const meta = rounds.find((r) => r.id === b.dataset.end);
    const box = app.querySelector(`[data-endbox="${CSS.escape(meta.id)}"]`);
    const [round, api] = await Promise.all([getRound(meta.id), getSeasonMatches(meta.jahr, { canWrite: true }).catch(() => null)]);
    const { spieltage, doneDays, matches } = resolveResults(round, api?.matches);
    if (!spieltage.length) throw new Error('Für diese Halbserie sind keine Spieltage bekannt.');
    const def = doneDays.length ? Math.max(...doneDays) : spieltage[0];
    const openUpTo = (day) => matches.filter((m) => m.spieltag <= day && !m.finished); // zählen nach dem Beenden nie mehr
    box.innerHTML = `<div class="card"><h4>${esc(roundLabel(meta))} beenden</h4>
      <div class="row"><label>Letzter gewerteter Spieltag <select data-endday>${spieltage.map((d) => `<option value="${d}"${d === def ? ' selected' : ''}>${d}${doneDays.includes(d) ? '' : ' (noch nicht vollständig gespielt)'}</option>`).join('')}</select></label></div>
      <p class="muted">Das Beenden ist endgültig: Es zählen nur die Spiele bis zu diesem Spieltag, die jetzt schon beendet sind.
        Spieltage danach und noch offene Spiele zählen nie mehr, auch wenn sie später gespielt werden. Die Tabelle wird gespeichert und erscheint in der Bestenliste.
        Mit „Wieder öffnen“ lässt sich das rückgängig machen.</p>
      <div class="msg warn" data-endopen hidden></div>
      <div class="row"><button class="primary" data-endgo>Halbserie beenden</button><button data-endcancel>Abbrechen</button><span class="muted" role="status" data-endmsg></span></div></div>`;
    box.hidden = false;
    const showOpen = () => { // offene Spiele bis zum gewählten Spieltag nennen: sie fallen beim Beenden weg
      const open = openUpTo(Number(box.querySelector('[data-endday]').value)), el = box.querySelector('[data-endopen]');
      el.hidden = !open.length;
      el.textContent = open.length ? `Zählen nicht (${open.length} noch offene Spiele): ${open.map((m) => `${m.home} – ${m.away} (Spieltag ${m.spieltag})`).join(', ')}` : '';
    };
    box.querySelector('[data-endday]').addEventListener('change', showOpen);
    showOpen();
    box.querySelector('[data-endcancel]').addEventListener('click', () => { box.hidden = true; box.innerHTML = ''; });
    const go = box.querySelector('[data-endgo]');
    go.addEventListener('click', () => withBusy(go, async () => {
      const day = Number(box.querySelector('[data-endday]').value);
      box.querySelector('[data-endmsg]').textContent = 'Speichere …';
      await setRoundEnd(meta.id, day, openUpTo(day).map((m) => m.key));
      const s = await computeSummary({ ...meta, endDay: day }, { canWrite: true });
      if (s) await saveRoundSummary(meta.id, s.rows, s.openKeys);
      renderAdmin(app, session, `<div class="msg ok">${esc(roundLabel(meta))} ist nach Spieltag ${day} beendet. ${s ? 'Die Tabelle ist für die Bestenliste gespeichert.' : ''}</div>`);
    }, endFail));
  }, endFail)));
  // Einzelne Spiele der letzten beiden Spieltage aus der Wertung nehmen (z. B. verlegte Spiele): zählen für niemanden
  app.querySelectorAll('[data-skip]').forEach((b) => b.addEventListener('click', () => withBusy(b, async () => {
    const meta = rounds.find((r) => r.id === b.dataset.skip);
    const box = app.querySelector(`[data-endbox="${CSS.escape(meta.id)}"]`);
    const [round, api] = await Promise.all([getRound(meta.id), getSeasonMatches(meta.jahr, { canWrite: true }).catch(() => null)]);
    const byKey = new Map((api?.matches ?? []).map((m) => [m.key, m]));
    const ms = round.order.map((o) => byKey.get(o.key)).filter(Boolean);
    if (!ms.length) throw new Error('Die Spiele dieser Halbserie sind gerade nicht von OpenLigaDB abrufbar.');
    const lastTwo = [...new Set(ms.map((m) => m.spieltag))].sort((x, y) => x - y).slice(-2);
    const skipped = new Set(round.skipped ?? []);
    const stateOf = (m) => (m.finished ? `${m.h}:${m.g}` : m.kickoff ? new Date(m.kickoff).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'ohne Termin');
    box.innerHTML = `<div class="card"><h4>${esc(roundLabel(meta))}: Spiele aus der Wertung nehmen</h4>
      <p class="muted">Angehakte Spiele bringen niemandem Punkte, auch wenn sie später gespielt werden. Die Halbserie wartet nicht auf sie.
        Für die Mitspieler stehen sie grau mit rot durchgestrichener Paarung und „zählt nicht“ da. Haken entfernen macht es rückgängig.</p>
      ${lastTwo.map((d) => `<h5>Spieltag ${d}</h5>${ms.filter((m) => m.spieltag === d).sort((x, y) => (x.kickoff ?? Infinity) - (y.kickoff ?? Infinity)).map((m) => `
        <div class="row"><label><input type="checkbox" data-sk="${esc(m.key)}"${skipped.has(m.key) ? ' checked' : ''}> ${esc(m.home)} – ${esc(m.away)} <span class="muted">(${esc(stateOf(m))})</span></label></div>`).join('')}`).join('')}
      <div class="row"><button class="primary" data-skipgo>Speichern</button><button data-skipcancel>Abbrechen</button><span class="muted" role="status" data-skipmsg></span></div></div>`;
    box.hidden = false;
    box.querySelector('[data-skipcancel]').addEventListener('click', () => { box.hidden = true; box.innerHTML = ''; });
    const go = box.querySelector('[data-skipgo]');
    go.addEventListener('click', () => withBusy(go, async () => {
      const shown = new Set([...box.querySelectorAll('[data-sk]')].map((c) => c.dataset.sk));
      const keys = [...[...skipped].filter((k) => !shown.has(k)), ...[...box.querySelectorAll('[data-sk]:checked')].map((c) => c.dataset.sk)];
      box.querySelector('[data-skipmsg]').textContent = 'Speichere …';
      await setRoundSkipped(meta.id, keys);
      renderAdmin(app, session, `<div class="msg ok">${esc(roundLabel(meta))}: ${keys.length ? `${keys.length} ${keys.length === 1 ? 'Spiel zählt' : 'Spiele zählen'} nicht.` : 'Alle Spiele zählen wieder.'}</div>`);
    }, endFail));
  }, endFail)));
  app.querySelectorAll('[data-reopen]').forEach((b) => b.addEventListener('click', async () => {
    const meta = rounds.find((r) => r.id === b.dataset.reopen);
    if (!(await confirmDialog(`${roundLabel(meta)} wieder öffnen? Danach zählen wieder alle Spieltage.`, { ok: 'Wieder öffnen' }))) return;
    withBusy(b, async () => {
      await setRoundEnd(meta.id, null);
      renderAdmin(app, session, `<div class="msg ok">${esc(roundLabel(meta))} ist wieder geöffnet; alle Spieltage zählen.</div>`);
    }, endFail);
  }));

  $('#rlist').addEventListener('toggle', (e) => { listOpen = e.currentTarget.open; });
  app.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    const meta = rounds.find((r) => r.id === b.dataset.del);
    if (!meta || isClosed(meta)) return; // abgeschlossene Halbserien werden nicht gelöscht
    if (!(await confirmDialog(`${roundLabel(meta)} mit allen Mitspielern wirklich löschen?`, { ok: 'Löschen', danger: true }))) return;
    withBusy(b, async () => { await deleteRound(b.dataset.del); renderAdmin(app, session); },
      (e) => renderAdmin(app, session, `<div class="msg err" role="alert">Löschen fehlgeschlagen: ${esc(e.message)}</div>`));
  }));

  if ($('#wipe')) {
    $('#wipeconfirm').addEventListener('input', () => { $('#wipe').disabled = $('#wipeconfirm').value.trim() !== 'LÖSCHEN'; });
    $('#wipe').addEventListener('click', async () => {
      if (!(await confirmDialog('Wirklich ALLE Daten (Halbserien, Mitspieler, Mitglieder, Ergebnisse) unwiderruflich löschen?', { ok: 'Alle Daten löschen', danger: true }))) return;
      $('#wipe').disabled = true;
      $('#wipemsg').textContent = 'Lösche …';
      try {
        const n = await deleteAllData();
        renderAdmin(app, session, `<div class="msg ok">Alle Daten gelöscht: ${n.rounds} Halbserien, ${n.members} Mitglieder, ${n.results} gespeicherte Ergebnis-Saisons.</div>`);
      } catch (err) {
        $('#wipemsg').innerHTML = `<span class="msg err">${esc(err.message)}</span>`;
        $('#wipe').disabled = false;
      }
    });
  }

  // PDF der aktuellsten Halbserie: Download oder Teilen (auf dem Handy z. B. an eine WhatsApp-Gruppe).
  const makePdf = async () => {
    const r = rounds[0];
    const [round, api] = await Promise.all([getRound(r.id), getSeasonMatches(r.jahr, { canWrite: true })]);
    const { spieltage: alle, results } = resolveResults(round, api.matches);
    const table = buildTable(round.players, results, alle);
    // nur Spieltage mit Ergebnissen (bzw. Chronik-Daten), noch nicht gespielte Spalten entfallen
    const played = new Set([...results.map((x) => x.spieltag), ...round.players.flatMap((p) => Object.keys(p.perDay ?? {}).map(Number))]);
    const spieltage = alle.filter((d) => played.has(d));
    const blob = await buildTablePdf(table, spieltage, roundLabel(r));
    return { blob, name: `Tabelle_${roundCode(r)}.pdf`, title: roundLabel(r) };
  };
  const download = ({ blob, name }) => downloadBlob(blob, name);
  const pdfAction = (btn, fn) => btn.addEventListener('click', () => withBusy(btn, async () => {
    $('#pdfmsg').textContent = 'Erzeuge PDF …';
    await fn(await makePdf()); $('#pdfmsg').textContent = '';
  }, (e) => { $('#pdfmsg').innerHTML = e.name === 'AbortError' ? '' : `<span class="msg err">${esc(e.message)}</span>`; }));
  pdfAction($('#pdf'), async (pdf) => download(pdf));
  pdfAction($('#pdfshare'), async (pdf) => {
    const file = new File([pdf.blob], pdf.name, { type: 'application/pdf' });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: pdf.title }); return; }
    download(pdf); // Browser ohne Datei-Teilen (meist Desktop): PDF laden, per Hand in WhatsApp anhängen
    $('#pdfmsg').textContent = 'Dieser Browser kann nicht direkt teilen: PDF wurde geladen, bitte in WhatsApp anhängen.';
  });
  $('#summ').addEventListener('click', () => withBusy($('#summ'), async () => {
    $('#summmsg').textContent = 'Berechne …';
    const r = await backfillSummaries(({ done, total }) => { $('#summmsg').textContent = `Berechne … ${done}/${total}`; });
    $('#summmsg').textContent = `${r.saved} Tabellen gespeichert, ${r.existing} waren schon vorhanden, ${r.open} Halbserien noch nicht abgeschlossen.`;
  }, (err) => { $('#summmsg').textContent = err.message; }));
  $('#logos').addEventListener('click', () => withBusy($('#logos'), async () => {
    $('#logomsg').textContent = 'Lade Vereinsliste …';
    const { syncTeamLogos } = await import('../logosync.js');
    const r = await syncTeamLogos({ force: true, onProgress: ({ done, total, name }) => { $('#logomsg').textContent = name ? `Logo ${done + 1}/${total}: ${name} …` : ''; } });
    $('#logomsg').textContent = `${r.updated} Logos gespeichert (${r.teams} Vereine).${r.failed.length ? ` Nicht geladen: ${r.failed.join(', ')} – beim nächsten Öffnen der Verwaltung wird es erneut versucht.` : ''}`;
  }, (err) => { $('#logomsg').textContent = `Fehlgeschlagen: ${err.message}`; }));
  $('#refresh').addEventListener('click', () => withBusy($('#refresh'), async () => {
    $('#refmsg').textContent = 'Lade …';
    const jahr = Number($('#jahr').value);
    const r = await getSeasonMatches(jahr, { canWrite: true, force: true });
    $('#refmsg').textContent = `${r.matches.filter((m) => m.finished).length} beendete Spiele (Saison ${seasonShort(jahr)}) gespeichert.`;
  }, (err) => { $('#refmsg').textContent = err.message; }));
}
