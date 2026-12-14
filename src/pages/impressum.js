// Seite „Impressum & Datenschutz“: Angaben zum Verantwortlichen (in der Verwaltung pflegbar, gespeichert in
// settings/impressum) und eine kurze Datenschutzerklärung, die beschreibt, was die Seite tatsächlich speichert und lädt.
import { getImpressum, saveImpressum } from '../db.js';
import { esc, withBusy } from '../util.js';

const lines = (s) => esc(s ?? '').split('\n').filter((l) => l.trim()).join('<br>');

export async function renderImpressum(app, session) {
  const imp = await getImpressum().catch(() => null);
  const has = Boolean(imp?.name);
  const who = has
    ? `<p>${esc(imp.name)}${imp.anschrift ? `<br>${lines(imp.anschrift)}` : ''}${imp.email ? `<br>E-Mail: <a href="mailto:${esc(imp.email)}">${esc(imp.email)}</a>` : ''}</p>`
    : '<p class="muted">Die Angaben werden noch ergänzt.</p>';

  app.innerHTML = `<div class="legal gut">
    <h1>Impressum &amp; Datenschutz</h1>
    <section><h2>Impressum</h2>
      <p>Private, nicht kommerzielle Seite einer Bundesliga-Tipprunde unter Freunden.</p>
      <h3>Verantwortlich</h3>${who}
    </section>
    <section><h2>Datenschutz</h2>
      <h3>Verantwortlicher</h3>
      <p>Siehe Impressum.</p>
      <h3>Zweck</h3>
      <p>Die Seite dient ausschließlich der Organisation der Tipprunde: Tipps abgeben, Punkte und Tabellen anzeigen, die Tippfete planen.
        Es gibt keine Werbung, keine Analyse- oder Tracking-Dienste und keine Cookies zu Werbezwecken.</p>
      <h3>Welche Daten gespeichert werden</h3>
      <ul>
        <li><b>Mitspieler:</b> Name (wie im Tippschein), abgegebene Tipps, daraus berechnete Punkte, Platzierungen und Statistiken
          sowie ggf. der Lieblingsverein. Diese Angaben sind auf der Seite für alle Besucher sichtbar.</li>
        <li><b>E-Mail-Adresse</b> (freiwillig), wenn jemand den Tippschein als Excel-Datei per Mail haben möchte. Sie ist nur für die Verwaltung sichtbar.</li>
        <li><b>Tippfete:</b> Name und Zu- oder Absage. Öffentlich sichtbar sind nur die Anzahlen, die Namen nur für die Verwaltung.</li>
        <li><b>Verwaltung:</b> Für Admins die Anmeldedaten (Name, E-Mail-Adresse; Anmeldung über Google bzw. mit PIN).</li>
      </ul>
      <p>Rechtsgrundlage ist die Einwilligung der Mitspieler durch die Teilnahme an der Tipprunde (Art. 6 Abs. 1 lit. a DSGVO)
        bzw. das berechtigte Interesse an der Durchführung der Tipprunde (Art. 6 Abs. 1 lit. f DSGVO).
        Die Daten werden gespeichert, solange die Tipprunde besteht, und auf Wunsch gelöscht.</p>
      <h3>Im Browser gespeichert</h3>
      <p>Im lokalen Speicher deines Browsers werden Einstellungen (z. B. gewählte Ansicht) und ein Entwurf deiner Tipps abgelegt,
        bei Admins zusätzlich die Anmeldung. Diese Daten verlassen deinen Browser nicht und lassen sich über die Browsereinstellungen löschen.</p>
      <h3>Eingesetzte Dienste</h3>
      <ul>
        <li><b>Google Firebase</b> (Google Ireland Ltd., Gordon House, Barrow Street, Dublin 4, Irland): Hosting der Seite, Datenbank
          und Anmeldung. Beim Aufruf werden technisch notwendige Daten wie die IP-Adresse verarbeitet.
          Eine Übermittlung in die USA ist nicht ausgeschlossen; Google ist nach dem EU-US Data Privacy Framework zertifiziert.</li>
        <li><b>OpenLigaDB</b> (openligadb.de): Spielplan und Ergebnisse der Bundesliga. Dein Browser ruft die Daten direkt ab;
          dabei wird die IP-Adresse an OpenLigaDB übermittelt.</li>
      </ul>
      <p>Die Schriften werden von dieser Seite selbst geladen, nicht von Google Fonts.</p>
      <h3>Deine Rechte</h3>
      <p>Du hast das Recht auf Auskunft, Berichtigung, Löschung und Einschränkung der Verarbeitung deiner Daten, auf Datenübertragbarkeit,
        auf Widerruf einer Einwilligung und auf Widerspruch. Wende dich dazu an den Verantwortlichen im Impressum.
        Außerdem kannst du dich bei einer Datenschutz-Aufsichtsbehörde beschweren.</p>
    </section>
    ${session.isAdmin ? `<section class="card"><h3>Angaben im Impressum bearbeiten</h3>
      <p class="muted">Nur für Admins sichtbar. Die Angaben werden in der Datenbank gespeichert, nicht im Quelltext.</p>
      <div class="row"><label>Name <input id="imp-name" autocomplete="name" value="${esc(imp?.name ?? '')}" style="width:16rem"></label></div>
      <div class="row"><label>Anschrift <textarea id="imp-adr" rows="3" style="width:16rem" autocomplete="street-address">${esc(imp?.anschrift ?? '')}</textarea></label></div>
      <div class="row"><label>E-Mail (optional) <input id="imp-mail" type="email" autocomplete="email" value="${esc(imp?.email ?? '')}" style="width:16rem"></label></div>
      <div class="row"><button class="primary" id="imp-save">Speichern</button><span class="muted" role="status" id="imp-msg"></span></div>
    </section>` : ''}
  </div>`;

  const save = app.querySelector('#imp-save');
  if (save) {
    save.addEventListener('click', () => withBusy(save, async () => {
      await saveImpressum({ name: app.querySelector('#imp-name').value, anschrift: app.querySelector('#imp-adr').value, email: app.querySelector('#imp-mail').value });
      await renderImpressum(app, session);
      app.querySelector('#imp-msg').textContent = 'Gespeichert.';
    }, (e) => { app.querySelector('#imp-msg').textContent = `Fehlgeschlagen: ${e.message}`; }));
  }
  window.scrollTo(0, 0);
}
