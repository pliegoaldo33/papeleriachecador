-- Foto de evidencia obligatoria para completar una actividad.
-- Ejecútalo una sola vez en Supabase > SQL Editor, DESPUÉS de eliminar-empleados.sql.
-- La foto se guarda en la carpeta privada "fotos" del empleado; solo él y el dueño la ven.

alter table public.actividades add column evidencia text;

-- El empleado solo puede cambiar el estado y la evidencia.
-- Para marcarla como completada debe existir la foto de evidencia.
create or replace function public.proteger_actividad() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_dueno() and
     (to_jsonb(new) - 'estado' - 'evidencia') is distinct from (to_jsonb(old) - 'estado' - 'evidencia') then
    raise exception 'Solo puedes cambiar el estado';
  end if;

  if new.evidencia is distinct from old.evidencia and new.evidencia is not null
     and split_part(new.evidencia, '/', 1) <> new.empleado_id::text then
    raise exception 'La foto de evidencia no es válida';
  end if;

  if new.estado = 'completada' and old.estado <> 'completada' and (
    new.evidencia is null
    or not exists (select 1 from storage.objects where bucket_id = 'fotos' and name = new.evidencia)
  ) then
    raise exception 'Sube una foto de evidencia para completar la actividad';
  end if;

  return new;
end $$;
