-- Para una base que ya tiene esquema.sql. Solo AÑADE una función; no borra ni cambia datos ni tablas.
-- La función vieja deshacer_estado(uuid) sigue funcionando, así que la app actual no se rompe mientras se despliega la nueva.
begin;

create function deshacer_estado(p_id uuid, p_esperado text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_equipo();
  update contenedores set
    estado = case estado when 'listo' then 'en_cuba' else 'enviado' end,
    llegada_en = case when estado = 'listo' then llegada_en end,
    llegada_por = case when estado = 'listo' then llegada_por end,
    listo_en = null, listo_por = null, precita_path = null, factura_path = null
  where id = p_id and estado = p_esperado and estado <> 'enviado';
  if not found then
    raise exception 'Otra persona cambió este contenedor. Se actualizó la pantalla: revisa su estado y vuelve a intentarlo.';
  end if;
end $$;

revoke execute on function deshacer_estado(uuid, text) from public, anon;
grant execute on function deshacer_estado(uuid, text) to authenticated;

commit;

-- PASO FINAL, solo cuando la app nueva ya esté desplegada y la hayas probado:
-- la versión vieja es la que permite la carrera, así que hay que quitarla.
-- drop function deshacer_estado(uuid);
