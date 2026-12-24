\set ON_ERROR_STOP on
-- Se ejecuta sobre un esquema nuevo (tests/supabase-falso.sql + supabase/esquema.sql), con dos personas: Ana crea, Luis revisa.
insert into auth.users values ('00000000-0000-0000-0000-00000000000a', 'ana@x.com', null), ('00000000-0000-0000-0000-00000000000b', 'luis@x.com', null);
create function pg_temp.fallo(q text, parte text) returns void language plpgsql as $$
begin
  execute q;
  raise exception 'FALLO: debía fallar -> %', q;
exception when others then
  if sqlerrm like 'FALLO%' then raise; end if;
  if parte <> '' and sqlerrm not like '%' || parte || '%' then raise exception 'FALLO: mensaje inesperado "%" en %', sqlerrm, q; end if;
end $$;
grant execute on function pg_temp.fallo(text, text) to authenticated;
-- Estas pruebas cubren la regla estricta (revisor distinto); el ajuste se prueba en ajuste.test.sql
update ajustes set valor = 'true' where clave = 'revisor_distinto';
set role authenticated;

set test.uid = '00000000-0000-0000-0000-00000000000a'; -- Ana
select agregar_demanda('LA PALMA', 'Pollo', 8, 'orden inicial');
select guardar_preventa('{"tipo":"consignacion","naviera":"CMA CGM","importadora":"ALIMPORT","nacionalizadora":"SLEO","cliente":"la palma",
  "contenedores":[{"producto":"pollo","marca":"Marca X","corte":"Cuartos"},{"producto":"Pollo","marca":"marca x","corte":"Muslos"}]}') as p1 \gset
select count(*) = 1 as sin_variantes_de_cliente from clientes;
select (verificar_preventa(:'p1')->'inhem'->0->>'ok')::boolean = false as sin_inhem_no_pasa;
select verificar_preventa(:'p1')->'saldo'->0->>'estado' = 'ok' as saldo_ok_con_8;
select pg_temp.fallo(format('select revisar_preventa(%L, ''deudas'', true, null)', :'p1'), 'no puede revisarla');
select pg_temp.fallo(format('select marcar_revisada(%L)', :'p1'), 'no puede darla por revisada');
select pg_temp.fallo('select guardar_preventa(''{"tipo":"comercial","naviera":"M","importadora":"M","nacionalizadora":"Q","cliente":"C","contenedores":[{"producto":"Pollo","marca":"x"}]}'')', 'corte');

