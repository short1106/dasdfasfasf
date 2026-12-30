# CLAUDE.md – Dulidan Web

Diese Datei ist die Übergabe für Claude (Terminal/Claude Code). Sie beschreibt, was das Projekt ist, wie es gebaut ist, welche Regeln gelten, wie getestet wird und **was als Nächstes geplant ist**. Zuerst ganz lesen, dann arbeiten.

---

## 1. Worum es geht

**Dulidan Web** ist ein Browser von *Dulidan Studios* (Besitzer: GitHub-Nutzer `short1106`). Optik, Farben, Easings und Schriften kommen von [dulidan-studios.com](https://dulidan-studios.com) (Repo `short1106/website-final`). Leitmotiv: **übertrieben epische Animationen** („Dream. Design. Develop. Dominate.“).

Es gibt zwei Apps, die sich Code teilen:

| Plattform | Technik | Ordner |
|---|---|---|
| Windows (Desktop) | Electron 45, Vanilla-JS (ES-Module), kein Framework | `main.js`, `main/`, `ui/`, `preload.js`, `tab-preload.js` |
| Android | Kotlin, Framework-`Activity` (kein AppCompat), Android-WebView | `android/` |
| Gemeinsam | Eigene Ergebnisseite + Rechner-Parser | `shared/` |

### Der Nutzer
- Spricht **Deutsch**, locker, tippt schnell (Tippfehler normal). **Antworten auf Deutsch**, alle UI-Texte und Code-Kommentare auf Deutsch.
- Ist kein Entwickler: erklär Schritte für ihn konkret (Links, welcher Knopf). Er testet die fertigen Builds (exe/APK), nicht den Code.
- Will Effekte „extremst cool“, schnell und kraftvoll, nicht langweilig.
- **Fragt vor Handy-Arbeit:** Neue Features zuerst am PC, **vor der Android-Umsetzung immer erst fragen**.
- Wenn er „nicht arbeiten, nur brainstormen“ sagt: wirklich nichts bauen, nur Ideen und Plan.

---

## 2. Bauen, Starten, Ausliefern

### Desktop
```bash
npm install
npm start                 # Entwicklung (Electron)
npm run dist              # Windows-Installer (NSIS) → dist/DulidanWeb-Setup.exe  (geht nur unter Windows, Linux bräuchte wine)
```
- Ausgeliefert wird ein **NSIS-Installer** (`oneClick`, pro Benutzer, Desktop- und Startmenü-Verknüpfung). Früher gab es eine portable exe; die entpackte sich in einen Temp-Ordner und hat dadurch Verknüpfungen kaputt gemacht. **Nicht zurück zu portable.**
- **Auto-Update:** `electron-updater` mit `generic`-Provider auf `https://github.com/short1106/dasdfasfasf/releases/download/latest-build` (`main/updater.js`).
  - Ablauf: prüft 8 s nach dem Start und dann alle 3 h, lädt im Hintergrund, die Titelleiste zeigt „UPDATE x · NEU STARTEN“ (`#updBtn`), sonst wird beim Beenden installiert.
  - Nur aktiv, wenn `app.isPackaged`.

### Android
```bash
cd android && ./gradlew assembleRelease      # braucht JDK 17 + Android SDK (compileSdk/targetSdk 35, minSdk 26)
```
- Abhängigkeiten: nur `androidx.webkit 1.12.1`. AGP 8.7.3, Kotlin 2.0.21, Gradle 8.11.1.
- `versionCode` kommt aus `DW_VERSION_CODE` (CI: `github.run_number`), `versionName` = `0.2.<code>`.
- **Signierung:** nur aus der Umgebung (`DW_KEYSTORE_FILE`, `DW_KEYSTORE_PASS`, optional `DW_KEY_ALIAS`, Standard `dulidan`), sonst Debug-Signatur.
- In CI: Repo-Secrets `DW_KEYSTORE` (Base64) und `DW_KEYSTORE_PASS`. Fehlen sie, erzeugt der Workflow pro Build einen Einmal-Schlüssel. Dann gehen keine Updates über die alte Version, nur Deinstallieren und neu Installieren.
- **Stand:** Der Nutzer hat eine Datei mit dem festen Schlüssel bekommen. Ob er die zwei Secrets schon eingetragen hat, ist **offen**, also nachfragen. Der Schlüssel gehört **niemals** ins Repo.
- Lokale Kompilierprüfung ohne SDK ist möglich mit `kotlinc` gegen `android-all.jar` (Robolectric) plus Stubs für `androidx.webkit` und `R`. So wurde bisher geprüft, vollständig gebaut wird nur in CI.

### CI / Releases (`.github/workflows/`)
| Workflow | Läuft bei | Ergebnis (Release, überschrieben) |
|---|---|---|
| `build-exe.yml` (windows-latest) | Push auf `ccr-5bc0fb9e-frlec2` oder `main`, außer README/zip/android | Tag `latest-build`: `DulidanWeb-Setup.exe`, `.blockmap`, `latest.yml`. Version = `0.2.<run_number>` |
| `build-apk.yml` (ubuntu) | Push mit Änderungen in `android/**`, `shared/**` oder dem Workflow selbst | Tag `android-latest`: `DulidanWeb.apk`, `android-version.json` (Version + SHA-256 des Signier-Zertifikats + `stableKey`) |

Downloads für den Nutzer:
- PC: https://github.com/short1106/dasdfasfasf/releases/download/latest-build/DulidanWeb-Setup.exe
- Handy: https://github.com/short1106/dasdfasfasf/releases/download/android-latest/DulidanWeb.apk

`dulidan-web.zip` im Repo ist ein Quellcode-Zip für den Nutzer. Bei größeren Änderungen neu packen: `zip -qr dulidan-web.zip main.js preload.js tab-preload.js package.json package-lock.json README.md .gitignore main ui shared assets`.

Bisheriger Arbeitsbranch: `ccr-5bc0fb9e-frlec2` (CI baut auch `main`).

---

## 3. Architektur Desktop

### Prozesse und Sessions
- **`main.js`** ist der Main-Prozess. Abschnitte: Protokoll · Fenster · Tabs · Enthüllung · Disko · Shortcuts · Downloads · Passwörter · Autofill · IPC · Start.
- **Fenster:** `frame: false`, die Oberfläche ist eine eigene Seite. Jeder Tab ist eine `WebContentsView`.
- **Drei Sessions:**
  - Standard-Session: die Oberfläche (`dulidan://app/ui/index.html`)
  - `persist:web`: alle Webseiten-Tabs, mit Werbeblocker
  - `dw-proxy`: im Speicher, ohne Blocker und ohne Cookies, nur für den Such-Proxy
- **Protokoll `dulidan://app/`** (privilegiert, `standard + secure + supportFetchAPI`):
  - Liefert nur `/ui`, `/assets` und `/shared` aus, mit Pfadprüfung.
  - Ist in **beiden** Sessions registriert (`serveApp(ses)`), weil die Fehlerseite und die Ergebnisseite in Tabs laufen.
  - Pfad `/api/fetch` ist der **Such-Proxy**, siehe 3.4.
- **User-Agent:** `Electron/…` und `dulidan-web/…` werden aus dem UA entfernt, sonst blockiert Google die Anmeldung („Browser nicht sicher“).

### Brücken
- **`preload.js`** (Oberfläche): schmale `contextBridge`-API `window.dulidan`. Gruppen: `tab`, `view`, `win`, `thumbs`, `pw`, `adblock`, `update`, `disco`, `wallet`, `suggest`, `weather`, `downloads`, `on`. Main akzeptiert IPC nur von `win.webContents`.
- **`tab-preload.js`** (läuft in **jeder Webseite**, sandboxed, isoliert):
  - Was es macht: Scroll-Fortschritt, **Audio-Analyse**, Passwort-Autofill/-Erfassung, Adressen/Karten-Vorschläge (Menü im geschlossenen Shadow DOM) und die Disko-Brücke.
  - Sandboxed: **kann keine weiteren Dateien `require`n**, alles muss in dieser einen Datei stehen.
  - `nodeIntegrationInSubFrames: true` nur, damit es auch in Bezahl-iframes läuft.
- **Herkunft:** Main entscheidet die Herkunft immer über `e.senderFrame` und nie über Angaben der Seite.

### Overlays über Webseiten
Eine `WebContentsView` liegt immer über dem HTML der Oberfläche. Für Panels, Palette und Orbit macht die Oberfläche deshalb ein Foto des Tabs (`capturePage`), versteckt die View und blendet das Foto unscharf darunter ein. Die Enthüllung danach läuft per Skript in der Seite (`revealScript`, isolierte Welt).

### Oberfläche `ui/`
- `index.html`, `css/{tokens,chrome,home,overlays,error}.css`
- `js/`, ES-Module:
  - `app.js`: Zentrale, Aktionen, Palette-Befehle, Tastenkürzel, Ereignisse aus Main
  - `omnibox.js`: Eingabe auflösen, Vorschläge, Energiestrahl
  - `settings.js`: Suchmaschinen (Standard **`dulidan`**), Shortcuts `yt/gh/wiki/maps/mc`, Akzente
  - `tabs.js`, `view.js`, `palette.js`, `panels.js`
  - `gl.js`: WebGL-Partikel-Logo und Nebel
  - `morph.js`: Partikel-Seitenwechsel
  - `overview.js`: **Orbit**, die 3D-Tab-Übersicht in WebGL mit drei Stilen (Taste `S` oder Chip oben, gemerkt in `dw_orbit_style`): **Spirale** (Flug, Gitterboden), **Karussell** (Ring um einen Mittelpunkt, Neon-Kreise mit drehenden Speichen, hintere Karten blenden aus), **Coverflow** (Mitte frontal, Seiten schräg, Spiegelbild im Boden bei y = −1,12), **Sternbilder** (Tab-Gruppen als Haufen im Sonnenblumen-Muster, Linien zwischen Sternen über den Karten, gestrichelter Ring, zugeklappt = ein pulsierender Strahlenstern; HTML-Knöpfe `.ov-grp` über jeder Gruppe klappen per `ctx.toggleGroup` zu/auf, Klick auf einen zugeklappten Stern ebenso; Plätze laufen über `sPos` weich nach). `place(stil, i)` + `camOf(stil)`, Wechsel als 0,9-s-Morph zwischen altem und neuem Platz. Dazu zwei eigene Designs: **Galaxie** (Tabs als Kugeln mit der Seite als Oberfläche, Shader `PL_*` als Billboard-Kugel mit Licht von der Dulidan-Sonne, Umlaufbahnen als Linien, Bahnen stehen beim Zoomen still, beim Hineinzoomen blendet der Planet in die Karte über) und **Wabe** (Hologramm-Sechsecke: `uHex` im Karten-Shader, Scanlinien, Flackern, Farbversatz, Lupe um den Mauszeiger, Sechseck-Wand mit Scan-Strahl). Test `tests/e2e/orbitstyles.js`
  - `groups.js`: **Tab-Gruppen**. Menü über Rechtsklick auf einen Tab (schon bei `pointerdown` Taste 2, weil `contextmenu` in der Windows-Titelleiste unzuverlässig ist), Sternbild-Knopf `#btnGroup` neben +, `Strg+Umschalt+G`, Menü „Tab-Gruppe“ → Menü (Vorlagen Arbeit/Musik/Shopping/Social/Lernen/Spiele, eigene Gruppe per Eingabe, entfernen, zuklappen, ganze Gruppe schließen), dazu Palette „Tab zur Gruppe: …“ und „Gruppe zu-/aufklappen: …“. **Zusammenziehen:** Tab zwischen zwei Mitglieder oder direkt hinter den Chip ziehen → tritt bei, ohne Nachbarn der Gruppe → tritt aus (`dragGroup` in `app.js`). Tab-Drag lauscht am Fenster statt per Pointer-Capture (die ging beim Umsortieren im DOM verloren, Drag blieb nach einem Platz hängen). `layoutGroups()` hält Mitglieder zusammen, setzt Chips `.tgrp` vor die Gruppe (Klick = zu/auf), Farbe als `--gc`, zugeklappte Tabs `.gcollapsed`. Liegt der aktive Tab in einer Gruppe, die zuklappt, springt die Auswahl raus; Anklicken eines Tabs klappt seine Gruppe auf. `TabStrip.ids()`/`tabEls()` ignorieren Chips. Gespeichert in `dw_session` (`g`, `groups`), Inkognito ohne Gruppe. Test `tests/e2e/groups.js`.
  - `audio.js`: Pegel → CSS-Variablen `--au`/`--bass`, `onKick`
  - `passwords.js`, `wallet.js`, `calcpanel.js`, `boot.js`, `fx.js` (Cursor, Ripple, Burst), `sound.js`, `data.js` (Verlauf/Lesezeichen in localStorage), `util.js`, `error.js`
- **Design „Japan 和“** (Einstellung `theme`, Einstellungen → Design, Palette): `html[data-theme=japan]` in `css/japan.css`, `js/japan.js` (Kirschblüten-Canvas über der Oberfläche, rote Sonne mit Wolken, Senkrecht-Schrift, Untertitel, japanische Bänder). Farben über `JAPAN` in `settings.js` (überschreibt den Akzent, also auch WebGL-Logo und Orbit), Mitte wechselt auf das Japan-Logo und beim Ausschalten zurück (`centerBefore`). Schriften von Windows: Yu Mincho/Yu Gothic. Test `tests/e2e/japan.js`.
- **Design „Россия“** (Einstellung `theme` = `russland`, Einstellungen → Design, Palette): `html[data-theme=russland]` in `css/russia.css`, `js/russia.js` (Schneefall-Canvas mit Glitzern, Kuppel-Silhouette im Basilius-Stil als einmal gezeichnete Canvas unten auf der Startseite, goldenes Glühen hinter dem Logo, Senkrecht-Schrift, Untertitel „ДУЛИДАН · СТУДИЯ“, kyrillische Bänder, Ornament-Borte unter der Leiste). Farben `RUSSIA` in `settings.js`, Logo `russland` in `shared/shapes.js` (D zwischen Zwiebelkuppeln, „ДУЛИДАН“, „СТУДИЯ“, Schneeflocken). `applyThemes()` in `app.js` schaltet Japan/Russland und setzt `data-theme`; `THEME_LOGO` wechselt die Mitte und merkt `centerBefore`. Bewusst ohne Flaggen oder politische Symbole. Test `tests/e2e/russia.js`.
- **Design „Қазақстан“** (Einstellung `theme` = `kasachstan`, Einstellungen → Design, Palette): `html[data-theme=kasachstan]` in `css/kazakh.css`, `js/kazakh.js`. Hellblauer Hintergrund (`.home` mit Himmelsverlauf, WebGL-Nebel nur per `mix-blend-mode:screen` als goldener Schleier), Flächen tiefblau halbdurchsichtig für lesbare weiße Schrift, Akzente Gold (`KAZAKH` in `settings.js`). Goldene Sonne mit 32 Strahlen hinter dem Logo (`repeating-conic-gradient`, dreht langsam), Ornament-Band links (Widderhorn-Muster, Canvas), Steppe mit Jurten unten (Canvas), Goldstaub, kasachische Texte und Bänder. Logo `kasachstan` in `shapes.js`: goldenes D, darunter Steppenadler, dahinter gedimmte Sonnenstrahlen. Musik: DULIDAN ANTHEM (kein eigener Track in Dulidanopoly). Test `tests/e2e/kazakh.js`.
- **Hintergrundmusik** (`ui/js/music.js` + `ui/js/bgmusic.js`, Einstellung `music`/`musicVol`, Einstellungen → Hintergrundmusik, Palette): Soundtrack-Engine **unverändert aus Dulidanopoly** übernommen (`short1106/Monopoly`, Branch `ccr-995af2a9-5qeg0a`, `js/music.js`; klassisches Skript, `window.DULI_MUSIC`, alles live per Web Audio synthetisiert, keine Dateien). Design → Track: dulidan → `anthem` (DULIDAN ANTHEM), japan → `japan` (SAKURA NO KAZE), russland → `russia` (DULIDAN KAZACHOK). Läuft nur, solange die Startseite zu sehen ist, kein Tab Ton macht (`audio.active`), keine Disko läuft und das Fenster sichtbar ist (`musicState`, entprellt). Test `tests/e2e/bgmusic.js`.
- **Animationsstufe:** `episch` / `normal` / `aus`. `prefers-reduced-motion` setzt den Standard auf `aus`. Federn als CSS-`linear()`-Easings (`--spring`, `--elastic`), die JS-Federn laufen zeitbasiert.

### 3.4 Eigene Ergebnisseite `shared/search/` (Desktop und Android)
- **Was der Nutzer will:** Suchen landen **nie auf der weißen Google- oder DuckDuckGo-Seite**, sondern auf `index.html?q=…&t=web|images|videos|news`.
- `engine.js` holt die Treffer über `/api/fetch?u=<url>&post=<formdata>` mit Header `x-dw: 1`. Quellen:
  - Web: DuckDuckGo-HTML (`POST html.duckduckgo.com/html/`), Ausweich auf DuckDuckGo-Lite. Anzeigen werden gefiltert, nachgeladen wird über das Formular mit dem größten `s`.
  - Bilder/Videos/News: JSON-Endpunkte `i.js`/`v.js`/`news.js` mit `vqd`-Schlüssel aus `duckduckgo.com/?q=`.
  - Wissen: Wikipedia-API (de), nur wenn der Titel zur Suche passt.
  - **Sofort-Antworten `answers.js`** (`detect(q)` → Karte oder `null`, Fehler bleiben still): Wetter (Open-Meteo Forecast + Geocoding, ohne Ort IP-Standort), Währung (Frankfurter `api.frankfurter.dev/v1`, EZB, plus 30-Tage-Verlauf), Einheiten (lokal), Fußball (OpenLigaDB: `getmatchdata/bl1|bl2|bl3`, `getbltable/<liga>/<saison>`, `getmatchesbyteam/<filter>/4/3`; Live-Spiele → Karte lädt jede Minute neu), Formel 1 (Jolpica `ergast/f1/current/driverstandings/` und `/races/`).
    - Liga-Karte: Schalter 1./2./3. Liga und Ansicht „Spieltag & Tabelle“ ↔ „Prognose“ (`seq` verhindert, dass alte Antworten neue überschreiben). Prognose: Poisson-Modell (Angriff/Abwehr aus Toren/Gegentoren je Spiel, früh in der Saison zum Mittel gezogen, Heimvorteil 1,12), Tipp = wahrscheinlichstes Ergebnis plus 1/X/2; Rest der Saison (`getmatchdata/<liga>/<saison>`) 5.000-mal simuliert in Häppchen → Ø Punkte, Meister, CL/Aufstieg, Abstieg (Relegation zählt als Abstieg).
    - Die Seitenspalte am Desktop ist sticky und scrollt deshalb selbst (`max-height`), sonst wären hohe Karten unten abgeschnitten.
    - Vereine nur über eindeutige Namen (`bvb`, `fc bayern`, `msv duisburg` …), Städte allein bleiben normale Suchen.
    - Formate aus der Doku nachgebaut (Container ohne Zugriff), Nachbau in `tests/fixtures/search-server.js`, Test `tests/e2e/answers.js`. **Gegen die echten APIs ungetestet.**
- `search.js` rendert alles mit `textContent`, nie fremdes HTML. Weitere Teile:
  - Zwischenspeicher in `sessionStorage`, damit Zurück sofort an derselben Stelle steht
  - Lightbox für Bilder
  - Rechner-Karte über `shared/calc.js`
  - Energiestrahl
- **Proxy-Regeln** (Desktop `main.js` `searchProxy`, Android `SearchProxy.kt`):
  - nur `https`
  - nur die Hosts `html.duckduckgo.com`, `lite.duckduckgo.com`, `duckduckgo.com`, `de.wikipedia.org` (plus Maps/Übersetzer, siehe 3.8/3.9, und für die Sofort-Antworten `api.open-meteo.com`, `geocoding-api.open-meteo.com`, `api.frankfurter.dev`, `api.openligadb.de`, `api.jolpi.ca`, Desktop und Android)
  - nur mit Header `x-dw: 1`. Fremde Seiten bräuchten dafür eine CORS-Vorabanfrage, die nie beantwortet wird.
  - Antwort `{status, body}`, höchstens 4 MB
  - Bei DuckDuckGo wird der Referer gesetzt. Am Desktop geht das per `webRequest.onBeforeSendHeaders` der Proxy-Session, weil `fetch` den Header `referer` verbietet.
- Desktop-URL: `dulidan://app/shared/search/index.html`. Android-URL: `https://dulidan.search/search/index.html`, abgefangen in `shouldInterceptRequest`.
- Die Adressleiste zeigt auf der Ergebnisseite den Suchbegriff („**Dulidan** · begriff“) statt der internen Adresse.

### 3.5 Musik-Analyse (in `tab-preload.js`)
- **Abgreifen:** `captureStream()` am `<video>`/`<audio>` → `AudioContext`. Ein `ChannelSplitter` teilt das Signal in **Mitte** (L+R)/2 und **Seite** (L−R)/2, jeweils mit eigenem `AnalyserNode` (FFT 2048).
  - Die Wiedergabe der Seite bleibt unverändert, der Ausgang läuft über einen Gain auf 0.
- **Spuren pro Frame:**
  - **Bass:** 35–150 Hz der Mitte. Nur gültig, wenn der Bass im Verhältnis zum Gesamtpegel überhaupt da ist (Übersprechen sonst ignorieren).
  - **Stimme:** Energie 250–3500 Hz, nur was ausschließlich in der Mitte liegt (`sqrt(mitte² − seite²·1,15)`), multipliziert mit Tonalität (1 − spektrale Flachheit).
    - Ein-Kanal-Streams (Mitte ≡ Seite) werden erkannt.
  - **Melodie:** Seite 200–6000 Hz plus Mitte 3,5–6 kHz.
  - **Höhen** und ein **Spektrum** mit 48 log-Bändern für den Disko-Ring.
- **Pegelregelung `agc()`:** löst das alte Übersteuern.
  - Gleichmäßiger Klang landet bei etwa 0,45, nur Herausragendes geht gegen 1.
  - Gatter relativ zur Song-Spitze.
  - **Alle Glättungen sind zeitbasiert** (`fr`, `ema()`), weil die Analyse unter Last langsamer läuft.
- **Kick:** positiver Energiesprung im Bass über Mittel + 1,6·σ. Zusätzlich müssen gelten:
  - ≥ 18 % der Fluss-Spitze
  - Bass > 0,2
  - Bass > 1,2 × untere Mitten (Klicks sind breitbandig, Kicks bassig)
  - 1 s Einschwingzeit nach dem Start
  - mindestens 170 ms Abstand
- **Drop:** der erste kräftige Einsatz innerhalb von 2 s nach ≥ 1,2 s Bass-Pause, höchstens einer pro 8 s.
- **Ausgabe:**
  - An die Oberfläche geht `ipcRenderer.send('audio', [bass, melodie, stimme, gesamt, kick])`, etwa 30× pro Sekunde.
  - An die Disko-Ebene gehen pro Frame (~60/s) `dw:a`-Ereignisse.
- **Messwerte mit dem Test-Song:**
  - Stimme ohne Gesang etwa 0,00, mit Gesang etwa 0,6
  - Kicks 3/10/4/15/5, wie erwartet und ohne falsche
  - genau 1 Drop

### 3.6 Disko-Modus (Desktop, fertig)
- **Start:** Der Knopf `#btnDisco` (`.disco-btn`) erscheint, sobald im aktiven Tab Musik läuft. Alternativ `Strg+Umschalt+M` oder ein Palette-Befehl.
  - `api.disco.start(tabId)` → `discoStart()` in `main.js`.
  - Das Fenster geht ins Vollbild, die Tab-View füllt das Fenster, die Oberfläche bekommt `html-full`.
  - Beendet wird bei Esc, Tabwechsel, Navigation, Tab zu oder wenn das Vollbild endet.
- **Render-Ebene `main/disco-page.js`:**
  - Main setzt den Code per `executeJavaScriptInIsolatedWorld(1337, …)` ein. Isolierte Welt heißt: kein Zugriff durch die Seite, und die Webseite bleibt unverändert.
  - Der Tab-Preload legt das Host-Element `<dulidan-disco>` an. Die Ebene wartet darauf, weil die IPC-Nachricht später ankommen kann.
  - **Brücke nur über Text-Ereignisse** am Host:
    - Preload → Ebene: `dw:a` (Pegel, Zeit, Pause), `dw:track` (Titel/Künstler/Länge), `dw:lyrics`, `dw:off`
    - Ebene → Preload: `dw:cmd` (`ready`, `exit`)
  - **UI nur per `createElement`, kein `innerHTML`**, weil YouTube & Co. Trusted Types erzwingen.
- **WebGL (WebGL1):**
  - Hintergrund-Shader: Tunnel, Speichen, Lichtfächer, Kick-Schockwelle, Drop-Blitz, Sterne.
  - Mitte: das **echte Video als Textur** (`texImage2D(video)`) mit Zoom, Shake, Farbversatz, Glitch-Streifen beim Drop, Glühkante und Spiegelung. Bei fremden Videos ohne Freigabe oder bei reinem Audio stattdessen der **Spektrum-Ring** (Balken, Kern, Stimm-Ring).
  - 2200 Partikel (Kick-Bursts, Drop-Explosion, Melodie-Strom).
- **Stufen:** `1`/`2`/`3` für Chill (0,55), Party (1) und Eskalation (1,65).
- **Tasten:** Esc beendet, Leertaste pausiert, ←/→ spult 5 s, `+`/`−` verschiebt die Lyrics, `L` schaltet die Lyrics, `V` Video ↔ Lyric Motion, `W` Welt wechseln, `S` Sync jetzt.
- **Lyrics-Quellen (in dieser Reihenfolge, `tab-preload.js` `loadLyrics`):**
  1. **YouTube-Untertitel** (`ytLyrics`): holt `/watch?v=<id>` (gleiche Herkunft), liest `captionTracks` aus dem Seitentext (`jsonArrayAfter`), nimmt **nur manuelle** Tracks (kein `asr`), lädt `baseUrl&fmt=json3` → Zeilen mit Wortzeiten (`w`), Lücken als leere Zeilen. `exact: true`, kein Abgleich. Neu ermittelt bei SPA-Wechsel (Video-ID).
  2. Ist die json3-Datei gesperrt: **Live-Untertitel** aus dem Player (`liveStart`, MutationObserver auf die Caption-Fenster), `live: true`.
  3. **LRCLIB** über Main (`main/lyrics.js`): Titel aufräumen (`(Official Video)`, `ft. …`, „Künstler - Titel“, `- Topic`, `VEVO`), synchronisierte LRC mit der passendsten Länge.
- **Abgleich am Gesang (nur LRCLIB, `disco-page.js`):**
  - `trackVoice`: Stimm-Einsätze (nach ≥ 0,3 s Ruhe) und ein 0,1-s-Raster „Stimme da / gehört“.
  - `scoreAt(c)`: +1 je Zeilenstart mit Einsatz in [−0,7; +0,5] s, −0,35 ohne, −1 je Textpause mit viel Stimme. Gesucht in `[−5, Videolänge − LRC-Länge + 6]`.
  - Festlegen (`L`) erst bei ≥ 3 Zeilen, Score ≥ 2,5 und deutlichem Abstand zum nächstbesten Versatz, danach weich nachführen.
  - Vorher: Gate. Lyrics versteckt, „♪ WARTE AUF GESANG …“ pulsiert. Stabiler Gesang (> 0,6 s) legt die erste Zeile vorläufig auf den letzten Einsatz.
  - **Sync pro Video:** `S` legt die nächstliegende Zeile auf jetzt, `+`/`−` ebenso. Gespeichert über `dw:cmd sync <v>` → IPC `lyrics:offset:set` → `userData/lyrics-sync.json`, Schlüssel `yt:<id>` oder `titel|künstler`. Ein gemerkter Versatz gilt sofort (`manual`).
  - Debug: `H.dataset.sync` (Versatz, L/G/X, Modus, Stimme, Einsätze) und `H.dataset.line`.
- **Anzeige Video-Modus:** Wort für Wort auf Silben-Impulse der Stimme (oder Wortzeit), Pop, Blur, große Wörter mit Verlauf, Zeile springt auf Kicks. HUD mit BPM, Quelle, Modus, Sync.
- **Lyric Motion `main/disco-motion.js`** (wird vor `disco-page.js` in dieselbe Welt gesetzt, `window.__dwMotion`):
  - WebGL1-3D. Kamera-Rig `S.z` fliegt den Weg entlang; Wörter mit `rel` fahren mit dem Rig mit (Zeilen-Layout, vorab gemessen und umbrochen), `fly` steht fest im Raum (Fly-Through).
  - **10 Welten** (`WORLDS`: Farben C1–C3, Boden `floor`, Partikel `amb`, Requisiten `props`, Explosion `burst`, Textarten calm/hot/chorus): dulidan, neon, inferno, galaxie, japan, ozean, synthwave, weihnachten, **russland** (Nordlicht, Zwiebelkuppeln im Himmel-Shader, Eisboden mit Rissen, Birken, Schnee, Gold-Schrift), **kasachstan** (hellblauer Steppenhimmel, goldene Sonne mit 32 Strahlen, schlagender Steppenadler im Shader, goldene Steppe, Jurten, Goldstaub). Himmel als Bildschirm-Shader je Welt (`W`), unter dem Horizont abgedunkelt; Boden-Shader je Art; Requisiten als Canvas-Billboards (Torii, Palmen, Hochhäuser, Lava-Spitzen, Asteroiden, Seetang, Tannenbäume); Schrift je Welt (`FONTS`, `paint`).
  - **Textarten:** slam, fly, shatter, glitch, stack, ring, flip, slice, typo und Buchstaben-Stile (eigene Textur pro Buchstabe) split, wave, rain, burn, constellation (mit Linien). Echo-Trails über Positionsverlauf, Stärke `S.trail` (Refrain 1). Abgang je Stil (`kill`).
  - **Kamera** `poseOf`: push, spiral, orbit, side, top, dolly (Vertigo), low; weicher Übergang 1,1 s oder Schnitt mit Blitz (neuer Abschnitt nach Pause, Refrain-Beginn, Drop). Wörter/Requisiten werden zur Kamera ausgerichtet (RV/UV).
  - **Erster Refrain** (`meta.firstChorus`): 0,75 s Zeitlupe (`S.ts`), dann `burst` der Welt, Invert, Rolle.
  - **Schlüsselwörter** (`KEYFX`, `COLORS`, Wortanfang de/en/es), höchstens 2 pro Zeile. **Keine Emojis/Bilder** (Nutzer: „frech“, „über dem Kopf fuckt ab“): `shape` = Punktwolke aus `figure()` (globe mit Land/Wasser, heart schlägt mit Kick, broken teilt sich, star, moon, sun, crown, diamond/cube/globe drehen in 3D, bolt mit Blitz und Shake, rings wachsen, flower, eye, clock dreht, wings, wave fließt, tree, rainbow), **hinter** dem Wort (z −2,2), Punkte fliegen gestaffelt zusammen und sprengen mit der Zeile auseinander (`stepFx`, eigene Punkt-Buffer, Farbe je Punkt). `fx` = Partikel-Effekt solange das Wort steht (fire, money, smoke, snow, rain, drops, speed, beam, twinkle, bubbles, confetti, blast). Farbwörter → Schrift und Funken in dieser Farbe.
  - **Lesbarkeit:** Wörter nutzen die Kamera-Achsen inklusive Rolle (`TRV/TUV`) und stehen so immer waagerecht im Bild; Requisiten bleiben senkrecht in der Welt. Spiral-Rolle begrenzt (±0,22), Drop nur kurzes Kippen statt 360° (vorher stand der Text auf dem Kopf). Neon-City ohne Hochhäuser im Vordergrund, nur die Skyline im Himmel.
  - Debug: `canvas.dataset.state` → `H.dataset.motion` (Welt, Stil, Kamera, Wörter, Trail, Zeitlupe).
- **Welt-Wahl (`disco-page.js` `chooseWorld`):** Weihnachten (Genre Holiday oder ≥ 3 Weihnachtswörter) > Japanisch (Kana) > Kasachisch (Kyrillisch mit ≥ 3 Sonderbuchstaben әғқңөұүһ, oder Thema) > Russisch (Kyrillisch, oder Thema/Genre) > Thema Japan > Genre (iTunes `primaryGenreName` → `genreWorld`) > Thema (`THEMES`, ≥ 3 Treffer) > Pop → Synthwave > Koreanisch → Neon. Ohne Hinweis nach 15 s über BPM/Energie (`autoWorld`). `W` wechselt von Hand. HUD `.world`, `H.dataset.world`.
- **Lyrics-Quellen in `main/lyrics.js`:** LRCLIB `/api/get` (mit Länge) und `/api/search` mit Varianten (`variants`, ohne Remix/Sped Up/Klammern), Treffer über `sim()`; dann **NetEase** (`/api/search/get/web`, `/api/song/lyric/v1` mit `yrc` = Wortzeiten → `parseYrc`, Mitwirkenden-Zeilen raus über `META`); dann LRCLIB `plainLyrics` → `plain: true` (disco-page legt jede Zeile auf den nächsten Gesangseinsatz, `plainStep`). Erweitertes LRC (`<mm:ss>` Wortzeiten) wird gelesen. Genre über iTunes-Suche (`genre`, IPC `lyrics:genre` für den YouTube-Weg). Eigene Session `dw-lyrics`, weil `net.fetch` den Referer-Header blockiert (`ERR_BLOCKED_BY_CLIENT`), NetEase ihn aber will → `webRequest`. Test-Haken `DW_NETEASE_BASE`, `DW_ITUNES_BASE`. **Gegen echtes NetEase/iTunes ungetestet.**
- **Wortzeiten:** exakt, wenn die Quelle Wörter liefert (YouTube json3, NetEase yrc, erweitertes LRC; dann sind die Wörter die der Quelle), sonst nach Silben (`syl`, Vokalgruppen bzw. CJK-Zeichen) über die Zeile verteilt (`planTimes`) und auf Silben-Impulse gepoppt.
- **Test:** `tests/e2e/discosync.js` mit `intro.html` (`phrases.webm`, 6-s-Intro, LRC ohne Intro → erwartet +6 s, Sync-Datei 6).

### 3.10 Dulidan-Konto und Sync (Desktop und Android)
- **Server:** Supabase (Auth + PostgreSQL). Schema in `supabase/schema.sql`: `profiles` (Name, Farbe, wird beim Registrieren per Trigger `dulidan_neues_konto` aus `data.name` angelegt) und `vault` (`user_id, app, kind, id, data, deleted, srv`), Zeilen-Sicherheit (RLS) überall, Trigger setzt `srv` (Serverzeit) und `user_id`, höchstens 20.000 Einträge pro Konto **und App**. Spalte `app` = `web` für den Browser (nur `a–z 0–9 -`).
- **Ein Konto für alle Dulidan-Apps** (Wunsch des Nutzers: Dulidan Works, Dulidan Music, alles Spätere): alle nutzen dasselbe Supabase-Projekt. Protokoll in `supabase/KONTO.md` (mit Prüfwert), fertiger Baustein für neue Apps `supabase/dulidan-konto.js` (ES-Modul, WebCrypto, Browser + Node). Jede App eigener `app`-Name im Tresor oder eigene Tabellen mit Präfix und RLS (Vorlage unten in `schema.sql`). E-Mail und Passwort werden vor PBKDF2 in NFC gebracht (überall gleich: Node, Kotlin, Baustein). Neue Supabase-Schlüssel `sb_publishable_…` sind kein JWT: nur Header `apikey`, `Authorization: Bearer` nur mit Anmelde-Token oder altem `eyJ…`-Schlüssel (Nachbau lehnt `Bearer sb_…` ab wie Supabase).
- **Rollen** (`public.roles`: `dev`/`admin`/`tester`): jedes Konto liest nur die eigene, **keine Schreib-Regeln**, vergeben nur im Supabase-SQL-Editor (Befehl im Kopf des Abschnitts in `schema.sql`). Desktop liest sie bei jedem Sync (`loadRole`, `S.user.role`), Konto-Seite zeigt Abzeichen `#meRole` + Hologramm-Avatar (`body[data-role]`), Titelleisten-Knopf schillert mit „DEV“-Schild (`.acc-btn[data-role]`). Sonderrecht: `dev` hat immer Premium. Android liest die Rolle seit dem Premium-Einbau ebenfalls (`loadRoleAndPremium`). Test in `account.js` (`/__role` im Nachbau).
- **Echtes Projekt:** `oltvnlvyfhhlfoiytgoa.supabase.co` (in `config.json`, Publishable key), „Confirm email“ aus.
- **Konfiguration:** `shared/account/config.json` `{url, key}` (Projekt-URL + öffentlicher anon/publishable key, darf ins Repo). Leer → Konto-Seite zeigt „Server noch nicht verbunden“. Test: `DW_SUPA_BASE` (+ `DW_SUPA_KEY`), `DW_SYNC_EVERY`.
- **Ende-zu-Ende:** `authPw = hex(PBKDF2-SHA256(pw, "dulidan-auth:"+email, 100000, 32))` geht als Passwort an Supabase (Server sieht nie das echte Passwort), `master = PBKDF2(pw, "dulidan-sync:"+email, 100000, 64)` → `encKey`/`idKey`. IDs = HMAC-SHA256(idKey, kind+":"+url)[0..32], Daten = base64(iv | AES-256-GCM(aad = kind) | tag). **Format in `main/account.js` und `Account.kt` muss gleich bleiben** (geprüft: Node ↔ Kotlin in beide Richtungen, inkl. Umlaute). Passwort vergessen = Daten weg (wird beim Registrieren gesagt). Keine E-Mail-Rücksetzung anbieten, die würde die Schlüssel brechen.
- **Arten:** `bm` Lesezeichen (Löschen als Grabstein `del`, erkannt über `seen` = früher lokal gesehen), `hist` Verlauf (500 neueste, neuere Zeit gewinnt), `tabs` offene Tabs je Gerät (Schlüssel = Geräte-ID, beim Abmelden Grabstein), `set` Einstellungen `engine, accent, custom, theme, center, anim` (neuere Zeit gewinnt; Android kennt `theme` nicht, behält es aber in `remoteSet`). Holen über `srv=gt.<cursor>`, eigenes Echo über `sent[kind:key] >= t` erkannt.
- **Desktop:** `main/account.js` (Sync im Main, Token + Schlüssel per `safeStorage`, `userData/account.json`), `ui/js/accountsync.js` meldet Lesezeichen/Verlauf/Tabs/Einstellungen (`account:local`) und spielt Fremdes ein (`account-apply` → `mergeRemote` in `data.js`). Konto-Knopf `#btnAccount` in der Titelleiste (Initiale, dreht beim Sync), Palette „Dulidan-Konto“, „Konto jetzt synchronisieren“, „Tab von <Gerät>: …“.
- **Konto-Seite `shared/account/`** (beide Plattformen gleich): Anmelden/Registrieren, „Schlüssel wird geschmiedet“, Geräte-Sternbild (Canvas), Tabs anderer Geräte, Lesezeichen, „Ein Konto für alles“. Spricht nur mit `/api/account?op=…&b=<json>` (Daten als Parameter, weil die Android-WebView POST-Inhalte nicht weiterreicht; die Anfrage verlässt das Gerät nie) mit `x-dw: 1`. Abmelden = zweimal tippen (kein `confirm()`, das zeigt die WebView nicht).
- **Android:** `Account.kt` (gleiche Krypto als `AccountCrypto`, PBKDF2 von Hand über HMAC, Geheimes per Android-Keystore), `SearchProxy` leitet `/api/account` weiter und liefert `account/` aus. Neu: **Lesezeichen** in `Store.kt` (Menü-Kachel „★ Lesezeichen“), Verlauf jetzt mit Zeit/Anzahl, Einstellungen mit Zeitstempel `setT`. Menü-Kachel „☁ Konto“. Sync beim Start, `onResume`, nach Änderungen. **Auf echtem Gerät ungetestet**, nur kompiliert + Krypto gegen Node geprüft.
- **Gegen echtes Supabase ungetestet** (Container ohne Zugriff). Tests: `tests/e2e/account.js` (Electron gegen `tests/fixtures/supabase-mock.js`, Port 8795, zweites Gerät in Node), `tests/e2e/mobileaccount.js` (Konto-Seite im Handy-Format).
- **Supabase einrichten (Nutzer):** Projekt anlegen, SQL aus `supabase/schema.sql` im SQL-Editor ausführen, unter Authentication → Sign In / Providers → Email „Confirm email“ nach Wunsch (an = Bestätigungsmail, Seite zeigt Hinweis), URL + anon key in `config.json`.

### 3.11 Zusammen surfen (Crossplay PC ↔ Handy)
- **Was:** Raum per Code (`ABCD-123`, 7 Zeichen ohne I/L/O/0/1), alle sehen Zeiger/Tipps der anderen auf derselben Seite, Videos laufen im Gleichtakt (Play/Pause/Spulen + Abgleich alle 3 s), Reaktionen fliegen hoch, „Folgen“ nimmt einen anderen auf jede Seite mit (inkl. Scroll), „Hin“ springt einmal. Jeder lädt die Seite selbst, kein Bildschirm-Teilen. Braucht Anmeldung mit dem Dulidan-Konto (Name; Rolle wird als Abzeichen gezeigt).
- **Server:** Supabase Realtime (gleiches Projekt wie das Konto, `config.json`), öffentlicher Kanal `realtime:dw-together:<CODE>`, nur Broadcast (`cur`, `vid`, `scr`, `react`) + Presence (wer, Plattform, Farbe, Adresse/Titel des aktiven Tabs). **Nichts wird gespeichert.** Protokoll gegen das echte Projekt geprüft (Phoenix vsn 1.0.0, JSON, Heartbeat 25 s).
- **Kern `shared/together/room.js`** (klassisches Skript + Node-Modul, PC im Main, Handy in der Ebene): `createHub({url,key,me,WS,inject,navigate,emit})`, Neuverbinden mit Backoff, `urlKey()` macht www./m./youtu.be gleich (PC ↔ Handy auf „derselben Seite“), Zeiger nur bei gleicher Seite, Scroll nur vom Gefolgten, private Tabs ohne Adresse.
- **Agent `shared/together/agent.js`** im aktiven Tab (`window.__dwT`: `start/stop/drain/apply`): Maus/Tipp/Scroll/Video melden (Echo-Sperre 1 s nach fernem Befehl), Zeiger mit Namen + Tipp-Welle + Pille „▶ Max spielt ab“ + Reaktionen in geschlossenem Shadow-DOM `<dulidan-together>`, nur `createElement`. `dataset.cur` = Anzahl Zeiger (Test).
- **PC `main/together.js`:** Agent per `executeJavaScriptInIsolatedWorld(1341)` (Seite sieht nichts), `drain()` alle 90 ms (`DW_TOGETHER_POLL`), Hooks in `showView`, `wire` (`push`, `dom-ready`). IPC `together(op,arg)`: `state/create/join/leave/follow/react`. Inkognito-Tab → `priv` (keine Adresse, keine Ereignisse). Presence-Schlüssel = Geräte-ID des Kontos. Test-Haken `DW_RT_BASE`.
- **PC-Oberfläche `ui/js/together.js` + `css/together.css`:** Knopf `#btnTogether` links vom Konto (im Raum Avatare + blinkendes LIVE), Seitenpanel `#together` (Anmelden-Hinweis → Lobby mit „Raum erstellen“/Code-Eingabe → Raum: großer Code (Klick kopiert), Liste mit PC/HANDY/Rolle/HIER, „Hin“/„Folgen“, Reaktionen, Verlassen), Palette „Zusammen surfen …“, „Folgen: Name“. Folgen-Navigation kommt als UI-Ereignis `together-go`.
- **Android:** eigene WebView-Ebene `https://dulidan.search/together/index.html` (`index.html`, `page.css`, `page.js`), bleibt im Raum unsichtbar am Leben und hält den WebSocket. Brücke `DwT` **nur dort** (`me/config/toTab/state/nav/hide/haptic/toast/openAccount`), Dateien nur `together/` + Schriften, `together/` steht **nicht** in `SearchProxy.FILES`. `MainActivity.tgArm()` setzt `agent.js` per `evaluateJavascript` in den aktiven Tab (Achtung: Hauptwelt, die Seite könnte `__dwT` sehen), `tgPoll` holt alle 100 ms ab. Menü-Kachel „⚇ Zusammen“ (im Raum „Zusammen · LIVE“), Zurück schließt die Ebene. `Together.kt` hält `inRoom`. `Account.me()`/`serverConfig()`.
- **Tests:** `tests/unit/together-room.js` (zwei Hubs; `RT_BASE`/`RT_KEY` auch gegen das echte Projekt, dann über eine lokale wss-Weiterleitung), `tests/e2e/together.js` (Electron + Handy als Node-Hub: Zeiger, Video beide Richtungen ohne Echo, Reaktion, Folgen + Scroll, Inkognito, Verlassen), `tests/e2e/mobiletogether.js` (Handy-Seite im Pixel-Format, Brücke nachgebaut, plus Agent mit Touch). Nachbau `tests/fixtures/realtime-mock.js` (Port 8793, WebSocket von Hand, kein Paket). **Auf echtem Handy ungetestet.**

### 3.12 Freunde + Online-Status (Desktop, gleiches Konto für alle Apps)
- **Server** (`supabase/schema.sql`, Abschnitt „Freunde“): `profiles.code` (Freundescode, 8 Zeichen, unveränderlich), `friends(a,b,status)` nur über die security-definer-Funktionen `dulidan_freund_anfragen/annehmen/entfernen` und `dulidan_freunde()` (eine Antwort mit Code, Freunden, Anfragen und den Status der bestätigten Freunde), `status(user_id, app, state, at)` je Konto+App, eigene Zeile per Upsert. Online = `at` < 3 min und kein `state.off`. Gegen echtes PostgreSQL mit RLS geprüft (Fremde sehen nichts, direkte Schreibversuche scheitern, anon darf keine Funktion). Protokoll für andere Apps: `supabase/KONTO.md` §7, `UEBERGABE-ANDERE-APPS.md`, Baustein `konto.friends/addFriend/acceptFriend/removeFriend/setStatus/clearStatus`.
- **PC `main/friends.js`:** holt `rpc/dulidan_freunde` alle 30 s (`DW_FRIENDS_EVERY`), Herzschlag `app=web` alle 60 s (`DW_BEAT_EVERY`) plus sofort bei Raum-/Seitenwechsel (Vergleich alle 4 s), `off` beim Beenden und vor dem Abmelden (`account.onBeforeSignOut`). Sichtbarkeit in `userData/friends.json`: `aus` (unsichtbar), `app` (online + Zusammen-Raum, Standard), `alles` (dazu Host/Titel des aktiven Tabs, nie Inkognito). Meldungen (`friend-note`): Anfrage, angenommen, online, im Raum. `account.rest()` ist der angemeldete REST-Zugang.
- **UI `ui/js/friends.js` + `css/friends.css`:** Knopf `#btnFriends` (grüne Zahl = online, pinke hüpfende Zahl = Anfragen), Panel `#friends` (Code zum Kopieren, Hinzufügen per Code, Anfragen annehmen/ablehnen, Liste online zuerst mit App-Abzeichen und „hört …“/„im Raum …“, „Beitreten“ → `together join`, Entfernen mit zweitem Klick, Sichtbarkeit), `Strg+Umschalt+F`, Palette „Freunde“, „Freundescode kopieren“, „Raum von X beitreten“.
- **Android:** `Friends.kt` (gleiches Protokoll, eigene Status-Zeile `app=web-android`, damit PC und Handy sich nicht gegenseitig offline schreiben; Herzschlag 60 s + Abruf 30 s nur solange die App vorne ist, `onPause` → `off`, vor dem Abmelden `Account.beforeSignOut`), Seite `shared/friends/` als Tab (`SearchProxy.FRIENDS`, `/api/friends?op=state|refresh|add|accept|remove|share|join&b=`, nur mit `x-dw`), Menü-Kachel „✺ Freunde“ (zeigt neue Anfragen/Online), Meldungen als Toast. „Beitreten“ öffnet die Zusammen-Ebene mit `?join=`/`dwJoin(code)`. Sichtbarkeit in Prefs `dw_friends`. Der PC zeigt das Handy als Abzeichen „HANDY“.
- Test `tests/e2e/friends.js` (zweites Konto „Max“ in Node, Nachbau `supabase-mock.js` mit rpc + `/__status`), Handy `tests/e2e/mobilefriends.js` (Freunde-Seite mit nachgebautem `/api/friends`, Wrapped mit nachgebauter Brücke).

### 3.13 Dulidan Wrapped (Desktop)
- Jahresrückblick als Story im Vollbild (`ui/js/wrapped.js`, `css/wrapped.css`, Ebene `#wrapped`, View per `hold('wrapped')`): Intro (Jahreszahl), Seitenaufrufe, Top 5 als Balken-Rennen, Uhrzeit (24 Strahlen, Typ Nachteule/Frühaufsteher/…), Soundtrack (Minuten Musik, Disko-Starts), Deine Welt (Design, Lesezeichen, Zeitreise-Stände, Freunde, Tabs, Suchen), Surf-Typ (aus den Top-Seiten: Beat-Jäger, Kino-Kopf, Code-Magier, …), Abschluss mit Teilen-Karte 1080×1920 (Canvas → `snip:save`).
- Hintergrund: Canvas mit Warp-Sternen und zwei Farbwolken je Folie, pumpt mit Kicks aus `audio.js`. 7 s je Folie, Klick rechts weiter, links zurück, halten = Pause, ←/→, Esc.
- Daten nur lokal: Verlauf (`n`, `t`, nur echte Websites), Lesezeichen, `ui/js/stats.js` (`dw_stats_<jahr>`: Tabs, Suchen, Disko, Screenshots, Räume, Musik-Sekunden, aktive Minuten je Stunde/Tag; zählt erst ab Einbau, daher „seit …“), IPC `wrapped` (Zeitreise-Stände, Anzahl Freunde).
- Palette „Dulidan Wrapped …“, im Dezember/Januar Chip `#wrChip` oben auf der Startseite. Test in `tests/e2e/friends.js`.
- **Android:** eigene WebView-Ebene `https://dulidan.search/wrapped/index.html` (`shared/wrapped/`, klassisches Skript, gleiche Folien ohne Musik-Folie), Brücke `DwW` nur dort (`data/save/share/close/haptic`), `wrapped/` steht **nicht** in `SearchProxy.FILES`. Daten aus `Wrapped.kt`: Verlauf dieses Jahres, Lesezeichen, `Store.bump/stats` (`stats_<jahr>`: tabs, searches, rooms), `TimeTravel.yearStats`, `Friends.count()`. Karte → MediaStore `Pictures/Dulidan` (ab Android 10), Teilen per `ACTION_SEND`. Zurück-Taste = Folie zurück. Menü-Kachel „✦ Wrapped“.

### 3.14 Tastatur-Soundpacks (Desktop)
- `ui/js/keysound.js`, Einstellungen → „Tastatur-Soundpack“, Palette „Soundpack: …“. Packs: aus, Wie Design (dulidan → Raumschiff, japan → Koto, russland → Glöckchen, kasachstan → Dombra), Mechanisch, Arcade, Raumschiff, Koto 和, Glöckchen, Dombra. Alles live per Web Audio (Rauschen, Töne, Glocken, Karplus-Strong), keine Dateien. Arten: Taste, Leer, Enter, Löschen, Klick.
- In Webseiten (Schalter „Auch beim Tippen auf Webseiten“): `tab-preload.js` meldet **nur die Art** (`kb` mit `k|s|e|b|c`), nie welche Taste; Main nimmt nur den aktiven Tab, 25 ms Sperre, `ui('kb')`. Main schaltet per `kb:on` an alle Tabs. Zähler `html[data-ks]` für Tests.

### 3.15 Dulidan-Haustier (Desktop)
- Eigenes durchsichtiges Fenster (`main/pet.js`, Kind von `win`, ohne Fokus, `setIgnoreMouseEvents(…, {forward})`, nur Figur/Blase fangen Klicks), Preload `pet-preload.js` (**steht in `package.json` files**), Seite `ui/pet/` (Gehirn `pet.js`, klassisches Skript). Steht unten am Fensterrand, folgt dem Fenster, im Vollbild/Disko weg.
- Pixel-Figur 18×18 aus Code mit automatischem Umriss, Arten blob/katze/drache/roboter/geist/fuchs in Akzentfarben. Zustände sitzen, laufen, tanzen (Kicks vom aktiven Tab über `pet.audio`), schlafen (aktiver Tab lädt > 0,6 s oder System 2 min untätig), hüpfen. Klick = Spruch, ziehen = verschieben, Doppelklick = Einstellungen.
- Pausen-Erinnerung: Main schickt `powerMonitor.getSystemIdleTime()` (20 s, Test `DW_PET_IDLE_EVERY`); ≥ 5 min untätig = Pause gemacht. Nach `petBreak` Minuten am Stück Blase „20 S PAUSE“ (Countdown) / „SPÄTER“ (15 min).
- Einstellungen `pet`, `petKind`, `petName`, `petBreak` (`ui/js/petui.js` → IPC `pet`). Test `tests/e2e/petsound.js` (auch Soundpacks).

### 3.16 Wikipedia-Wettrennen (Desktop)
- `main/race.js` + `ui/js/race.js` + `css/race.css`, Panel `#race`, Palette „Wikipedia-Wettrennen …“, Knopf im Zusammen-Panel. Allein oder für alle im Zusammen-Raum: Host holt `de.wikipedia.org/api/rest_v1/page/random/summary` (Main, `net.fetch`), schickt `start` (Ziel, Startartikel, Startzeit +4 s) als Spiel-Nachricht.
- **Spiel-Nachrichten** in `room.js`: Broadcast `game` (`hub.game(g)`, < 8 kB) → `onGame({f,n,c}, g)`, unabhängig von der Seite; Android ignoriert sie. `main/together.js` exportiert `game/live/me`, `main.js` verteilt `g.race` an `race.onGame`, `g.kino` an die Oberfläche.
- **Spur nur in Main:** `will-navigate` = Link-Klick (zählt), `tab:navigate` = eingetippt (geschummelt, wenn ein anderer Artikel), sonst Zurück/Vor; `did-navigate-in-page` = Weiterleitung (gleicher Schritt, echter Titel). Ziel = Titel gleich (ohne `_`, klein). Nachrichten `step/done/quit`.
- Anzeige: Countdown (`hold('race')`), Renn-Leiste `#raceBar` unter der Toolbar (`body.racing` vergrößert `--chrome-h`), Ergebnis `#raceRes` mit Podest und Klick-Pfaden (Artikel anklickbar). Test `tests/e2e/race.js` (Wikipedia-Nachbau im Test, `DW_WIKI_BASE`), Spiel-Nachricht in `tests/unit/together-room.js`.

### 3.17 Graffiti-Gästebuch (Desktop)
- Unsichtbare Ebene über allen Webseiten: Notizen (Neon-Tags), versteckte Easter Eggs (erst sichtbar, wenn die Maus nah ist) und 1–5 Sterne je Seite, nur für angemeldete Dulidan-Nutzer, nie im Inkognito, Einstellung `graffiti` (Standard aus). Knopf `#btnGraffiti` (Sprühdose), Panel `#graffiti`, Palette.
- **Server** (`supabase/schema.sql` „Graffiti“, gegen echtes PostgreSQL geprüft): Tabellen `graffiti`/`graffiti_reports` nicht direkt zugänglich, nur `dulidan_graffiti_holen(p_bucket)`, `_schreiben(...)`, `_loeschen(p_id)`, `_melden(p_id)`. `page` = SHA-256 von `'dulidan-graffiti:' + urlKey(url)`, gelesen wird je **Eimer** (erste 4 Zeichen), der Server erfährt also nicht, welche Seite man ansieht. Sichtbarkeit alle/freunde, eine Bewertung je Konto und Seite, Bremse 30/h, ab 3 Meldungen für andere ausgeblendet.
- **PC** `main/graffiti.js` (Eimer 60 s zwischengespeichert, nach `did-stop-loading`/Tabwechsel neu) + Agent `main/graffiti-agent.js` in isolierter Welt 1342 (geschlossenes Shadow DOM `<dulidan-graffiti>`, nur createElement). Sprühen: `__dwG.pick(kind)` gibt eine Promise mit Platz (Bruchteil von Breite/Höhe des Dokuments), Text, Art, Sichtbarkeit zurück; währenddessen setzt Main nicht neu ein (`busy`). Melden/Löschen/Ei gefunden über `drain()` (700 ms, Test `DW_GRAFFITI_POLL`).
- Test `tests/e2e/graffiti.js` (Nachbau `supabase-mock.js` mit den vier Funktionen + `/__graffiti`). **Nutzer muss `schema.sql` im Supabase-SQL-Editor neu ausführen.**

### 3.18 Kleine Extras (Desktop)
- **QR-Code-Beamer:** Knopf `#btnQR` in der Adressleiste (nur bei Webseiten), Palette. Encoder `shared/qr.js` ohne Abhängigkeit (klassisches Skript + Node-Modul, Byte-Modus, Stufe M, Versionen 1–15, ~400 Zeichen; gegen den Decoder jsQR geprüft, auch Umlaute/Japanisch). Karte `#qrBox` mit Welle von innen, Esc/Klick schließt.
- **Klick-Combo** (`ui/js/fun.js`, Einstellung `combo`): Tabwechsel, Tab zu, Link-Klicks (Main `will-navigate` → `ui('combo')`) und jede Tastenkürzel-Aktion (alle `ACTIONS` umwickelt) innerhalb 1,7 s zählen; ab 3 Anzeige `#combo` („5× MEGA-SURFER!“ … „DULIDAN-DOMINATOR“) mit Funken.
- **Lade-Fakten** (`ui/js/facts.js`, Einstellung `loadFacts`): lädt der aktive Tab > 1,2 s, zeigt `#omniFact` einen Fakt (Wissen, Gaming, Formel 1, Geografie, Internet); laufende Downloads zeigen einen Fakt im Download-Panel (`.dl-fact`).
- **Retro-Arcade-Startseite** (Einstellung `crt`): Konami-Code ↑↑↓↓←→←→BA auf der Startseite (auch im leeren Suchfeld, das danach wieder geleert wird) oder Palette. `html.crt`: Scanlinien, Vignette, Roll-Balken, Flackern, Farbversatz, Mono-Großschrift, „INSERT COIN“.
- **Tastatur-Klavier & Beatmaker** (`ui/js/piano.js`, `Strg+Umschalt+K`, Palette): Ebene `#piano` über der versteckten View. Tasten nach Position (`e.code`, A W S E D F T G Z H U J K O L P Ö), Y/X Oktave. Instrumente live per Web Audio: Sci-Fi-Synth, Japan-Flöte, Russland-Bass, Dombra (Karplus-Strong), Arcade, „Wie Design“. Beatmaker 16 Schritte × Kick/Snare/Hat/Clap, vorausgeplant (25 ms Takt), Leertaste, 1–4 live, Tempo 70–170, Spektrum. `dataset.played/last/drums` für Tests.
- **Design-Pipette** (`main/designexport.js`, nur Rechtsklick „Design dieser Seite exportieren (für Claude Code)“): Messskript in isolierter Welt 1343 (Farben nach Fläche, Textfarben, Schriften, Größen, Stärken, Radien, Schatten, Abstände, `:root`-Variablen, Bausteine Knopf/Link/Eingabe/Überschrift/Kopfzeile/Karte, Animationen, Webfonts) → `Downloads/Design <host> <datum>.txt` mit Auftrag an Claude Code (nur das visuelle System, keine Texte/Logos) und CSS-Variablen-Vorschlag. Test-Haken `DW_DESIGN_DIR`.
- **Such-Kanonen** (`shared/search/`, auch Android): neben den Reitern YouTube/Wikipedia/Reddit/Maps, Geschoss mit dem Suchbegriff fliegt los, dann Navigation.
- **Behoben:** Download-Link in einem neuen Tab ließ die View ohne gezeichnete Seite zurück; `capturePage` antwortete dann nie und blockierte jeden weiteren Seitenwechsel. Fotos haben jetzt 1,5 s Zeitgrenze.
- Test `tests/e2e/fun.js` (eigener Server 8791: langsame Seite, tröpfelnder Download, Design-Seite).

### 3.19 Seiten-Spaß (Desktop)
- **Neon-Darkmode** (`main/neondark.js`, Einstellung `neon` + Ausnahmen `neonOff`, Einstellungen → „Spaß & Extras“, Palette auch je Host): nach `dom-ready` misst ein Skript in Welt 1344 die Hintergrund-Helligkeit; nur helle Seiten (> 0,55) bekommen per `insertCSS` `invert + hue-rotate` (Bilder/Videos zurückgedreht) und Neon-Kanten (Farben „vor der Umkehrung“ gewählt). **Nicht `cssOrigin: 'user'`**: so eingesetztes CSS lässt sich in Electron 45 nicht mehr entfernen. Nur ein Einsetzen gleichzeitig (`busy`).
- **Webseiten-Destruktor** (`main/destroy-agent.js`, Welt 1345, `Strg+Umschalt+X`, Rechtsklick, Palette): Hammer (Risse, Splitter, Wackeln), Flammenwerfer (Feuer, Brandflecken, Elemente verkohlen), MG (Löcher, Hülsen, Feuerrate nach Zeit), Laser. Schaden je Element, ab 1 fällt es mit Drehung herunter (`data-dw-fallen`). Ebene hängt an `<html>`, gewackelt wird nur `body` (sonst verliert die Ebene die Maus); Zielsuche per `elementsFromPoint` statt kurz ausblenden. Esc beendet, Spuren bleiben bis zum Neuladen.
- **Inventar + Sammelkarten** (`ui/js/inventory.js`, Knopf `#btnInv`, Panel `#inv`): `tab-preload.js` meldet beim Kopieren den Text (nie aus Passwort-/Kartenfeldern), Main nur aus Nicht-Inkognito-Tabs (`inv`). 48 Plätze, Seltenheit nach Art (Notiz, Link, Zahl, Adresse, Code, Schriftrolle), gleicher Text stapelt (×n), Klick = Zwischenablage, Ziehen = sortieren, Mülleimer, auf die Adressleiste ziehen = suchen. Rechtsklick auf Markiertes „Als Zitat-Karte sammeln“ → Karte mit gewürfelter Seltenheit (gewöhnlich/rar/episch/legendär, Holo ab episch), Enthüllung `#cardReveal`. Lokal in `dw_inv`.
- **Tab-Pinball** (`ui/js/pinball.js`, Palette): offene Tabs sind Bumper (Favicon/Titel, 3 Treffer = gezündet +1000), Flipper ←/A und →/D, Leertaste halten = Abschuss, 10 Teilschritte Physik, Schleudern, 3 Kugeln, Rekord `dw_pinball`.
- **Lade-Minispiel** (`ui/js/minigame.js`, Einstellung `miniGame`): im Partikel-Übergang nach 1,6 s ohne fertige Seite, abwechselnd Runner (Leertaste/Klick) und Breakout (Maus/←→). Wer spielt, lässt den Übergang bis zu 15 s auf die Seite warten (`view.js`).
- Test `tests/e2e/fun2.js` (Server 8790).

### 3.20 Werkzeuge (Desktop)
- **Notfall-Kapsel** (`main/tools.js` + `ui/js/tools.js`, Knopf `#btnCapsule`, Panel `#capsule`, `Strg+Umschalt+O`, Palette): `wc.savePage(…, 'MHTML')` (Bilder inklusive) + Vorschau-JPEG nach `userData/capsule/` (`index.json`, höchstens 200, gleiche Adresse ersetzt), nie Inkognito. Öffnen als `file://…mhtml` im Tab (MHTML läuft ohne Skripte). Der Tab kommt von der Oberfläche mit (`cap-save` + ID), weil Main `activeId` erst nach dem Übergang setzt.
- **Seiten-Archäologe:** `did-navigate` mit 404/410 oder `did-fail-load` (Name nicht auflösbar, Verbindung abgelehnt/weg, Zeitüberschreitung) → `tools.dig(url)` fragt Wayback-CDX (letzter 200er-Stand, 20 min Zwischenspeicher, `DW_WAYBACK_BASE`) → UI `archaeo` → Pille `#btnArch` „ARCHIV TT.MM.JJJJ“. **Nur Angebot, nie automatisch umleiten.** Nicht im Inkognito. Verfällt bei der nächsten Navigation.
- **Temp-Mail** (Knopf `#btnMail`, Panel `#tmail`): Wegwerf-Adresse bei **mail.tm** (`api.mail.tm`, frei, ohne Anmeldung; Main über `net.fetch`, nicht über den Such-Proxy). Konto = Zufallsname + Zufallspasswort, gespeichert in `userData/tempmail.json`, Token wird bei 401 neu geholt. Abruf alle 6 s bei offenem Panel, sonst 30 s; Zähler `#mailBadge`. Mails nur als Text (HTML → Text in Main), Links als Knöpfe, **Klick öffnet im Tab, nie automatisch**, keine automatischen Anmeldungen irgendwo. „Löschen“ löscht das Konto auch bei mail.tm. Test-Haken `DW_TMAIL_BASE`.
- **Akku-Notstrom** (Einstellung `overdrive`, Standard an): Battery-API, unter 15 % ohne Ladekabel → `html.overdrive` (alles schwarz, grüne Drahtgitter-Kanten, aktiver Tab rot, WebGL-Nebel/Logo/FX aus, `data-anim=aus` ohne die Einstellung zu ändern, Schild `#odTag`). Palette „Notstrom-Modus testen (20 s)“.
- Test `tests/e2e/tools.js` (eigener Server 8789 mit mail.tm- und Wayback-Nachbau). **Gegen das echte mail.tm/Internet Archive ungetestet.**

### 3.21 Mit Freunden (Desktop)
- **Kino-Saal 3D** (`main/kino.js` + `main/kino-page.js`, isolierte Welt 1346, Palette „Kino-Saal 3D …“, Knopf im Zusammen-Panel `#tgKino`): WebGL-Saal über der Seite (Vollbild per Nutzer-Geste), echtes Video als Textur auf gebogener Leinwand, ansteigende Sitzreihen, Vorhänge, Raumlicht = mittlere Leinwandfarbe, Pause = Saallicht an. Mitglieder des Zusammen-Raums sitzen als Silhouetten mit Namen vor dir (`__dwK.members`, alle 2,5 s). Popcorn (P/Knopf) fliegt mit Physik und bleibt 25 s liegen; Spiel-Nachricht `g.kino.pop` an alle, `g.kino.open` → Hinweis `kino-invite`. Leertaste/←/→ steuern das echte Video (Gleichtakt macht der Zusammen-Agent). Esc (auch Vollbild-Ende) schließt. `host.dataset.state` für Tests. Test `tests/e2e/kino.js` (Server 8788, Farbbalken-Video per ffmpeg).
- **Übersetzer für alle Sprachen** (`shared/translate/`, auch Android): Schnellknöpfe + „ALLE 109 ▾“ mit Suche (Wortanfang zuerst, Pfeile/Enter/Esc), gewählte Sprache bekommt einen eigenen Knopf. Alles außer de/en/es/fr geht über MyMemory (`zh` → `zh-CN`). Erkennung über die Schrift (ru/uk/kk, ko, zh, ar/fa, he, el, th, hi, ka, hy) plus Wortlisten (it, nl, pt, pl, sv, id). Rechts-nach-links-Ausgabe für ar/fa/ur/he/yi/ps/sd/ug, Scramble-Zeichen je Schrift. Test `tests/e2e/translateall.js` (Chromium).
- **Offen:** Tipp-Ecke (braucht neue Supabase-Tabellen).

### 3.22 Handy-Fernbedienung (PC ↔ Android, gleiches Dulidan-Konto)
- **Was:** Das Handy steuert Dulidan Web am PC: Touchpad (ein Finger = Zeiger, Tippen = Klick, lange = Rechtsklick, zwei Finger = Scrollen), Tippen am PC (Zeichen, ⌫, ⏎), Adresse/Suche öffnen, Zurück/Vor/Neu laden/Start/Esc/Orbit/Disko, Tabs (Chips antippen, ✕ schließt, + neu), Medien (Play/Pause, ±10 s, vorheriges/nächstes = Umschalt+P/N, Lautstärke, Vollbild) mit Titel und Fortschritt.
- **Sicherheit:** kein Code zum Koppeln. `rk = HMAC-SHA256(idKey, "dulidan-remote:v1")` (nur auf den eigenen Geräten, `account.remoteKey()` / `Account.remoteKey()`), Kanal `realtime:dw-remote:<hex(HMAC(rk,"chan"))[0..32]>`, Presence und Befehle AES-256-GCM (`HMAC(rk,"enc")`, aad `remote`), Zeitstempel ±60 s + Zähler je Sitzung gegen Wiederholung. Der Server sieht nur Datensalat. Inkognito-Tabs gehen ohne Titel/Adresse ans Handy.
- **Kern `shared/remote/link.js`** (klassisches Skript + Node-Modul, WebCrypto): `createLink({url,key,WS,rk,me:{key,name,role:'pc'|'phone'},onMsg,onPeers,onStatus})` → `start/stop/send(to,m)/peers()`.
- **PC `main/remote.js`:** Leitung an, solange angemeldet und Einstellung `remote` (Standard an, Einstellungen → Spaß & Extras, Palette), Prüfung alle 3 s (`DW_REMOTE_CHECK`). Tabs/Navigation → UI-Ereignis `remote-cmd` (`ui/js/remote.js` nutzt dieselben Funktionen wie per Hand, Adresse über `resolve()`), Maus/Tippen/Scrollen per `sendInputEvent` in den aktiven Tab, sichtbarer Zeiger `<dulidan-remote>` und Medien per Welt 1347. Zustand (`tabs` von der Oberfläche, `media`) nur bei Änderung, alle 1,5 s geprüft. Pille `#remotePill` mit Handy-Name, Meldung beim Verbinden.
- **Android:** Menü-Kachel „⌁ Fernbedienung“ → eigene Ebene `https://dulidan.search/remote/index.html` (`shared/remote/`, steht **nicht** in `SearchProxy.FILES`), Brücke `DwR` nur dort (`me/config/key/haptic/toast/close/openAccount`), Zurück schließt. Ohne Konto Hinweis zum Anmelden; ein PC → verbindet sofort, mehrere → Auswahl. Bewegungen gesammelt, höchstens 20 Nachrichten/s.
- Tests `tests/unit/remote-link.js` (Leitung, fremder Schlüssel, Klartext auf dem Draht, Wiederholung), `tests/e2e/remote.js` (Electron + Handy als Node-Link, eigener Server 8786 mit Video), `tests/e2e/mobileremote.js` (Handy-Seite, echte Touch-Ereignisse über CDP). **Auf echtem Handy und gegen echtes Supabase Realtime ungetestet.**

### 3.23 Dulidan Premium (6 €/Monat, Stripe)
- **Was:** Der Browser bleibt ohne Konto voll nutzbar. Premium schaltet am PC frei: **Disko-Modus + Lyric Motion** und das **Welt-Labor** in Maps. Rolle `dev` hat Premium immer. Preis 6 € (Wunsch des Nutzers: nach Steuern und Gebühren etwa 5 € übrig).
- **Server:** Tabelle `public.premium(user_id, until, status, customer, sub)` in `schema.sql`. Jeder liest nur die eigene Zeile, es gibt keine Schreib-Regeln. Geschrieben wird nur von der Edge Function `supabase/functions/stripe-webhook/index.ts` (Deno, ohne Pakete):
  - prüft die Stripe-Signatur per WebCrypto (5 min Toleranz)
  - `checkout.session.completed` (Konto über `client_reference_id`) → 32 Tage vorläufig
  - `invoice.paid` → bis Periodenende + 2 Tage
  - `customer.subscription.*` → Status; gekündigt läuft es bis zum Periodenende aus
  - Geheimnis `STRIPE_WEBHOOK_SECRET` nur in Supabase, „Verify JWT“ aus
  - Anleitung für den Nutzer: `supabase/PREMIUM-EINRICHTEN.md`
- **Kein Stripe-Secret-Key in der App.** Bezahlt wird über einen Stripe Payment Link, das Abo verwaltet das Stripe-Kundenportal. Beide Links stehen öffentlich in `shared/account/config.json` → `premium.link/portal/price`. Leer heißt: Knopf aus, „Kommt bald“.
- **PC:** `main/account.js`
  - `loadPremium()` beim Sync, `isPremium()`, `publicState().premium = {on, until, link, portal, price}`
  - Op `premium` öffnet den Link mit `client_reference_id=<Konto-ID>&prefilled_email=` bzw. `{portal:true}`
  - Test-Haken `DW_PREMIUM=1` (nur unverpackt), `DW_PREMIUM_LINK`, `DW_PREMIUM_PORTAL`
- **Sperren:**
  - `discoStart` in `main.js` gibt ohne Premium `'premium'` zurück → `ui/js/premium.js` zeigt die Karte `#premBox` (View gehalten), „Premium holen“ öffnet `ACCOUNT_PAGE#premium`.
  - `shared/maps/lab.js` fragt `/api/account?op=state`. Fehlt das Feld `premium` (Android kennt es noch nicht), bleibt das Labor offen, sonst Sperrkarte `.lab-lock` statt der Ebenen, auch für gemerkte Ebenen.
  - Konto-Seite: Abschnitt `#premium` (Preis, Holen, Abo verwalten, Status prüfen, Freischalt-Effekt), Hinweis `#premNeed` bei `#premium` ohne Anmeldung. Palette „Dulidan Premium …“.
- Die Sperre läuft auf dem Gerät (wie jede Desktop-App ohne Server-Funktion) und ist mit Aufwand umgehbar. Die Zahlung selbst ist sicher.
- **Android:** `Account.kt` `loadRoleAndPremium()` bei jedem Sync (GET `roles` + `premium`, in `user` als `role`/`premUntil`), `state()` liefert `user.role` und `premium` wie der PC, Op `premium` öffnet Payment Link (mit `client_reference_id`) bzw. Portal per `onOpen`. Damit sperrt das Welt-Labor auch auf dem Handy, und die Konto-Seite zeigt den Premium-Abschnitt. Disko gibt es auf Android noch nicht. Nur kompiliert, auf echtem Gerät ungetestet.
- Test `tests/e2e/premium.js` (Nachbau `supabase-mock.js` mit `/rest/v1/premium` + `/__premium?email=&days=`, braucht 8765, 8795, 8796, 8799). **Gegen echtes Stripe ungetestet.**

### 3.9 Dulidan Maps `shared/maps/` (Desktop)
- **Aufruf:** `maps …` in der Adressleiste. Der Shortcut zeigt jetzt auf Dulidan Maps statt Google Maps, ebenso die Startseiten-Karte „Dulidan Maps“, Palette und Menü. Die Adressleiste zeigt „Maps · ort“.
- **Karte:** MapLibre GL **5.24** (bewusst die 5er-Reihe, Version 6 ist neu). Main liefert sie unter `/vendor/maplibre/` aus.
  - Vektorkacheln und Schriften kommen von **OpenFreeMap** (`tiles.openfreemap.org/planet`, OpenMapTiles-Schema, frei, ohne Schlüssel). Die Konfiguration holt die Seite über `/api/mapconfig`, für Tests per `DW_MAP_BASE` umgebogen.
  - Die Attribution „© OpenStreetMap-Mitwirkende · OpenFreeMap“ ist Pflicht und muss bleiben.
- **Stil `style.js`:** Nachtkarte im Dulidan-Look.
  - Straßen leuchten nach Klasse (motorway pink, primary magenta …), Wasser violett.
  - 3D-Gebäude (`fill-extrusion`, je höher, desto pinker), Ortsnamen auf Deutsch (`name:de`).
  - Mit `@maplibre/maplibre-gl-style-spec` als gültig geprüft.
- **Dienste über den App-Proxy (Whitelist, eigene App-Kennung als User-Agent):**
  - Suche und Vorschläge beim Tippen: **Photon** (`photon.komoot.io`, erlaubt Autocomplete, anders als Nominatim)
  - Rückwärtssuche: Photon `/reverse`
  - Routen: **routing.openstreetmap.de** (`routed-car|bike|foot`, OSRM-Format, Schritte → deutsche Hinweise in `say()`)
  - Standort ungefähr über IP: `get.geojs.io`. Electron hat ohne Google-Schlüssel kein GPS.
- **Effekte:**
  - Intro-Flug zum Standort mit Neigung.
  - D-Pin fällt elastisch ein, der Standort pulsiert.
  - Die Route zeichnet sich als Energielinie ein (`line-gradient` mit `line-progress`, Stützstellen streng aufsteigend), danach läuft ein Puls die Linie entlang.
- **Bedienung:** Rechtsklick „Was ist hier? / Route hierher / Route von hier“, 3D an/aus, Kompass, `/` fokussiert die Suche.
- **Verkehr `shared/maps/logistics.js`** (Knopf `#traffic`, Taste `T`, URL `?layer=verkehr`):
  - **Nicht live**, Wunsch des Nutzers: beliebte Routen mit ungefährer Menge. Daten fest im Modul: ~90 Flughäfen, ~120 Flugrouten (Flüge/Tag), 16 Seewege als Wegpunkte (Schiffe/Tag, Längen > 180 laufen über die Datumsgrenze), 26 Schnellzug-Strecken (Züge/Tag). Zahlen sind gerundete Richtwerte.
  - Flüge als Großkreise (`greatCircle`, Längen entfaltet), Seewege/Bahn fein unterteilt (`densify`).
  - Fahrzeuge: Anzahl nach Menge, halb hin, halb zurück. Ein GeoJSON-Punkt-Source wird ~30×/s neu gesetzt. Icons per Canvas (`map.addImage`), gedreht nach Mercator-Kurs, Flugzeuge mit Leuchtspur (`line-gradient`).
  - Farben: Flug pink, Schiff cyan `#7af3ff`, Bahn bernstein `#ffc27a`. Linienbreite und Helligkeit nach Menge, Hover hebt hervor, Klick → Toast mit Route und Menge.
  - Beim Öffnen Globus (`setProjection({type:'globe'})`) und Flug nach außen, beim Schließen zurück zu Mercator und zur alten Ansicht.
  - Test: `tests/e2e/traffic.js` (gleiche Server wie `maps.js`).
- **Live-Flüge `shared/maps/live.js`** (Schalter „Live-Flüge“ im Verkehr-Panel): echte Flugzeuge von OpenSky (`opensky-network.org/api/states/all`, anonym mit Tageskontingent, in beiden Whitelists). Ab Zoom 3,2 nur der sichtbare Ausschnitt alle 20 s, weiter weg die ganze Welt alle 60 s, nach Verschieben neu. Zwischen den Abrufen Weiterrechnen nach Tempo und Kurs; 429 → „Tageslimit“. Klick → Rufzeichen, Land, Höhe, Tempo. Test `tests/e2e/liveair.js`.
- **News `shared/maps/news.js`** (Knopf `#newsBtn`, Taste `N`, URL `?layer=news`, schließt den Verkehrs-Modus und umgekehrt):
  - Quelle **GDELT DOC 2.0** (`api.gdeltproject.org/api/v2/doc/doc`, frei, ohne Schlüssel, alle 15 Minuten neu), in beiden Proxy-Whitelists.
  - Länder als Punkte aus einer eigenen Tabelle (~120 Länder: ISO, GDELT-Name wie `unitedstates`, deutscher Name, Mittelpunkt), weil die OpenMapTiles-Kacheln keine Länderflächen haben. Ring pulsiert per `setPaintProperty` (~20/s).
  - **Blickwinkel** (Wunsch des Nutzers): Standard „Über das Land · Deutsch“ = `"<deutscher Name>" sourcelang:german` (Ausweich Google News `hl=de&gl=DE` mit Suche nach dem Land); Umschalter „Presse aus dem Land“ = `sourcecountry:<name>` in Originalsprache (Ausweich Google-News-Titelseite des Landes).
  - Thema → `mode=timelinesourcecountry&timespan=3d`, Summe je Land → Punktgröße/Helligkeit und Top-6-Liste. Land → `mode=artlist&query=[thema] sourcecountry:<name>&sort=datedesc&timespan=2d`, doppelte Überschriften raus, Link `target=_blank` (Desktop neuer Tab), fremdsprachige Titel mit „DE“-Knopf zum Übersetzer.
  - GDELT erlaubt etwa eine Anfrage pro 5 s: Warteschlange mit 5,5 s Abstand plus 10 Minuten Zwischenspeicher, Text-Antwort statt JSON → „Zu viele Anfragen“.
  - Beim Nutzer kam anfangs immer „GDELT nicht erreichbar“: der Proxy brach nach 9 s ab. Jetzt 25 s für `api.gdeltproject.org` (Desktop `SLOW_HOSTS`, Android `readTimeout`). Leere Antwort = keine Treffer, 429/599/5xx → ein neuer Versuch, Meldung nennt den Grund.
  - **Ausweich Google-News-RSS** (`news.google.com/rss?hl=&gl=&ceid=`, mit Thema `/rss/search?q=`), Host in beiden Whitelists: kommt von GDELT nichts, zeigt das Land die Google-Schlagzeilen (ohne Bild, Quelle aus `<source>`). Die Themen-Karte (Länder nach Berichtsmenge) gibt es nur über GDELT.
  - Test `tests/e2e/mapnews.js` (GDELT-Nachbau in `search-server.js`). **Gegen das echte GDELT ungetestet.**
- **Welt-Labor `shared/maps/lab.js`** (Knopf `#labBtn`, Taste `L`, URL `?layer=labor`, Panel `#lab`, Stil `lab.css`): 13 Ebenen als Module `{key, name, start, stop, card, click?, move?, esc?, flat?, keep?}`. Nur ein Modul besitzt den Kartenklick (`ctx.claim`). `keep` = gemerkt in `dw_maps_lab` (Satellit, Tag & Nacht). XP-System `dw_maps_xp` (Level = 1 + √(xp/60), Anzeige `#xp`).
  - **Satellit:** EOX Sentinel-2 cloudless 2016 (CC BY 4.0, Attribution Pflicht), Raster direkt von `tiles.maps.eox.at`, unter den Neon-Straßen.
  - **Tag & Nacht:** Sonnenstand lokal (`sunPos`/`sunAlt`), drei Dämmerungsflächen (0/−6/−12°), 140 Großstädte als Lichter ab −6°, jede Minute neu.
  - **`quest.js`:** ISS (`api.wheretheiss.at`, 5 s, Bahn 95 Min. per `positions`, Klick +50 XP einmal pro Umlauf `dw_maps_iss`), Kapseln (7 im Bild, Gold +150/selten +40/normal +15, nach Verschieben neue), Schatzsuche (40 Wahrzeichen mit Rätsel, 8 Versuche, heiß/kalt, ab dem 3. Tipp Richtung, < 120 km = gefunden).
  - **`nature.js`:** USGS-Beben 24 h (pulsieren < 6 h), NOAA-OVATION-Polarlicht als Heatmap, NHC-Stürme, 25 Vulkane (feste Liste). Blitze bewusst nicht (keine freie Quelle mit Weitergabe).
  - **`sound.js`:** Weltradio (Radio-Browser `de1.api.radio-browser.info`): erst 500 beliebte Sender, ab Zoom 3,5 **alle** Sender der (bis zu 3) Länder im Bild über `bycountrycodeexact/<ISO>` (bis 1500 je Land, z. B. Nordkorea), Sender ohne Ort **nicht** als Punkte (früher als Spirale um die Landesmitte, die bei Ländern wie UK weit ins Meer reichte), sondern als Bündel `rb-land` je Land mit Anzahl, Klick listet sie, Suche nach Sender/Stadt/Land (`name`/`state`/`tag`, deutsche Städtenamen über `ALIAS`, z. B. Pjöngjang → pyongyang). **http-Sender** spielt der Desktop über `/api/radio?id=<uuid>` (`radioRelay` in `main.js`: holt die Adresse selbst per `byuuid`, reicht nur `audio/*`/ogg durch, keine freie Ziel-Adresse; dafür hat das Schema `dulidan` jetzt `stream: true`). Android reicht genauso durch (`SearchProxy.radio`, nur Ton, folgt http↔https-Weiterleitungen); dafür erlaubt `res/xml/network_security.xml` unverschlüsselten Verkehr (wie Chrome, damit gehen auch http-Webseiten). Ob die WebView Audio über `shouldInterceptRequest` lädt, ist auf echtem Gerät ungetestet. Abruf wird gemeldet `/json/url/` und Klangkarte (Web Audio: Meer/Wind/Stadt/Natur/Eis/Wüste nach `queryRenderedFeatures` um die Mitte + Breite).
  - **`tv.js` Welt-TV:** Länder-Punkte (Tabelle `COUNTRIES` aus `news.js`), Senderlisten iptv-org (gemeinfrei) `raw.githubusercontent.com/iptv-org/iptv/master/streams/<land>.m3u`, nur https, doppelte raus, Player-Fenster `#tvWin` (verschiebbar, Vollbild, Rauschen bei Störung, „spielt gerade nicht“ nach Fehler/15 s). HLS über **hls.js** (`/vendor/hls/hls.light.min.js`, Abhängigkeit in `package.json`, Android über `copyVendor`, dort kann die WebView HLS aber auch selbst).
  - **`countries.js`:** Größenvergleich (Natural Earth 110m, Land anklicken → hängt an der Maus, wahre Größe je Breite, bis 8 Geister), Grenzen früher (historical-basemaps, GPL-3.0, nur zur Laufzeit geladen, 14 Epochen 500 v. Chr. – 1994, heutige Grenzen solange aus), Reisetagebuch (Canvas-Nebel `canvas.fog`, Länder per Photon `countrycode` und Orte 30 km, Tippen auf die Karte trägt ein, `dw_maps_fog`).
  - **`street.js`:** Panoramax (Abdeckung als MVT von `api.panoramax.xyz/api/map`, Suche `/api/search?bbox`), 360° im WebGL-Betrachter, ohne CORS flaches Bild, Vor/Zurück über `links`.
  - **Proxy:** neue Hosts in `main.js` und `SearchProxy.kt`; bei `raw.githubusercontent.com` nur die Pfade in `PROXY_PATHS`/`PATHS` (Natural Earth, historical-basemaps, iptv-org streams). Radio-Browser und Panoramax bekommen die App-Kennung.
  - **Live-Schiffe:** bräuchten einen AIS-Schlüssel (z. B. aisstream.io), darum nicht drin.
  - Test `tests/e2e/maplab.js` (Nachbauten in `search-server.js`, Test-Sender per ffmpeg als HLS in `tests/out/tv-hls`). **Gegen die echten Dienste ungetestet.**
- **Grenzen:** kein Street View, keine Bewertungen, kein Live-Verkehr und keine ÖPNV-Fahrpläne. Diese Daten gehören Google.
- **Test:** `tests/e2e/maps.js` gegen `tests/fixtures/maps/tileserver.py` (echte MVT-Kacheln prozedural, braucht `pip install mapbox-vector-tile shapely`, Port 8796) und den Photon/OSRM/geojs-Nachbau in `search-server.js`.
- **Android:** gleiche Seite unter `https://dulidan.search/maps/index.html` (siehe 4.). Dazu dort echtes GPS: `onGeolocationPermissionsShowPrompt` erlaubt den Standort **nur** für den Host `dulidan.search`, Laufzeit-Erlaubnis erst beim Antippen von „Mein Standort“. `maps.js` nimmt GPS beim Start nur, wenn die Erlaubnis schon da ist (`permissions.query`), sonst IP. Am Desktop nimmt Chromium unter Windows den **Windows-Standortdienst** (`WinrtGeolocationImplementation` in `main.js`, Erlaubnis `geolocation` nur für `dulidan://app/shared/maps/`, Request- und Check-Handler); geht das nicht (Standort in Windows aus), IP. Reihenfolge in `maps.js`: GPS/Windows (verfeinert per `watchPosition` bis ±25 m oder 25 s, kurze Aussetzer brechen nicht ab) > von Hand gesetzt (Rechtsklick „Hier bin ich“, `dw_maps_home`) > IP (orange Punkt, Kreis 25 km, Hinweis). Genauigkeits-Kreis `me-acc`, Test-Wert `dataset.me`. Android-WebView meldet bei `permissions.query` „prompt“, darum merkt `dw_maps_gps`, dass GPS schon ging.

### 3.8 Übersetzer `shared/translate/` (Desktop und Android)
- **Aufruf:**
  - `tr text` in der Adressleiste (Shortcut in `settings.js`)
  - Palette und Menü „Übersetzer“
  - Rechtsklick auf markierten Text → „Übersetzen“
- **Seite:** `dulidan://app/shared/translate/index.html?q=&from=&to=`. Die Adressleiste zeigt „Übersetzer · text“.
- **Sprachen:** Auto (Erkennung über Schrift, Sonderzeichen und Stoppwörter), DE, EN, JA, ES, FR, TR.
- **Lokal (privat, offline):** Mozilla Bergamot (`@browsermt/bergamot-translator`).
  - Die Engine läuft als Worker **in der Seite**. Main liefert das Paket unter `/vendor/bergamot/` aus.
  - Der Node-Modus des Pakets ist in 0.4.9 kaputt: der Worker nutzt `require`, das Paket ist aber `type: module`.
- **Sprachpakete:** `main/translate-models.js` lädt sie aus `storage.googleapis.com/bergamot-models-sandbox/0.3.3` (Registry plus `<paar>/<datei>`).
  - Prüft die SHA-256-Summe und legt sie in `userData/translate-models/` ab.
  - Abruf über `/api/model?f=` mit `x-dw: 1`. `f=__installed` listet die geladenen Paare.
  - Lokal gibt es u. a. de/en/es/fr. Alles, was nicht direkt geht, läuft über Englisch als Zwischensprache.
- **Online:** **Kein lokales Modell für Japanisch und Türkisch.** Diese gehen über MyMemory (`api.mymemory.translated.net`, in der Proxy-Whitelist).
  - Gestückelt auf 450 Zeichen, mit Tageslimit-Meldung.
  - Schlägt lokal etwas fehl (kein Netz beim ersten Laden o. Ä.), wird ebenfalls online versucht.
- **Animation:**
  1. Die Ausgabe zeigt zuerst die Wörter der Eingabe.
  2. Dann scrambelt jedes Wort in einer Welle von links nach rechts zum Ziel. Bei Japanisch mit Katakana-Glyphen, sonst Latin.
  3. Gleiche Wörter flackern nur kurz, beim Landen gibt es Pop und Funken.
- **Weitere Funktionen:** Tauschen-Knopf, Kopieren, Vorlesen (`speechSynthesis`), Energiestrahl am Rand während der Arbeit.
- **Test-Haken:** `DW_MODEL_BASE` (Modelle von einem lokalen Server) und `DW_PROXY_BASE` (MyMemory-Nachbau in `tests/fixtures/search-server.js`).
- **Android:** `https://dulidan.search/translate/index.html`, Sprachpakete über `Models.kt` (gleiche Quelle, SHA-256-Prüfung, `filesDir/translate-models/`). Ob Dedicated Worker + WASM in der Android-WebView über `shouldInterceptRequest` laden, ist auf echtem Gerät ungetestet; scheitert die lokale Engine, springt die Seite auf MyMemory um.

### 3.7 Objekt in der Mitte (Desktop und Android)
- **`shared/shapes.js`** ist ein *klassisches* Skript, kein Modul, weil die Android-Startseite über `file://` läuft. Es setzt `window.DW_SHAPES`:
  - `list`
  - `gen(key, n, logoImg)` → `{P, L}`, also Zielpunkte in [-1,1]² und Helligkeit
  - `spin(key)`, `diff(key)`, `has(key)`
- **Formen:** `d`, `japan`, `russland`, `kasachstan`, `blume`, `galaxie`, `herz`, `planet`, `atom`, `stern`, `schmetterling`.
  - `d` und `japan` werden aus einer Canvas abgetastet. Das Japan-Logo besteht aus dem D, „ドゥリダン“ und „スタジオ“ mit Glitzer und Herzen. Die Schrift kommt vom System: Yu Gothic/Meiryo unter Windows, Noto CJK unter Android.
  - Alle anderen Formen sind Mathe.
- **Wechsel:** Die Partikel haben zwei Zielpositionen (`aP`/`aQ`). `uMorph` geht in 1,6 s von 0 auf 1, dabei sprengen und wirbeln die Partikel. Danach wird das Ziel zur Ausgangsform.
  - Eigenbewegung über `uSpinA/B` und `uDiffA/B`. „Differentiell“ heißt: innen schneller, für die Galaxie.
- **Desktop** (`ui/js/gl.js`):
  - Einstellung `center` im Panel „Objekt in der Mitte“, dazu Palette-Befehle „Objekt in der Mitte: …“.
  - Doppelklick auf das Objekt wechselt weiter.
- **Android** (`assets/home/home.js`):
  - `dwShape(key)` von nativ; Store-Feld `center`.
  - Im Menü der Abschnitt „OBJEKT IN DER MITTE“.
  - Doppeltipp auf das Objekt → Brücke `Dulidan.shape(key)`.

### Weitere Desktop-Funktionen
- **Inkognito-Tabs:** `tab:create({incognito})`, eigene Partition `dw-incognito` ohne `persist:` (nur im Speicher), eingerichtet wie `persist:web` über `prepareWebSession()`.
  - Kein Verlauf (`addHistory` übersprungen), nicht in `dw_session`, keine Passwort-/Wallet-Angebote, kein Lyrics-Sync. Lesen gespeicherter Passwörter bleibt erlaubt.
  - Letzter Inkognito-Tab zu → `wipeIncognito()` (Storage, Cache, Auth, DNS) → UI `incognito-wiped` mit Glitch-Wisch.
  - Werbeblocker: Ghostery meldet seine IPC-Handler global an, kann also nur eine Session direkt bedienen. Für Inkognito hängt `adblock.attach()` nur die Netzwerk-Filter (`onBeforeRequest`/`onHeadersReceived`) an, ohne kosmetische Filter.
  - UI: `body.inco` (kühle Akzente), Tab `.inco` mit Masken-Icon, Hinweis `.inco-hero` auf der Startseite. `Strg+Umschalt+N`, Menü, Palette.
- **Snipping-Tool `ui/js/snip.js`** (`Strg+Umschalt+S`, Scheren-Knopf in der Leiste, Palette, Menü, Rechtsklick „Screenshot erstellen …“):
  - Main `snip:capture(id, full)`: sichtbar per `capturePage` (PNG), ganze Seite per DevTools-Protokoll (`Page.captureScreenshot` mit `captureBeyondViewport`, höchstens 16.000 px hoch). Ohne Tab-View wird die Oberfläche fotografiert.
  - UI: View per `hold('snip')` verstecken, Foto über `#viewport` legen, Bereich ziehen (oder Enter = ganze Ansicht), dann Canvas-Editor mit Stift, Marker, Pfeil, Rahmen, Text, Verpixeln, 6 Farben, Rückgängig (25 Schritte), Tasten 1–6, Strg+C/S/Z.
  - `snip:copy`: Electron 45 hat im Main nur noch die Web-artige Zwischenablage (`clipboard.write([new ClipboardItem({'image/png': Blob})])`), ältere `writeImage`. In xvfb nicht prüfbar.
  - `snip:save` → `Bilder\Dulidan Screenshots\Screenshot JJJJ-MM-TT HH-MM-SS.png`, `snip:show` öffnet den Ordner.
- **Bild-in-Bild** (`Strg+Umschalt+P`, Knopf `#btnPip` neben Disko wenn Ton läuft, Palette, Rechtsklick auf Video): Main `pip:toggle` führt mit Nutzer-Geste `requestPictureInPicture()` am größten laufenden Video aus (erst Hauptrahmen, dann iframes), `disablePictureInPicture` wird entfernt. Das Chromium-PiP-Fenster bleibt über allen Programmen. Test `tests/e2e/pip.js`.
- **Torjubel `main/goals.js`:** Vereinskarte der Ergebnisseite → „☆ Torjubel für …“ → `/api/club?set=<filter>&name=` (nur Desktop, `x-dw`), gespeichert in `userData/club.json`. Main fragt `getmatchesbyteam/<filter>/1/1` ab (90 s, bei laufendem Spiel 30 s; Test: `DW_GOAL_POLL`). Erster Blick auf ein laufendes Spiel wird nur gemerkt. Eigenes Tor → `celebrateGoal()`: Windows-Benachrichtigung plus `goalFx()` (Konfetti von den Rändern, „TOOOR!“, Spielstand) per `executeJavaScriptInIsolatedWorld(1338)` in der sichtbaren Seite, sonst in der Oberfläche. Gegentor nur kleine Meldung. Palette „Torjubel testen“. Test `tests/e2e/goals.js` (`/__goal` im Nachbau).
- **Zeitreise `main/timetravel.js` + `ui/js/timetravel.js`** (Uhr-Knopf `#btnTime`, `Strg+Umschalt+H`, Palette „Zeitreise …“):
  - **Aufnehmen:** nach `did-stop-loading`/`did-navigate-in-page` entprellt (2,5 s, Test `DW_TT_DELAY`) JPEG per `capturePage`, `innerText`, erster Preis (`priceOf`), nicht im Inkognito, keine Archiv-Adressen. Ablage `userData/timetravel/index.json` + `<sha1>/<t>.jpg|.txt`, höchstens 40 Stände pro Adresse und 1500 insgesamt; gleicher Text innerhalb 6 h aktualisiert nur den letzten Stand.
  - **Lesestelle:** `tab-preload.js` schickt bei `scroll` zusätzlich `scrollY` und `scrollHeight`; Main merkt sie pro Tab (`t.readY/readH/readUrl`, nur Hauptrahmen) und schreibt sie bei `did-start-navigation` per `timetravel.leave(url, y, h)` an den letzten Stand. (Per JS beim Verlassen ging nicht: dann läuft schon das neue Dokument.)
  - **Archiv:** Wayback-CDX (`/cdx/search/cdx?…&collapse=timestamp:8&limit=-200`, Test `DW_WAYBACK_BASE`), geöffnet als `/web/<ts>/<url>` im Tab (`time:open`). Auf einer Archiv-Seite gilt die echte Adresse (`realUrl`).
  - **Overlay:** Foto des Tabs (`view.hold('time')`), Zeitstrahl unten mit gleichen Abständen und Jahreszahlen, Ziehen/←/→/Pos1/Ende/Enter/Esc, Bandsalat-Glitch beim Spulen. Rechts: Preis damals → jetzt, Preisverlauf (SVG), Zeilen-Diff weg/neu, „Hier hattest du aufgehört (x %)“ (`time:scroll`, isolierte Welt 1340), Stände löschen.
  - Test `tests/e2e/timetravel.js` (schreibt `fixtures/site/zeit.html` selbst, Wayback-Nachbau auf Port 8794). **Gegen das echte Internet Archive ungetestet.**
- **Seiten-Wächter `main/watcher.js`:** Rechtsklick „Bereich beobachten …“, Menü, Palette. Markier-Skript in isolierter Welt 1339 (Hover, Rad = Eltern/Kind, Klick, Esc), Selektor aus `#id` bzw. `nth-of-type`-Kette. Gespeichert in `userData/watch.json`, Bilder `userData/watch/<id>-a|b.png`. Prüfung alle 15 min (Test: `DW_WATCH_EVERY`) in unsichtbarem Offscreen-Fenster mit `persist:web` (Anmeldungen gelten), 2,5 s warten, `innerText` vergleichen; bei Änderung Foto „nachher“, Benachrichtigung, UI `watch-changed`. Panel `#watch` mit Vorher/Nachher, „Gesehen“ macht Nachher zum neuen Vorher. Test `tests/e2e/watch.js` (`fixtures/site/preis.html`).
- **Autostart:** Einstellung „Mit Windows starten“ → `app.setLoginItemSettings`. Geht nur in der installierten App. Der Schalter liest beim Start den echten Zustand.
- **Tab-Schlaf** (Einstellung `tabSleep`, Standard 30 min, Einstellungen → „Tab-Schlaf“): `sleepTick()` in `app.js` jede Minute, `t.seen` = zuletzt angesehen. Main `sleepTab()` (IPC `tab:sleep`) entfernt die View nur, wenn der Tab nicht aktiv, nicht Disko, nicht Inkognito, nicht hörbar, nicht ladend und `http(s)` ist und kein Formularfeld angefangenen Text hat. Danach `t.pending`/`t.asleep` (Tab gedimmt mit „z“), Anklicken lädt neu (Verlauf Zurück/Vor geht dabei verloren). Test-Haken `window.__dwSleep(ms)`, Test `tests/e2e/tabsleep.js`.
- **Hintergrund-Drossel:** Tab-Views laufen mit `backgroundThrottling: true` (früher aus = alle Tabs voll im Hintergrund). `snapshot()` löst die Drossel fürs Foto kurz (`setBackgroundThrottling(false)`), sonst wären Orbit-Vorschauen alt/leer.
- **Tabs robust:**
  - **Übergänge:** `view.transition()` räumt in `finally` immer auf, damit ein Tab nie „im Übergang“ hängen bleibt (sonst bliebe er leer). Notbremse: 8 s.
  - **Wiederherstellen ist lazy:** Nur der aktive Tab lädt, die anderen tragen `t.pending` und laden beim Anklicken. Den Titel holen sie aus dem Verlauf.
  - **Abgestürzte Tabs** laden sich selbst neu: sichtbar sofort, sonst beim Anklicken.
- **Passwörter:** `main/passwords.js`. Verschlüsselt mit `safeStorage` (unter Windows DPAPI), Ausweich AES-256-GCM mit lokalem Schlüssel.
  - Auto-Login auch zweistufig (Google/Microsoft), höchstens ein Auto-Versuch pro Minute.
  - Die Option „Automatisch anmelden“ gibt es. **Offene Frage an den Nutzer:** nur einfüllen oder auch abschicken?
- **Adressen & Karten:** `main/wallet.js` mit Luhn-Prüfung und Markenerkennung.
  - Vor dem Speichern **immer fragen**. Danach nur vorschlagen und erst nach Klick einfüllen, **nie automatisch abschicken**.
  - **Die CVC wird nie gespeichert.**
  - In iframes füllt es nur Frames derselben Herkunft.
- **Werbeblocker:** `main/adblock.js`, Ghostery mit Werbe- und Tracker-Listen samt Cache. Gezählt werden blockierte und umgeleitete Anfragen. Der Cache gilt höchstens 24 h, danach werden frische Listen im Hintergrund geladen und die Engine getauscht (alte Listen ließen YouTube-Videos nach Klick erst nach Neuladen starten).
- **YouTube-Sicherheitsnetz** (`tab-preload.js`): steht das Hauptvideo 7 s nach `yt-navigate-finish` noch bei 0, lädt die Seite einmal neu (pro Video einmal, `sessionStorage dw_ytkick`).
- **Verlauf:** `onTabState` trägt jede von Main gemeldete Adresse über `t.histUrl` ein (früher über `prevUrl`, dadurch landeten eingetippte Adressen nie im Verlauf).
- **Download-Effekte:** beim Start fliegt ein Komet (`comet()` in `fx.js`, Kopf `.comet` + Funkenspur, bleibt in der Leiste, weil die Tab-View darüber liegt) von der Adressleiste in `#btnDl`, beim Fertigwerden Explosion + `.done-flash`. Test in `fun.js`.
- **Sonstiges:** Rechtsklick-Menü (`main/contextmenu.js`), Downloads, Suchen auf der Seite, Zoom, Tabs wiederherstellen, Taschenrechner (`Strg+Umschalt+R`, auch direkt in der Adressleiste).
- Daten liegen in `%APPDATA%\dulidan-web` (`vault.json`, `wallet.json`, localStorage der Oberfläche).

---

## 4. Architektur Android (`android/app/src/main/java/com/dulidanstudios/web/`)
- **`MainActivity.kt`:**
  - Ebenen: Seiten, Startseite (`home`-WebView mit `assets/home/`), Morph-FX, untere Leiste, Vorschläge, Switcher, Menü, Rechner, Top-FX.
  - Tabs und WebViews, `PageClient` (`shouldInterceptRequest`: zuerst `SearchProxy`, dann Werbeblocker), `ChromeClient`.
  - Navigation mit Partikel-Morph, Menü-Aktionen, Widget-Intents, Zurück-Logik, Updates.
  - Der UA ist ohne `; wv` und ohne `Version/x`. `X-Requested-With` ist abgeschaltet.
- **Die JS-Brücke `Dulidan` gibt es nur auf der lokalen Startseite**, nie in fremden Seiten. Methoden: `go`, `haptic`, `ready`, `calc`, `calcValue`.
- **Weitere Dateien:**
  - `Ui.kt`: Farben, Akzente, Schriften, Feder-Interpolator, Haptik, `pressable`
  - `Store.kt`: SharedPreferences, Standard-Suchmaschine `dulidan` mit einmaliger Umstellung
  - `Search.kt`, `AdBlock.kt` (StevenBlack-Hosts)
  - `FxView.kt`: Burst/Shatter/Morph auf Canvas
  - `BottomBar.kt`, `Switcher.kt` (3D-Kartenstapel)
  - `Panels.kt`: Vorschläge, Toast, Menü-Sheet mit 12 Kacheln, Boot, Update-Pille
  - `Calc.kt`: derselbe Parser wie `shared/calc.js`, dazu das Rechner-Panel, das von oben einfällt
  - `SearchWidget.kt`: Startbildschirm-Widget (Suche, Sprachsuche, Rechner)
  - `SearchProxy.kt`: eigene Seiten unter `https://dulidan.search/`: `search/`, `maps/`, `translate/`, `vendor/maplibre/`, `vendor/bergamot/`, `calc.js`. API wie am Desktop: `/api/fetch` (gleiche Host-Whitelist wie `main.js`, OSM-Dienste mit App-Kennung `DulidanWeb/<ver> (Android; +repo)`), `/api/mapconfig` (OpenFreeMap), `/api/model`. Alles nur mit `x-dw: 1`. `labelOf()` zeigt „Maps · ort“/„Übersetzer · text“ in der Leiste.
  - `Models.kt`: Bergamot-Sprachpakete laden, prüfen, ablegen (wie `main/translate-models.js`)
  - `TimeTravel.kt`: **Zeitreise** wie am PC. Aufnahme in `MainActivity.scheduleRecord` 2,5 s nach `onPageFinished` (nur sichtbarer aktiver Tab): `TimeTravel.READ` per `evaluateJavascript` (Text, scrollY, Höhe), `needsShot` (gleicher Text < 6 h → nur Lesestelle), sonst Foto per `View.draw` (720 px breit, JPEG 72) → `filesDir/timetravel/` (gleiches Format und gleiche Grenzen wie `main/timetravel.js`). Lesestelle per `setOnScrollChangeListener` in CSS-Pixeln (`scrollY / scale`), bei `onPageStarted` per `leave()` an den letzten Stand. Menü-Kachel „⏪ Zeitreise“ → `openTime()` legt eine **eigene WebView-Ebene** über alles und lädt `shared/time/` (`https://dulidan.search/time/index.html?top=&bot=&anim=`). Nur diese Ebene beantwortet `/api/time` (`info`, `snap`, `wayback`, `open`, `scroll`, `forget`, `close`, `haptic`, Bilder `/api/time/now.jpg` und `/api/time/img?t=`), alles andere aus dem Netz blockt sie; `time/` steht bewusst **nicht** in `SearchProxy.FILES`, Tabs kommen also nie an die Stände. Zurück-Taste → `dwBack()`. Wayback-CDX nativ (`HttpURLConnection`).
  - `Updater.kt`: Ablauf beim Start und bei `onResume`, höchstens alle 3 h:
    1. Liest `android-version.json`.
    2. Im WLAN lädt es neue Versionen **automatisch** in den Cache, im Mobilfunk fragt die Pille erst.
    3. Installiert über `PackageInstaller` mit `USER_ACTION_NOT_REQUIRED` (API 31+) und `setRequestUpdateOwnership` (API 34+). Nach dem ersten Selbst-Update kommen die Updates damit ohne Nachfrage, sonst zeigt `UpdateReceiver` die Bestätigung.
    4. Fehlt die Erlaubnis „Apps installieren“, führt die Pille in die Einstellungen.
    5. Passt der Schlüssel nicht, sagt die App ehrlich „einmal neu installieren“.
- **Assets:** `assets/home/` (Startseite, klassische Skripte, Logo als data-URL), `assets/fonts/`. Dazu `shared/` über `sourceSets["main"].assets.srcDir("../../shared")`, also `assets/search/…`, `assets/maps/…`, `assets/translate/…` und `assets/calc.js`.
  - **Vendor:** Task `copyVendor` in `app/build.gradle.kts` kopiert MapLibre (`maplibre-gl.js/.css`) und Bergamot (`translator.js`, `worker/*`) aus `../node_modules` nach `build/vendor-assets/vendor/…`. Darum braucht der APK-Build vorher `npm ci --ignore-scripts` im Repo-Ordner (CI macht das, ohne Electron-Download).
  - **Menü:** zusätzlich „Maps“, „Verkehr“, „Übersetzer“, „Link kopieren“. Shortcuts `maps …` und `tr …` (auch auf der Startseite).
  - **Test:** `tests/e2e/mobileapps.js` (Chromium im Handy-Format, Dateien genau wie in den APK-Assets, GPS erlaubt).
- **Leistung (gegen Ruckeln):**
  - Die Startseite wird pausiert, sobald ein Tab sie verdeckt: `home.onPause()` plus JS `dwPause`. Vorher lief sie unsichtbar weiter.
  - **Automatische Qualitätsstufen in `home.js`:** Schafft das Handy keine ~45 FPS, sinken Nebel-Auflösung und Partikel-DPR, und `body.lite` schaltet teure CSS-Animationen ab.
  - **CSS:** Kein animierter `filter: blur`, kein `backdrop-filter` über WebGL.
  - **Energiestrahl:** Der Animator der unteren Leiste stoppt in `onPause`.
- **Tabs robust:**
  - Wiederherstellen ist lazy, nur der aktive Tab lädt.
  - `activate()` baut eine fehlende WebView neu auf und lädt die URL. Das betrifft Tabs nach einem Renderer-Absturz, bei dem Android oft alle WebViews auf einmal verliert.
  - Stirbt der Renderer der Startseite, wird sie neu gebaut, statt dass die App beendet wird.
- **Farben:**
  - Akzent: 6 Presets plus „eigene Farbe“ über den Spektrum-Regler (`SpectrumBar` in `Panels.kt`). `Dw.apply(key, custom)` leitet die drei Töne ab wie der Desktop.
  - **Widget-Farbe:** „Wie App“, ein Akzent oder eigene Farbe. `SearchWidget` zeichnet Rand, Mikro- und Rechner-Knopf als Bitmap in dieser Farbe, weil sich Verläufe in RemoteViews nicht umfärben lassen.
  - Bei jedem Farbwechsel ruft die App `SearchWidget.refresh()`.
- **Auf Android fehlen noch:** Disko-Modus, Musik-Analyse, Passwörter/Autofill, die Designs. Vorher fragen. Maps, Übersetzer, Konto + Sync, Lesezeichen, Zeitreise, Zusammen surfen, Freunde, Wrapped und die Fernbedienung (3.22) sind drin.

---

## 5. Regeln und Konventionen

- **Code-Stil:** Vanilla-JS, keine Frameworks und keine neuen Abhängigkeiten ohne guten Grund.
  - Jede Datei beginnt mit einem Kopfkommentar wie `/* Dulidan Web · datei.js – Zweck · Aufbau: … */`.
  - Kommentare sind kurz, auf Deutsch, und erklären das *Warum*.
- **Design-Tokens** (aus der Website):
  - Hintergrund `#07060b`
  - Akzente `--vio #8122b5`, `--mag #c020b8`, `--pink #ff7ae6`
  - Text `#efeaf7`, gedämpft `#a49cb6`, dimm `#8a83a0`
  - Schriften Space Grotesk und JetBrains Mono, lokal als woff2
- **Fremdes HTML nie per `innerHTML`.** In Seiten eingesetzter Code wegen Trusted Types grundsätzlich mit `createElement`.
- **Sicherheit:**
  - Keine Signierschlüssel, Passwörter oder Tokens ins Repo, das Repo ist öffentlich. `*.jks` ist ignoriert.
  - Proxy-Whitelist nicht aufweichen.
  - Main vertraut nie Angaben der Seite über ihre Herkunft.
  - Wallet: nie automatisch abschicken, CVC nie speichern.
- **Tests:** Keine echten Formulare an echte Dienste abschicken (keine echten Google-Logins), sondern lokale Nachbauten benutzen.
- **Git:** Commit-Nachrichten auf Deutsch. Für jeden Push auf den Branch baut CI exe und APK, und das Auto-Update verteilt die exe an den Nutzer. Also nur gesund pushen.

---

## 6. Testen (`tests/`)
- **E2E:** Playwright `_electron` unter `xvfb-run`. Für WebGL ohne GPU braucht es `--enable-unsafe-swiftshader`, für Medien ohne Klick `--autoplay-policy=no-user-gesture-required`.
- **Testserver starten:** `tests/serve.sh`. Ports: 8765–8767 Testseiten, 8799 DuckDuckGo/Wikipedia-Nachbau, 8798 Test-Song und LRCLIB-Nachbau.
  - Der Test-Song wird beim ersten Start mit `tests/fixtures/disco/make-track.py` erzeugt (numpy + ffmpeg).
- **Ausführen:** aus `tests/out/` heraus, weil manche Screenshot-Pfade relativ sind.
  ```bash
  mkdir -p tests/out/shots{,2,3,4,5,6,7} && cd tests/out
  xvfb-run -a node ../e2e/clearsess.js   # wiederhergestellte Tabs aus vorigen Läufen löschen
  xvfb-run -a node ../e2e/test.js        # Grundfunktionen
  ```
- **Was die Tests prüfen:**
  - `test.js`/`test2.js`/`test3.js`: UI, Tabs, Orbit, Musik, Suche/Zoom/Wiederherstellen
  - `test4.js`: Adressen und Karten inklusive Stripe-iframe
  - `gtest.js`: zweistufiger Google-artiger Login (lokal)
  - `adtest.js`, `looptest.js`
  - `calcui.js`, `updui.js`
  - `searchtest.js`: Ergebnisseite, braucht `DW_PROXY_BASE`
  - `mapnews.js`: Maps-News (Globus, Thema, Land → Schlagzeilen, Klick auf der Karte)
  - `groups.js`: Tab-Gruppen (Menü, Palette, Chips zu/auf, Orbit Sternbilder, Neustart)
  - `bgmusic.js`: Hintergrundmusik je Design (Startseite an, Webseite aus, Schalter, Wechsel Japan/Russland/Dulidan)
  - `kazakh.js`: Design Қазақстан (Hellblau/Gold, Sonne, Steppe, Ornament, Texte, Logo mit Adler, Wechsel)
  - `russia.js`: Design Россия (Farben, Kuppeln, Schnee, Texte, Logo, Wechsel Japan → Russland → Dulidan)
  - `together.js` / `mobiletogether.js`: Zusammen surfen (siehe 3.11), brauchen `node tests/fixtures/realtime-mock.js` (8793), `together.js` zusätzlich `supabase-mock.js` und `disco/server.js`
  - `friends.js`: Freunde (Code, Anfrage, Annehmen, Online in Music, Raum beitreten, Sichtbarkeit, offline, Entfernen) und Wrapped (alle Folien, Karte, Zurück, Esc), braucht `supabase-mock.js` + `realtime-mock.js`
  - `tabsleep.js`: Tab-Schlaf (alter Tab schläft, aktiver und Tab mit Eingabe bleiben wach, Wecken lädt neu)
  - `premium.js`: Dulidan Premium (Disko-Karte, Konto-Abschnitt, Payment Link mit Konto-ID, aktiv/abgelaufen, Welt-Labor gesperrt/offen), braucht `supabase-mock.js`, Testseiten, Tile- und Such-Nachbau
  - `account.js`: Dulidan-Konto (registrieren, Server sieht nur Datensalat, zweites Gerät liest/schreibt, Löschen beidseitig, Design kommt an, Abmelden, falsches Passwort), braucht `node tests/fixtures/supabase-mock.js`
  - `mobileaccount.js`: Konto-Seite im Handy-Format
  - `mobiletime.js`: Zeitreise-Seite im Handy-Format (`/api/time` nachgebaut: Jetzt, Wischen zum eigenen Stand mit Preis/Diff/Lesestelle, Regler zum Archiv, Öffnen, Zurück)
  - `timetravel.js`: Zeitreise (Stände speichern, Preis/Diff, Archiv öffnen und zurück, Lesestelle)
  - `watch.js`: Seiten-Wächter (markieren, Änderung, Vorher/Nachher, Gesehen)
  - `snip.js`: Snipping-Tool (Bereich, Werkzeuge, Speichern, Kopieren, ganze Seite über `fixtures/site/long.html`)
  - `mobileanswers.js`: Sofort-Antworten im Handy-Format
  - `prognose.js`: Liga-Schalter und Prognose (Tipps, Simulation, Abschlusstabelle)
  - `answers.js`: Sofort-Antworten (Wetter, Währung, Einheiten, Bundesliga, Verein, F1) und Inkognito (Cookies weg nach Schließen, kein Verlauf)
  - `mobilesearch.js`: Ergebnisseite im Handy-Format
  - `motionlands.js`: Länder-Welten (russisches Lied `ru.html` → Russland, kasachisches `kz.html` → Kasachstan)
  - `motionworlds.js`: Lyric Motion (Welt-Wahl Rock → Inferno, alle 8 Welten per W mit Screenshots, NetEase wortgenau + Holiday → Weihnachten, Text ohne Zeiten) mit `xmas.html`/`plain.html`
  - `discotest.js video.html|audio.html`: Disko inklusive Esc, Drops und Screenshots
  - `anatest.js`: Analyse-Werte je Song-Abschnitt
  - `hometest*.js`: Android-Startseite im Browser
  - `calctest.mjs`: Parser-Einheitstests
  - `tabstress.js`: viele Tabs, schnelles Umschalten, Navigieren im Übergang, Absturz, Neustart mit Lazy-Restore
  - `shapes.js`: alle Objekte am Desktop, mit Screenshots in `tests/out/shapes/`
  - `homeshapes.js`: Android-Startseite (Assets plus `shared/` wie in der APK), Objekte, Doppeltipp, Pause, Leistungsstufen
  - `translate.js`: Übersetzer lokal und online.
    - Braucht die Modelle `deen`, `ende`, `enes` plus `registry.json` auf `http://127.0.0.1:8797`. Holen mit curl aus dem Bergamot-Speicher (geht im Container), dann `python3 -m http.server 8797`.
    - Ein fehlendes Paar (z. B. `enfr`) testet den Online-Ausweich.
- **Test-Haken (nur über Umgebungsvariablen aktiv):**
  - `DW_PROXY_BASE=http://127.0.0.1:8799`: der Such-Proxy fragt den Nachbau
  - `DW_LYRICS_BASE=http://127.0.0.1:8798`: LRCLIB-Nachbau
  - `DW_DEBUG=1`: Proxy-Fehler loggen
- **Stolpersteine:**
  - Die Tests nutzen das echte Profil (`~/.config/dulidan-web`). `test4.js` erwartet ein leeres `wallet.json`. `gtest.js` und `test3.js` erwarten ein noch nicht gespeichertes Passwort, also vorher `vault.json` beiseitelegen, sonst meldet sich die App automatisch an.
  - Playwright-Tasten lösen kein `before-input-event` aus. Dafür gibt es einen DOM-Keydown-Ausweich in der Oberfläche.
  - `page.screenshot` zeigt nur die Oberfläche. Tab-Inhalte holt man mit `view.webContents.capturePage()`.
  - Chromiums History-Intervention: Zurück braucht in Tests `userGesture`.
- **Android:** Im Container ging nur die Kompilierprüfung und der Browser-Test der Startseite. Echtes Gerät oder Emulator gab es nie.

---

## 7. NÄCHSTE AUFGABEN (vom Nutzer so abgestimmt)

### 7.1 Lyrics-Timing reparieren (Desktop) – ERLEDIGT (siehe 3.6)
> Umgesetzt: C (YouTube-Untertitel + Live-Untertitel), B (Stimm-Abgleich mit Gate), D (Sync-Taste, pro Video gemerkt). Ungetestet gegen echtes YouTube/LRCLIB. Der Plan unten bleibt als Hintergrund.

**Problem laut Nutzer:** Der Anfang von Musikvideos wird komplett ignoriert, die Lyrics fangen zu früh an.

**Ursache im Code:** `autoAlign()` in `main/disco-page.js` probiert nur die Versätze `0` und `Videolänge − LRC-Länge` aus. Es greift erst nach 0,5 s erkannter Stimme und auch nur, wenn der Fehler unter 8 s liegt. Sonst bleibt der Versatz 0, und der Text startet ab Sekunde 0.

**Abgestimmte Lösung (in dieser Reihenfolge):**

1. **Idee C, YouTube-Untertitel zuerst (wenn vorhanden):**
   - Viele offizielle Musikvideos haben Lyrics-Untertitel, die exakt auf *dieses* Video getimt sind, Intro inklusive.
   - Wo es geht:
     - Im Tab-Preload ist der DOM der Seite lesbar, Seitenvariablen aber nicht.
     - Die Caption-Liste steckt im Player-Response, also in `ytInitialPlayerResponse` bzw. im `<script>`-Inhalt der Seite, oder in der `/youtubei/v1/player`-Antwort. Dort gibt es `captions.playerCaptionsTracklistRenderer.captionTracks[]` mit `baseUrl`, `languageCode` und `kind` (`asr` = automatisch).
     - Bei SPA-Navigation (nächstes Video ohne Neuladen) muss die Liste neu ermittelt werden. Video-ID aus `?v=`.
   - Abruf: `baseUrl + '&fmt=json3'` (gleiche Herkunft wie die Seite), Format `events[].tStartMs/dDurationMs/segs[].utf8`. Alternativ über Main mit Host-Whitelist.
   - Bevorzugen:
     1. manuelle Tracks (kein `asr`) in Sprache des Songs oder `de`/`en`
     2. danach automatische Tracks nur als Notlösung
   - Ins gleiche Format wie LRC umwandeln: `{lines: [{t, text}], source: 'youtube'}`. Bei dieser Quelle ist **kein Versatz nötig**.
2. **Idee B, wenn es keine Untertitel gibt: LRCLIB plus Mustervergleich mit der Stimme:**
   - Gesangseinsätze laufend erkennen (Stimm-Spur steigt nach Ruhe an) und mit Medienzeit sammeln.
   - Den Versatz suchen, bei dem möglichst viele LRC-Zeilenstarts auf Gesangseinsätze fallen. Zusätzlich sollten Textpausen (leere Zeilen oder große Lücken) auf Stellen ohne Stimme fallen.
   - Suchfenster etwa `[−5 s, (Videolänge − LRC-Länge) + 5 s]`.
   - Konfidenz: erst nach 3–4 passenden Zeilen festlegen, danach weich nachführen.
   - Bis zur Festlegung: Lyrics **ausblenden** und „♪ warte auf Gesang …“ pulsieren lassen (Idee A als Übergang).
3. **Idee D, Rettung:** eine Taste „Sync jetzt“, die die aktuelle Zeile auf jetzt legt. Den Versatz **pro Video-ID merken** (lokal speichern), damit er beim nächsten Mal sofort stimmt.
4. Idee E (Whisper/KI-Spracherkennung im Browser) bewusst **nicht**: zu schwer, Gesang wird schlecht erkannt.

### 7.2 Neuer Modus „Lyric Motion“ (Desktop) – ERLEDIGT (siehe 3.6)
> Umgesetzt in `main/disco-motion.js`, Startmodus Lyric Motion. Ideen wie Echo-Trails noch nicht drin.

Der Nutzer findet die Idee „geil“: ein Modus **ohne Video**, nur Motion-Art-Lyrics. Schnell, kraftvoll, mit dem Hintergrund verzahnt, **im Stil von Orbit** (3D-Raum, Sternenfeld, Gitterboden, fliegende Kamera; Technik und Look aus `ui/js/overview.js` übernehmen).

**Wechsel:** `V` schaltet live zwischen Video-Modus und Lyric Motion. Welcher Modus beim Start kommt, hat der Nutzer noch nicht entschieden, also fragen.

**Wie die Wörter reinkommen**, gewählt nach Energie und Abschnitt:
- **Slam:** Ein Wort knallt riesig aus der Tiefe auf den Screen. Beim Aufprall gibt es eine Schockwelle über den Gitterboden, Staub und einen Kamerastoß.
- **Fly-Through:** Die Wörter stehen im Raum, die Kamera fliegt durch sie hindurch.
- **Shatter-Morph:** Ein Wort zerfällt auf dem Beat in Partikel, die zum nächsten Wort zusammenfliegen. Die Technik dafür gibt es in `ui/js/morph.js`: Text auf eine Canvas zeichnen und daraus die Partikelziele abtasten.
- **Glitch-Type:** Buchstaben scramblen rein, mit Farbversatz.
- **Kinetic Stack:** gedrehte Wörter stapeln sich, mit Groß-Klein-Kontrast.
- **Echo-Trails:** leuchtende Nachbilder.
- **Orbit-Ring:** Wörter kreisen wie die Tab-Karten.

**Steuerung durch die Musik:**
- **Bass:** Kamera-Punch, FOV-Stoß, Bodenwellen unter dem Wort
- **Stimme:** Größe und Leuchten des aktuellen Worts
- **Melodie:** Farbfluss in Nebel und Lichtfächern
- **Drop:** Kamera-Rolle, alles explodiert, kurzer Farb-Invert
- **Refrain:** Zeilen, die in den Lyrics mehrfach vorkommen, sind der Refrain und bekommen automatisch die krassesten Effekte (Slam, Shatter). In der Strophe eher elegante Fly-ins.
- **Wort-Timing:** Statt die Wörter gleichmäßig über die Zeile zu verteilen, ploppt jedes Wort auf einen echten Impuls der Stimm-Spur, also auf die Silben.

**Technik:** WebGL in der Disko-Ebene (`main/disco-page.js` oder ein eigenes Modul, das genauso eingesetzt wird). Text wird per Canvas 2D in einen Textur-Atlas gerendert, dazu Partikel aus Text-Pixeln. Der Tab-Preload liefert schon alle Spuren, Kicks, Drops und Medienzeit.

### 7.3 Danach (immer erst fragen)
- Disko-Modus und Lyric Motion für **Android**: im Tab per `evaluateJavascript` einsetzen, Knopf in der unteren Leiste, Querformat.
- Android-Secrets einrichten lassen (siehe 2.), danach ein letztes Mal neu installieren.
- Offene Frage Passwörter: nur einfüllen statt automatisch anmelden?
- Weitere Ideen, die schon vorgeschlagen wurden und noch nicht entschieden sind:
  - ~~Sync zwischen PC und Handy~~ → erledigt (3.10)
  - ~~Dulidan Wrapped~~ und ~~Freunde + Online-Status~~ → am PC und auf Android erledigt (3.12, 3.13).
  - ~~Multiplayer „Zusammen surfen“~~ → erledigt mit Crossplay PC ↔ Handy (3.11). Ideen offen: Markierungen/Text-Highlights teilen, Sprach-Chat.
  - ~~Zeitreise für Webseiten~~ → am PC und auf Android erledigt (siehe „Weitere Desktop-Funktionen“ und `TimeTravel.kt`). Ursprüngliche Idee: eigene Besuche als Schnappschüsse mit Zeitstrahl, fremde Stände über das Internet Archive (Wayback/CDX), Text-Vergleich. „In die Zukunft“ nur für einzelne Seiten.
  - Passwörter und Autofill fürs Handy (mit Fingerabdruck)
  - Ergebnisseite: Wetter-Karte, Währungs- und Einheiten-Umrechner, Live-Vorschläge
  - Lesemodus, Inkognito-Tabs

---

### 7.4 Google-Anmeldung am Desktop („Dieser Browser oder diese App ist unter Umständen nicht sicher“)
- **Problem:** Google lehnt die Anmeldung in eingebetteten Chromium-Browsern ab.
- **Lösung:** Auf ausdrücklichen Wunsch des Nutzers umgesetzt. Nur auf `accounts.google.com` und `accounts.youtube.com` tritt Dulidan Web als Firefox auf:
  - In `main.js`: `FIREFOX_UA`, `onBeforeSendHeaders` (setzt den UA-Header, entfernt `sec-ch-ua*`) und `setUserAgent` pro Tab bei Navigation.
  - In `tab-preload.js`: `userAgentData` und `vendor` werden ausgeblendet.
  - Überall sonst bleibt die Chrome-Kennung.
- **Ungetestet gegen das echte Google.** Der Container hatte keinen Zugriff. Wenn Google es weiter ablehnt, mit dem Nutzer besprechen, bevor weiter daran gedreht wird.
- Android ist hier nicht verändert.

## 8. Bekannte Grenzen
- **DRM** (Netflix, Spotify Web): Weder Audio-Analyse noch Video-Textur sind möglich.
- DuckDuckGo kann bei vielen Suchen bremsen. Die Ergebnisseite zeigt dann „Zu viele Suchen auf einmal“ mit „Nochmal versuchen“.
- Die exe ist nicht kostenpflichtig signiert, deshalb erscheint beim ersten Start die SmartScreen-Warnung („Weitere Informationen → Trotzdem ausführen“).
- Ungetestet: Windows selbst (nur CI-Builds), echte Android-Geräte, echte YouTube/LRCLIB/DuckDuckGo-Antworten (der Container hatte keinen Zugriff) und DPAPI.
