/* Dulidan Studios · stripe-webhook – schaltet Dulidan Premium frei (Supabase Edge Function, Deno)
   Aufbau: Stripe-Signatur prüfen (WebCrypto, ohne Pakete) · Ereignis lesen · Zeile in public.premium schreiben
   Geheimnisse liegen NUR in Supabase (Edge Functions → Secrets): STRIPE_WEBHOOK_SECRET (whsec_…).
   SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY setzt Supabase selbst. „Verify JWT“ muss für diese Funktion AUS sein,
   weil Stripe kein Supabase-Token mitschickt – geschützt ist sie stattdessen über die Stripe-Signatur. */

const SECRET = Deno.env.get('STRIPE_WEBHOOK_SECRET') ?? '';
const BASE = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const DAY = 86400;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* Stripe signiert „<t>.<rohtext>“ mit HMAC-SHA256; höchstens 5 Minuten alt, sonst könnte jemand Altes wiederholen */
async function verify(body: string, header: string): Promise<boolean> {
  if (!SECRET || !header) return false;
  const parts = Object.fromEntries(header.split(',').map(p => p.split('=', 2) as [string, string]));
  const t = Number(parts.t);
  const sigs = header.split(',').filter(p => p.startsWith('v1=')).map(p => p.slice(3));
  if (!t || !sigs.length || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(t + '.' + body)));
  const hex = Array.from(mac, b => b.toString(16).padStart(2, '0')).join('');
  /* Vergleich in fester Zeit */
  return sigs.some(s => s.length === hex.length && [...s].reduce((d, c, i) => d | (c.charCodeAt(0) ^ hex.charCodeAt(i)), 0) === 0);
}

async function db(method: string, query: string, row?: unknown) {
  const r = await fetch(BASE + '/rest/v1/premium' + query, {
    method,
    headers: { apikey: SERVICE, authorization: 'Bearer ' + SERVICE, 'content-type': 'application/json', prefer: 'resolution=merge-duplicates,return=minimal' },
    body: row ? JSON.stringify(row) : undefined
  });
  if (!r.ok) throw new Error('db ' + r.status + ' ' + (await r.text()));
}
const iso = (sec: number) => new Date(sec * 1000).toISOString();
/* Neuere Stripe-Versionen führen das Periodenende am Abo-Posten statt am Abo selbst */
const periodEnd = (s: any): number => Number(s?.current_period_end || s?.items?.data?.[0]?.current_period_end || 0);

Deno.serve(async req => {
  if (req.method !== 'POST') return new Response('nur POST', { status: 405 });
  const body = await req.text();
  if (!(await verify(body, req.headers.get('stripe-signature') ?? ''))) return new Response('Signatur falsch', { status: 400 });
  const ev = JSON.parse(body);
  const o = ev.data?.object ?? {};
  const now = Math.floor(Date.now() / 1000);
  try {
    switch (ev.type) {
      /* Bezahlt über den Payment Link: client_reference_id = Konto-ID, die die App an den Link hängt */
      case 'checkout.session.completed': {
        const uid = String(o.client_reference_id ?? '');
        if (!UUID.test(uid)) break;
        if (o.payment_status !== 'paid' && o.payment_status !== 'no_payment_required') break;
        /* Vorläufig 32 Tage; das genaue Ende kommt gleich mit invoice.paid / customer.subscription.* */
        await db('POST', '?on_conflict=user_id', { user_id: uid, until: iso(now + 32 * DAY), status: 'active', customer: o.customer ?? null, sub: o.subscription ?? null, updated_at: iso(now) });
        break;
      }
      /* Jede bezahlte Rechnung verlängert bis Periodenende + 2 Tage Puffer (Abbuchung kann sich verzögern) */
      case 'invoice.paid': {
        const sub = o.subscription ?? o.parent?.subscription_details?.subscription;
        const end = Number(o.lines?.data?.[0]?.period?.end || 0);
        if (sub && end) await db('PATCH', '?sub=eq.' + encodeURIComponent(sub), { until: iso(end + 2 * DAY), status: 'active', updated_at: iso(now) });
        break;
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const end = periodEnd(o);
        const dead = ev.type === 'customer.subscription.deleted' || ['canceled', 'unpaid', 'incomplete_expired'].includes(o.status);
        /* Gekündigt: Premium läuft bis zum Ende der bezahlten Zeit, nicht sofort weg */
        const row: Record<string, unknown> = { status: dead ? 'canceled' : String(o.status ?? 'active'), updated_at: iso(now) };
        if (end) row.until = iso(dead ? Math.min(end, Number(o.ended_at || end)) : end + 2 * DAY);
        await db('PATCH', '?sub=eq.' + encodeURIComponent(o.id), row);
        break;
      }
    }
  } catch (e) {
    console.error(e);
    return new Response('Fehler', { status: 500 });   /* Stripe versucht es dann später nochmal */
  }
  return new Response('ok');
});
