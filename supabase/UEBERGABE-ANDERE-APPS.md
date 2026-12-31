# Übergabe: Dulidan-Konto in einer anderen Dulidan-App einbauen

Diese Anleitung ist für Claude (Claude Code) in einem **anderen** Dulidan-Projekt, zum Beispiel Dulidan Works oder Dulidan Music. Ganz lesen, dann einbauen.

## Worum es geht
Dulidan Studios hat **ein Konto für alle Apps**. Wer sich in Dulidan Web registriert hat, meldet sich in jeder anderen Dulidan-App mit derselben E-Mail und demselben Passwort an. Alle Apps teilen sich dafür ein Supabase-Projekt. Die Daten sind Ende-zu-Ende verschlüsselt: Der Server sieht nie das echte Passwort und keine Inhalte.

Die Vorlage und die maßgebliche Umsetzung liegen im Repo `short1106/dasdfasfasf` (öffentlich, Branch `ccr-5bc0fb9e-frlec2`):
- Protokoll: https://github.com/short1106/dasdfasfasf/blob/ccr-5bc0fb9e-frlec2/supabase/KONTO.md
- Fertiger Baustein (ES-Modul, ohne Abhängigkeiten, Browser + Node 18+ + Electron): https://raw.githubusercontent.com/short1106/dasdfasfasf/ccr-5bc0fb9e-frlec2/supabase/dulidan-konto.js
- Datenbank-Schema: https://github.com/short1106/dasdfasfasf/blob/ccr-5bc0fb9e-frlec2/supabase/schema.sql

## Verbindung (öffentlich, darf ins Repo)
```json
{ "url": "https://oltvnlvyfhhlfoiytgoa.supabase.co",
  "key": "sb_publishable_PJFNgkv5DSSUpgxoOMMJ_A_pWm2YmrP" }
```
- Nur diese zwei Werte. Den Secret key, `service_role` oder das Datenbank-Passwort **nie** anfordern und nie in Code oder Repo legen.
- Der Publishable key ist **kein JWT**. Er geht nur in den Header `apikey`. `Authorization: Bearer` gibt es nur mit dem Anmelde-Token.
- Läuft Claude Code in der Cloud: Der Host `oltvnlvyfhhlfoiytgoa.supabase.co` muss in der Umgebung erlaubt sein. Ohne Freigabe nur gegen einen Nachbau testen (Vorlage: `tests/fixtures/supabase-mock.js` im Repo oben).

## Pflicht-Regeln (sonst passt das Passwort nicht oder Daten gehen kaputt)
1. **Anmeldung genau nach Protokoll:**
   - E-Mail und Passwort zuerst in Unicode-NFC bringen, die E-Mail zusätzlich `trim()` und klein.
   - `authPw = hex(PBKDF2-SHA256(pw, "dulidan-auth:"+email, 100000, 32 Byte))` geht als Passwort an Supabase.
   - Der Schlüssel `master = PBKDF2-SHA256(pw, "dulidan-sync:"+email, 100000, 64 Byte)` bleibt auf dem Gerät.
   - Nichts davon ändern, keine anderen Runden, keine anderen Salze.
   - Prüfwerte, die jede Umsetzung treffen muss:
     - `deriveKeys(" Max@Dulidan.DE ", "Pässwört-ÄÖÜ 2026!").authPw` = `0d281f0daf53bb2ec27d4e74ed8f3718c8a4d233b7a65abf5a8f270b9648d3ee`
     - `recId(keys, "bm", "https://example.org/ä")` = `bb1ddb4a12b6fbaf8c6dc2ab554f3d0c`
2. **Am einfachsten `dulidan-konto.js` übernehmen** (in die App kopieren, Kopfkommentar behalten).
   - Andere Sprachen (Kotlin, Swift, Python …) bauen das Protokoll aus `KONTO.md` nach und prüfen es gegen beide Prüfwerte.
   - Kotlin-Vorlage: `android/app/src/main/java/com/dulidanstudios/web/Account.kt` (`AccountCrypto`).
