
create table public.invitations (code text primary key, created_at timestamptz not null default now());
grant all on public.invitations to service_role;
alter table public.invitations enable row level security;

create or replace function public.invitation_exists(_code text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.invitations where code = trim(_code)) $$;
grant execute on function public.invitation_exists(text) to anon, authenticated;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  nombre_promotor text not null default '',
  codigo_invitacion text,
  determinante_activa text,
  legacy_uid text unique,
  created_at timestamptz not null default now()
);
grant select, update on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;
create policy "own profile read" on public.profiles for select to authenticated using (id = auth.uid());
create policy "own profile update" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create table public.user_stores (
  user_id uuid not null,
  determinante text not null check (determinante ~ '^[A-Z0-9]{3,8}$'),
  created_at timestamptz not null default now(),
  primary key (user_id, determinante)
);
grant select, insert, delete on public.user_stores to authenticated;
grant all on public.user_stores to service_role;
alter table public.user_stores enable row level security;
create policy "own stores read" on public.user_stores for select to authenticated using (user_id = auth.uid());
create policy "own stores add" on public.user_stores for insert to authenticated with check (user_id = auth.uid());
create policy "own stores remove" on public.user_stores for delete to authenticated using (user_id = auth.uid());

create or replace function public.is_store_member(_det text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.user_stores where user_id = auth.uid() and determinante = _det) $$;
grant execute on function public.is_store_member(text) to authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare _code text := trim(coalesce(new.raw_user_meta_data->>'codigo_invitacion',''));
        _det text := upper(trim(coalesce(new.raw_user_meta_data->>'determinante','')));
begin
  if not exists(select 1 from public.invitations where code = _code) then
    raise exception 'Código de invitación inválido';
  end if;
  if _det !~ '^[A-Z0-9]{3,8}$' then raise exception 'Determinante inválida'; end if;
  insert into public.profiles(id,email,nombre_promotor,codigo_invitacion,determinante_activa)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'nombre_promotor',''), _code, _det);
  insert into public.user_stores(user_id, determinante) values (new.id, _det);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create table public.catalog (
  codigo_barras text primary key check (length(codigo_barras) >= 8),
  nombre text not null check (length(nombre) > 0),
  marca text not null check (length(marca) > 0),
  piezas_por_caja int not null default 1 check (piezas_por_caja > 0),
  categoria text,
  created_by uuid,
  created_at timestamptz not null default now()
);
grant select, insert on public.catalog to authenticated;
grant all on public.catalog to service_role;
alter table public.catalog enable row level security;
create policy "catalog read" on public.catalog for select to authenticated using (true);
create policy "catalog add" on public.catalog for insert to authenticated with check (created_by = auth.uid());

create table public.products (
  determinante text not null,
  codigo_barras text not null check (length(codigo_barras) >= 8),
  nombre text not null check (length(nombre) > 0),
  marca text not null check (length(marca) > 0),
  piezas_por_caja int not null default 1 check (piezas_por_caja > 0),
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (determinante, codigo_barras)
);
grant select, insert, update, delete on public.products to authenticated;
grant all on public.products to service_role;
alter table public.products enable row level security;
create policy "store products" on public.products for all to authenticated using (public.is_store_member(determinante)) with check (public.is_store_member(determinante));

create table public.lots (
  id uuid primary key default gen_random_uuid(),
  determinante text not null,
  codigo_barras text not null,
  bodega text not null check (length(bodega) > 0),
  fecha_caducidad date,
  cajas numeric(12,2) not null default 0 check (cajas >= 0),
  updated_at timestamptz not null default now(),
  foreign key (determinante, codigo_barras) references public.products(determinante, codigo_barras) on delete cascade
);
create index on public.lots(determinante, codigo_barras);
grant select, insert, update, delete on public.lots to authenticated;
grant all on public.lots to service_role;
alter table public.lots enable row level security;
create policy "store lots" on public.lots for all to authenticated using (public.is_store_member(determinante)) with check (public.is_store_member(determinante));

create table public.movements (
  id uuid primary key default gen_random_uuid(),
  determinante text not null,
  tipo text not null check (tipo in ('entrada','recepcion','salida','traslado','ajuste')),
  producto_codigo text,
  producto_nombre text,
  marca text,
  bodega text,
  bodega_destino text,
  cajas numeric(12,2) not null default 0,
  piezas int not null default 0,
  usuario text,
  user_id uuid,
  created_at timestamptz not null default now()
);
create index on public.movements(determinante, created_at desc);
grant select on public.movements to authenticated;
grant all on public.movements to service_role;
alter table public.movements enable row level security;
create policy "store movements read" on public.movements for select to authenticated using (public.is_store_member(determinante));

