// Schriften lokal (vom eigenen Hosting statt von Google Fonts): keine IP-Adresse an Google
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import { configured, login, loginDelegate, logout, onUser } from './firebase.js';
import { getAdminInfo, getDelegate, getTipping } from './db.js';
import { esc, $, enableSort } from './util.js';
import { renderHome } from './pages/home.js';
import { renderImpressum } from './pages/impressum.js';
import { renderStart } from './pages/start.js';
import { renderGetippt } from './pages/getippt.js';
import { renderBundesliga } from './pages/bundesliga.js';
import { loadFans } from './fans.js';
import { renderTable, stopPolling } from './pages/table.js';
import { renderSpiele } from './pages/spiele.js';
import { renderBestenliste, renderBestenlisteMember } from './pages/bestenliste.js';
import { renderTippen } from './pages/tippen.js';
import { renderTippfete } from './pages/tippfete.js';

// Verwaltungsseiten erst beim Öffnen laden: Sie bringen u. a. die Excel-Bibliothek mit, die Besucher nicht brauchen.
const adminPages = {
  upload: () => import('./pages/admin.js'),
  members: () => import('./pages/members.js'),
  tippen: () => import('./pages/tipadmin.js'),
  tippfete: () => import('./pages/tippfeteadmin.js'),
  benutzer: () => import('./pages/benutzer.js'),
};

// Nach einem neuen Deploy gibt es die nachzuladenden Dateien der alten Version nicht mehr: einmal neu laden.
addEventListener('vite:preloadError', (e) => {
  let again = false;
  try { again = sessionStorage.getItem('reload-after-deploy') === '1'; sessionStorage.setItem('reload-after-deploy', '1'); } catch { /* ohne Speicher: nicht neu laden */ again = true; }
  if (again) return; // schon einmal neu geladen: Fehler normal anzeigen
  e.preventDefault();
  location.reload();
});

export const session = { user: null, isAdmin: false, isOwner: false, name: '' };

const main = $('#app');
let routeSeq = 0;
let logoSyncStarted = false; // Vereinslogos: einmal je Sitzung beim Öffnen der Verwaltung fehlende nachladen

// Höhe der Kopfzeile als CSS-Variable (am Handy zweizeilig): sticky Elemente darunter kleben direkt an ihr.
const bar = document.querySelector('.bar');
if (bar && 'ResizeObserver' in window) {
  new ResizeObserver(() => document.documentElement.style.setProperty('--bar-h', `${bar.offsetHeight}px`)).observe(bar);
}

async function route() {
  stopPolling();
  markNav();
  loadTippenState().then(markNav); // Tipprunde kann inzwischen geöffnet oder geschlossen worden sein
  const seq = ++routeSeq;
  // Jede Seite bekommt einen eigenen Container: Eine langsame, inzwischen verlassene Seite schreibt nur noch in ihren
  // abgehängten Container und überschreibt die aktuelle Seite nicht.
  const app = document.createElement('div');
  app.className = 'view';
  main.replaceChildren(app);
  const [, page, id, id2, id3] = location.hash.split('/');
  if (!configured) {
    app.innerHTML = `<div class="card"><h2>Firebase nicht konfiguriert</h2>
      <p>Lege eine <code>.env</code> nach Vorlage <code>.env.example</code> an und starte neu.</p></div>`;
    return;
  }
  app.innerHTML = '<p class="muted">Lade …</p>';
  await loadFans(); // Vereinslogos hinter den Namen (gecacht, ohne Daten einfach keine)
  if (page === 'admin' && session.isAdmin && !logoSyncStarted) {
    logoSyncStarted = true; // im Hintergrund, blockiert die Verwaltung nicht
    import('./logosync.js').then((m) => m.syncTeamLogos())
      .then((r) => { if (r.updated || r.failed.length) console.info('Vereinslogos:', r); })
      .catch((e) => console.warn('Vereinslogos nicht aktualisiert:', e));
  }
  try {
    if (page === 'bestenliste' && id) await renderBestenlisteMember(app, session, decodeURIComponent(id));
    else if (page === 'bestenliste') await renderBestenliste(app, session);
    else if (page === 'tippfete') await renderTippfete(app, session);
    else if (page === 'tippen') await renderTippen(app, session);
    else if (page === 'admin' && id === 'tippfete') await (await adminPages.tippfete()).renderTippfeteAdmin(app, session);
    else if (page === 'admin' && id === 'tippen') await (await adminPages.tippen()).renderTipAdmin(app, session);
    else if (page === 'admin' && id === 'benutzer') await (await adminPages.benutzer()).renderBenutzer(app, session);
    else if (page === 'admin' && id === 'mitglieder') await (await adminPages.members()).renderMembers(app, session);
    else if (page === 'admin' && id === 'mitglied' && id2) await (await adminPages.members()).renderMember(app, session, decodeURIComponent(id2));
    else if (page === 'admin') await (await adminPages.upload()).renderAdmin(app, session);
    else if (page === 'spiele' && id && id2 && id3) await renderSpiele(app, session, decodeURIComponent(id), decodeURIComponent(id2), id3);
    else if (page === 'runde' && id) await renderTable(app, session, id);
    else if (page === 'getippt' && id && id2) await renderGetippt(app, session, decodeURIComponent(id), decodeURIComponent(id2));
    else if (page === 'tabelle') await renderHome(app, session);
    else if (page === 'bundesliga') await renderBundesliga(app, session, id);
    else if (page === 'impressum') await renderImpressum(app, session);
    else await renderStart(app, session);
    if (seq === routeSeq) enableSort(app);
    try { sessionStorage.removeItem('reload-after-deploy'); } catch { /* optional */ }
  } catch (e) {
    console.error(e);
    if (seq !== routeSeq) return;
    app.innerHTML = `<div class="msg err">Fehler: ${esc(e.message)}</div>`;
  }
}