3. **Fester App-Name** für den Tresor, nur `a–z 0–9 -`, zum Beispiel `works` oder `music`. Einmal gewählt, nie ändern. `web` gehört Dulidan Web und ist tabu.
4. **Bestehende Tabellen nicht ändern** (`profiles`, `vault`, `roles`): kein `alter`, kein `drop`, keine neuen Regeln darauf. Andere Apps hängen daran.
5. **Kein „Passwort vergessen“ per E-Mail.**
   - Ein Reset würde das `authPw` ändern, ohne die Schlüssel zu ändern. Die verschlüsselten Daten wären danach unlesbar.
   - Beim Registrieren klar sagen: „Passwort vergessen = gespeicherte Daten weg“.
6. Passwort mindestens 8 Zeichen. Beim Registrieren `data: { name }` mitschicken. Die Datenbank legt daraus das Profil automatisch an.
7. **Sitzung und Schlüssel sicher ablegen.**
   - Electron: `safeStorage`. Android: Keystore. iOS: Keychain.
   - Reiner Browser: möglichst nicht dauerhaft, sonst mit klarem Hinweis.
   - `konto.export()` enthält die Schlüssel.

## Was die App bekommt (Tabellen)
| Tabelle | Inhalt | Zugriff |
|---|---|---|
| `profiles` | `name`, `color`, für alle Apps gleich | eigenes Profil lesen und ändern |
| `vault` | verschlüsselter Speicher: `app, kind, id, data, deleted, srv` | eigene Zeilen. `user_id` und `srv` setzt die Datenbank. Höchstens 20.000 Einträge pro Konto und App |
| `roles` | `dev`, `admin` oder `tester` | nur die eigene lesen. Vergeben nur im Supabase-SQL-Editor, keine App kann sie setzen |
| `friends` | Freundschaften `a → b`, `pending`/`accepted` | nur über die Funktionen `dulidan_freund_*` (siehe unten), direkt nicht beschreibbar |
| `status` | Online-Status je Konto **und App**: `app, state (JSON), at` | eigene Zeile schreiben. Freunde lesen sie nur über `dulidan_freunde()` |

Der Besitzer (`short1106`) hat die Rolle `dev`.

**Sonderrechte für eine Rolle prüft immer die Datenbank** (RLS-Regel mit `exists (select 1 from public.roles where user_id = auth.uid() and role = 'dev')`). Die App zeigt nur an.

## Benutzung des Bausteins
```js
import { createKonto } from './dulidan-konto.js';
const konto = createKonto({ url, key, app: 'music', state: gespeicherterZustand /* oder weglassen */ });

await konto.signUp(email, pw, name);   // → {user} oder {confirm:true}, falls E-Mail-Bestätigung an ist
await konto.signIn(email, pw);         // Fehlertexte kommen schon auf Deutsch
speichereSicher(konto.export());       // nach jeder Anmeldung und ab und zu (Token erneuert sich selbst)

await konto.put('playlist', 'lieblinge', { songs: [...] });  // verschlüsselt, Schlüssel 'lieblinge' wird gehasht
await konto.put('playlist', 'alt', { del: true }, true);     // löschen als Grabstein
const neu = await konto.pull(letzterSrv);                    // [{kind, id, obj, deleted, srv}], srv des letzten Eintrags merken
const role = (await konto.rest('GET', 'roles?select=role'))[0]?.role;   // 'dev' | 'admin' | 'tester' | undefined
await konto.setStatus({ what: 'hört', detail: 'Song – Künstler' });   // Herzschlag, siehe „Freunde“
await konto.profile(); await konto.setProfile({ name, color });
await konto.signOut();
```

## Freunde + Online-Status (Pflicht für jede App, damit sich alles wie ein Universum anfühlt)
- Jedes Konto hat einen **Freundescode** (8 Zeichen, angezeigt als `ABCD-2345`). Freunde gelten in **allen** Apps.
- **Herzschlag:** Solange die App offen ist, etwa alle **60 s** `konto.setStatus({...})`. Online = letzter Herzschlag jünger als **3 Minuten**. Beim Schließen/Abmelden `konto.clearStatus()`.
- **Was in `state` gehört** (höchstens 2000 Zeichen, nichts Geheimes, das sehen alle Freunde):
  - `what`: kurzes Verb, z. B. `'hört'`, `'baut'`, `'surft'`, `'zusammen'`
  - `detail`: z. B. `'Neon Nights – Dulidan'` (Song) oder Projektname
  - `room`: Code eines Zusammen-Raums (7 Zeichen ohne Bindestrich), dann zeigt Dulidan Web „Beitreten“
  - `off: true` = unsichtbar/offline