create table public.audits (
  id uuid primary key default gen_random_uuid(),
  determinante text not null,
  producto_codigo text not null,
  producto_nombre text,
  bodega text,
  cajas_sistema numeric(12,2) not null default 0,
  cajas_fisicas numeric(12,2) not null default 0,
  diferencia numeric(12,2) generated always as (cajas_fisicas - cajas_sistema) stored,
  notas text,
  user_id uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
create index on public.audits(determinante, created_at desc);
grant select, insert on public.audits to authenticated;
grant all on public.audits to service_role;
alter table public.audits enable row level security;
create policy "store audits read" on public.audits for select to authenticated using (public.is_store_member(determinante));
create policy "store audits add" on public.audits for insert to authenticated with check (public.is_store_member(determinante) and user_id = auth.uid());

-- Atomic stock operations
create or replace function public.registrar_entrada(_det text, _codigo text, _nombre text, _marca text, _ppc int, _bodega text, _fecha date, _cajas numeric)
returns uuid language plpgsql security definer set search_path = public as $$
declare _lot uuid; _usr text;
begin
  if not public.is_store_member(_det) then raise exception 'Sin acceso a esta tienda'; end if;
  if _cajas is null or _cajas <= 0 then raise exception 'Cantidad inválida'; end if;
  select coalesce(nullif(nombre_promotor,''), email) into _usr from profiles where id = auth.uid();
  insert into products(determinante,codigo_barras,nombre,marca,piezas_por_caja,updated_by,updated_at)
  values (_det,_codigo,_nombre,_marca,_ppc,_usr,now())
  on conflict (determinante,codigo_barras) do update set nombre=excluded.nombre, marca=excluded.marca, piezas_por_caja=excluded.piezas_por_caja, updated_by=excluded.updated_by, updated_at=now();
  insert into catalog(codigo_barras,nombre,marca,piezas_por_caja,created_by) values (_codigo,_nombre,_marca,_ppc,auth.uid()) on conflict do nothing;
  select id into _lot from lots where determinante=_det and codigo_barras=_codigo and lower(bodega)=lower(_bodega) and fecha_caducidad is not distinct from _fecha for update;
  if _lot is null then
    insert into lots(determinante,codigo_barras,bodega,fecha_caducidad,cajas) values (_det,_codigo,_bodega,_fecha,_cajas) returning id into _lot;
  else
    update lots set cajas = cajas + _cajas, updated_at = now() where id = _lot;
  end if;
  insert into movements(determinante,tipo,producto_codigo,producto_nombre,marca,bodega,cajas,piezas,usuario,user_id)
  values (_det, case when _bodega ilike '%recepci%' then 'recepcion' else 'entrada' end, _codigo,_nombre,_marca,_bodega,_cajas,round(_cajas*_ppc),_usr,auth.uid());
  return _lot;
end $$;

create or replace function public.registrar_salida(_lot uuid, _cajas numeric, _piezas int)
returns numeric language plpgsql security definer set search_path = public as $$
declare l lots; p products; _total numeric; _usr text;
begin
  select * into l from lots where id = _lot for update;
  if l.id is null or not public.is_store_member(l.determinante) then raise exception 'Lote no encontrado'; end if;
  select * into p from products where determinante=l.determinante and codigo_barras=l.codigo_barras;
  _total := round(coalesce(_cajas,0) + coalesce(_piezas,0)::numeric / p.piezas_por_caja, 2);
  if _total <= 0 then raise exception 'Cantidad inválida'; end if;
  if _total > l.cajas then raise exception 'Stock insuficiente en el lote'; end if;
  select coalesce(nullif(nombre_promotor,''), email) into _usr from profiles where id = auth.uid();
  if l.cajas - _total <= 0 then delete from lots where id = _lot; else update lots set cajas = cajas - _total, updated_at = now() where id = _lot; end if;
  insert into movements(determinante,tipo,producto_codigo,producto_nombre,marca,bodega,cajas,piezas,usuario,user_id)
  values (l.determinante,'salida',l.codigo_barras,p.nombre,p.marca,l.bodega,_total,round(_total*p.piezas_por_caja),_usr,auth.uid());
  return l.cajas - _total;
end $$;

create or replace function public.mover_lote(_lot uuid, _destino text, _cajas numeric)
returns void language plpgsql security definer set search_path = public as $$
declare l lots; p products; _dest uuid; _usr text;
begin
  select * into l from lots where id = _lot for update;
  if l.id is null or not public.is_store_member(l.determinante) then raise exception 'Lote no encontrado'; end if;
  if _cajas is null or _cajas <= 0 or _cajas > l.cajas then raise exception 'Cantidad inválida'; end if;
  if lower(l.bodega) = lower(trim(_destino)) then raise exception 'La bodega destino es la misma'; end if;
  select * into p from products where determinante=l.determinante and codigo_barras=l.codigo_barras;
  select coalesce(nullif(nombre_promotor,''), email) into _usr from profiles where id = auth.uid();
  if l.cajas - _cajas <= 0 then delete from lots where id=_lot; else update lots set cajas=cajas-_cajas, updated_at=now() where id=_lot; end if;
  select id into _dest from lots where determinante=l.determinante and codigo_barras=l.codigo_barras and lower(bodega)=lower(trim(_destino)) and fecha_caducidad is not distinct from l.fecha_caducidad for update;
  if _dest is null then insert into lots(determinante,codigo_barras,bodega,fecha_caducidad,cajas) values (l.determinante,l.codigo_barras,trim(_destino),l.fecha_caducidad,_cajas);
  else update lots set cajas=cajas+_cajas, updated_at=now() where id=_dest; end if;
  insert into movements(determinante,tipo,producto_codigo,producto_nombre,marca,bodega,bodega_destino,cajas,piezas,usuario,user_id)
  values (l.determinante,'traslado',l.codigo_barras,p.nombre,p.marca,l.bodega,trim(_destino),_cajas,round(_cajas*p.piezas_por_caja),_usr,auth.uid());
end $$;

revoke execute on function public.registrar_entrada(text,text,text,text,int,text,date,numeric) from public, anon;
revoke execute on function public.registrar_salida(uuid,numeric,int) from public, anon;
revoke execute on function public.mover_lote(uuid,text,numeric) from public, anon;
grant execute on function public.registrar_entrada(text,text,text,text,int,text,date,numeric) to authenticated;
grant execute on function public.registrar_salida(uuid,numeric,int) to authenticated;
grant execute on function public.mover_lote(uuid,text,numeric) to authenticated;