/** Anmeldedialog: Besitzer per Google, der hinterlegte Admin per Name + 4-stelliger PIN. */
async function openLogin() {
  const delegate = await getDelegate().catch(() => null);
  const dlg = document.createElement('dialog');
  dlg.className = 'logindlg';
  dlg.innerHTML = `<form method="dialog"><h3>Anmelden</h3>
    <div class="row"><button type="button" id="l-google">Mit Google anmelden (Besitzer)</button></div>
    ${delegate ? `<hr /><p class="muted">Als <strong>${esc(delegate.name)}</strong> anmelden:</p>
    <div class="row"><input id="l-pin" type="password" inputmode="numeric" maxlength="4" pattern="[0-9]*" placeholder="PIN (4 Ziffern)" aria-label="PIN (4 Ziffern)" autocomplete="off" style="width:9rem" />
      <button type="button" id="l-pinbtn">Anmelden</button></div>` : ''}
    <div id="l-msg"></div><div class="row"><button value="cancel">Abbrechen</button></div></form>`;
  document.body.append(dlg);
  dlg.addEventListener('close', () => dlg.remove());
  const msg = (t) => { dlg.querySelector('#l-msg').innerHTML = `<div class="msg err">${esc(t)}</div>`; };
  dlg.querySelector('#l-google').addEventListener('click', () => { login().then(() => dlg.close()).catch((e) => msg(e.message)); });
  const pinLogin = () => {
    const pin = dlg.querySelector('#l-pin').value;
    if (!/^\d{4}$/.test(pin)) return msg('Bitte die 4-stellige PIN eingeben.');
    loginDelegate(delegate.name, pin).then(() => dlg.close()).catch((e) => msg(e.message));
  };
  dlg.querySelector('#l-pinbtn')?.addEventListener('click', pinLogin);
  dlg.querySelector('#l-pin')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); pinLogin(); } });
  dlg.showModal();
}

function renderUser() {
  const el = $('#user');
  const u = session.user;
  if (!u) {
    el.innerHTML = '<button class="linkbtn" id="in">Anmelden</button>';
    const btn = $('#in');
    btn.addEventListener('click', openLogin);
    return;
  }
  const name = session.name || u.displayName || u.email || '?';
  const initials = name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  el.innerHTML = `<a class="avatar" href="#/admin" title="${esc(name)}${session.isAdmin ? ' (Admin)' : ''}" aria-label="Verwaltung – angemeldet als ${esc(name)}">${esc(initials)}</a>`;
}

let tippenOpen = false; // Tipprunde offen und gefüllt?
const loadTippenState = async () => {
  try { const t = configured ? await getTipping() : null; tippenOpen = Boolean(t?.open && t.order?.length); } catch { tippenOpen = false; }
};

function markNav() {
  const h = location.hash;
  const admin = h.startsWith('#/admin');
  const best = h.startsWith('#/bestenliste');
  const tippen = h.startsWith('#/tippen');
  const fete = h.startsWith('#/tippfete');
  const bl = h.startsWith('#/bundesliga');
  const halbserien = h.startsWith('#/tabelle') || h.startsWith('#/runde') || h.startsWith('#/spiele') || h.startsWith('#/getippt');
  const cur = (sel, on) => { if (on) $(sel).setAttribute('aria-current', 'page'); else $(sel).removeAttribute('aria-current'); };
  cur('#nav-admin', admin);
  cur('#nav-best', best);
  cur('#nav-tippen', tippen);
  cur('#nav-tippfete', fete);
  cur('#nav-home', halbserien);
  cur('#nav-bl', bl);
  cur('#nav-start', !admin && !best && !tippen && !fete && !halbserien && !bl);
  // ausgegraut, wenn nichts angezeigt werden kann (Tipprunde nicht offen bzw. nicht angemeldet)
  $('#nav-tippen').classList.toggle('off', !tippenOpen);
  $('#nav-admin').classList.toggle('off', !session.user);
}

onUser(async (user) => {
  session.user = user;
  const info = configured ? await getAdminInfo(user) : null;
  session.isAdmin = Boolean(info);
  session.isOwner = Boolean(info?.owner);
  session.name = info && !info.owner ? info.name : '';
  renderUser();
  route(); // lädt auch den Zustand der Tipprunde für die Navigation
});
addEventListener('hashchange', route);
main.addEventListener('click', (e) => { if (e.target.closest('[data-logout]')) logout(); });
