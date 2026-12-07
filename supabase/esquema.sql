-- Checador de papelería: tablas y permisos.
-- Pégalo completo en Supabase > SQL Editor y presiona Run (una sola vez).
-- La zona horaria es la del centro de México; cámbiala si es otra.

create table public.perfiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nombre text not null,
  rol text not null default 'empleado' check (rol in ('dueno', 'empleado'))
);

create table public.registros (
  id bigint generated always as identity primary key,
  empleado_id uuid not null default auth.uid() references public.perfiles (id),
  tipo text not null check (tipo in ('entrada', 'inicio_almuerzo', 'fin_almuerzo', 'salida')),
  momento timestamptz not null default now(),
  fecha date not null default (now() at time zone 'America/Mexico_City')::date,
  unique (empleado_id, fecha, tipo)
);

create table public.actividades (
  id uuid primary key default gen_random_uuid(),
  empleado_id uuid not null references public.perfiles (id),
  titulo text not null check (char_length(titulo) between 1 and 80),
  descripcion text not null default '' check (char_length(descripcion) <= 500),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'en_curso', 'completada')),
  creada timestamptz not null default now()
);

-- Cada cuenta nueva recibe un perfil de empleado.
create function public.crear_perfil() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.perfiles (id, nombre) values (new.id, split_part(new.email, '@', 1));
  return new;
end $$;

create trigger al_crear_usuario after insert on auth.users
for each row execute function public.crear_perfil();

create function public.es_dueno() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and rol = 'dueno')
$$;

-- La hora la pone el servidor y los registros deben ir en orden.
create function public.validar_registro() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ultimo text;
begin
  new.momento := now();
  new.fecha := (now() at time zone 'America/Mexico_City')::date;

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

create trigger antes_de_checar before insert on public.registros
for each row execute function public.validar_registro();

-- El empleado solo puede cambiar el estado de una actividad.
create function public.proteger_actividad() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not public.es_dueno() and
     (to_jsonb(new) - 'estado') is distinct from (to_jsonb(old) - 'estado') then
    raise exception 'Solo puedes cambiar el estado';
  end if;
  return new;
end $$;

create trigger antes_de_editar_actividad before update on public.actividades
for each row execute function public.proteger_actividad();

alter table public.perfiles enable row level security;
alter table public.registros enable row level security;
alter table public.actividades enable row level security;

revoke all on public.perfiles, public.registros, public.actividades from anon, authenticated;
grant select on public.perfiles to authenticated;
grant select, insert on public.registros to authenticated;
grant select, insert, update, delete on public.actividades to authenticated;

create policy "ver perfiles" on public.perfiles for select to authenticated
  using (id = auth.uid() or public.es_dueno());

create policy "ver registros" on public.registros for select to authenticated
  using (empleado_id = auth.uid() or public.es_dueno());

create policy "checar" on public.registros for insert to authenticated
  with check (empleado_id = auth.uid());

create policy "ver actividades" on public.actividades for select to authenticated
  using (empleado_id = auth.uid() or public.es_dueno());

create policy "asignar" on public.actividades for insert to authenticated
  with check (public.es_dueno());

create policy "cambiar actividad" on public.actividades for update to authenticated
  using (empleado_id = auth.uid() or public.es_dueno())
  with check (empleado_id = auth.uid() or public.es_dueno());

create policy "borrar actividad" on public.actividades for delete to authenticated
  using (public.es_dueno());
