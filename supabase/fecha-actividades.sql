-- Día en que se debe hacer cada actividad.
-- Ejecútalo en Supabase > SQL Editor, DESPUÉS de corregir-salida.sql.
-- Se puede ejecutar otra vez sin problema si la primera vez falló.
-- El dueño ya puede editar sus actividades: los permisos de antes lo permiten.

begin; -- todo o nada

alter table public.actividades
  add column if not exists fecha date not null default (now() at time zone 'America/Mexico_City')::date;

-- Las actividades que ya existían quedan para el día en que se crearon.
-- La regla que protege las actividades se apaga solo durante este cambio,
-- porque aquí no hay un dueño con sesión y la regla lo rechazaría.
alter table public.actividades disable trigger antes_de_editar_actividad;
update public.actividades set fecha = (creada at time zone 'America/Mexico_City')::date;
alter table public.actividades enable trigger antes_de_editar_actividad;

commit;
