# Bundesliga-Tipp-Werries

Bundesliga-Tipp-Werries: Excel-Tipps je Halbserie hochladen, Tabelle mit echten Ergebnissen (OpenLigaDB) auswerten.
Punkte: exaktes Ergebnis 2, richtige Tendenz 1.

## Setup
1. Firebase-Projekt anlegen: Authentication → Google aktivieren, Firestore anlegen, Web-App registrieren.
2. `cp .env.example .env` und Werte der Web-App eintragen.
3. Regeln deployen: `npx firebase-tools deploy --only firestore:rules`.
4. In Firestore Dokument `admins/<deine-google-mail-kleingeschrieben>` anlegen (beliebiger Inhalt).
   Optional für einen zweiten Admin (Name + 4-stellige PIN, Verwaltung → Benutzer): in der Firebase-Konsole unter Authentication die Anmeldemethode „E-Mail/Passwort“ aktivieren und die Regeln `firestore.rules` neu veröffentlichen.
5. `npm install && npm run dev`.
   Lokal ohne echte Datenbank: `npx firebase emulators:start --only firestore,auth --project demo-tippseite` und in `.env` `VITE_FIREBASE_PROJECT_ID=demo-tippseite`, `VITE_FIRESTORE_EMULATOR=127.0.0.1:8080`, `VITE_AUTH_EMULATOR=http://127.0.0.1:9099` (wirkt nur mit `npm run dev`).

## Tipprunde, Mitglieder und Excel-Tippschein
1. **Verwaltung → Tippen → Tipprunde eröffnen**: holt die 153 Paarungen der Halbserie von OpenLigaDB und schaltet `#/tippen` frei.
2. **Verwaltung → Tippen → Tipper**: Haken = tippt mit (vorbelegt mit den Spielern der letzten Halbserie), neue Mitglieder anlegen, je Mitglied „Excel per Mail“ mit Adresse. Adressen liegen in `tipperMail` und sind nur für Admins lesbar.
3. Mitglieder wählen im Tippformular ihren Namen und tippen (Entwurf bleibt im Browser, „Abschicken“ speichert in Firestore). Unter „Übertragen“ kann jedes Mitglied seine E-Mail-Adresse für die Verwaltung hinterlegen („Excel per Mail“); es wird keine Mail verschickt. Den Tippschein (eine DIN-A4-Seite, Hochformat, Name oben) kann jeder herunterladen.
4. **Als Halbserie speichern** beendet die Tipprunde und macht die Tipps zur normalen Halbserie mit Tabelle.

Das Excel-Layout entspricht dem Parser (`src/tipsheet.js`): je Spieltag ein Block, Blattname = Spielername, die Datei lässt sich wieder hochladen.

Die Tipper (`tippers`, `tipperMail`) sind getrennt von den Mitgliedern der Mitgliederverwaltung (`members`); neue Tipper werden dort automatisch ergänzt.

## Startseite
`#/` zeigt den Countdown bis zum nächsten Anstoß (Eintrittskarte; nach jedem Anstoß zählt er bis zum nächsten), laufende Spiele mit Zwischenstand, den Tipper des letzten abgeschlossenen Spieltags (goldener Banner bei einem alleinigen Sieger, sonst alle mit dem besten Ergebnis) und für den laufenden bzw. nächsten Spieltag je Spiel die Tippverteilung (Heimsieg / Remis / Auswärtssieg, häufigster Tipp). Die Verteilung kommt aus der Halbserie; aus einer noch offenen Tipprunde erst ab dem ersten Anstoß, damit während der Tippabgabe nichts verraten wird. Die Tabelle der aktuellen Halbserie liegt unter `#/tabelle` („Halbserien“).

## Bundesliga
`#/bundesliga` zeigt die echte Tabelle der laufenden Saison (alle beendeten Spiele; Logo vor dem Verein, Sp./S/U/N/Tore/Diff./Pkt. und Form der letzten 5 Spiele), `#/bundesliga/spieltage` alle gespielten Spieltage der aktuellen Halbserie (laufende Spiele mit Zwischenstand). Daten von OpenLigaDB (über den Ergebnis-Cache), Umschalter wie bei den Halbserien.

## Nächste Tippfete
**Verwaltung → Tippfete**: Datum, Uhrzeit und Ort (Freitext) eintragen. Die Seite „Nächste Tippfete“ zeigt den Termin als Eintrittskarte; „In Kalender übernehmen“ lädt ihn als `.ics`-Datei (mit Uhrzeit 4 Stunden, sonst ganztägig). Darunter steht die Umfrage (Komme / Komme nicht, Name aus der aktuellen Halbserie, einmal abstimmen, ohne Anmeldung); die Seite zeigt nur Anzahlen, die Verwaltung die Namen in zwei Listen und kann die Umfrage zurücksetzen. Gespeichert wird in `settings/tippfete`, `settings/tippfeteCounts` und `tippfeteVotes`; dafür müssen die Firestore-Regeln deployt sein (`npx firebase-tools deploy --only firestore:rules`).

