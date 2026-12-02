// Kalenderdatei (.ics, RFC 5545) für die Tippfete.
import { berlinMs } from './openliga.js';

const DAUER_MS = 4 * 3600e3; // mit Uhrzeit: Ende 4 Stunden nach Beginn

/** Text für ICS maskieren: Backslash, Semikolon, Komma, Zeilenumbruch. */
export const icsText = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Zeile nach 75 Bytes (UTF-8) umbrechen; Folgezeilen beginnen mit einem Leerzeichen. */
export function icsFold(line) {
  const enc = new TextEncoder();
  const out = [];
  let cur = '', len = 0, limit = 75;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (len + n > limit) { out.push(cur); cur = ' '; len = 1; limit = 75; }
    cur += ch; len += n;
  }
  out.push(cur);
  return out.join('\r\n');
}

const utc = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); // 20270116T180000Z
const ymd = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.toISOString().slice(0, 10).replace(/-/g, ''); };

/**
 * Termin der Tippfete als .ics-Text.
 * @param {{datum:string, uhrzeit?:string, ort?:string, url?:string, now?:number}} t datum 'YYYY-MM-DD', uhrzeit 'HH:MM' (Berliner Zeit)
 */
export function buildIcs({ datum, uhrzeit, ort, url, now = Date.now() }) {
  const [y, m, d] = String(datum).split('-').map(Number);
  if (!y || !m || !d) throw new Error('Ungültiges Datum für den Kalender.');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Bundesliga-Tipp-Werries//Tippfete//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:tippfete-${datum}${uhrzeit ? `-${uhrzeit.replace(':', '')}` : ''}@bundesliga-tipp-werries`,
    `DTSTAMP:${utc(now)}`,
  ];
  const start = uhrzeit ? berlinMs(`${datum}T${uhrzeit}:00`) : null;
  if (start != null) lines.push(`DTSTART:${utc(start)}`, `DTEND:${utc(start + DAUER_MS)}`);
  else lines.push(`DTSTART;VALUE=DATE:${ymd(y, m, d)}`, `DTEND;VALUE=DATE:${ymd(y, m, d + 1)}`); // ganztägig
  lines.push(`SUMMARY:${icsText('Tippfete – Bundesliga-Tipp-Werries')}`);
  if (ort) lines.push(`LOCATION:${icsText(ort)}`);
  lines.push(`DESCRIPTION:${icsText(`Tippfete der Bundesliga-Tipp-Werries${url ? `\n${url}` : ''}`)}`);
  if (url) lines.push(`URL:${url}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return `${lines.map(icsFold).join('\r\n')}\r\n`;
}
