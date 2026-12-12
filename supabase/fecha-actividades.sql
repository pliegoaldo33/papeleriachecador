-- Día en que se debe hacer cada actividad.
-- Ejecútalo una sola vez en Supabase > SQL Editor, DESPUÉS de corregir-salida.sql.
-- El dueño ya puede editar sus actividades: los permisos de antes lo permiten.

alter table public.actividades
  add column fecha date not null default (now() at time zone 'America/Mexico_City')::date;

-- Las actividades que ya existían quedan para el día en que se crearon.
update public.actividades set fecha = (creada at time zone 'America/Mexico_City')::date;
