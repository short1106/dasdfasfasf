# Dulidan Premium einrichten (Stripe + Supabase)

Premium kostet **6 € im Monat** und schaltet am PC frei: **Disko-Modus**, **Lyric Motion** und das **Welt-Labor** in Dulidan Maps.
Alles andere bleibt gratis, ein Konto ist für den Browser nicht nötig.

So läuft es ab:
1. Der Nutzer klickt in Dulidan Web auf „Premium holen“.
2. Die App öffnet deinen **Stripe-Zahlungslink** und hängt die Konto-ID an (`client_reference_id`).
3. Stripe meldet die Zahlung an die Supabase-Funktion `stripe-webhook`.
4. Die Funktion trägt in `public.premium` ein, bis wann Premium gilt. Jede Monatszahlung verlängert, eine Kündigung lässt es zum Ende der bezahlten Zeit auslaufen.
5. Die App liest die Zeile beim Sync (etwa jede Minute) oder sofort über „Status prüfen“.

Mit der Rolle `dev` ist Premium immer frei.

**Geheim bleiben:** der Stripe-Secret-Key, das Webhook-Geheimnis (`whsec_…`) und der Supabase-`service_role`-Key. Die gehören nur in Stripe und Supabase, **nie ins Repo und nicht in den Chat**.
**Öffentlich und unbedenklich:** der Zahlungslink (`https://buy.stripe.com/…`) und der Portal-Link (`https://billing.stripe.com/p/login/…`).

---

## Schritte

Mach zuerst alles im **Testmodus** von Stripe (Schalter „Testmodus“ oben rechts im Dashboard). Danach das Gleiche noch einmal im Live-Modus.

1. **Produkt anlegen.** Stripe-Dashboard → *Produktkatalog* → *Produkt hinzufügen*.
   - Name „Dulidan Premium“
   - Preis **6,00 €**, *Wiederkehrend*, *Monatlich*
2. **Zahlungslink erstellen.** Beim Produkt auf *Zahlungslink erstellen* klicken.
   - Wenn du magst, „Kunden müssen den Nutzungsbedingungen zustimmen“ anhaken (dafür in den Einstellungen die URL deiner AGB eintragen).
   - Den Link (`https://buy.stripe.com/…`) kopieren und **mir schicken**. Ich trage ihn in `shared/account/config.json` ein.
3. **Kundenportal einschalten.** *Einstellungen* → *Billing* → *Kundenportal* → aktivieren, Kündigen erlauben.
   - Den Login-Link (`https://billing.stripe.com/p/login/…`) kopieren und **mir schicken**.
4. **Datenbank erweitern.** Supabase → *SQL Editor* → *New query*: den ganzen Inhalt von `supabase/schema.sql` einfügen, *Run*.
5. **Funktion hochladen.** Supabase → *Edge Functions* → *Deploy a new function* → *Via Editor*.
   - Name genau `stripe-webhook`.
   - Den Inhalt von `supabase/functions/stripe-webhook/index.ts` einfügen und auf *Deploy* klicken.
   - Danach in der Funktion unter *Details* oder *Settings* den Schalter **„Verify JWT“ / „Enforce JWT verification“ AUS** stellen. Stripe schickt kein Supabase-Token, geschützt ist die Funktion über die Stripe-Signatur.
6. **Webhook in Stripe anlegen.** Stripe → *Entwickler* → *Webhooks* → *Endpunkt hinzufügen*.
   - URL: `https://oltvnlvyfhhlfoiytgoa.supabase.co/functions/v1/stripe-webhook`
   - Diese Ereignisse auswählen:
     - `checkout.session.completed`
     - `invoice.paid`
     - `customer.subscription.created`
     - `customer.subscription.updated`
     - `customer.subscription.deleted`
   - Danach beim Endpunkt das **Signatur-Geheimnis** (`whsec_…`) aufdecken und kopieren.
7. **Geheimnis in Supabase speichern.** Supabase → *Edge Functions* → *Secrets* → *Add new secret*.
   - Name `STRIPE_WEBHOOK_SECRET`, Wert = das `whsec_…` von eben.
   - **Nicht** an mich schicken.
8. **Testen.** In Dulidan Web anmelden → Konto → *Premium holen* → mit Testkarte `4242 4242 4242 4242` bezahlen (beliebiges Datum in der Zukunft, beliebige Prüfziffer) → zurück zur Konto-Seite → *Status prüfen* → „Premium ist aktiv“.
   - Klappt es nicht: Supabase → *Edge Functions* → `stripe-webhook` → *Logs*, und in Stripe beim Webhook die fehlgeschlagenen Zustellungen ansehen.
9. **Live schalten.** Schritte 1–3, 6 und 7 im Live-Modus wiederholen. Live gibt es einen eigenen Zahlungslink und ein eigenes `whsec_…`. Schick mir die Live-Links.

## Von Hand verschenken
Im SQL Editor:
```sql
insert into public.premium (user_id, until) select id, now() + interval '1 year' from auth.users where email = 'freund@mail.de'
  on conflict (user_id) do update set until = excluded.until;
```

## Rechtliches (kurz, keine Rechtsberatung)
- Du brauchst ein **Impressum** und eine **Datenschutzerklärung**, in der Stripe genannt ist. AGB sind sehr empfehlenswert.
- Bei einem digitalen Abo hat der Kunde ein **14-tägiges Widerrufsrecht**, außer er stimmt ausdrücklich zu, dass die Leistung sofort beginnt und das Widerrufsrecht damit erlischt. Das lässt sich über die Zustimmung zu den AGB im Zahlungslink abbilden.
- **Mehrwertsteuer:** als Kleinunternehmer (§ 19 UStG) keine, sonst 19 % (in andere EU-Länder: Satz des Kundenlands, Stichwort OSS). Stripe Tax kann das ausrechnen.
- Stripe kostet pro Zahlung etwa 1,5 % + 0,25 € (EU-Karten).
