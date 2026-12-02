// Auswahl „Gehören diese Namen zusammen?“ beim Excel-Upload und beim Chronik-Import.
import { esc } from '../util.js';

/**
 * Je Namensgruppe: getrennt lassen oder zusammenführen als … (Auswahl).
 * @param {string[][]} groups Namensgruppen
 * @param {object} o
 * @param {string} o.id Präfix für Feldnamen (mehrere Abläufe auf einer Seite)
 * @param {Map<number,string>} [o.pre] Gruppe -> vorgeschlagener Zielname (gleiche Schreibweise): dann ist „zusammenführen“ vorausgewählt
 * @param {Set<string>} [o.known] vorhandene Mitglieder (werden markiert und als Ziel bevorzugt)
 */
export function nameGroupsHtml(groups, { id, pre = new Map(), known = new Set() }) {
  return groups.map((g, i) => {
    const options = [...g].sort((a, b) => (b === pre.get(i)) - (a === pre.get(i)) || known.has(b) - known.has(a));
    return `<div class="card">
          <div>${g.map((n) => `${esc(n)}${known.has(n) ? ' <span class="muted">(Mitglied)</span>' : ''}`).join(' &nbsp;·&nbsp; ')}</div>
          ${pre.has(i) ? '<div class="muted">Gleiche Schreibweise – Vorschlag:</div>' : ''}
          <label style="display:block"><input type="radio" name="${id}${i}" value="" ${pre.has(i) ? '' : 'checked'} /> Verschiedene Personen (getrennt lassen)</label>
          <label style="display:block"><input type="radio" name="${id}${i}" value="merge" ${pre.has(i) ? 'checked' : ''} /> Dieselbe Person, zusammenführen als
            <select data-into="${id}${i}" aria-label="Zusammenführen als">${options.map((n) => `<option>${esc(n)}</option>`).join('')}</select></label>
        </div>`;
  }).join('');
}

/** Gewählte Zusammenführungen: [{ names, into }]. */
export const readMerges = (root, groups, id) => groups.flatMap((g, i) =>
  (root.querySelector(`[name="${id}${i}"]:checked`)?.value === 'merge' ? [{ names: g, into: root.querySelector(`[data-into="${id}${i}"]`).value }] : []));