- Einstellung „Was Freunde von dir sehen“ anbieten: Unsichtbar / Online / Auch was ich gerade mache. Dulidan Web macht es genauso.
- Anzeige-Namen der Apps: `web` → Dulidan Web, `music` → Dulidan Music, `works` → Dulidan Works.
```js
const { code, friends } = await konto.friends();   // friends: [{id, name, color, role, status, dir, apps:[{app, state, at}]}]
await konto.addFriend('ABCD-2345');                // → {ok, status:'pending'|'accepted', name} oder {ok:false, error}
await konto.acceptFriend(id); await konto.removeFriend(id);   // removeFriend = auch ablehnen/zurückziehen
setInterval(() => konto.setStatus({ what: 'hört', detail: titel }), 60000);
```
- Ohne Baustein: `POST /rest/v1/rpc/dulidan_freunde` (Body `{}`), `…/dulidan_freund_anfragen` (`{p_code}`), `…/dulidan_freund_annehmen` / `…/dulidan_freund_entfernen` (`{p_id}`), Status `POST /rest/v1/status` mit `Prefer: resolution=merge-duplicates`, Body `{app, state}`.

## Eigene Tabellen (wenn der Tresor nicht reicht)
- Zum Beispiel öffentliche Playlists oder gemeinsame Projekte, also Daten, die andere sehen sollen.
- Namen mit App-Präfix: `music_…`, `works_…`.
- **Immer RLS einschalten** und Regeln schreiben. Vorlage ganz unten in `schema.sql`.
- Claude kann kein SQL auf dem Server ausführen. Es schreibt das SQL, und der Besitzer führt es selbst aus: Supabase → SQL Editor → New query → Run. Das SQL muss mehrfach ausführbar sein (`if not exists`, `drop policy if exists`).
- Daten in eigenen Tabellen sind nicht Ende-zu-Ende verschlüsselt, außer die App nutzt dafür selbst `seal()` und `open()`.

## Oberfläche (damit es sich wie ein Konto anfühlt)
- Vorlage ist die Konto-Seite von Dulidan Web: `shared/account/` (Ordner) im Repo oben.
- Bausteine: Anmelden/Registrieren in einem Formular, „Schlüssel wird geschmiedet …“ während PBKDF2 (dauert 0,1–1 s), Initialen-Avatar, Rollen-Abzeichen.
- Rollen-Abzeichen bei `dev`: schimmerndes „DEV“, Verlauf cyan `#7af3ff` → pink `#ff7ae6` → gold `#ffe27a`.
- Hinweis „Ein Dulidan-Konto für alles“.
- Dulidan-Design:
  - Hintergrund `#07060b`, Akzente `#8122b5` / `#c020b8` / `#ff7ae6`, Text `#efeaf7`
  - Schriften Space Grotesk und JetBrains Mono
  - epische, schnelle Animationen
- Texte auf Deutsch. Der Besitzer ist kein Entwickler: Schritte für ihn immer konkret erklären (welcher Knopf, welcher Link).

## Testen
- Nicht gegen das echte Supabase testen, außer der Besitzer erlaubt es ausdrücklich. Keine Test-Konten im echten Projekt anlegen.
- Nachbau: `tests/fixtures/supabase-mock.js` aus dem Repo oben (Port 8795, `/__dump` zeigt den Speicher, `/__role?email=&role=dev` setzt eine Rolle).
- Prüfen:
  - beide Prüfwerte
  - Anmeldung mit einem Konto, das in einer anderen App angelegt wurde
  - die App sieht keine `vault`-Zeilen anderer Apps
  - im Speicher steht nur Datensalat
