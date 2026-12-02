import { getTipping, listTippers, getTips, saveTips, registerExcelMail, withdrawTipper, tippingRoundPlayers } from '../db.js';
import { buildTipWorkbook, tipFileName } from '../tipsheet.js';
import { shortName, officialName } from '../teams.js';
import { tipStatus, findPlayer, hasStarted, validTipCount } from '../tipstatus.js';
import { esc, $, isDenied, EMAIL_RE, downloadBlob } from '../util.js';
import { confirmDialog } from '../dialog.js';

const K_WHO = 'tipp-wer-v1';
// Entwurf je Halbserie und Mitspieler (v1 war nicht an die Halbserie gebunden und wird beim ersten Laden übernommen)
const K_DRAFT = (t, id) => `tipp-entwurf-v2-${t.jahr}-${t.typ}-${id}`;
const K_DRAFT_V1 = (id) => `tipp-entwurf-v1-${id}`;
const K_MAIL = (id) => `tipp-mail-v1-${id}`;
const lget = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lset = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* optional */ } };

const filled = (v) => v != null && v.h !== '' && v.g !== '' && v.h != null && v.g != null;
/** Anzahl vollständig getippter Spiele (nur Spiele der Tipprunde). */
const done = (tips, order) => order.filter((m) => filled(tips[m.key])).length;

function row(m) {
  const lab = `${m.home} gegen ${m.away}`;
  return `<div class="m"><span class="t h" title="${esc(officialName(m.home))}"><span class="full">${esc(officialName(m.home))}</span><span class="short">${esc(shortName(m.home))}</span></span>
    <input class="tip" data-k="${esc(m.key)}" data-s="h" inputmode="numeric" pattern="[0-9]" maxlength="1" autocomplete="off" aria-label="Tipp ${esc(shortName(m.home))}, ${esc(lab)}">
    <span class="col" aria-hidden="true">:</span>
    <input class="tip" data-k="${esc(m.key)}" data-s="g" inputmode="numeric" pattern="[0-9]" maxlength="1" autocomplete="off" aria-label="Tipp ${esc(shortName(m.away))}, ${esc(lab)}">
    <span class="t g" title="${esc(officialName(m.away))}"><span class="full">${esc(officialName(m.away))}</span><span class="short">${esc(shortName(m.away))}</span></span></div>`;
}

