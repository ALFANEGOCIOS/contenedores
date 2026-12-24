\set ON_ERROR_STOP on
-- Al final: con el ajuste apagado (como queda por defecto) quien crea la preventa también puede revisarla.
create function pg_temp.fallo4(q text, parte text) returns void language plpgsql as $$
begin
  execute q;
  raise exception 'FALLO: debía fallar -> %', q;
exception when others then
  if sqlerrm like 'FALLO%' then raise; end if;
  if parte <> '' and sqlerrm not like '%' || parte || '%' then raise exception 'FALLO: mensaje inesperado "%" en %', sqlerrm, q; end if;
end $$;
grant execute on function pg_temp.fallo4(text, text) to authenticated;
reset role;
select valor = 'true' as ajuste_activo_en_las_pruebas from ajustes where clave = 'revisor_distinto';
set role authenticated; set test.uid = '00000000-0000-0000-0000-00000000000a'; -- Ana
select guardar_preventa('{"tipo":"comercial","naviera":"CMA CGM","importadora":"ALIMPORT","nacionalizadora":"SLEO","cliente":"LA PALMA","bl":"BL-A1",
  "contenedores":[{"numero":"AAAU1111111","producto":"Pollo","marca":"Marca X","corte":"Alitas"}]}') as a1 \gset
select pg_temp.fallo4(format('select revisar_preventa(%L, ''deudas'', true, null)', :'a1'), 'no puede revisarla');
reset role;
update ajustes set valor = 'false' where clave = 'revisor_distinto';
set role authenticated; set test.uid = '00000000-0000-0000-0000-00000000000a';
select revisar_preventa(:'a1', 'deudas', true, null);
select marcar_revisada(:'a1');
select estado = 'revisada' and revisada_por = creado_por as creadora_la_revisa from preventas where id = :'a1';
select pg_temp.fallo4('select revisor_distinto()', 'permission denied');
select pg_temp.fallo4('update ajustes set valor = ''true''', 'permission denied');
reset role; set role anon;
select pg_temp.fallo4('select * from ajustes', 'permission denied');
\echo AJUSTE BIEN
