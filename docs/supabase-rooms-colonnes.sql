-- Pirouette — conversations : un membre ne peut changer que le NOM et le message ÉPINGLÉ d'une conversation.
-- (Avant : la règle « renommer, épingler » laissait un membre modifier toutes les colonnes : le type de
-- conversation, son créateur, sa date.)
-- À coller une fois dans Supabase : SQL Editor → New query → Run. Sans risque : peut être relancé.

revoke update on public.rooms from authenticated;
grant update (name, pinned) on public.rooms to authenticated;

-- La règle de ligne reste la même (il faut être membre), avec la vérification aussi après la modification
drop policy if exists "renommer, épingler" on public.rooms;
create policy "renommer, épingler" on public.rooms for update to authenticated
  using (public.in_room(id, auth.uid())) with check (public.in_room(id, auth.uid()));
