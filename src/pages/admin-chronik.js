// Verwaltung: Import einer Chronik-Datei (je Blatt eine Halbserie mit Punkten pro Spieltag).
import { parseChronik, renameChronik } from '../chronik.js';
import { findNameGroups, findSpellingVariants } from '../matching.js';
import { saveRound, addStatsToRound, deleteRound, ensureMembers, listMembers, memberNames } from '../db.js';
import { roundCode, roundLabel, sameHalbserie, normName } from '../halbserie.js';
import { esc, $ } from '../util.js';
import { nameGroupsHtml, readMerges } from './namegroups.js';

/**
 * Chronik-Datei (je Blatt eine Halbserie mit Punkten pro Spieltag, nur Spalten A–S): Vorschau zeigen und importieren.
 * @param {object} ctx { preview: Container, rounds: vorhandene Halbserien, done: (Meldung) => Verwaltung neu zeigen }
 * @param {object|null} fixes Korrekturen je Blatt (null = empfohlene vorauswählen)
 */
export async function chronikFlow(bytes, filename, ctx, fixes = null) {
  const { preview, rounds, done } = ctx;
  // Beim ersten Mal die empfohlenen Korrekturen vorauswählen; danach gilt die Auswahl des Nutzers.
  if (!fixes) {
    const first = parseChronik(bytes);
    fixes = Object.fromEntries(first.issues.filter((i) => i.fix && i.recommended).map((i) => [i.sheet, i.fix]));
  }
  const chronik = parseChronik(bytes, { fixes });
  const issueSheets = new Set(chronik.issues.map((i) => i.sheet));
  const skipped = chronik.ignored.filter((n) => !issueSheets.has(n));
  const members = await listMembers().catch(() => []);
  // 1) Namen, die schon als Alias eines Mitglieds bekannt sind, auf den Mitgliedsnamen abbilden.
  const aliasMap = {};
  const importNames = [...new Set(chronik.rounds.flatMap((r) => r.players.map((p) => p.name)))];
  for (const n of importNames) {
    const m = members.find((x) => memberNames(x).includes(normName(n)));
    if (m && m.name !== n) aliasMap[n] = m.name;
  }
  const known = new Set(members.map((m) => m.name));
  // 2) Unsichere Fälle: ähnliche Namen in der Datei oder zu vorhandenen Mitgliedern.
  const effective = [...new Set(importNames.map((n) => aliasMap[n] ?? n))];
  // Gleiche Schreibweisen (nur Zeichensetzung/Groß-Kleinschreibung/Leerzeichen anders): je Variante ein Vorschlag, vorausgewählt.
  const counts = new Map();
  for (const r of chronik.rounds) for (const p of r.players) { const c = aliasMap[p.name] ?? p.name; counts.set(c, (counts.get(c) ?? 0) + 1); }
  const variants = findSpellingVariants([...effective, ...known], { known, counts })
    .filter((v) => effective.includes(v.from) && !known.has(v.from));
  const fromSet = new Set(variants.map((v) => v.from));
  const otherGroups = findNameGroups([...new Set([...effective, ...known])].filter((n) => !fromSet.has(n)), { strict: true })
    .filter((g) => g.some((n) => effective.includes(n)) && !g.every((n) => known.has(n)));
  const groups = [...variants.map((v) => [v.from, v.to]), ...otherGroups];
  const pre = new Map(variants.map((v, i) => [i, v.to])); // Gruppe -> vorgeschlagener Zielname

  preview.innerHTML = `
    <div class="msg ok">Chronik-Datei „${esc(filename)}“ erkannt: ${chronik.rounds.length} Halbserien, ${importNames.length} verschiedene Namen.
      Gelesen werden nur die Spalten A–S (Platz, Name, Spieltage 1–17); zusätzlich werden die Spalten „2er“ und „1er“ (erkannt an der Überschrift) übernommen, Gesamt und der Rest rechts davon wird ignoriert.</div>
    ${chronik.issues.length ? `<h4>Fehlerhafte Arbeitsblätter (${chronik.issues.length})</h4>
      <div class="muted">Diese Blätter weichen vom erwarteten Aufbau ab. Mit Haken wird der Korrekturvorschlag beim Import angewendet,
        ohne Haken wird das Blatt übersprungen. Die Excel-Datei selbst bleibt unverändert.</div>
      ${chronik.issues.some((i) => i.kind === 'totals') ? `<div class="row"><button data-allkind="totals">Alle Blätter mit nur Gesamtpunkten ${
        chronik.issues.filter((i) => i.kind === 'totals').every((i) => i.applied) ? 'wieder ausschließen' : 'einbeziehen'}</button></div>` : ''}
      ${chronik.issues.map((i, n) => `<div class="card">
        <strong>${esc(i.sheet)}</strong>
        <div class="msg ${i.applied ? 'ok' : 'warn'}">${esc(i.problem)}</div>
        <div class="muted">Vorschlag: ${esc(i.suggestion)}</div>
        ${i.fix ? `<label style="display:block"><input type="checkbox" data-fix="${n}" ${i.applied ? 'checked' : ''} /> ${esc(i.fixLabel)}${i.applied ? ' – wird angewendet' : ''}</label>`
          : '<div class="muted">Keine automatische Korrektur möglich – Blatt wird übersprungen.</div>'}
      </div>`).join('')}` : ''}
    ${[...chronik.warnings, ...(skipped.length ? [`Übersprungene Blätter: ${skipped.join(', ')}`] : [])]
      .map((w) => `<div class="msg warn">${esc(w)}</div>`).join('')}
    <h4>Halbserien</h4>
    <div class="rlist">${chronik.rounds.map((r, i) => {
      const ex = rounds.find((x) => sameHalbserie(x, r));
      return `<label class="ritem${r.liga === 2 ? ' liga2' : ''}"><input type="checkbox" data-r="${i}" checked />
        <span>${esc(roundLabel(r))} <span class="muted">(Blatt „${esc(r.sheet)}“, ${r.players.length} Mitspieler)</span>
        ${ex ? `<span class="rnote">Es gibt schon ${esc(roundLabel(ex))} – ${ex.kind === 'chronik' ? 'wird ersetzt' : 'wird als zusätzliche Halbserie angelegt'}</span>` : ''}</span></label>`;
    }).join('')}</div>
    ${Object.keys(aliasMap).length ? `<h4>Bekannte Schreibweisen (Mitglieder-Aliase)</h4>
      <div class="muted">${Object.entries(aliasMap).map(([a, b]) => `${esc(a)} → ${esc(b)}`).join(' · ')}</div>` : ''}
    ${groups.length ? `<h4>Namen prüfen – gehören diese zusammen?</h4>
      ${nameGroupsHtml(groups, { id: 'cg', pre, known })}`
      : '<div class="msg ok">Keine unklaren Namen gefunden.</div>'}
    <div class="row"><button id="cimport">Importieren</button>
      <button id="cstats" title="Trägt nur 2er und 1er bei bereits vorhandenen Chronik-Halbserien ein; Punkte und alles andere bleiben unverändert.">Nur 2er/1er ergänzen</button><span id="cmsg"></span></div>`;

  const withFix = (base, sheet, fix, on) => {
    const next = { ...base };
    const list = new Set([].concat(next[sheet] ?? []));
    if (on) list.add(fix); else list.delete(fix);
    if (list.size) next[sheet] = [...list]; else delete next[sheet];
    return next;
  };
  preview.querySelectorAll('[data-fix]').forEach((box) => box.addEventListener('change', () => {
    const i = chronik.issues[Number(box.dataset.fix)];
    chronikFlow(bytes, filename, ctx, withFix(fixes, i.sheet, i.fix, box.checked));
  }));
  preview.querySelectorAll('[data-allkind]').forEach((btn) => btn.addEventListener('click', () => {
    const tot = chronik.issues.filter((i) => i.kind === 'totals');
    const on = !tot.every((i) => i.applied);
    const next = tot.reduce((acc, i) => withFix(acc, i.sheet, i.fix, on), fixes);
    chronikFlow(bytes, filename, ctx, next);
  }));

  $('#cstats').addEventListener('click', async () => {
    const sel = chronik.rounds.filter((_, i) => $(`[data-r="${i}"]`).checked);
    // nur bestehende Chronik-Halbserien mit 2er/1er-Werten; andere (z. B. die laufende Halbserie) bleiben unberührt
    const targets = sel.map((r) => ({ r, ex: rounds.find((x) => sameHalbserie(x, r) && x.kind === 'chronik') }))
      .filter((t) => t.ex && t.r.players.some((p) => typeof p.zwei === 'number' || typeof p.eins === 'number'));
    if (!targets.length) { $('#cmsg').innerHTML = '<span class="msg err">Keine passende, schon vorhandene Halbserie mit 2er/1er-Werten ausgewählt.</span>'; return; }
    $('#cstats').disabled = true; $('#cimport').disabled = true;
    let updated = 0;
    const missing = [];
    try {
      for (const { r, ex } of targets) {
        const res = await addStatsToRound(ex.id, r.players, aliasMap);
        updated += res.updated;
        res.unmatched.forEach((n) => missing.push(`${roundCode(r)}: ${n}`));
      }
      done(`<div class="msg ok">2er/1er bei ${updated} Spielern in ${targets.length} Halbserien ergänzt.
        ${missing.length ? `Nicht zugeordnet (${missing.length}): ${missing.map(esc).join('; ')}.` : ''}</div>`);
    } catch (err) {
      $('#cmsg').innerHTML = `<span class="msg err">${esc(err.message)}</span>`;
      $('#cstats').disabled = false; $('#cimport').disabled = false;
    }
  });

  $('#cimport').addEventListener('click', async () => {
    const map = { ...aliasMap };
    const notes = [];
    for (const { names, into } of readMerges(preview, groups, 'cg')) {
      for (const n of names) {
        if (n === into) continue;
        for (const orig of importNames) if ((aliasMap[orig] ?? orig) === n) map[orig] = into;
        notes.push(`${n} → ${into}`);
      }
    }
    const warnings = [];
    const chosen = renameChronik(chronik.rounds.filter((_, i) => $(`[data-r="${i}"]`).checked), map, warnings);
    if (!chosen.length) { $('#cmsg').innerHTML = '<span class="msg err">Keine Halbserie ausgewählt.</span>'; return; }
    const dup = chosen.find((r, i) => chosen.findIndex((x) => sameHalbserie(x, r)) !== i);
    if (dup) { $('#cmsg').innerHTML = `<span class="msg err">${esc(roundLabel(dup))} kommt mehrfach vor – bitte nur ein Blatt je Halbserie und Liga auswählen (Blattname prüfen, z. B. L1/L2).</span>`; return; }
    $('#cimport').disabled = true;
    try {
      for (const r of chosen) {
        const old = rounds.find((x) => sameHalbserie(x, r) && x.kind === 'chronik');
        if (old) await deleteRound(old.id);
        await saveRound({ jahr: r.jahr, typ: r.typ, kind: 'chronik', liga: r.liga, spieltage: r.spieltage, totalsOnly: r.totalsOnly, players: r.players });
      }
      const added = await ensureMembers(chosen.flatMap((r) => r.players.map((p) => p.name)));
      done(`<div class="msg ok">${chosen.length} Halbserien aus der Chronik importiert.
        ${added.length ? `Neue Mitglieder (${added.length}): ${added.map(esc).join('; ')}.` : 'Keine neuen Mitglieder.'}
        ${notes.length ? `Zusammengeführt: ${notes.map(esc).join('; ')}.` : ''}
        ${warnings.map(esc).join(' ')}</div>`);
    } catch (err) {
      $('#cmsg').innerHTML = `<span class="msg err">${esc(err.message)}</span>`;
      $('#cimport').disabled = false;
    }
  });
}