export async function renderTippen(app, session) {
  let tipping, members;
  try {
    [tipping, members] = await Promise.all([getTipping(), listTippers({ onlyActive: true })]);
  } catch (e) {
    console.error('Tipprunde laden', e);
    app.innerHTML = isDenied(e)
      ? '<h1>Tippen</h1><div class="msg err">Die Tipprunde kann gerade nicht geladen werden. Bitte später noch einmal versuchen oder der Verwaltung Bescheid geben.</div>'
      : `<h1>Tippen</h1><div class="msg err">Die Tipprunde konnte nicht geladen werden: ${esc(e.message)}</div>`;
    return;
  }
  if (!tipping) {
    app.innerHTML = `<h1>Tippen</h1><div class="msg">Zurzeit ist keine Tipprunde geöffnet.${session?.isAdmin
      ? ' Du kannst sie unter <a href="#/admin/tippen"><u>Verwaltung → Tippen → Tipprunde eröffnen</u></a> starten.' : ''}</div>`;
    return;
  }
  if (!members.length) {
    app.innerHTML = `<h1>${esc(tipping.title)}</h1><div class="msg warn">Es sind noch keine Mitglieder zum Tippen freigeschaltet.${session?.isAdmin
      ? ' Setze unter <a href="#/admin/tippen"><u>Verwaltung → Tippen</u></a> die Haken und klicke auf „Mitglieder speichern“.' : ' Die Verwaltung muss zuerst die Mitglieder freischalten.'}</div>`;
    return;
  }

  const order = tipping.order;
  const total = order.length;
  const days = [...new Set(order.map((m) => m.spieltag))].sort((a, b) => a - b);
  let who = lget(K_WHO) || '';
  if (!members.some((m) => m.id === who)) who = '';
  let tips = {};
  let savedAt = null;
  let locked = false; // abgeschickt: nicht mehr änderbar, bis die Verwaltung freischaltet
  let viaExcel = false; // vollständiger Tipp liegt bereits in der Halbserie (z. B. per Excel eingelesen)
  const started = hasStarted(order); // erstes Spiel angepfiffen: nichts mehr änderbar
  const roundPlayers = await tippingRoundPlayers(tipping).catch(() => []);

  app.innerHTML = `<div class="tp">
    <div class="tp-head gut"><h1>${esc(tipping.title)} tippen</h1></div>
    <div class="tp-body">
    <div class="topbox gut">
      <div class="who"><label for="wer">Wer tippt?</label>
        <select id="wer"><option value="">– Name wählen –</option>${members.map((m) => `<option value="${esc(m.id)}"${m.id === who ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
      <div class="prog"><span class="tp-bar" aria-hidden="true"><i></i></span><span class="pnum"><b>0</b>/${total}</span><button type="button" class="send primary">Abschicken</button></div>
    </div>
    <div class="wd gut"><button type="button" class="linkbtn" id="wd" hidden>Ich möchte nicht mehr mittippen</button></div>
    <div class="need gut" id="need"></div>
    ${days.map((d) => { const ms = order.filter((m) => m.spieltag === d);
      return `<section class="tp-day" id="d${d}"><h2 class="dh gut"><span>${d}. Spieltag</span><span class="cnt" data-cnt="${d}">0/${ms.length}</span></h2><div class="ms">${ms.map(row).join('')}</div></section>`; }).join('')}
    <div class="endsend gut">
      <div class="mailbox" id="mailbox">
        <div class="mailform" id="mailform" hidden>
          <input type="email" id="mailto" inputmode="email" autocomplete="email" placeholder="Deine E-Mail-Adresse eintippen" aria-label="E-Mail-Adresse für den Excel-Tippschein">
          <button type="button" class="primary" id="mailgo">Übertragen</button>
          <div class="muted">Die Adresse wird für dich in der Verwaltung hinterlegt („Excel per Mail“). Es wird keine Mail verschickt.</div>
        </div>
        <div class="muted" id="mailnote"></div>
      </div>
      <button type="button" class="big ghost" id="dl">Excel-Tippschein herunterladen</button>
    </div></div></div>`;

  const root = app.querySelector('.tp'); // Listener hier statt an #app: sie verschwinden mit der Seite
  const inputs = [...app.querySelectorAll('.tip')];
  const sel = $('#wer'), need = $('#need');
  const member = () => members.find((m) => m.id === who);
  const msg = (html) => { need.innerHTML = html; };

  function refresh() {
    const n = done(tips, order);
    days.forEach((d) => {
      const ms = order.filter((m) => m.spieltag === d);
      const c = done(tips, ms);
      $(`[data-cnt="${d}"]`).textContent = `${c}/${ms.length}`;
      $(`#d${d}`).classList.toggle('full', c === ms.length);
    });
    app.querySelector('.pnum b').textContent = n;
    app.querySelector('.tp-bar i').style.width = (n / total * 100) + '%';
    app.querySelectorAll('.send').forEach((b) => { b.disabled = !who || !tipping.open || locked || started || viaExcel; });
    $('#dl').disabled = !who;
    $('#wd').hidden = !who;
    $('#wd').disabled = started;
    $('#wd').title = started ? 'Das erste Spiel hat begonnen, die Teilnehmerliste ist gesperrt.' : '';
    const m = member();
    $('#mailform').hidden = !m;
    $('#mailnote').textContent = m ? '' : 'Wähle oben deinen Namen. Dann kannst du hier deine E-Mail-Adresse hinterlegen.';
    if (m && !$('#mailto').value) $('#mailto').value = lget(K_MAIL(who)) || '';
  }

  let remoteTips = null;
  const remote_ok = () => validTipCount(remoteTips?.tips, order) >= total;
  async function load() {
    remoteTips = null;
    tips = {}; savedAt = null; locked = false; viaExcel = false;
    if (who) {
      let draft = lget(K_DRAFT(tipping, who));
      if (draft == null && lget(K_DRAFT_V1(who)) != null) { draft = lget(K_DRAFT_V1(who)); lset(K_DRAFT(tipping, who), draft); lset(K_DRAFT_V1(who), null); }
      const remote = await getTips(who).catch(() => null);
      remoteTips = remote;
      if (remote) { tips = Object.fromEntries(Object.entries(remote.tips ?? {}).map(([k, v]) => [k, { h: String(v.h), g: String(v.g) }])); savedAt = remote.updatedAt; locked = remote.locked === true; }
      if (draft && !locked) { try { tips = { ...tips, ...JSON.parse(draft) }; } catch { /* kaputter Entwurf */ } }
      if (locked) lset(K_DRAFT(tipping, who), null);
    }
    // Tipps aus der Halbserie in der Datenbank (z. B. per Excel eingelesen) gelten, wenn sie vollständig sind
    const rp = who && !remote_ok() ? findPlayer(roundPlayers, member().name) : null;
    if (rp && validTipCount(rp.tips, order) >= total) {
      viaExcel = true;
      tips = Object.fromEntries(order.filter((m) => rp.tips[m.key]).map((m) => [m.key, { h: String(rp.tips[m.key].h), g: String(rp.tips[m.key].g) }]));
    }
    const open = tipping.open;
    inputs.forEach((i) => { i.disabled = !who || !open || locked || started || viaExcel; i.value = tips[i.dataset.k]?.[i.dataset.s] ?? ''; });
    const when = savedAt ? new Date(savedAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '';
    const st = who ? tipStatus({ name: member().name, tippingTips: remoteTips?.tips, roundPlayers, order }) : null;
    const stand = st ? ` Gültige Tipps: ${st.count} von ${total} (${st.state === 'komplett' ? 'vollständig' : st.state === 'teilweise' ? 'unvollständig' : 'noch kein Tipp'}).` : '';
    msg(viaExcel ? `<span class="okline">Dein Tipp liegt bereits vollständig vor (per Excel eingelesen).</span> Er kann hier nicht mehr geändert werden.`
      : started && !(locked && remoteTips) ? `<span class="warnline">Das erste Spiel hat begonnen. Tipps können nicht mehr geändert werden.</span>${stand}`
      : locked ? `<span class="okline">Dein Tipp ist am ${when} abgeschickt und dauerhaft gespeichert.</span> Er kann nicht mehr geändert werden. Soll er überschrieben werden, schaltet die Verwaltung ihn frei.`
      : !open ? '<span class="warnline">Die Tipprunde ist geschlossen. Es kann nicht mehr getippt werden.</span>'
      : !who ? 'Wähle oben zuerst deinen Namen, dann kannst du tippen.'
      : 'Noch nicht abgeschickt. Deine Eingaben bleiben auf diesem Gerät erhalten. Mit „Abschicken“ wird der Tipp dauerhaft gespeichert.');
    refresh();
  }

  sel.addEventListener('change', () => { who = sel.value; lset(K_WHO, who); load(); });

  root.addEventListener('input', (e) => {
    const el = e.target.closest('.tip'); if (!el) return;
    el.value = el.value.replace(/\D/g, '').slice(0, 1);
    (tips[el.dataset.k] ||= {})[el.dataset.s] = el.value;
    lset(K_DRAFT(tipping, who), JSON.stringify(tips));
    refresh();
    if (el.value !== '') { const n = inputs[inputs.indexOf(el) + 1]; n ? n.focus() : el.blur(); }
  });
  root.addEventListener('keydown', (e) => {
    const el = e.target.closest?.('.tip'); if (!el) return;
    if (e.key === 'Backspace' && el.value === '') { const p = inputs[inputs.indexOf(el) - 1]; if (p) { e.preventDefault(); p.focus(); } }
    if (e.key === 'Enter') { e.preventDefault(); const n = inputs[inputs.indexOf(el) + 1]; n ? n.focus() : el.blur(); }
  });
  root.addEventListener('focusin', (e) => { if (e.target.classList?.contains('tip')) setTimeout(() => e.target.select(), 0); });

  const numericTips = () => Object.fromEntries(Object.entries(tips)
    .filter(([k, v]) => keys.has(k) && filled(v))
    .map(([k, v]) => [k, { h: Number(v.h), g: Number(v.g) }]));

  const keys = new Set(order.map((m) => m.key));
  const sheet = () => buildTipWorkbook({ title: tipping.title, playerName: member().name, order, tips: numericTips() });

  $('#dl').addEventListener('click', async () => {
    const btn = $('#dl'); btn.disabled = true;
    try {
      const buf = await sheet();
      downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), tipFileName(tipping.title, member().name));
    } catch (e) {
      msg(`<span class="warnline">Der Tippschein konnte nicht erstellt werden: ${esc(e.message)}</span>`);
    } finally { btn.disabled = !who; }
  });

  async function submit() {
    const m = member(); if (!m) return;
    if (locked) return;
    if (hasStarted(order)) { msg('<span class="warnline">Das erste Spiel hat begonnen. Tipps können nicht mehr abgeschickt werden.</span>'); return; }
    const missing = total - done(tips, order);
    if (!(await confirmDialog(`${missing ? `Es fehlen noch ${missing} Tipps. ` : ''}Nach dem Abschicken ist dein Tipp endgültig gespeichert und kann nur noch über die Verwaltung wieder freigeschaltet werden. Jetzt abschicken?`, { ok: 'Abschicken' }))) return;
    app.querySelectorAll('.send').forEach((b) => { b.disabled = true; });
    try {
      await saveTips(who, m.name, numericTips());
      lset(K_DRAFT(tipping, who), null); savedAt = Date.now(); locked = true;
      inputs.forEach((i) => { i.disabled = true; });
      const text = 'Tipp abgeschickt und dauerhaft gespeichert.';
      msg(`<span class="okline">${esc(text)}</span>`);
    } catch (e) {
      msg(`<span class="warnline">Speichern fehlgeschlagen${isDenied(e) ? ' (die Tipprunde ist geschlossen oder das erste Spiel hat begonnen)' : ''}: ${esc(e.message)}</span>`);
    }
    refresh();
  }
  app.querySelectorAll('.send').forEach((b) => b.addEventListener('click', submit));

  // "Ich möchte nicht mehr mittippen": nimmt den Mitspieler aus der Tipperliste (solange das erste Spiel nicht begonnen hat)
  $('#wd').addEventListener('click', async () => {
    const m = member(); if (!m || started) return;
    if (!(await confirmDialog(`${m.name}: Du tippst in dieser Halbserie nicht mehr mit und wirst aus der Liste der Tipper genommen. Deine Tipps zählen dann nicht. Die Verwaltung kann dich wieder aufnehmen. Wirklich austragen?`, { ok: 'Austragen', danger: true }))) return;
    $('#wd').disabled = true;
    try {
      await withdrawTipper(who);
      members = members.filter((x) => x.id !== who);
      sel.querySelector(`option[value="${CSS.escape(who)}"]`)?.remove();
      who = ''; sel.value = ''; lset(K_WHO, '');
      await load();
      msg('<span class="okline">Du bist aus der Liste der Tipper genommen. Danke für die bisherige Teilnahme!</span>');
    } catch (e) {
      msg(`<span class="warnline">Austragen fehlgeschlagen${isDenied(e) ? ' (das erste Spiel hat begonnen)' : ''}: ${esc(e.message)}</span>`);
      $('#wd').disabled = false;
    }
  });

  // Mailadresse übertragen: nur beim Mitspieler hinterlegen (Verwaltung → Tippen, Haken "Excel per Mail"); es wird keine Mail verschickt.
  $('#mailgo').addEventListener('click', async () => {
    const m = member(); if (!m) return;
    const to = $('#mailto').value.trim();
    if (!EMAIL_RE.test(to)) { msg('<span class="warnline">Bitte eine gültige E-Mail-Adresse eintragen.</span>'); $('#mailto').focus(); return; }
    const go = $('#mailgo'); go.disabled = true;
    try {
      await registerExcelMail(who, to);
      m.sendExcel = true; lset(K_MAIL(who), to);
    } catch (e) {
      msg(`<span class="warnline">Die Adresse konnte nicht hinterlegt werden${isDenied(e) ? ' (keine Berechtigung – bitte der Verwaltung Bescheid geben)' : ''}: ${esc(e.message)}</span>`);
      go.disabled = false; return;
    }
    msg(`<span class="okline">Adresse ${esc(to)} gespeichert.</span>`);
    go.disabled = false;
  });
  load();
}
