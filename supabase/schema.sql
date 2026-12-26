-- Dulidan Studios · Dulidan-Konten · Datenbank-Schema für Supabase (PostgreSQL)
-- Einmal im Supabase-Dashboard unter „SQL Editor“ → „New query“ einfügen und „Run“ drücken.
-- Mehrfach ausführen schadet nicht (alles mit IF NOT EXISTS / OR REPLACE).
--
-- Aufbau:
--   profiles  – Profil je Konto (Name, Farbe, Freundescode). Für alle Dulidan-Apps.
--   friends, status – Freunde und Online-Status über alle Apps (nur über die Funktionen dulidan_freund*).
--   vault     – verschlüsselter Speicher. Jede App (Spalte app) legt Einträge nach Art (kind) ab.
--               Inhalt (data) und Schlüssel (id) sind auf dem Gerät verschlüsselt bzw. gehasht:
--               die Datenbank sieht keine Adressen, Titel oder Einstellungen.
--   Zeilen-Sicherheit (RLS): jedes Konto sieht und ändert nur seine eigenen Zeilen.
--
-- EIN Konto für alle Dulidan-Apps (Dulidan Web, Dulidan Works, Dulidan Music, …):
--   Alle Apps nutzen DIESES Supabase-Projekt und dieselbe Anmeldung (Protokoll: supabase/KONTO.md).
--   Jede App hat einen festen Namen für die Spalte app: web, works, music, … (nur a–z, 0–9, -).
--   Eigene Tabellen einer App: unten im Abschnitt „Vorlage für eigene Tabellen“.

-- ===== Profile =====
create table if not exists public.profiles (
  id          uuid primary key references auth.users on delete cascade,
  name        text check (char_length(name) <= 60),
  color       text check (char_length(color) <= 16),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.profiles enable row level security;
drop policy if exists "profil lesen" on public.profiles;
drop policy if exists "profil anlegen" on public.profiles;
drop policy if exists "profil ändern" on public.profiles;
create policy "profil lesen"   on public.profiles for select using (auth.uid() = id);
create policy "profil anlegen" on public.profiles for insert with check (auth.uid() = id);
create policy "profil ändern"  on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

-- ===== Verschlüsselter Sync-Speicher (für alle Dulidan-Apps) =====
create table if not exists public.vault (
  user_id  uuid not null default auth.uid() references auth.users on delete cascade,
  app      text not null default 'web' check (app ~ '^[a-z0-9-]{1,32}$'),
  kind     text not null check (char_length(kind) <= 32),
  id       text not null check (char_length(id) <= 64),
  data     text not null check (char_length(data) <= 200000),
  deleted  boolean not null default false,
  srv      timestamptz not null default clock_timestamp(),
  primary key (user_id, app, kind, id)
);
create index if not exists vault_srv on public.vault (user_id, app, srv);
alter table public.vault enable row level security;
drop policy if exists "vault lesen" on public.vault;
drop policy if exists "vault anlegen" on public.vault;
drop policy if exists "vault ändern" on public.vault;
drop policy if exists "vault löschen" on public.vault;
create policy "vault lesen"   on public.vault for select using (auth.uid() = user_id);
create policy "vault anlegen" on public.vault for insert with check (auth.uid() = user_id);
create policy "vault ändern"  on public.vault for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "vault löschen" on public.vault for delete using (auth.uid() = user_id);

-- Serverzeit bei jeder Änderung: danach holen die Geräte „alles seit …“
create or replace function public.vault_touch() returns trigger language plpgsql as $$
begin
  new.srv := clock_timestamp();
  new.user_id := auth.uid();
  return new;
end $$;
drop trigger if exists vault_touch on public.vault;
create trigger vault_touch before insert or update on public.vault
  for each row execute function public.vault_touch();

-- Keine App darf den Speicher sprengen: höchstens 20.000 Einträge pro Konto und App
create or replace function public.vault_limit() returns trigger language plpgsql as $$
begin
  if (select count(*) from public.vault where user_id = auth.uid() and app = new.app) >= 20000 then
    raise exception 'Speicherlimit erreicht';
  end if;
  return new;
end $$;
drop trigger if exists vault_limit on public.vault;
create trigger vault_limit before insert on public.vault
  for each row execute function public.vault_limit();

-- ===== Profil automatisch beim Registrieren (egal aus welcher App) =====
-- Name kommt aus den Anmelde-Daten (data.name beim signup). Läuft als Datenbank-Besitzer, weil auth.users geschützt ist.
create or replace function public.dulidan_neues_konto() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'name', ''), 60))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists dulidan_neues_konto on auth.users;
create trigger dulidan_neues_konto after insert on auth.users
  for each row execute function public.dulidan_neues_konto();

