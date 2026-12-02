import {
  listRounds, listMembers, getMember, ensureMembers, saveMember, deleteMember, setMemberFan,
} from '../db.js';
import { fetchTeamList } from '../openliga.js';
import { computeOverview, rowOfMember } from '../overview.js';
import { roundCode, roundLabel, normName } from '../halbserie.js';
import { adminGate, adminNav } from './adminshell.js';
import { pointsCardHtml } from './punkte.js';
import { esc, $, sortTh, withBusy, currentSeasonYear } from '../util.js';
import { confirmDialog } from '../dialog.js';

const memberHref = (m) => `#/admin/mitglied/${encodeURIComponent(m.id)}`;
const LIGEN = [['bl1', '1. Bundesliga'], ['bl2', '2. Bundesliga'], ['bl3', '3. Liga']];

/** Vereine der ersten drei Ligen der laufenden Saison (je Liga null, wenn OpenLigaDB nicht erreichbar ist). */
const loadLeagues = () => Promise.all(LIGEN.map(async ([liga, label]) =>
  ({ label, teams: await fetchTeamList(currentSeasonYear(), liga).catch(() => null) })));

const logoImg = (fan) => (fan?.icon ? `<img class="fan" src="${esc(fan.icon)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : '');

/** Übersicht: alle Mitglieder × alle Halbserien (Punkte und Rang). */
export async function renderMembers(app, session, flash = '') {
  if (!adminGate(app, session)) return;
  const [members, rounds, leagues] = await Promise.all([listMembers(), listRounds(), loadLeagues()]);
  const overview = await computeOverview(rounds, { canWrite: true });
  const iconOf = new Map(leagues.flatMap((l) => (l.teams ?? []).map((t) => [t.name, t.icon])));
  const leaguesMissing = leagues.some((l) => !l.teams);

  const rows = members.map((m) => {
    const cells = overview.map((o) => rowOfMember(m, o.table));
    const sum = cells.reduce((a, c) => a + (c?.total ?? 0), 0);
    return { m, cells, sum, count: cells.filter(Boolean).length };
  });

  app.innerHTML = `
    ${adminNav('members', session)}
    ${flash}
    <div class="card"><h3>Mitglieder (${members.length})</h3>
      <div class="row">
        <input id="newname" placeholder="Neues Mitglied, z. B. Meier,H." aria-label="Name des neuen Mitglieds" />
        <button id="add">Hinzufügen</button>
      </div>
      <div class="muted">Neue Namen aus Excel-Uploads werden automatisch ergänzt. Zelle = Punkte (Rang) in der Halbserie.
        „Fan von“: Das Vereinslogo erscheint klein hinter dem Namen (Tabellen, Bestenliste, Startseite); gespeichert wird sofort.</div>
      ${leaguesMissing ? '<div class="msg warn">Die Vereinsliste von OpenLigaDB ist gerade nicht (vollständig) erreichbar. Bisherige Zuordnungen bleiben erhalten.</div>' : ''}
      <span id="fanmsg" class="muted" role="status"></span>
      <div id="matwrap">${members.length ? '' : '<div class="msg">Noch keine Mitglieder. Lade eine Excel-Datei hoch.</div>'}</div>
    </div>`;

  // Sortierbare Tabelle: Klick auf die Spaltenüberschrift sortiert, nochmaliger Klick kehrt die Richtung um.
  const sort = { key: 'name', dir: 1 };
  const value = (r, key) => (key === 'name' ? r.m.name : key === 'fan' ? r.m.fan?.team ?? null : key === 'count' ? r.count : key === 'sum' ? r.sum : r.cells[key]?.total ?? null);
  const fanSelect = (m) => {
    const cur = m.fan?.team ?? '';
    const known = leagues.some((l) => l.teams?.some((t) => t.name === cur));
    const opt = (name) => `<option${name === cur ? ' selected' : ''}>${esc(name)}</option>`;
    return `<select data-fan="${esc(m.id)}" aria-label="Fan von – ${esc(m.name)}"><option value="">–</option>
      ${cur && !known ? `<option selected value="${esc(cur)}">(bisher) ${esc(cur)}</option>` : ''}
      ${leagues.filter((l) => l.teams?.length).map((l) => `<optgroup label="${esc(l.label)}">${l.teams.map((t) => opt(t.name)).join('')}</optgroup>`).join('')}
    </select>${logoImg(m.fan)}`;
  };
  const drawTable = () => {
    const sorted = [...rows].sort((a, b) => {
      const va = value(a, sort.key);
      const vb = value(b, sort.key);
      if (va === null || vb === null) return (va === null) - (vb === null); // "–" immer ans Ende
      const c = typeof va === 'string' ? va.localeCompare(vb, 'de') : va - vb;
      return (c || a.m.name.localeCompare(b.m.name, 'de')) * (c ? sort.dir : 1);
    });
    const th = (key, html, title = '') => sortTh({ key: String(key), label: html, title, on: String(sort.key) === String(key), asc: sort.dir > 0 });
    $('#matwrap').innerHTML = `<div class="scroll"><table class="mat">
      <thead><tr>${th('name', 'Name')}${th('fan', 'Fan von')}${overview.map((o, i) => th(i, esc(roundCode(o.round)), roundLabel(o.round))).join('')}
        ${th('count', 'Halbserien')}${th('sum', 'Punkte gesamt')}</tr></thead>
      <tbody>${sorted.map(({ m, cells, sum, count }) => `<tr>
        <td><a href="${memberHref(m)}">${esc(m.name)}</a></td><td class="fanc">${fanSelect(m)}</td>
        ${cells.map((c) => `<td>${c ? `${c.total} <span class="muted">(${c.rank}.)</span>` : '<span class="muted">–</span>'}</td>`).join('')}
        <td>${count}</td><td class="total">${sum}</td></tr>`).join('')}</tbody>
    </table></div>`;
    app.querySelectorAll('th[data-sort]').forEach((h) => h.addEventListener('click', () => {
      const k = h.dataset.sort;
      const key = k === 'name' || k === 'fan' || k === 'count' || k === 'sum' ? k : Number(k);
      if (String(sort.key) === k) sort.dir = -sort.dir;
      else { sort.key = key; sort.dir = key === 'name' || key === 'fan' ? 1 : -1; } // Zahlen zuerst absteigend (beste oben)
      drawTable();
    }));
  };
  if (members.length) drawTable();

  // „Fan von“: Auswahl speichert sofort (Mitglied + öffentliche Zuordnung settings/fans)
  $('#matwrap').addEventListener('change', async (e) => {
    const sel = e.target.closest('select[data-fan]'); if (!sel) return;
    const row = rows.find((r) => r.m.id === sel.dataset.fan); if (!row) return;
    const team = sel.value;
    const fan = team ? { team, icon: iconOf.get(team) ?? (row.m.fan?.team === team ? row.m.fan.icon : '') } : null;
    const msg = $('#fanmsg');
    sel.disabled = true; msg.textContent = 'Speichere …';
    try {
      await setMemberFan(row.m.id, fan);
      if (fan) row.m.fan = fan; else delete row.m.fan;
      msg.textContent = team ? `${row.m.name}: Fan von ${team} gespeichert.` : `${row.m.name}: kein Verein mehr hinterlegt.`;
      drawTable();
      $(`select[data-fan="${CSS.escape(row.m.id)}"]`)?.focus();
    } catch (err) {
      msg.textContent = `Speichern fehlgeschlagen: ${err.message}`;
      sel.disabled = false;
    }
  });

  const add = () => {
    const name = $('#newname').value.trim();
    if (!name) return;
    withBusy($('#add'), async () => {
      const added = await ensureMembers([name]);
      renderMembers(app, session, added.length
        ? `<div class="msg ok">„${esc(name)}“ hinzugefügt.</div>`
        : `<div class="msg warn">„${esc(name)}“ gibt es schon.</div>`);
    }, (e) => renderMembers(app, session, `<div class="msg err" role="alert">Hinzufügen fehlgeschlagen: ${esc(e.message)}</div>`));
  };
  $('#add').addEventListener('click', add);
  $('#newname').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
}

/** Punkteübersicht eines Mitglieds über alle getippten Halbserien + Stammdaten bearbeiten. */
export async function renderMember(app, session, id, flash = '') {
  if (!adminGate(app, session)) return;
  const [m, rounds] = await Promise.all([getMember(id), listRounds()]);
  if (!m) { app.innerHTML = `${adminNav('members', session)}<div class="msg err">Mitglied nicht gefunden.</div>`; return; }
  const overview = await computeOverview(rounds, { canWrite: true });
  const played = overview.map((o) => ({ o, row: rowOfMember(m, o.table) })).filter((x) => x.row);

  app.innerHTML = `
    ${adminNav('members', session)}
    ${flash}
    <p><a href="#/admin/mitglieder">← Alle Mitglieder</a></p>
    <h2>${esc(m.name)}</h2>
    ${pointsCardHtml(played)}
    <div class="card"><h3>Stammdaten</h3>
      <div class="row"><label>Name <input id="mname" value="${esc(m.name)}" style="width:18rem" /></label></div>
      <label class="muted" style="display:block">Weitere Schreibweisen in Excel-Dateien (eine pro Zeile)</label>
      <textarea id="maliases" rows="3" style="width:18rem">${esc((m.aliases ?? []).join('\n'))}</textarea>
      <div class="row"><button id="msave">Speichern</button><button id="mdel">Mitglied löschen</button></div>
      <div class="muted">Wird der Name geändert, bleibt die alte Schreibweise als Alias erhalten, damit die Tipps weiter zugeordnet werden.
        Löschen entfernt nur den Mitgliedseintrag, nicht die Tipps in den Halbserien (beim nächsten Upload wird der Name wieder angelegt).</div>
    </div>`;

  const fail = (what) => (e) => renderMember(app, session, id, `<div class="msg err" role="alert">${what} fehlgeschlagen: ${esc(e.message)}</div>`);
  $('#msave').addEventListener('click', () => {
    const name = $('#mname').value.trim();
    if (!name) return;
    const aliases = $('#maliases').value.split('\n').map((s) => s.trim()).filter(Boolean);
    if (normName(name) !== normName(m.name)) aliases.push(m.name);
    const seen = new Set([normName(name)]);
    const clean = aliases.filter((a) => !seen.has(normName(a)) && seen.add(normName(a)));
    withBusy($('#msave'), async () => {
      await saveMember(id, { name, aliases: clean });
      renderMember(app, session, id, '<div class="msg ok">Gespeichert.</div>');
    }, fail('Speichern'));
  });
  $('#mdel').addEventListener('click', async () => {
    if (!(await confirmDialog(`Mitglied „${m.name}“ wirklich löschen?`, { ok: 'Löschen', danger: true }))) return;
    withBusy($('#mdel'), async () => { await deleteMember(id); location.hash = '#/admin/mitglieder'; }, fail('Löschen'));
  });
}
