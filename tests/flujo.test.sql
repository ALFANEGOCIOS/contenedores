\set ON_ERROR_STOP on
-- Se ejecuta al final, en la misma base: flujo En revisión → Revisada → Enviada y notificaciones. Ana crea, Luis revisa.
create function pg_temp.fallof(q text, parte text) returns void language plpgsql as $$
begin
  execute q;
  raise exception 'FALLO: debía fallar -> %', q;
exception when others then
  if sqlerrm like 'FALLO%' then raise; end if;
  if parte <> '' and sqlerrm not like '%' || parte || '%' then raise exception 'FALLO: mensaje inesperado "%" en %', sqlerrm, q; end if;
end $$;
grant execute on function pg_temp.fallof(text, text) to authenticated;
reset role; set role authenticated;
set test.uid = '00000000-0000-0000-0000-00000000000a'; -- Ana
select guardar_preventa('{"tipo":"comercial","naviera":"CMA CGM","importadora":"ALIMPORT","nacionalizadora":"SLEO","cliente":"LA PALMA","bl":"BL-F1",
  "contenedores":[{"numero":"FFFU1111111","producto":"Pollo","marca":"Marca X","corte":"Alitas"}]}') as f1 \gset
-- Crear una preventa avisa al equipo, y a quien la creó se le marca como leída
select count(*) = 1 as aviso_nueva from notificaciones where tipo = 'preventa_nueva' and preventa_id = :'f1';
select count(*) = 0 as creadora_ya_la_leyo_no_pendiente from notificaciones_legibles where preventa_id = :'f1' and not leida;

set test.uid = '00000000-0000-0000-0000-00000000000b'; -- Luis
select count(*) = 1 as luis_la_ve_sin_leer from notificaciones_legibles where preventa_id = :'f1' and tipo = 'preventa_nueva' and not leida;
select pg_temp.fallof(format('select marcar_revisada(%L)', :'f1'), 'deudas');
select revisar_preventa(:'f1', 'deudas', true, null);
select marcar_revisada(:'f1');
select estado = 'revisada' and revisada_por is not null as revisada from preventas where id = :'f1';
select pg_temp.fallof(format('select marcar_revisada(%L)', :'f1'), 'ya no está en revisión');
select pg_temp.fallof(format('select revisar_preventa(%L, ''deudas'', null, null)', :'f1'), 'ya no está en revisión');
-- Revisada = bloqueada
set test.uid = '00000000-0000-0000-0000-00000000000a';
select pg_temp.fallof(format('select guardar_preventa(jsonb_build_object(''id'', %L, ''tipo'', ''comercial'', ''naviera'', ''M'', ''importadora'', ''M'', ''nacionalizadora'', ''Q'', ''cliente'', ''C'', ''contenedores'', jsonb_build_array(jsonb_build_object(''producto'', ''a'', ''marca'', ''b''))))', :'f1'), 'ya no se puede editar');
-- La notificación de revisada le llega a Ana, no está leída
select count(*) = 1 as ana_ve_revisada_sin_leer from notificaciones_legibles where preventa_id = :'f1' and tipo = 'preventa_revisada' and not leida;
select marcar_notificaciones_leidas(array(select id from notificaciones_legibles where preventa_id = :'f1' and tipo = 'preventa_revisada'));
select count(*) = 0 as ana_la_leyo from notificaciones_legibles where preventa_id = :'f1' and not leida;
-- Devolver: exige nota, vuelve a revisión y deja el rastro
select pg_temp.fallof(format('select devolver_preventa(%L, '' '')', :'f1'), 'Explica');
select devolver_preventa(:'f1', 'El Packing List no coincide con el BL');
select estado = 'revision' and revisada_por is null and devuelta_nota like 'El Packing%' and devuelta_por is not null as devuelta from preventas where id = :'f1';
select pg_temp.fallof(format('select devolver_preventa(%L, ''otra vez'')', :'f1'), 'no está revisada');
select count(*) = 1 as aviso_devuelta from notificaciones where tipo = 'preventa_devuelta' and preventa_id = :'f1';
-- Ana puede corregir y subir de nuevo el Packing List
select guardar_preventa(jsonb_build_object('id', :'f1', 'tipo', 'comercial', 'naviera', 'CMA CGM', 'importadora', 'ALIMPORT', 'nacionalizadora', 'SLEO', 'cliente', 'LA PALMA', 'bl', 'BL-F1',
  'contenedores', jsonb_build_array(jsonb_build_object('id', (select id from preventa_contenedores where preventa_id = :'f1'), 'numero', 'FFFU1111111', 'producto', 'Pollo', 'marca', 'Marca X', 'corte', 'Alitas')))) = :'f1'::uuid as corrige;
