# Dulidan-Konto – ein Konto für alle Dulidan-Apps

Gilt für Dulidan Web, Dulidan Works, Dulidan Music und jede spätere App.
**Alle Apps nutzen dasselbe Supabase-Projekt und genau dieses Protokoll.** Weicht eine App auch nur in einem Punkt ab, passt dort das Passwort nicht mehr, oder die Daten sind nicht lesbar.

Fertige Umsetzungen gibt es schon:

| Wo | Datei |
|---|---|
| Browser / Node / Electron (jede neue App) | `supabase/dulidan-konto.js` (ES-Modul, keine Abhängigkeiten, einfach in die App kopieren) |
| Dulidan Web Desktop | `main/account.js` |
| Android (Kotlin) | `android/.../Account.kt` (`AccountCrypto`) |

## 1. Verbindung
- `url` = Project URL, `key` = Publishable key (`sb_publishable_…`) oder alter anon key (`eyJ…`). Beide sind öffentlich und dürfen in Apps und ins Repo.
- **Niemals** den Secret key / `service_role` oder das Datenbank-Passwort in eine App packen.
- Jede Anfrage schickt den Header `apikey: <key>`. `Authorization: Bearer …` gibt es nur mit dem Anmelde-Token, oder mit dem Schlüssel selbst, wenn es ein alter `eyJ…`-Schlüssel ist (neue Schlüssel sind kein JWT).

## 2. Passwort und Schlüssel (das Herz, nie ändern)
```
email  = NFC(email).trim().toLowerCase()
pw     = NFC(pw)
authPw = hex( PBKDF2-SHA256(pw, "dulidan-auth:" + email, 100000 Runden, 32 Byte) )
master = PBKDF2-SHA256(pw, "dulidan-sync:" + email, 100000 Runden, 64 Byte)
enc    = master[0..32]    idk = master[32..64]
```
- An Supabase geht **nur `authPw`** als Passwort (`/auth/v1/signup`, `/auth/v1/token?grant_type=password`). Das echte Passwort verlässt nie das Gerät.
- `enc`/`idk` bleiben auf dem Gerät (sicher ablegen: Keystore, DPAPI, Keychain).
- **Passwort vergessen = verschlüsselte Daten weg.** Keine E-Mail-Rücksetzung über Supabase anbieten: Ein neues Passwort aus der Mail kennt das alte `authPw` nicht, und die Daten wären trotzdem unlesbar.
- Passwort mindestens 8 Zeichen. Beim Registrieren `data: { name }` mitschicken: Die Datenbank legt daraus automatisch das Profil an.

Prüfwert (muss jede Umsetzung treffen):
`deriveKeys(" Max@Dulidan.DE ", "Pässwört-ÄÖÜ 2026!").authPw = 0d281f0daf53bb2ec27d4e74ed8f3718c8a4d233b7a65abf5a8f270b9648d3ee`

## 3. Tresor (Tabelle `vault`)
- Jede App hat einen **festen App-Namen** (`a–z 0–9 -`, höchstens 32): `web`, `works`, `music`, … Einmal gewählt, nie mehr ändern.
- Zeile = `{app, kind, id, data, deleted}`, `user_id` und `srv` setzt die Datenbank.
  - `id = hex( HMAC-SHA256(idk, kind + ":" + eigenerSchlüssel) )[0..32]`, also z. B. die Adresse oder der Name, aber gehasht.
  - `data = base64( iv(12) | AES-256-GCM(enc, iv, JSON, aad = kind) | tag(16) )`
- Schreiben: `POST /rest/v1/vault?on_conflict=user_id,app,kind,id` mit `Prefer: resolution=merge-duplicates`.
- Holen: `GET /rest/v1/vault?app=eq.<app>&srv=gt.<letzter srv>&order=srv.asc&limit=500`.
- Höchstens 20.000 Einträge pro Konto **und App**.
- Dulidan Web belegt `app = web` mit `bm`, `hist`, `tabs`, `set`.

## 4. Eigene Tabellen einer App
Wenn der Tresor nicht reicht (z. B. öffentliche Playlists, gemeinsame Projekte): eigene Tabelle mit Präfix (`music_…`, `works_…`). Vorlage steht unten in `schema.sql`. **Pflicht: Zeilen-Sicherheit (RLS) einschalten**, sonst kann jeder mit dem öffentlichen Schlüssel alles lesen. Daten darin sind nicht Ende-zu-Ende verschlüsselt, außer die App macht das mit `seal()` selbst.

## 5. Profil (Tabelle `profiles`)
`name` und `color` gelten in allen Apps. Lesen/ändern nur das eigene Profil.

## 6. Rollen (Tabelle `roles`)
`dev`, `admin` oder `tester`. Jede App darf die eigene Rolle lesen (`GET /rest/v1/roles?select=role`), aber keine App kann sie setzen. Vergeben wird nur im Supabase-SQL-Editor:
```sql
insert into public.roles (user_id, role) select id, 'dev' from auth.users where email = 'deine@mail.de'
  on conflict (user_id) do update set role = excluded.role;
```
Wichtig für echte Sonderrechte: Was eine Rolle darf, muss die **Datenbank** prüfen (RLS-Regel mit `exists (select 1 from public.roles where user_id = auth.uid() and role = 'dev')`), nicht nur die App. Die App zeigt nur an.

## 7. Freunde + Online-Status (Tabellen `friends`, `status`)
- Jedes Profil hat einen **Freundescode** `profiles.code` (8 Zeichen aus `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, anzeigen als `ABCD-2345`), unveränderlich.
- Freundschaft nur über Funktionen (security definer, nur angemeldet):
  - `rpc/dulidan_freund_anfragen {p_code}` → `{ok, status, name}` bzw. `{ok:false, error}`. Hat der andere schon gefragt → sofort `accepted`. Höchstens 300 Freunde + Anfragen.
  - `rpc/dulidan_freund_annehmen {p_id}`, `rpc/dulidan_freund_entfernen {p_id}` (auch ablehnen/zurückziehen).
  - `rpc/dulidan_freunde {}` → `{code, now, friends:[{id, name, color, role, status, dir, since, apps:[{app, state, at}]}]}`. `apps` nur bei bestätigten Freunden, nur Stände der letzten 30 Tage.
- Status: eine Zeile je Konto und App, `POST /rest/v1/status` mit `Prefer: resolution=merge-duplicates`, Body `{app, state}`. `at` und `user_id` setzt die Datenbank. Online = `now − at < 3 min` und kein `state.off`.
- Fremde sehen weder Profile noch Codes noch Status. Direktes Schreiben in `friends` ist gesperrt (geprüft gegen echtes PostgreSQL mit RLS).