-- ===== Rollen (dev, admin, tester) – für alle Dulidan-Apps =====
-- Jedes Konto darf seine eigene Rolle LESEN, aber niemand kann sie über die Apps setzen:
-- es gibt absichtlich keine Regel für insert/update/delete. Vergeben nur hier im SQL Editor:
--   insert into public.roles (user_id, role) select id, 'dev' from auth.users where email = 'deine@mail.de'
--     on conflict (user_id) do update set role = excluded.role;
create table if not exists public.roles (
  user_id    uuid primary key references auth.users on delete cascade,
  role       text not null check (role in ('dev', 'admin', 'tester')),
  granted_at timestamptz not null default now()
);
alter table public.roles enable row level security;
drop policy if exists "rolle lesen" on public.roles;
create policy "rolle lesen" on public.roles for select using (auth.uid() = user_id);

-- ===== Premium (6 €/Monat über Stripe) – für alle Dulidan-Apps =====
-- Jedes Konto liest nur die eigene Zeile. Schreiben darf NUR die Edge Function „stripe-webhook“
-- (läuft mit dem service_role-Schlüssel, der nur in Supabase liegt, nie in den Apps oder im Repo).
-- Von Hand verschenken (SQL Editor):
--   insert into public.premium (user_id, until) select id, now() + interval '1 year' from auth.users where email = 'freund@mail.de'
--     on conflict (user_id) do update set until = excluded.until;
create table if not exists public.premium (
  user_id    uuid primary key references auth.users on delete cascade,
  until      timestamptz not null,                 -- Premium gilt bis hier (Abo verlängert sich über den Webhook)
  status     text not null default 'active',       -- Stripe-Status: active, trialing, past_due, canceled …
  customer   text,                                 -- Stripe-Kunde (cus_…), nur für den Webhook
  sub        text,                                 -- Stripe-Abo (sub_…)
  updated_at timestamptz not null default now()
);
alter table public.premium enable row level security;
drop policy if exists "premium lesen" on public.premium;
create policy "premium lesen" on public.premium for select using (auth.uid() = user_id);

-- ===== Freunde + Online-Status – für alle Dulidan-Apps =====
-- Jedes Profil hat einen Freundescode (8 Zeichen, ohne I/L/O/0/1). Wer ihn kennt, kann eine Anfrage schicken.
-- Freundschaften und Status gehen NUR über die Funktionen unten (security definer): Tabellen sind direkt
-- nicht beschreibbar und keiner sieht fremde Profile, Codes oder Status außer denen seiner Freunde.
-- Status: jede App meldet sich alle ~60 s (Zeile je Konto + App), „online“ = in den letzten 3 Minuten.
create or replace function public.dulidan_neuer_code() returns text language plpgsql set search_path = '' as $$
declare a text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; c text;
begin
  loop
    c := '';
    for i in 1..8 loop c := c || substr(a, 1 + floor(random() * 31)::int, 1); end loop;
    exit when not exists (select 1 from public.profiles where code = c);
  end loop;
  return c;
end $$;
alter table public.profiles add column if not exists code text;
update public.profiles set code = public.dulidan_neuer_code() where code is null;
alter table public.profiles alter column code set default public.dulidan_neuer_code();
create unique index if not exists profiles_code on public.profiles (code);
-- Den eigenen Code kann man nicht selbst ändern (sonst könnte man fremde Codes „besetzen“)
create or replace function public.profil_code_fest() returns trigger language plpgsql as $$
begin
  new.code := old.code;
  return new;
