-- Permite que el dueño elimine (dé de baja) a un empleado desde la app.
-- Ejecútalo una sola vez en Supabase > SQL Editor, DESPUÉS de rostro-y-ubicacion.sql.
--
-- El empleado ya no puede entrar ni checar, y su correo queda libre para
-- crear otra cuenta. Sus registros se conservan para que la nómina cuadre.

alter table public.perfiles add column activo boolean not null default true;

create function public.eliminar_empleado(empleado uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_dueno() then
    raise exception 'Solo el dueño puede eliminar empleados';
  end if;

  update public.perfiles set activo = false, rostro = null, foto_rostro = null
  where id = empleado and rol = 'empleado' and activo;
  if not found then
    raise exception 'Ese empleado no existe o ya fue eliminado';
  end if;

  -- Sin correo, sin contraseña y bloqueado: ya no puede iniciar sesión.
  update auth.users
  set email = null, encrypted_password = null, banned_until = 'infinity', updated_at = now()
  where id = empleado;
  delete from auth.identities where user_id = empleado;
  delete from auth.sessions where user_id = empleado; -- cierra su sesión en el teléfono
end $$;

revoke all on function public.eliminar_empleado(uuid) from public, anon;
grant execute on function public.eliminar_empleado(uuid) to authenticated;

-- Igual que antes, y además rechaza a los empleados dados de baja.
create or replace function public.validar_registro() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ultimo text;
  lugar public.ajustes;
  distancia double precision;
begin
  new.momento := now();
  new.fecha := (now() at time zone 'America/Mexico_City')::date;

  if not exists (select 1 from public.perfiles where id = new.empleado_id and activo) then
    raise exception 'Tu cuenta fue dada de baja';
  end if;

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
