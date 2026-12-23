\set ON_ERROR_STOP on
-- Se ejecuta después de preventas.test.sql (misma base, mismas personas).
create function pg_temp.fallo2(q text, parte text) returns void language plpgsql as $$
begin
  execute q;
  raise exception 'FALLO: debía fallar -> %', q;
exception when others then
  if sqlerrm like 'FALLO%' then raise; end if;
  if parte <> '' and sqlerrm not like '%' || parte || '%' then raise exception 'FALLO: mensaje inesperado "%" en %', sqlerrm, q; end if;
end $$;
grant execute on function pg_temp.fallo2(text, text) to authenticated;
set role authenticated;
set test.uid = '00000000-0000-0000-0000-00000000000a';

-- Un cliente en varias importadoras es un solo cliente
select guardar_cliente('{"nombre":"CLIENTE UNO","licencia_numero":"LS-77","licencia_vence":"2030-05-01","importadoras":["ALIMPORT","MERCOTEX"]}') as c1 \gset
select count(*) = 1 as un_solo_cliente from clientes where lower(nombre) = 'cliente uno';
select count(*) = 2 as dos_importadoras from cliente_importadoras where cliente_id = :c1;
-- Quitar una importadora
select guardar_cliente(jsonb_build_object('id', :c1, 'nombre', 'CLIENTE UNO', 'licencia_vence', '2030-05-01', 'importadoras', jsonb_build_array('ALIMPORT')));
select count(*) = 1 as quita_una from cliente_importadoras where cliente_id = :c1;
-- Cambiar el nombre, sin chocar con otro cliente
select guardar_cliente('{"nombre":"CLIENTE DOS"}') as c2 \gset
select pg_temp.fallo2(format('select guardar_cliente(jsonb_build_object(''id'', %s, ''nombre'', ''cliente uno''))', :c2), 'Ya existe');
select pg_temp.fallo2('select guardar_cliente(''{"nombre":" "}'')', 'nombre');
select guardar_cliente(jsonb_build_object('id', :c2, 'nombre', 'CLIENTE DOS B', 'licencia_vence', ''));
select licencia_vence is null as sin_fecha_guarda_null from clientes where id = :c2;

-- Estado de la licencia (se prueba como administrador; las personas no la llaman directamente)
reset role;
select estado_licencia(null, current_date) = 'sin_registro'
   and estado_licencia(current_date - 1, current_date) = 'vencida'
   and estado_licencia(current_date, current_date) = 'por_vencer'
   and estado_licencia(current_date + 30, current_date) = 'por_vencer'
   and estado_licencia(current_date + 31, current_date) = 'vigente' as estados_de_licencia;
set role authenticated; set test.uid = '00000000-0000-0000-0000-00000000000a';

-- Origen del producto
select pg_temp.fallo2('select registrar_producto(''Arroz'', '' '')', 'origen');
select registrar_producto('Arroz', 'Brasil') as pr \gset
select origen = 'Brasil' as origen_guardado from productos where id = :pr;
select registrar_producto('arroz', 'Otro país') = :pr as mismo_producto;
select origen = 'Brasil' as no_pisa_origen_existente from productos where id = :pr;
select poner_origen_producto(:pr, 'EE. UU.');
select origen = 'EE. UU.' as cambia_origen from productos where id = :pr;
select pg_temp.fallo2('select poner_origen_producto(-1, ''X'')', 'no existe');
-- Un producto que ya existía sin origen lo recibe
reset role;
select id_producto('Sin origen') as ps \gset
set role authenticated; set test.uid = '00000000-0000-0000-0000-00000000000a';
select origen is null as llega_sin_origen from productos where id = :ps;
select registrar_producto('Sin origen', 'México');
select origen = 'México' as se_completa from productos where id = :ps;

-- Seguridad
select pg_temp.fallo2('update clientes set licencia_vence = null', 'permission denied');
select pg_temp.fallo2('insert into cliente_importadoras values (1, 1)', 'permission denied');
select pg_temp.fallo2('select estado_licencia(null, current_date)', 'permission denied');
reset role; set role anon;
select pg_temp.fallo2('select * from cliente_importadoras', 'permission denied');
select pg_temp.fallo2('select guardar_cliente(''{"nombre":"X"}'')', 'permission denied');
select pg_temp.fallo2('select registrar_producto(''X'',''Y'')', 'permission denied');
\echo CLIENTES BIEN
