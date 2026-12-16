\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-000000000001', 'ana@x.com', null);
set test.uid = '00000000-0000-0000-0000-000000000001';
set role authenticated;
select guardar_envio('{"bl":"bl1","tipo":"comercial","naviera":"MSC","importadora":"Maprinter","nacionalizadora":"Q","cliente":"LORKIN","eta":"2026-12-20","contenedores":[{"numero":"SMLU4631763","producto":"Soda","marca":"Ritz"}]}') is not null as guardado;
select guardar_envio('{"bl":"bl2","tipo":"consignacion","naviera":"msc","importadora":"MAPRINTER","nacionalizadora":"q","cliente":"lorkin","eta":"2026-12-21","contenedores":[{"numero":"CMCU5580606","producto":"CLQ","marca":"X"}]}') is not null;
select count(*) = 1 as sin_variantes from importadoras;
-- pollo: pide corte
do $$ begin
  begin perform guardar_envio('{"bl":"bl4","tipo":"comercial","naviera":"M","importadora":"M","nacionalizadora":"Q","cliente":"L","eta":"2026-12-20","contenedores":[{"numero":"TGHU2905611","producto":"Pollo","marca":"x"}]}');
    raise exception 'FALLO: pollo sin corte'; exception when raise_exception then if sqlerrm like 'FALLO%' then raise; end if; end;
  perform guardar_envio('{"bl":"bl4","tipo":"comercial","naviera":"M","importadora":"M","nacionalizadora":"Q","cliente":"L","eta":"2026-12-20","contenedores":[{"numero":"TGHU2905611","producto":"pollo","marca":"x","corte":"cuartos"}]}');
  assert (select count(*) from cortes) = 4, 'el corte existente se reutiliza';
  assert (select count(*) from productos where lower(nombre) = 'pollo') = 1;
  begin perform guardar_envio('{"bl":"bl5","tipo":"otro","naviera":"M","importadora":"M","nacionalizadora":"Q","cliente":"L","eta":"2026-12-20","contenedores":[{"numero":"FCIU5589134","producto":"a","marca":"x"}]}');
    raise exception 'FALLO: tipo inválido'; exception when check_violation then null; end;
  perform renombrar_catalogo('marcas', (select id from marcas where nombre = 'x'), 'Marca X');
  perform activar_catalogo('productos', (select id from productos where nombre = 'a'), false);
  begin perform agregar_catalogo('perfiles', 'x'); raise exception 'FALLO: tabla ajena'; exception when raise_exception then if sqlerrm like 'FALLO%' then raise; end if; end;
end $$;
-- atomicidad: el segundo contenedor está repetido, no debe quedar el envío
do $$ begin
  perform guardar_envio('{"bl":"bl3","tipo":"comercial","naviera":"MSC","importadora":"M","nacionalizadora":"Q","cliente":"L","eta":"2026-12-20","contenedores":[{"numero":"TCLU8451201","producto":"a","marca":"x"},{"numero":"SMLU4631763","producto":"b","marca":"x"}]}');
  raise exception 'FALLO: aceptó un repetido';
exception when unique_violation then null; end $$;
select count(*) = 3 as atomico from envios;
do $$ declare v uuid; begin
  select id into v from contenedores where numero = 'SMLU4631763';
  begin perform marcar_listo(v, v || '/precita-a.pdf', v || '/factura-a.pdf'); raise exception 'FALLO: listo sin archivos';
  exception when raise_exception then if sqlerrm like 'FALLO%' then raise; end if; end;
  perform marcar_llegada(array[v]);
  insert into storage.objects values ('documentos', v || '/precita-a.pdf'), ('documentos', v || '/factura-a.pdf');
  perform marcar_listo(v, v || '/precita-a.pdf', v || '/factura-a.pdf');
  begin perform deshacer_estado(v, 'en_cuba'); raise exception 'FALLO: deshizo con estado viejo';
  exception when raise_exception then if sqlerrm like 'FALLO%' then raise; end if; end;
  perform deshacer_estado(v, 'listo');
  begin perform deshacer_estado(v, 'listo'); raise exception 'FALLO: segundo deshacer con pantalla vieja';
  exception when raise_exception then if sqlerrm like 'FALLO%' then raise; end if; end;
  assert (select estado from contenedores where id = v) = 'en_cuba', 'el segundo deshacer no debe bajar a enviado';
  assert (select llegada_en from contenedores where id = v) is not null, 'la fecha de llegada se conserva';
  assert (select estado from contenedores where id = v) = 'en_cuba';
  assert (select count(*) from historial_estados where contenedor_id = v) = 4;
  begin update contenedores set estado = 'listo'; raise exception 'FALLO: escritura directa';
  exception when insufficient_privilege then null; end;
end $$;
do $$ declare v uuid; e uuid; begin
  select id, envio_id into v, e from contenedores where numero = 'SMLU4631763';
  begin perform registrar_documento(e, v, 'permiso.pdf', e || '/a.pdf', 10); raise exception 'FALLO: registra sin archivo';
  exception when raise_exception then if sqlerrm like 'FALLO%' then raise; end if; end;
  insert into storage.objects values ('adjuntos', e || '/a.pdf');
  perform registrar_documento(e, v, 'permiso.pdf', e || '/a.pdf', 10);
  perform quitar_documento((select id from documentos), true);
  assert (select quitado from documentos_legibles);
end $$;
-- perfil: cada quien cambia solo su nombre, limpio y con límites
do $$ begin
  perform actualizar_mi_perfil('  María   Pérez ');
  assert (select nombre from perfiles) = 'María Pérez', 'nombre no se limpió';
  begin perform actualizar_mi_perfil(' a '); raise exception 'FALLO: nombre corto';
  exception when raise_exception then if sqlerrm like 'FALLO%' then raise; end if; end;
  begin perform actualizar_mi_perfil(repeat('x', 61)); raise exception 'FALLO: nombre largo';
  exception when raise_exception then if sqlerrm like 'FALLO%' then raise; end if; end;
  begin update perfiles set nombre = 'hack'; raise exception 'FALLO: escribe directo';
  exception when insufficient_privilege then null; end;
end $$;
select count(*) as filas_listado from listado_contenedores;
-- con segundo factor activado pero sin verificar: no ve nada
reset role; insert into auth.mfa_factors values ('00000000-0000-0000-0000-000000000001', 'verified'); set role authenticated;
select count(*) = 0 as sin_2fa_no_ve from listado_contenedores;
set test.aal = 'aal2';
select count(*) = 3 as con_2fa_ve from listado_contenedores;
reset role; update perfiles set activo = false; set role authenticated;
select count(*) = 0 as inactivo_no_ve from listado_contenedores;
do $$ begin perform marcar_llegada('{}'); raise exception 'FALLO'; exception when insufficient_privilege then null; end $$;
reset role; set role anon;
do $$ begin perform * from contenedores; raise exception 'FALLO: anónimo lee'; exception when insufficient_privilege then null; end $$;
\echo TODO BIEN
