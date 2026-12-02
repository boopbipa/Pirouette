-- Pirouette : garder le projet Supabase gratuit éveillé.
-- Une simple lecture par jour ne suffisait pas (Supabase a quand même prévenu d'une mise en pause) : le réveil
-- écrit maintenant une ligne, une fois par jour (GitHub) et à l'ouverture de Pirouette (au plus toutes les 12 h).
-- À coller une fois dans Supabase › SQL Editor › New query › Run.

create table if not exists public.keepalive (
  id int primary key,
  at timestamptz not null default now()
);
alter table public.keepalive enable row level security;  -- aucune règle : personne ne la lit ni ne l'écrit directement

create or replace function public.keepalive() returns timestamptz
language sql security definer set search_path = public as $$
  insert into public.keepalive (id, at) values (1, now())
  on conflict (id) do update set at = excluded.at
  returning at;
$$;
revoke all on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;
