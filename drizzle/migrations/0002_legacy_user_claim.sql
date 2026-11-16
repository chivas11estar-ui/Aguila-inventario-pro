
create table public.legacy_users (
  legacy_uid text primary key,
  email text not null unique,
  nombre_promotor text not null default '',
  determinantes text[] not null default '{}',
  claimed_by uuid,
  claimed_at timestamptz
);
grant all on public.legacy_users to service_role;
alter table public.legacy_users enable row level security;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare _code text := trim(coalesce(new.raw_user_meta_data->>'codigo_invitacion',''));
        _det text := upper(trim(coalesce(new.raw_user_meta_data->>'determinante','')));
        lg legacy_users;
begin
  select * into lg from legacy_users where lower(email) = lower(new.email) and claimed_by is null;
  if lg.legacy_uid is not null then
    insert into profiles(id,email,nombre_promotor,determinante_activa)
    values (new.id, new.email, coalesce(nullif(new.raw_user_meta_data->>'nombre_promotor',''), lg.nombre_promotor), lg.determinantes[1]);
    if new.email_confirmed_at is not null then perform public.claim_legacy(new.id, new.email); end if;
    return new;
  end if;
  if not exists(select 1 from invitations where code = _code) then raise exception 'Código de invitación inválido'; end if;
  if _det !~ '^[A-Z0-9]{3,8}$' then raise exception 'Determinante inválida'; end if;
  insert into profiles(id,email,nombre_promotor,codigo_invitacion,determinante_activa)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'nombre_promotor',''), _code, _det);
  insert into user_stores(user_id, determinante) values (new.id, _det);
  return new;
end $$;

-- Links imported stores only after the new account's email is verified.
create or replace function public.claim_legacy(_uid uuid, _email text) returns void
language plpgsql security definer set search_path = public as $$
declare lg legacy_users;
begin
  select * into lg from legacy_users where lower(email) = lower(_email) and claimed_by is null for update;
  if lg.legacy_uid is null then return; end if;
  insert into user_stores(user_id, determinante) select _uid, unnest(lg.determinantes) on conflict do nothing;
  update profiles set legacy_uid = lg.legacy_uid, determinante_activa = coalesce(determinante_activa, lg.determinantes[1]) where id = _uid;
  update legacy_users set claimed_by = _uid, claimed_at = now() where legacy_uid = lg.legacy_uid;
end $$;
revoke execute on function public.claim_legacy(uuid,text) from public, anon, authenticated;

create or replace function public.handle_user_confirmed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email_confirmed_at is not null and old.email_confirmed_at is null then
    perform public.claim_legacy(new.id, new.email);
  end if;
  return new;
end $$;
create trigger on_auth_user_confirmed after update of email_confirmed_at on auth.users for each row execute function public.handle_user_confirmed();
