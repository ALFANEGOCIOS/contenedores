-- Para una base que ya tiene esquema.sql. Solo AÑADE una función; no toca datos, tablas ni otras funciones.
-- La app vieja sigue funcionando igual si la ejecutas antes de desplegar la nueva.
begin;

create function actualizar_mi_perfil(p_nombre text) returns void language plpgsql security definer set search_path = public as $$
declare v text := regexp_replace(btrim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
begin
  perform exigir_equipo();
  if char_length(v) < 2 or char_length(v) > 60 then
    raise exception 'El nombre debe tener entre 2 y 60 letras.';
  end if;
  update perfiles set nombre = v where id = auth.uid();
end $$;

revoke execute on function actualizar_mi_perfil(text) from public, anon;
grant execute on function actualizar_mi_perfil(text) to authenticated;

commit;
