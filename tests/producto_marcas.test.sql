\set ON_ERROR_STOP on
-- Se ejecuta después de clientes.test.sql (misma base, mismas personas).
create function pg_temp.fallo3(q text, parte text) returns void language plpgsql as $$
begin
  execute q;
  raise exception 'FALLO: debía fallar -> %', q;
exception when others then
  if sqlerrm like 'FALLO%' then raise; end if;
  if parte <> '' and sqlerrm not like '%' || parte || '%' then raise exception 'FALLO: mensaje inesperado "%" en %', sqlerrm, q; end if;
end $$;
grant execute on function pg_temp.fallo3(text, text) to authenticated;
set role authenticated;
set test.uid = '00000000-0000-0000-0000-00000000000a';

select registrar_producto('Arroz', 'Vietnam') as arroz \gset
select registrar_producto('Azúcar', 'Brasil') as azucar \gset
select agregar_marca_producto(:arroz, 'Marca Arroz Uno');
select agregar_marca_producto(:arroz, 'marca arroz uno');   -- repetida: no duplica
select agregar_marca_producto(:azucar, 'Marca Arroz Uno');  -- una misma marca puede servir a dos productos
select count(*) = 1 as sin_duplicar from producto_marcas where producto_id = :arroz;
select count(*) = 1 as una_sola_marca from marcas where lower(nombre) = 'marca arroz uno';
select count(*) = 1 as azucar_la_comparte from producto_marcas where producto_id = :azucar;

-- Quitar la marca de un producto no la borra
select quitar_marca_producto(:azucar, (select id from marcas where lower(nombre) = 'marca arroz uno'));
select count(*) = 0 as quitada from producto_marcas where producto_id = :azucar;
select count(*) = 1 as marca_sigue from marcas where lower(nombre) = 'marca arroz uno';

-- Guardar un envío liga solo su marca a su producto
select guardar_envio('{"bl":"BLPM1","tipo":"comercial","naviera":"MSC","importadora":"ALIMPORT","nacionalizadora":"SLEO","cliente":"CLIENTE UNO","eta":"2031-01-10","notas":"","contenedores":[{"numero":"ABCU1234565","producto":"Arroz","marca":"Marca Nueva","corte":""}]}');
select count(*) = 1 as envio_liga_marca from producto_marcas pm join productos p on p.id = pm.producto_id join marcas m on m.id = pm.marca_id
  where p.nombre = 'Arroz' and m.nombre = 'Marca Nueva';

select pg_temp.fallo3('select agregar_marca_producto(99999, ''X'')', 'no existe');
select pg_temp.fallo3(format('select agregar_marca_producto(%s, '' '')', :arroz), '');

set role authenticated;
select pg_temp.fallo3('insert into producto_marcas values (1, 1)', 'permission denied');
select pg_temp.fallo3('delete from producto_marcas', 'permission denied');
reset role; set role anon;
select pg_temp.fallo3('select * from producto_marcas', 'permission denied');
select pg_temp.fallo3('select agregar_marca_producto(1, ''X'')', 'permission denied');
\echo MARCAS BIEN
