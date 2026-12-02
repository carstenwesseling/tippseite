// Bestätigungsdialog im Stil der Seite (statt des Browser-Fensters window.confirm).
import { esc } from './util.js';

/**
 * Fragt nach einer Bestätigung. Liefert true bei Klick auf den Bestätigungsknopf, sonst false (Abbrechen, Esc).
 * Bei `danger` (Löschen u. Ä.) ist der Knopf rot und der Fokus liegt zunächst auf „Abbrechen“.
 */
export function confirmDialog(message, { ok = 'OK', cancel = 'Abbrechen', danger = false } = {}) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'logindlg confirmdlg';
    dlg.innerHTML = `<form method="dialog"><p id="cdlg-text">${esc(message)}</p>
      <div class="row"><button value="cancel"${danger ? ' autofocus' : ''}>${esc(cancel)}</button>
        <button value="ok" class="${danger ? 'danger' : 'primary'}"${danger ? '' : ' autofocus'}>${esc(ok)}</button></div></form>`;
    dlg.setAttribute('aria-describedby', 'cdlg-text');
    document.body.append(dlg);
    dlg.addEventListener('close', () => { resolve(dlg.returnValue === 'ok'); dlg.remove(); });
    dlg.showModal();
  });
}
