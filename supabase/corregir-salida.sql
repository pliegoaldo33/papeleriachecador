-- Permite que el dueño capture una salida que el empleado olvidó registrar.
-- Ejecútalo una sola vez en Supabase > SQL Editor, DESPUÉS de evidencia-actividades.sql.
--
-- La salida queda marcada como corregida (corregido_por = el dueño) para que se note.

alter table public.registros add column corregido_por uuid references public.perfiles (id);

create function public.corregir_salida(empleado uuid, dia date, hora time) returns void
language plpgsql security definer set search_path = '' as $$
declare
  momento_salida timestamptz := (dia + hora) at time zone 'America/Mexico_City';
  ultimo public.registros;
begin
  if not public.es_dueno() then
    raise exception 'Solo el dueño puede corregir registros';
  end if;

  select * into ultimo from public.registros
  where empleado_id = empleado and fecha = dia
  order by momento desc limit 1;

  if ultimo is null then
    raise exception 'Ese día no tiene entrada registrada';
  end if;
  if ultimo.tipo = 'salida' then
    raise exception 'Ese día ya tiene salida';
  end if;
  if momento_salida <= ultimo.momento then
    raise exception 'La salida debe ser después de las %',
      to_char(ultimo.momento at time zone 'America/Mexico_City', 'HH24:MI');
  end if;
  if momento_salida > now() then
    raise exception 'La salida no puede ser en el futuro';
  end if;

  perform set_config('checador.correccion', 'si', true); -- solo en esta transacción

  -- Si se fue durante el almuerzo, el almuerzo también termina a esa hora.
  if ultimo.tipo = 'inicio_almuerzo' then
    insert into public.registros (empleado_id, tipo, momento, fecha, corregido_por)
    values (empleado, 'fin_almuerzo', momento_salida, dia, auth.uid());
  end if;
  insert into public.registros (empleado_id, tipo, momento, fecha, corregido_por)
  values (empleado, 'salida', momento_salida, dia, auth.uid());

  perform set_config('checador.correccion', '', true);
end $$;

revoke all on function public.corregir_salida(uuid, date, time) from public, anon;
grant execute on function public.corregir_salida(uuid, date, time) to authenticated;

-- Igual que antes, y además deja pasar las correcciones del dueño.
create or replace function public.validar_registro() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ultimo text;
  lugar public.ajustes;
  distancia double precision;
begin
  -- Las salidas que corrige el dueño traen su propia hora y no llevan foto ni ubicación.
  if current_setting('checador.correccion', true) = 'si' and public.es_dueno() then
    return new;
  end if;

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