end $$;
drop trigger if exists profil_code_fest on public.profiles;
create trigger profil_code_fest before update on public.profiles
  for each row execute function public.profil_code_fest();

create table if not exists public.friends (
  a          uuid not null references auth.users on delete cascade,   -- hat gefragt
  b          uuid not null references auth.users on delete cascade,   -- wurde gefragt
  status     text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (a, b),
  check (a <> b)
);
create index if not exists friends_b on public.friends (b);
alter table public.friends enable row level security;
drop policy if exists "freunde lesen" on public.friends;
create policy "freunde lesen" on public.friends for select using (auth.uid() in (a, b));

create table if not exists public.status (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  app     text not null check (app ~ '^[a-z0-9-]{1,32}$'),
  state   jsonb not null default '{}' check (octet_length(state::text) <= 2000),
  at      timestamptz not null default now(),
  primary key (user_id, app)
);
alter table public.status enable row level security;
drop policy if exists "status eigen lesen" on public.status;
drop policy if exists "status eigen anlegen" on public.status;
drop policy if exists "status eigen ändern" on public.status;
drop policy if exists "status eigen löschen" on public.status;
create policy "status eigen lesen"   on public.status for select using (auth.uid() = user_id);
create policy "status eigen anlegen" on public.status for insert with check (auth.uid() = user_id);
create policy "status eigen ändern"  on public.status for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "status eigen löschen" on public.status for delete using (auth.uid() = user_id);
create or replace function public.status_touch() returns trigger language plpgsql as $$
begin
  new.at := now();
  new.user_id := auth.uid();
  return new;
end $$;
drop trigger if exists status_touch on public.status;
create trigger status_touch before insert or update on public.status
  for each row execute function public.status_touch();

-- Anfrage per Code. Hat der andere schon gefragt, seid ihr sofort Freunde.
create or replace function public.dulidan_freund_anfragen(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); other uuid; oname text; n int;
begin
  if me is null then raise exception 'Nicht angemeldet'; end if;
  select id, name into other, oname from public.profiles
    where code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if other is null then return jsonb_build_object('ok', false, 'error', 'Diesen Code gibt es nicht'); end if;
  if other = me then return jsonb_build_object('ok', false, 'error', 'Das ist dein eigener Code'); end if;
  if exists (select 1 from public.friends where a = other and b = me) then
    update public.friends set status = 'accepted' where a = other and b = me;
    return jsonb_build_object('ok', true, 'status', 'accepted', 'name', oname);
  end if;
  if exists (select 1 from public.friends where a = me and b = other) then
    return jsonb_build_object('ok', true, 'status', (select status from public.friends where a = me and b = other), 'name', oname);
  end if;
  select count(*) into n from public.friends where a = me or b = me;
  if n >= 300 then return jsonb_build_object('ok', false, 'error', 'Höchstens 300 Freunde und Anfragen'); end if;
  insert into public.friends (a, b) values (me, other);
  return jsonb_build_object('ok', true, 'status', 'pending', 'name', oname);
end $$;

create or replace function public.dulidan_freund_annehmen(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.friends set status = 'accepted' where a = p_id and b = auth.uid();
end $$;

-- Entfernen, Anfrage ablehnen oder zurückziehen: in beide Richtungen
create or replace function public.dulidan_freund_entfernen(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.friends where (a = auth.uid() and b = p_id) or (a = p_id and b = auth.uid());
end $$;

-- Alles in einem Abruf: eigener Code, Freunde mit Status, offene Anfragen
create or replace function public.dulidan_freunde() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Nicht angemeldet'; end if;
  return jsonb_build_object(
    'code', (select code from public.profiles where id = me),
    'now', now(),
    'friends', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'name', coalesce(p.name, ''), 'color', p.color, 'role', r.role,
        'status', f.status, 'dir', case when f.a = me then 'out' else 'in' end, 'since', f.created_at,
        'apps', case when f.status = 'accepted' then coalesce((
          select jsonb_agg(jsonb_build_object('app', s.app, 'state', s.state, 'at', s.at) order by s.at desc)
          from public.status s where s.user_id = o.id and s.at > now() - interval '30 days'), '[]'::jsonb) else '[]'::jsonb end)
        order by p.name)
      from public.friends f
      cross join lateral (select case when f.a = me then f.b else f.a end as id) o
      left join public.profiles p on p.id = o.id
      left join public.roles r on r.user_id = o.id
      where f.a = me or f.b = me), '[]'::jsonb));