set test.uid = '00000000-0000-0000-0000-00000000000b'; -- Luis
select pg_temp.fallo(format('select revisar_preventa(%L, ''deudas'', false, null)', :'p1'), 'Explica');
select revisar_preventa(:'p1', 'deudas', true, 'sin deudas');
select revisar_preventa(:'p1', 'licencia', true, null);
select jsonb_object_agg(id, 'AAAU111111' || n) as nums from (select id, row_number() over (order by id) n from preventa_contenedores) t \gset
select pg_temp.fallo(format('select marcar_revisada(%L)', :'p1'), 'INHEM');
-- INHEM propio del producto (sin marca)
select guardar_inhem('{"producto":"Pollo","marca":"","titular":"propio","registrado_en":"2025-01-10","numero":"R-1"}');
select (verificar_preventa(:'p1')->'inhem'->0->>'ok')::boolean as inhem_ok_ahora;
-- Licencia sanitaria y acreditación del cliente se comprueban solas
select verificar_preventa(:'p1')->'licencia'->>'estado' = 'sin_registro' as licencia_sin_registro;
select (verificar_preventa(:'p1')->'acreditado'->>'ok')::boolean = false as sin_acreditar;
select pg_temp.fallo(format('select marcar_revisada(%L)', :'p1'), 'licencia sanitaria');
select guardar_cliente('{"nombre":"la palma","licencia_numero":"LS-1","licencia_vence":"2099-01-01","importadoras":["MERCOTEX"]}');
select pg_temp.fallo(format('select marcar_revisada(%L)', :'p1'), 'acreditado');
select guardar_cliente('{"nombre":"la palma","licencia_numero":"LS-1","licencia_vence":"2099-01-01","importadoras":["MERCOTEX","ALIMPORT"]}');
select (verificar_preventa(:'p1')->'acreditado'->>'ok')::boolean as acreditado_ok;
-- Packing List: se sube a la preventa y pasa al envío al convertirla
select pg_temp.fallo(format('select registrar_documento_preventa(%L, ''packing.pdf'', ''preventas/%s/a.pdf'', 10)', :'p1', :'p1'), 'no llegó a subirse');
insert into storage.objects values ('adjuntos', 'preventas/' || :'p1' || '/a.pdf'), ('adjuntos', 'preventas/' || :'p1' || '/b.pdf');
select pg_temp.fallo(format('select registrar_documento_preventa(%L, ''x.pdf'', ''otra/%s/a.pdf'', 10)', :'p1', :'p1'), 'no llegó a subirse');
select registrar_documento_preventa(:'p1', 'packing.pdf', 'preventas/' || :'p1' || '/a.pdf', 10);
select registrar_documento_preventa(:'p1', 'otro.pdf', 'preventas/' || :'p1' || '/b.pdf', 20);
select id as doc_b from preventa_documentos where nombre = 'otro.pdf' \gset
select quitar_documento_preventa(:'doc_b', true);
select (select count(*) from preventa_documentos_legibles where preventa_id = :'p1') = 2 as dos_documentos_en_la_preventa;
-- Marcada como revisada: queda bloqueada y recién ahora se puede pasar a Envíos
select marcar_revisada(:'p1');
select estado = 'revisada' and revisada_por is not null as p1_revisada from preventas where id = :'p1';
select pg_temp.fallo(format('select registrar_documento_preventa(%L, ''z.pdf'', ''preventas/%s/a.pdf'', 10)', :'p1', :'p1'), 'ya no admite');
select pg_temp.fallo(format('select convertir_preventa(%L, current_date, current_date + 20, ''BL-1'', ''{}'')', :'p1'), 'Faltan números');
select pg_temp.fallo(format('select convertir_preventa(%L, current_date, current_date + 20, null, %L)', :'p1', :'nums'), 'Falta el número de BL');
select pg_temp.fallo(format('select convertir_preventa(%L, current_date + 5, current_date, ''BL-1'', %L)', :'p1', :'nums'), 'anterior');
select convertir_preventa(:'p1', current_date, current_date + 20, 'bl-1', :'nums') as envio1 \gset
select count(*) = 2 as envio_con_2_contenedores from contenedores where envio_id = :'envio1';
select count(*) = 2 and count(*) filter (where quitado) = 1 as documentos_pasan_al_envio from documentos where envio_id = :'envio1';
select pg_temp.fallo(format('select registrar_documento_preventa(%L, ''tarde.pdf'', ''preventas/%s/a.pdf'', 10)', :'p1', :'p1'), 'ya no admite');
select pg_temp.fallo(format('select quitar_documento_preventa(%L, false)', :'doc_b'), 'ya no está en revisión');
select (select restante from saldo_demandas) = 6 as restan_6;
select (estado = 'enviada' and revisado_por is not null and envio_id = :'envio1' and bl = 'BL-1') as preventa_enviada from preventas where id = :'p1';
select pg_temp.fallo(format('select convertir_preventa(%L, current_date, current_date + 20, ''BL-1'', %L)', :'p1', :'nums'), 'ya no está pendiente');
select pg_temp.fallo(format('select guardar_preventa(jsonb_build_object(''id'', %L, ''tipo'', ''comercial'', ''naviera'', ''M'', ''importadora'', ''M'', ''nacionalizadora'', ''Q'', ''cliente'', ''C'', ''contenedores'', jsonb_build_array(jsonb_build_object(''producto'', ''a'', ''marca'', ''b''))))', :'p1'), 'ya no se puede editar');

-- Segunda preventa: de 1 contenedor quedarían 5 → alerta roja, pero pasa
set test.uid = '00000000-0000-0000-0000-00000000000a';
select guardar_preventa('{"tipo":"comercial","naviera":"CMA CGM","importadora":"ALIMPORT","nacionalizadora":"SLEO","cliente":"LA PALMA","bl":"BL-2",
  "contenedores":[{"numero":"BBBU2222222","producto":"Pollo","marca":"Marca X","corte":"Alitas"}]}') as p2 \gset
select verificar_preventa(:'p2')->'saldo'->0->>'estado' = 'alerta' as alerta_con_6_y_1;
set test.uid = '00000000-0000-0000-0000-00000000000b';
select revisar_preventa(:'p2', 'deudas', true, null), revisar_preventa(:'p2', 'licencia', true, null);
select marcar_revisada(:'p2');
select convertir_preventa(:'p2', current_date, current_date + 20, null, '{}') is not null as pasa_con_alerta;
select (select restante from saldo_demandas) = 5 as restan_5;