## Excel-Format
Je Mitspieler ein Blatt (Name = Blattname). Blöcke mit Kopfzelle `Tipp`; darunter je Spiel `Heim | - | Gast | Tipp H | : | Tipp G`.
Blätter `Namen`, `Ergebnisse`, `aktueller Stand`, `bezahlt…`, `… L2` werden übersprungen. Das Blatt `Ergebnisse` dient als Fallback, falls OpenLigaDB nichts liefert.

## Benennung, Upload, Mitglieder
- Halbserien heißen `25/26 H` (Hinrunde) bzw. `22/23 R` (Rückrunde); in Listen `2025/26 · Rückrunde · 57 Mitspieler`.
- Saison und Typ werden aus dem Dateinamen erkannt (z. B. `rueckrunde2526.xlsm`, `Hinrunde 22-23`, `25_26_R`) und sind änderbar.
- Hochgeladen werden kann eine ganze Datei oder einzelne Arbeitsblätter (mehrere Dateien gleichzeitig). Gibt es die Halbserie schon, werden Mitspieler hinzugefügt bzw. überschrieben. Heißt das Blatt nur „Tabelle1“, wird der Name aus dem Dateinamen genommen.
- Startseite, Tabelle und Tippen lesen nur die kleine Halbserien-Liste `settings/roundIndex` statt aller Halbserien-Dokumente. Sie wird nach jedem Hochladen/Löschen aktualisiert und beim Öffnen der Verwaltung abgeglichen (beim ersten Mal angelegt); fehlt sie, werden wie bisher alle Halbserien gelesen.
- Halbserie vorzeitig beenden: Verwaltung → Vorhandene Halbserien → „Beenden …“, letzten gewerteten Spieltag wählen (vorbelegt mit dem zuletzt vollständig gespielten). Das ist endgültig: Es zählen nur die Spiele bis zu diesem Spieltag, die beim Beenden schon beendet sind (z. B. die Samstagsspiele); spätere Spieltage und noch offene Spiele (z. B. die Sonntagsspiele) zählen nie mehr, auch wenn sie später gespielt werden. Die Tabelle wird für die Bestenliste gespeichert. „Wieder öffnen“ macht das rückgängig (Felder `endDay`/`endExcluded` im Halbserien-Dokument).
- „Getippte Tabelle“ (Spiele-Seite eines Mitspielers, `#/getippt/<halbserie>/<name>`): Bundesliga-Tabelle aus allen Tipps der Halbserie (3/1/0 Punkte, Reihenfolge Punkte, Tordifferenz, Tore); bei einer Rückrunde mit den echten Hinrunden-Ergebnissen als Basis. Daneben der echte aktuelle Tabellenplatz.
- Vereinslogos: werden in der eigenen Datenbank gespeichert (`teamLogos`, 64 px; Übersicht `settings/teamLogoIndex`) und von dort angezeigt – auf der Spiele-Seite neben dem Ergebnis (14 px Desktop, 12 px Handy) und bei „Fan von“. Beim Öffnen der Verwaltung lädt ein Admin-Browser fehlende Logos der 1.–3. Liga (aktuelle Saison, Links von OpenLigaDB) automatisch nach, z. B. für Aufsteiger; „Vereinslogos aktualisieren“ holt alle neu. Nach Änderung der Regeln `firestore.rules` neu veröffentlichen (Sammlung `teamLogos`).
- „Fan von“ (Verwaltung → Mitglieder): je Mitglied ein Verein der ersten drei Ligen (Liste von OpenLigaDB, aktuelle Saison). Das Vereinslogo erscheint klein hinter dem Namen (Tabelle, Platzierung, Bestenliste, Spiele, Startseite), auch unter den Alias-Schreibweisen. Öffentlich gespeichert in `settings/fans`, wird bei jeder Änderung aus den Mitgliedern neu erzeugt; die Logos kommen über die Links von OpenLigaDB.
- Verwaltung → Mitglieder (nur Admins): neue Namen aus Uploads werden automatisch angelegt; Punkteübersicht je Mitglied und Halbserie. Nach Änderung der Regeln `firestore.rules` neu veröffentlichen (Sammlung `members`).

## Veröffentlichen (automatisch)
Jeder Push auf `main` testet (Unit- und Regel-Tests), baut und deployt Seite + Firestore-Regeln über `.github/workflows/deploy.yml`. Manuell: GitHub → Actions → Deploy → Run workflow.
Einmalig nötig: GitHub-Repo → Settings → Secrets and variables → Actions, Secrets `FIREBASE_SERVICE_ACCOUNT` (JSON-Schlüssel eines Dienstkontos mit den Rollen „Firebase Admin“ und „Service Usage Consumer“) und die sechs `VITE_FIREBASE_*`-Werte aus `.env.example`.

## Tests
`npm test` (Beispieldatei optional unter `fixtures/rueckrunde2526.xlsm`, nicht eingecheckt).
`npm run test:rules` prüft die Firestore-Regeln gegen den lokalen Emulator (braucht Java 21; `test/rules/`).
Auf GitHub laufen Unit- und Regel-Tests bei jedem Pull Request (`.github/workflows/test.yml`) und vor jedem Deploy; schlägt einer fehl, wird nichts veröffentlicht.
