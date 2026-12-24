-- Avisos de los cambios de estado de los envíos.
-- Ejecutar DESPUÉS de migracion-flujo-preventas.sql. Va en una transacción.
begin;

-- ===== Avisos de los cambios de estado de los envíos (llegó a Cuba, listo para recoger, deshacer) =====
-- Requiere haber aplicado antes migracion-flujo-preventas.sql (usa la tabla notificaciones).
-- Solo agrega una columna, un disparador y una función; no cambia ninguna función existente.

alter table notificaciones add column envio_id uuid references envios;

create or replace view notificaciones_legibles with (security_invoker = true) as
select n.id, n.tipo, n.titulo, n.detalle, n.preventa_id, p.nombre as por, n.creada_en,
  exists (select 1 from notificaciones_leidas l where l.notificacion_id = n.id and l.usuario = auth.uid()) as leida,
  n.envio_id
from notificaciones n left join perfiles p on p.id = n.creada_por;

-- Los cambios se hacen por BL, pero la base los ve contenedor por contenedor: los avisos del mismo envío, del mismo tipo
-- y de la misma persona en los últimos 5 minutos se juntan en uno solo (con «2 de 5 contenedores» si faltan).
create function avisar_cambio_estado() returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid(); v_nombre text; v_bl text; v_cliente text;
  v_tipo text; v_titulo text; v_frase text; v_verbo text := 'Lo marcó';
  v_total int; v_hechos int; v_cuenta text := ''; v_detalle text; v_id bigint;
begin
  select e.bl, k.nombre into v_bl, v_cliente from envios e join clientes k on k.id = e.cliente_id where e.id = new.envio_id;
  select count(*) into v_total from contenedores where envio_id = new.envio_id;
  select nombre into v_nombre from perfiles where id = v_actor;
  if old.estado = 'enviado' and new.estado = 'en_cuba' then
    v_tipo := 'envio_llego'; v_titulo := 'Envío llegó a Cuba'; v_frase := 'llegó a Cuba';
    select count(*) into v_hechos from contenedores where envio_id = new.envio_id and estado in ('en_cuba', 'listo');
  elsif old.estado = 'en_cuba' and new.estado = 'listo' then
    v_tipo := 'envio_listo'; v_titulo := 'Envío listo para recoger'; v_frase := 'está listo para recoger';
    select count(*) into v_hechos from contenedores where envio_id = new.envio_id and estado = 'listo';
  else
    v_tipo := 'envio_deshecho'; v_titulo := 'Cambio de estado deshecho'; v_verbo := 'Lo deshizo';
    v_frase := 'volvió a «' || case new.estado when 'en_cuba' then 'Llegó a Cuba' else 'Enviado' end || '»';
    v_hechos := v_total;
  end if;
  if v_hechos < v_total then v_cuenta := format(' (%s de %s contenedores)', v_hechos, v_total); end if;
  v_detalle := format('El envío de %s con el BL %s %s%s. %s %s.', v_cliente, v_bl, v_frase, v_cuenta, v_verbo, coalesce(v_nombre, 'el equipo'));

  select id into v_id from notificaciones
    where tipo = v_tipo and envio_id = new.envio_id and creada_por is not distinct from v_actor and creada_en > now() - interval '5 minutes'
    order by id desc limit 1;
  if v_id is not null then
    update notificaciones set detalle = v_detalle, creada_en = now() where id = v_id;
    delete from notificaciones_leidas where notificacion_id = v_id and usuario is distinct from v_actor; -- vuelve a salir como nuevo
  else
    insert into notificaciones (tipo, titulo, detalle, envio_id, creada_por) values (v_tipo, v_titulo, v_detalle, new.envio_id, v_actor) returning id into v_id;
    if v_actor is not null then insert into notificaciones_leidas (notificacion_id, usuario) values (v_id, v_actor) on conflict do nothing; end if;
  end if;
  return new;
end $$;
create trigger avisa_estado after update of estado on contenedores
  for each row when (old.estado is distinct from new.estado) execute function avisar_cambio_estado();
revoke execute on function avisar_cambio_estado() from public, anon, authenticated;

commit;
