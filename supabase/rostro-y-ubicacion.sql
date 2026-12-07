-- Checar con rostro y solo dentro de la papelería.
-- Ejecútalo una sola vez en Supabase > SQL Editor, DESPUÉS de cuentas-empleados.sql.

-- ---------- Ubicación de la papelería ----------
-- Para cambiarla después:
--   update public.ajustes set latitud = ..., longitud = ..., radio_metros = ...;
create table public.ajustes (
  id boolean primary key default true check (id), -- solo puede haber una fila
  latitud double precision not null check (latitud between -90 and 90),
  longitud double precision not null check (longitud between -180 and 180),
  radio_metros integer not null default 100 check (radio_metros between 20 and 1000)
);

insert into public.ajustes (latitud, longitud, radio_metros) values (18.621313, -98.993774, 100);

alter table public.ajustes enable row level security;
revoke all on public.ajustes from anon, authenticated;
grant select on public.ajustes to authenticated;
create policy "ver ajustes" on public.ajustes for select to authenticated using (true);

-- ---------- Rostro de cada empleado ----------
-- rostro: 128 números que describen la cara (no es la foto).
alter table public.perfiles
  add column rostro real[] check (rostro is null or cardinality(rostro) = 128),
  add column foto_rostro text;

-- Ubicación y foto de cada registro.
alter table public.registros
  add column latitud double precision,
  add column longitud double precision,
  add column precision_metros real,
  add column foto text;

-- ---------- Fotos ----------
-- Privadas: cada empleado solo sube a su carpeta; solo él y el dueño las ven.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', false, 512000, array['image/jpeg']);

create policy "subir mis fotos" on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "ver fotos" on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and ((storage.foldername(name))[1] = auth.uid()::text or public.es_dueno()));

-- El empleado registra su rostro una vez. Para cambiarlo, el dueño lo borra primero.
create function public.registrar_rostro(descriptor real[], foto text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if cardinality(descriptor) is distinct from 128 then
    raise exception 'No se pudo leer tu rostro. Intenta de nuevo.';
  end if;
  if foto is null or split_part(foto, '/', 1) <> auth.uid()::text then
    raise exception 'Falta la foto de tu rostro';
  end if;
  update public.perfiles set rostro = descriptor, foto_rostro = foto
  where id = auth.uid() and rostro is null;
  if not found then
    raise exception 'Tu rostro ya está registrado. Pide al dueño que lo borre para registrarlo otra vez.';
  end if;
end $$;

create function public.borrar_rostro(empleado uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_dueno() then
    raise exception 'Solo el dueño puede borrar un rostro';
  end if;
  update public.perfiles set rostro = null, foto_rostro = null where id = empleado;
end $$;

revoke all on function public.registrar_rostro(real[], text) from public, anon;
revoke all on function public.borrar_rostro(uuid) from public, anon;
grant execute on function public.registrar_rostro(real[], text) to authenticated;
grant execute on function public.borrar_rostro(uuid) to authenticated;

-- ---------- Validación al checar ----------
-- Igual que antes, y además exige foto y estar dentro del radio de la papelería.
create or replace function public.validar_registro() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ultimo text;
  lugar public.ajustes;
  distancia double precision;
begin
  new.momento := now();
  new.fecha := (now() at time zone 'America/Mexico_City')::date;

  if new.foto is null
     or split_part(new.foto, '/', 1) <> new.empleado_id::text
     or not exists (select 1 from storage.objects where bucket_id = 'fotos' and name = new.foto) then
    raise exception 'Falta la foto de tu rostro';
  end if;

  select * into lugar from public.ajustes;
  if new.latitud is null or new.longitud is null then
    raise exception 'Activa la ubicación para checar';
  end if;
  -- Distancia en metros (fórmula de haversine).
  distancia := 2 * 6371000 * asin(sqrt(
    power(sin(radians(new.latitud - lugar.latitud) / 2), 2) +
    cos(radians(lugar.latitud)) * cos(radians(new.latitud)) *
    power(sin(radians(new.longitud - lugar.longitud) / 2), 2)
  ));
  -- Se tolera un poco el error del GPS, hasta 50 m.
  if distancia > lugar.radio_metros + least(coalesce(new.precision_metros, 0), 50) then
    raise exception 'Estás a % m de la papelería. Solo puedes checar ahí.', round(distancia);
  end if;

  select tipo into ultimo from public.registros
  where empleado_id = new.empleado_id and fecha = new.fecha
  order by momento desc limit 1;

  if not coalesce(
    (ultimo is null and new.tipo = 'entrada')
    or (ultimo = 'entrada' and new.tipo in ('inicio_almuerzo', 'salida'))
    or (ultimo = 'inicio_almuerzo' and new.tipo = 'fin_almuerzo')
    or (ultimo = 'fin_almuerzo' and new.tipo = 'salida'),
    false
  ) then
    raise exception 'Registro fuera de orden';
  end if;

  return new;
end $$;
