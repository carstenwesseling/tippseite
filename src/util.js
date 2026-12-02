export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);

/** Firestore hat den Zugriff verweigert (Regeln). */
export const isDenied = (e) => e?.code === 'permission-denied' || /permission/i.test(`${e?.code ?? ''} ${e?.message ?? ''}`);

/** Einfache Prüfung einer E-Mail-Adresse (wie in den Firestore-Regeln). */
export const EMAIL_RE = /^\S+@\S+\.\S+$/;

/** Startjahr der laufenden Saison (ab Juli die neue Saison). */
export const currentSeasonYear = (now = new Date()) => (now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1);

/**
 * Führt eine Aktion aus und sperrt den Knopf so lange (gegen Doppelklick). Fehler werden protokolliert und an `onError` gegeben.
 */
export async function withBusy(btn, fn, onError = () => {}) {
  if (btn.disabled) return;
  btn.disabled = true; btn.setAttribute('aria-busy', 'true');
  try { await fn(); } catch (e) { console.error(e); onError(e); } finally { btn.disabled = false; btn.removeAttribute('aria-busy'); }
}

// Attribute, an denen sich ein Element nach dem Neuzeichnen wiedererkennen lässt (nächstes Element mit einem davon).
const FOCUS_ATTRS = ['id', 'data-sort', 'data-v', 'data-n', 'data-k', 'data-dir', 'data-all', 'data-step', 'href', 'aria-label'];

/**
 * Merkt sich das fokussierte Element unter `root` als Selektor, damit es nach dem Neuzeichnen (innerHTML) wieder
 * fokussiert werden kann (`restoreFocus`). null, wenn der Fokus nicht in `root` liegt.
 */
export function focusKey(root) {
  const el = document.activeElement;
  if (!el || el === document.body || !root.contains(el)) return null;
  for (let a = el; a && a !== root; a = a.parentElement) {
    const attr = FOCUS_ATTRS.find((x) => a.hasAttribute(x));
    if (!attr) continue;
    const sel = attr === 'id' ? `#${CSS.escape(a.id)}` : `${a.tagName.toLowerCase()}[${attr}="${CSS.escape(a.getAttribute(attr))}"]`;
    return a === el ? sel : `${sel} ${el.tagName.toLowerCase()}`;
  }
  return null;
}

/** Fokussiert das per `focusKey` gemerkte Element wieder, ohne zu scrollen. */
export function restoreFocus(root, key) {
  if (!key) return;
  try { root.querySelector(key)?.focus({ preventScroll: true }); } catch { /* ungültiger Selektor */ }
}

/** Datei zum Herunterladen anbieten. */
export function downloadBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/**
 * Sortierbare Spaltenüberschrift: Knopf (per Tastatur bedienbar) mit `aria-sort` und Pfeil. `label` ist HTML (bereits maskiert).
 * Der Klick wird über `[data-sort]` an der Zelle ausgewertet.
 */
export const sortTh = ({ key, label, cls = '', title = '', on = false, asc = true }) =>
  `<th class="${cls}" data-sort="${esc(key)}" aria-sort="${on ? (asc ? 'ascending' : 'descending') : 'none'}"${title ? ` title="${esc(title)}"` : ''}>`
  + `<button type="button" class="sortb">${label}<span class="arr" aria-hidden="true">${on ? (asc ? '▲' : '▼') : ''}</span></button></th>`;

/** Macht alle Tabellen unter `root` per Klick auf die Spaltenüberschrift sortierbar (außer Tabellen mit eigener Sortierung). */
export function enableSort(root) {
  root.querySelectorAll('table').forEach((t) => {
    if (t.querySelector('th[data-sort]') || !t.tBodies[0]) return;
    const ths = [...t.querySelectorAll('thead th')];
    const num = (s) => { const v = parseFloat(String(s).replace(',', '.')); return Number.isNaN(v) ? null : v; };
    ths.forEach((th, i) => {
      th.classList.add('sortable');
      th.setAttribute('aria-sort', 'none');
      th.innerHTML = `<button type="button" class="sortb">${th.innerHTML}</button>`; // per Tastatur erreichbar
      th.addEventListener('click', () => {
        const body = t.tBodies[0];
        const rows = [...body.rows];
        if (!th.dataset.orig) rows.forEach((r, n) => { r.dataset.n = n; });
        const text = rows.some((r) => num(r.cells[i]?.textContent) == null && r.cells[i]?.textContent.trim() !== '·');
        const isText = rows.length && rows.every((r) => num(r.cells[i]?.textContent) == null) && text;
        const first = isText || i === 0 ? 1 : -1; // Text und Rang zuerst aufsteigend, Zahlen absteigend
        const dir = th.dataset.dir ? -th.dataset.dir : first;
        ths.forEach((x) => { delete x.dataset.dir; x.setAttribute('aria-sort', 'none'); });
        th.dataset.dir = dir; th.dataset.orig = '1';
        th.setAttribute('aria-sort', dir > 0 ? 'ascending' : 'descending');
        const val = (r) => { const c = r.cells[i]?.textContent.trim() ?? ''; return isText ? c : (num(c) ?? -1); };
        rows.sort((a, b) => {
          const x = val(a), y = val(b);
          const c = isText ? x.localeCompare(y, 'de') : x - y;
          return (c || a.dataset.n - b.dataset.n) * (c ? dir : 1);
        });
        rows.forEach((r) => body.appendChild(r));
      });
    });
  });
}
