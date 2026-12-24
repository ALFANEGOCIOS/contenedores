\set ON_ERROR_STOP on
-- Al final: avisos de los cambios de estado de los envíos. Luis crea el envío, Ana marca los cambios.
create function pg_temp.fallo5(q text, parte text) returns void language plpgsql as $$
begin
  execute q;
  raise exception 'FALLO: debía fallar -> %', q;
exception when others then
  if sqlerrm like 'FALLO%' then raise; end if;
  if parte <> '' and sqlerrm not like '%' || parte || '%' then raise exception 'FALLO: mensaje inesperado "%" en %', sqlerrm, q; end if;
end $$;
grant execute on function pg_temp.fallo5(text, text) to authenticated;
reset role; set role authenticated;
set test.uid = '00000000-0000-0000-0000-00000000000b'; -- Luis
select guardar_envio('{"bl":"BL-AV1","tipo":"comercial","naviera":"MSC","importadora":"ALIMPORT","nacionalizadora":"SLEO","cliente":"LA PALMA","eta":"2031-02-01",
  "contenedores":[{"numero":"AVUU1111111","producto":"Pollo","marca":"Marca X","corte":"Alitas"},{"numero":"AVUU2222222","producto":"Pollo","marca":"Marca X","corte":"Alitas"}]}') as av \gset
select count(*) = 0 as crear_envio_no_avisa from notificaciones where envio_id = :'av';
select string_agg(id::text, ',' order by numero) as cids from contenedores where envio_id = :'av' \gset
select (string_to_array(:'cids', ','))[1]::uuid as c1, (string_to_array(:'cids', ','))[2]::uuid as c2 \gset

set test.uid = '00000000-0000-0000-0000-00000000000a'; -- Ana
select marcar_llegada(array[:'c1'::uuid, :'c2'::uuid]);
select count(*) = 1 as un_aviso_por_bl from notificaciones where envio_id = :'av' and tipo = 'envio_llego';
select detalle = 'El envío de LA PALMA con el BL BL-AV1 llegó a Cuba. Lo marcó ' || (select nombre from perfiles where id = '00000000-0000-0000-0000-00000000000a') || '.' as dice_quien_y_cual
  from notificaciones where envio_id = :'av' and tipo = 'envio_llego';
select count(*) = 0 as ana_ya_lo_tiene_leido from notificaciones_legibles where envio_id = :'av' and not leida;
set test.uid = '00000000-0000-0000-0000-00000000000b';
select count(*) = 1 as luis_lo_ve_sin_leer from notificaciones_legibles where envio_id = :'av' and tipo = 'envio_llego' and not leida;
select marcar_notificaciones_leidas(null);

-- Listo para recoger, contenedor por contenedor: un solo aviso que se va completando
reset role;
insert into storage.objects values ('documentos', :'c1' || '/precita.pdf'), ('documentos', :'c1' || '/factura.pdf'), ('documentos', :'c2' || '/precita.pdf'), ('documentos', :'c2' || '/factura.pdf');
set role authenticated; set test.uid = '00000000-0000-0000-0000-00000000000a';
select marcar_listo(:'c1', :'c1' || '/precita.pdf', :'c1' || '/factura.pdf');
select detalle like '%está listo para recoger (1 de 2 contenedores). Lo marcó %' as aviso_parcial from notificaciones where envio_id = :'av' and tipo = 'envio_listo';
set test.uid = '00000000-0000-0000-0000-00000000000b';
select marcar_notificaciones_leidas(null);
set test.uid = '00000000-0000-0000-0000-00000000000a';
select marcar_listo(:'c2', :'c2' || '/precita.pdf', :'c2' || '/factura.pdf');
select count(*) = 1 and bool_and(detalle like '%está listo para recoger. Lo marcó %') as aviso_completo from notificaciones where envio_id = :'av' and tipo = 'envio_listo';
set test.uid = '00000000-0000-0000-0000-00000000000b';
select count(*) = 1 as al_completarse_vuelve_a_salir_nuevo from notificaciones_legibles where envio_id = :'av' and tipo = 'envio_listo' and not leida;

-- Deshacer también avisa, con quién lo hizo
set test.uid = '00000000-0000-0000-0000-00000000000b';
select deshacer_estado(:'c2', 'listo');
select detalle like '%volvió a «Llegó a Cuba». Lo deshizo %' as aviso_deshacer from notificaciones where envio_id = :'av' and tipo = 'envio_deshecho';
-- Otra persona distinta no se mezcla con el aviso anterior
set test.uid = '00000000-0000-0000-0000-00000000000a';
select deshacer_estado(:'c1', 'listo');
select count(*) = 2 as dos_personas_dos_avisos from notificaciones where envio_id = :'av' and tipo = 'envio_deshecho';
-- No se pueden crear avisos a mano
select pg_temp.fallo5('select avisar_cambio_estado()', 'permission denied');
select pg_temp.fallo5('update notificaciones set detalle = ''x''', 'permission denied');
reset role;
\echo AVISOS BIEN