set test.uid = '00000000-0000-0000-0000-00000000000b';
select revisar_preventa(:'f1', 'deudas', true, null);
select marcar_revisada(:'f1');
select devuelta_nota is null and estado = 'revisada' as se_limpia_la_devolucion from preventas where id = :'f1';
-- Correos apagados: no se guarda nada. Se encienden con config_notificaciones.
reset role;
select count(*) = 0 as correos_apagados from correos_pendientes;
update config_notificaciones set valor = 'true' where clave = 'correo_activo';
set role authenticated; set test.uid = '00000000-0000-0000-0000-00000000000a';
-- Cualquiera del equipo (incluida Ana, quien la creó) pasa a Envíos la preventa revisada
select convertir_preventa(:'f1', current_date, current_date + 20, null, '{}') is not null as ana_la_pasa_a_envios;
select count(*) = 1 as aviso_enviada from notificaciones where tipo = 'preventa_enviada' and preventa_id = :'f1';
-- Con correos activos, solo «revisada» genera correo
set test.uid = '00000000-0000-0000-0000-00000000000a';
select guardar_preventa('{"tipo":"comercial","naviera":"CMA CGM","importadora":"ALIMPORT","nacionalizadora":"SLEO","cliente":"LA PALMA","bl":"BL-F2",
  "contenedores":[{"numero":"FFFU2222222","producto":"Pollo","marca":"Marca X","corte":"Alitas"}]}') as f2 \gset
set test.uid = '00000000-0000-0000-0000-00000000000b';
select revisar_preventa(:'f2', 'deudas', true, null);
select marcar_revisada(:'f2');
reset role;
select count(*) = 1 and bool_and(asunto = 'Preventa revisada y lista para enviar') and bool_and(cuerpo like '%LA PALMA · BL BL-F2%') as un_correo_por_revisada from correos_pendientes;
set role authenticated; set test.uid = '00000000-0000-0000-0000-00000000000b';
-- Cancelar una preventa ya revisada
select cancelar_preventa(:'f2', 'Falta documentación del cliente');
select estado = 'cancelada' as revisada_se_cancela from preventas where id = :'f2';
select count(*) = 1 as aviso_cancelada from notificaciones where tipo = 'preventa_cancelada' and preventa_id = :'f2';
-- Todo marcado como leído
select marcar_notificaciones_leidas(null);
select count(*) = 0 as nada_sin_leer from notificaciones_legibles where not leida;
-- Seguridad
select pg_temp.fallof('select notificar(''x'', ''x'', null, null, false)', 'permission denied');
select pg_temp.fallof('insert into notificaciones (tipo, titulo) values (''x'', ''x'')', 'permission denied');
select pg_temp.fallof('select * from correos_pendientes', 'permission denied');
select pg_temp.fallof('select * from config_notificaciones', 'permission denied');
select pg_temp.fallof('update notificaciones_leidas set usuario = usuario', 'permission denied');
reset role; set role anon;
select pg_temp.fallof('select * from notificaciones', 'permission denied');
select pg_temp.fallof('select marcar_revisada(gen_random_uuid())', 'permission denied');
select pg_temp.fallof('select devolver_preventa(gen_random_uuid(), ''x'')', 'permission denied');
\echo FLUJO BIEN
