-- Permite que el dueño cree las cuentas de sus empleados desde la app.
-- Ejecútalo una sola vez en Supabase > SQL Editor, DESPUÉS de esquema.sql.
-- La cuenta queda confirmada y lista para iniciar sesión con el correo y la contraseña.

create extension if not exists pgcrypto with schema extensions;

create function public.crear_empleado(nombre text, correo text, contrasena text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  nuevo uuid := gen_random_uuid();
  correo_limpio text := lower(trim(correo));
  nombre_limpio text := trim(nombre);
begin
  if not public.es_dueno() then
    raise exception 'Solo el dueño puede crear cuentas';
  end if;
  if char_length(nombre_limpio) not between 1 and 60 then
    raise exception 'Escribe el nombre del empleado (máximo 60 letras)';
  end if;
  if correo_limpio !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'El correo no es válido';
  end if;
  if char_length(contrasena) < 8 then
    raise exception 'La contraseña debe tener al menos 8 caracteres';
  end if;
  if exists (select 1 from auth.users where lower(email) = correo_limpio) then
    raise exception 'Ese correo ya tiene una cuenta';
  end if;

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change
  ) values (
    '00000000-0000-0000-0000-000000000000', nuevo, 'authenticated', 'authenticated', correo_limpio,
    extensions.crypt(contrasena, extensions.gen_salt('bf')), now(),
    '{"provider": "email", "providers": ["email"]}', '{}', now(), now(),
    '', '', '', ''
  );

  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (
    nuevo::text, nuevo,
    jsonb_build_object('sub', nuevo::text, 'email', correo_limpio, 'email_verified', true),
    'email', now(), now(), now()
  );

  -- El trigger al_crear_usuario ya creó el perfil; aquí se le pone el nombre real.
  update public.perfiles set nombre = nombre_limpio where id = nuevo;

  return nuevo;
end $$;

revoke all on function public.crear_empleado(text, text, text) from public, anon;
grant execute on function public.crear_empleado(text, text, text) to authenticated;
