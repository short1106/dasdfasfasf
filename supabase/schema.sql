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
  app      text not null default 'web' check (char_length(app) <= 32),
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

-- Kein Konto darf den Speicher sprengen: höchstens 20.000 Einträge
create or replace function public.vault_limit() returns trigger language plpgsql as $$
begin
  if (select count(*) from public.vault where user_id = auth.uid()) >= 20000 then
    raise exception 'Speicherlimit erreicht';
  end if;
  return new;
end $$;
drop trigger if exists vault_limit on public.vault;
create trigger vault_limit before insert on public.vault
  for each row execute function public.vault_limit();
