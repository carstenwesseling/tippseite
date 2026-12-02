// Gemeinsamer Rahmen aller Verwaltungsseiten: Zugangsprüfung und Reiter.
import { esc } from '../util.js';

/** Zugriffsschutz für alle Verwaltungsseiten. Gibt true zurück, wenn der Nutzer Admin ist. */
export function adminGate(app, session) {
  if (!session.user) { app.innerHTML = '<div class="msg warn">Die Verwaltung ist nur für Admins. Bitte oben rechts anmelden.</div>'; return false; }
  if (!session.isAdmin) {
    app.innerHTML = `<div class="msg err">${esc(session.user.email)} ist nicht als Admin freigeschaltet. Bitte wende dich an den Besitzer der Seite.</div>
      <div class="row" style="margin-inline:max(16px,env(safe-area-inset-left,0px))"><button data-logout>Abmelden</button></div>`;
    return false;
  }
  return true;
}

/** Überschrift und Reiter der Verwaltung; „Benutzer“ sieht nur der Besitzer. */
export const adminNav = (active, session) => {
  const tab = (key, href, label) => `<a href="${href}" class="${active === key ? 'active' : ''}"${active === key ? ' aria-current="page"' : ''}>${label}</a>`;
  return `<h1>Verwaltung</h1>
  <nav class="tabs" aria-label="Verwaltung">${tab('upload', '#/admin', 'Halbserien &amp; Upload')}
  ${tab('members', '#/admin/mitglieder', 'Mitglieder')}
  ${tab('tippen', '#/admin/tippen', 'Tippen')}
  ${tab('tippfete', '#/admin/tippfete', 'Tippfete')}
  ${session?.isOwner ? tab('benutzer', '#/admin/benutzer', 'Benutzer') : ''}
  <button class="linkbtn" data-logout>Abmelden</button></nav>`;
};