end $$;

revoke execute on function public.dulidan_freund_anfragen(text), public.dulidan_freund_annehmen(uuid),
  public.dulidan_freund_entfernen(uuid), public.dulidan_freunde() from public, anon;
grant execute on function public.dulidan_freund_anfragen(text), public.dulidan_freund_annehmen(uuid),
  public.dulidan_freund_entfernen(uuid), public.dulidan_freunde() to authenticated;

-- ===== Graffiti-Gästebuch (Dulidan Web): unsichtbare Notizen, Bewertungen und Easter Eggs auf beliebigen Webseiten =====
-- page = SHA-256 der normalisierten Adresse (nie die Adresse selbst), bucket = erste 4 Zeichen davon.
-- Gelesen wird je Eimer: der Server erfährt nicht, welche Seite genau man ansieht (65.536 Eimer).
-- Nur über die Funktionen unten: Tabellen sind direkt weder lesbar noch beschreibbar.
create table if not exists public.graffiti (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users on delete cascade,
  page       text not null check (page ~ '^[0-9a-f]{64}$'),
  bucket     text not null check (bucket ~ '^[0-9a-f]{4}$'),
  kind       text not null check (kind in ('note', 'egg', 'rate')),
  body       text not null default '' check (char_length(body) <= 280),
  x          real not null default 0.5 check (x between 0 and 1),
  y          real not null default 0 check (y between 0 and 1),
  stars      smallint check (stars between 1 and 5),
  vis        text not null default 'alle' check (vis in ('alle', 'freunde')),
  hidden     boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists graffiti_bucket on public.graffiti (bucket, created_at desc);
create unique index if not exists graffiti_rate_once on public.graffiti (user_id, page) where kind = 'rate';
create table if not exists public.graffiti_reports (
  gid     bigint not null references public.graffiti on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  primary key (gid, user_id)
);
alter table public.graffiti enable row level security;
alter table public.graffiti_reports enable row level security;
revoke all on public.graffiti, public.graffiti_reports from anon, authenticated;

create or replace function public.dulidan_graffiti_holen(p_bucket text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Nicht angemeldet'; end if;
  if p_bucket !~ '^[0-9a-f]{4}$' then raise exception 'Eimer ungültig'; end if;
  return coalesce((select jsonb_agg(x order by x->>'at' desc) from (
    select jsonb_build_object('id', g.id, 'page', g.page, 'kind', g.kind, 'body', g.body, 'x', g.x, 'y', g.y, 'stars', g.stars,
      'vis', g.vis, 'at', g.created_at, 'name', coalesce(p.name, ''), 'color', p.color, 'role', r.role, 'mine', g.user_id = me,
      'friend', exists (select 1 from public.friends f where f.status = 'accepted' and ((f.a = me and f.b = g.user_id) or (f.b = me and f.a = g.user_id)))) x
    from public.graffiti g
    left join public.profiles p on p.id = g.user_id
    left join public.roles r on r.user_id = g.user_id
    where g.bucket = p_bucket and (not g.hidden or g.user_id = me)
      and (g.vis = 'alle' or g.user_id = me or exists (select 1 from public.friends f where f.status = 'accepted' and ((f.a = me and f.b = g.user_id) or (f.b = me and f.a = g.user_id))))
    order by g.created_at desc limit 600) t), '[]'::jsonb);
end $$;

create or replace function public.dulidan_graffiti_schreiben(p_page text, p_kind text, p_body text, p_x real, p_y real, p_stars int, p_vis text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n int; nid bigint;
begin
  if me is null then raise exception 'Nicht angemeldet'; end if;
  if p_page !~ '^[0-9a-f]{64}$' then return jsonb_build_object('ok', false, 'error', 'Seite ungültig'); end if;
  if p_kind not in ('note', 'egg', 'rate') then return jsonb_build_object('ok', false, 'error', 'Art ungültig'); end if;
  if p_kind <> 'rate' and char_length(trim(coalesce(p_body, ''))) = 0 then return jsonb_build_object('ok', false, 'error', 'Text fehlt'); end if;
  select count(*) into n from public.graffiti where user_id = me and created_at > now() - interval '1 hour';
  if n >= 30 then return jsonb_build_object('ok', false, 'error', 'Höchstens 30 Graffiti pro Stunde'); end if;
  if p_kind = 'rate' then
    if p_stars is null or p_stars not between 1 and 5 then return jsonb_build_object('ok', false, 'error', '1 bis 5 Sterne'); end if;
    delete from public.graffiti where user_id = me and page = p_page and kind = 'rate';
  end if;
  insert into public.graffiti (user_id, page, bucket, kind, body, x, y, stars, vis)
    values (me, p_page, substr(p_page, 1, 4), p_kind, left(coalesce(p_body, ''), 280), least(1, greatest(0, coalesce(p_x, 0.5))), least(1, greatest(0, coalesce(p_y, 0))),
      case when p_kind = 'rate' then p_stars end, case when p_vis = 'freunde' then 'freunde' else 'alle' end)
    returning id into nid;
  return jsonb_build_object('ok', true, 'id', nid);
end $$;

create or replace function public.dulidan_graffiti_loeschen(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.graffiti where id = p_id and user_id = auth.uid();
end $$;

-- Melden: ab 3 verschiedenen Meldungen wird ein Graffiti für alle außer dem Verfasser ausgeblendet
create or replace function public.dulidan_graffiti_melden(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Nicht angemeldet'; end if;
  insert into public.graffiti_reports (gid, user_id) select p_id, me where exists (select 1 from public.graffiti where id = p_id and user_id <> me) on conflict do nothing;
  update public.graffiti set hidden = true where id = p_id and (select count(*) from public.graffiti_reports where gid = p_id) >= 3;
end $$;

revoke execute on function public.dulidan_graffiti_holen(text), public.dulidan_graffiti_schreiben(text, text, text, real, real, int, text),
  public.dulidan_graffiti_loeschen(bigint), public.dulidan_graffiti_melden(bigint) from public, anon;
grant execute on function public.dulidan_graffiti_holen(text), public.dulidan_graffiti_schreiben(text, text, text, real, real, int, text),
  public.dulidan_graffiti_loeschen(bigint), public.dulidan_graffiti_melden(bigint) to authenticated;

-- ===== Vorlage für eigene Tabellen einer App (Beispiel: Dulidan Music) =====
-- Jede neue Tabelle MUSS Zeilen-Sicherheit haben, sonst kann jeder mit dem öffentlichen Schlüssel alles lesen.
-- Zum Benutzen: Kommentarzeichen entfernen, Namen anpassen, im SQL Editor ausführen.
--
-- create table if not exists public.music_playlists (
--   id        uuid primary key default gen_random_uuid(),
--   user_id   uuid not null default auth.uid() references auth.users on delete cascade,
--   name      text not null check (char_length(name) <= 120),
--   data      jsonb not null default '{}',
--   created_at timestamptz not null default now()
-- );
-- alter table public.music_playlists enable row level security;
-- create policy "eigene lesen"   on public.music_playlists for select using (auth.uid() = user_id);
-- create policy "eigene anlegen" on public.music_playlists for insert with check (auth.uid() = user_id);
-- create policy "eigene ändern"  on public.music_playlists for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- create policy "eigene löschen" on public.music_playlists for delete using (auth.uid() = user_id);