-- Tercera: ya restan 5 → bloqueada hasta nueva demanda
set test.uid = '00000000-0000-0000-0000-00000000000a';
select guardar_preventa('{"tipo":"comercial","naviera":"CMA CGM","importadora":"ALIMPORT","nacionalizadora":"SLEO","cliente":"LA PALMA","bl":"BL-3",
  "contenedores":[{"numero":"CCCU3333333","producto":"Pollo","marca":"Marca X","corte":"Alitas"}]}') as p3 \gset
select verificar_preventa(:'p3')->'saldo'->0->>'estado' = 'bloqueado' as bloqueada_con_5;
set test.uid = '00000000-0000-0000-0000-00000000000b';
select revisar_preventa(:'p3', 'deudas', true, null), revisar_preventa(:'p3', 'licencia', true, null);
select pg_temp.fallo(format('select marcar_revisada(%L)', :'p3'), 'contenedores suficientes');
set test.uid = '00000000-0000-0000-0000-00000000000a';
select agregar_demanda('LA PALMA', 'Pollo', 10, 'nueva demanda');
set test.uid = '00000000-0000-0000-0000-00000000000b';
select marcar_revisada(:'p3');
select convertir_preventa(:'p3', current_date, current_date + 20, null, '{}') is not null as pasa_con_nueva_demanda;
select (select restante from saldo_demandas) = 14 as restan_14;

-- Editar reinicia las revisiones a mano; cancelar exige motivo
set test.uid = '00000000-0000-0000-0000-00000000000a';
select guardar_preventa('{"tipo":"comercial","naviera":"M","importadora":"ALIMPORT","nacionalizadora":"Q","cliente":"OTRO","contenedores":[{"producto":"Aceite","marca":"Z"}]}') as p4 \gset
set test.uid = '00000000-0000-0000-0000-00000000000b';
select revisar_preventa(:'p4', 'deudas', true, null);
select pg_temp.fallo(format('select cancelar_preventa(%L, '' '')', :'p4'), 'motivo');
set test.uid = '00000000-0000-0000-0000-00000000000a';
select guardar_preventa(jsonb_build_object('id', :'p4', 'tipo', 'comercial', 'naviera', 'M', 'importadora', 'ALIMPORT', 'nacionalizadora', 'Q', 'cliente', 'OTRO',
  'contenedores', jsonb_build_array(jsonb_build_object('id', (select id from preventa_contenedores where preventa_id = :'p4'), 'producto', 'Aceite', 'marca', 'Z')))) = :'p4'::uuid as edita;
select deudas_ok is null as edicion_reinicia from preventas where id = :'p4';
select cancelar_preventa(:'p4', 'Cliente desistió');
select estado = 'cancelada' as cancelada from preventas where id = :'p4';
select pg_temp.fallo(format('select cancelar_preventa(%L, ''otra vez'')', :'p4'), 'ya no se puede cancelar');

-- Sin demanda registrada: bloqueado (restante 0)
select guardar_preventa('{"tipo":"comercial","naviera":"M","importadora":"ALIMPORT","nacionalizadora":"Q","cliente":"SIN DEMANDA","contenedores":[{"producto":"Aceite","marca":"Z"}]}') as p5 \gset
select verificar_preventa(:'p5')->'saldo'->0->>'estado' = 'bloqueado' as sin_demanda_bloquea;

-- INHEM: vence a los 5 años; el de una importadora solo sirve para esa importadora
select guardar_inhem('{"producto":"Aceite","marca":"Z","titular":"importadora","importadora":"MERCOTEX","registrado_en":"2025-06-01"}');
select (verificar_preventa(:'p5')->'inhem'->0->>'ok')::boolean = false as inhem_de_otra_importadora_no_sirve;
select guardar_inhem('{"producto":"Aceite","marca":"","titular":"propio","registrado_en":"2000-01-01"}');
select (verificar_preventa(:'p5')->'inhem'->0->>'ok')::boolean = false as inhem_vencido_no_sirve;
select (vence_en = registrado_en + interval '5 years' and not vigente) as vence_a_los_5_anos from inhem_legibles where registrado_en = '2000-01-01';
select pg_temp.fallo('select guardar_inhem(''{"producto":"Aceite","titular":"importadora","importadora":"","registrado_en":"2025-06-01"}'')', 'Falta');

-- Escritura directa y anónimo
select pg_temp.fallo('update preventas set estado = ''enviada''', 'permission denied');
select pg_temp.fallo('insert into demandas (cliente_id, producto_id, cantidad) values (1, 1, 99)', 'permission denied');
reset role; set role anon;
select pg_temp.fallo('select * from preventas', 'permission denied');
select pg_temp.fallo('select * from preventa_documentos', 'permission denied');
select pg_temp.fallo('select verificar_preventa(gen_random_uuid())', 'permission denied');
\echo PREVENTAS BIEN
