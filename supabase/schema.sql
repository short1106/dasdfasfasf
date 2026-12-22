-- Dulidan Studios · Dulidan-Konten · Datenbank-Schema für Supabase (PostgreSQL)
-- Einmal im Supabase-Dashboard unter „SQL Editor“ → „New query“ einfügen und „Run“ drücken.
-- Mehrfach ausführen schadet nicht (alles mit IF NOT EXISTS / OR REPLACE).
--
-- Aufbau:
--   profiles  – öffentliches Profil je Konto (Name, Farbe). Für alle Dulidan-Apps.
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
