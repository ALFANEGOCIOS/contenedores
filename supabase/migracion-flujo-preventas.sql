-- Flujo de preventas (En revisión → Revisada → Enviada) y centro de notificaciones.
-- Ejecutar DESPUÉS de migracion-preventas.sql, migracion-clientes.sql y migracion-documentos-preventa.sql. Va en una transacción.
begin;

-- ===== Flujo de preventas: En revisión → Revisada → Enviada, y centro de notificaciones =====
-- Requiere haber aplicado antes migracion-preventas.sql, migracion-clientes.sql y migracion-documentos-preventa.sql.
-- Solo agrega columnas, tablas y funciones; reemplaza cancelar_preventa y convertir_preventa y la vista preventas_legibles.
-- Los correos quedan armados pero APAGADOS (config_notificaciones.correo_activo = 'false').

-- 1. Nuevo estado «revisada»
do $$
declare c text;
begin
  for c in select conname from pg_constraint
    where conrelid = 'preventas'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%revision%' and pg_get_constraintdef(oid) like '%cancelada%'
      and pg_get_constraintdef(oid) not like '%envio_id%' and pg_get_constraintdef(oid) not like '%motivo%'
  loop
    execute format('alter table preventas drop constraint %I', c);
  end loop;
end $$;
alter table preventas add constraint preventas_estado_valido check (estado in ('revision', 'revisada', 'enviada', 'cancelada'));
alter table preventas
  add column revisada_por uuid references perfiles, add column revisada_en timestamptz,
  add column devuelta_por uuid references perfiles, add column devuelta_en timestamptz, add column devuelta_nota text;
alter table preventas add constraint revisada_completa check (estado <> 'revisada' or revisada_por is not null);

create or replace view preventas_legibles with (security_invoker = true) as
select v.id, v.tipo, v.bl, n.nombre as naviera, i.nombre as importadora, z.nombre as nacionalizadora, k.nombre as cliente, v.notas,
  v.estado, v.creado_por as creado_por_id, pc.nombre as creado_por, v.creado_en,
  v.deudas_ok, v.deudas_nota, pd.nombre as deudas_por, v.deudas_en,
  v.licencia_ok, v.licencia_nota, pl.nombre as licencia_por, v.licencia_en,
  pr.nombre as revisado_por, v.revisado_en, v.salida, v.eta, v.envio_id, v.motivo, px.nombre as cancelada_por, v.cancelada_en,
  prv.nombre as revisada_por, v.revisada_en, pdv.nombre as devuelta_por, v.devuelta_en, v.devuelta_nota
from preventas v
join navieras n on n.id = v.naviera_id join importadoras i on i.id = v.importadora_id
join nacionalizadoras z on z.id = v.nacionalizadora_id join clientes k on k.id = v.cliente_id
left join perfiles pc on pc.id = v.creado_por left join perfiles pd on pd.id = v.deudas_por
left join perfiles pl on pl.id = v.licencia_por left join perfiles pr on pr.id = v.revisado_por
left join perfiles px on px.id = v.cancelada_por
left join perfiles prv on prv.id = v.revisada_por left join perfiles pdv on pdv.id = v.devuelta_por;

-- 2. Notificaciones (las ve todo el equipo; cada persona tiene su propio «leído»)
create table notificaciones (
  id bigint generated always as identity primary key,
  tipo text not null,
  titulo text not null,
  detalle text,
  preventa_id uuid references preventas,
  creada_por uuid references perfiles,
  creada_en timestamptz not null default now()
);
create index on notificaciones (creada_en desc);
create table notificaciones_leidas (
  notificacion_id bigint not null references notificaciones on delete cascade,
  usuario uuid not null references perfiles on delete cascade,
  leida_en timestamptz not null default now(),
  primary key (notificacion_id, usuario)
);
alter table notificaciones enable row level security;
alter table notificaciones_leidas enable row level security;
revoke all on notificaciones, notificaciones_leidas from anon, authenticated;
grant select on notificaciones, notificaciones_leidas to authenticated;
create policy equipo_lee on notificaciones for select to authenticated using (es_equipo());
create policy lee_lo_mio on notificaciones_leidas for select to authenticated using (es_equipo() and usuario = auth.uid());

create view notificaciones_legibles with (security_invoker = true) as
select n.id, n.tipo, n.titulo, n.detalle, n.preventa_id, p.nombre as por, n.creada_en,
  exists (select 1 from notificaciones_leidas l where l.notificacion_id = n.id and l.usuario = auth.uid()) as leida
from notificaciones n left join perfiles p on p.id = n.creada_por;
grant select on notificaciones_legibles to authenticated;

-- 3. Correos: armados pero apagados. Mientras correo_activo sea 'false' no se guarda nada en correos_pendientes.
create table config_notificaciones (clave text primary key, valor text not null);
insert into config_notificaciones values ('correo_activo', 'false');
create table correos_pendientes (
  id bigint generated always as identity primary key,
  notificacion_id bigint not null references notificaciones on delete cascade,
  asunto text not null,
  cuerpo text not null,
  creado_en timestamptz not null default now(),
  enviado_en timestamptz,
  error text
);
create index on correos_pendientes (creado_en) where enviado_en is null;
alter table config_notificaciones enable row level security;
alter table correos_pendientes enable row level security;
revoke all on config_notificaciones, correos_pendientes from anon, authenticated;

-- Uso interno: crea una notificación para todo el equipo (quien la provoca ya la tiene como leída).
create function notificar(p_tipo text, p_titulo text, p_detalle text, p_preventa uuid, p_correo boolean) returns void language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  insert into notificaciones (tipo, titulo, detalle, preventa_id, creada_por) values (p_tipo, p_titulo, p_detalle, p_preventa, auth.uid()) returning id into v_id;
  if auth.uid() is not null then
    insert into notificaciones_leidas (notificacion_id, usuario) values (v_id, auth.uid()) on conflict do nothing;
  end if;
  if p_correo and exists (select 1 from config_notificaciones where clave = 'correo_activo' and valor = 'true') then
    insert into correos_pendientes (notificacion_id, asunto, cuerpo) values (v_id, p_titulo, coalesce(p_detalle, p_titulo));
  end if;
end $$;

create function etiqueta_preventa(p_id uuid) returns text language sql stable security definer set search_path = public as $$
  select k.nombre || coalesce(' · BL ' || v.bl, '') from preventas v join clientes k on k.id = v.cliente_id where v.id = p_id
$$;
revoke execute on function notificar(text, text, text, uuid, boolean), etiqueta_preventa(uuid) from public, anon, authenticated;

create function preventa_nueva_notifica() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform notificar('preventa_nueva', 'Nueva preventa por revisar', etiqueta_preventa(new.id) || '. Otra persona del equipo debe revisarla.', new.id, false);
  return new;
end $$;
create trigger preventa_nueva after insert on preventas for each row execute function preventa_nueva_notifica();
revoke execute on function preventa_nueva_notifica() from public, anon, authenticated;

create function marcar_notificaciones_leidas(p_ids bigint[]) returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_equipo();
  insert into notificaciones_leidas (notificacion_id, usuario)
    select id, auth.uid() from notificaciones where p_ids is null or id = any(p_ids)
  on conflict do nothing;
end $$;
revoke execute on function marcar_notificaciones_leidas(bigint[]) from public, anon;
grant execute on function marcar_notificaciones_leidas(bigint[]) to authenticated;

-- 4. Flujo: marcar como revisada, devolver a revisión, cancelar y pasar a Envíos
create function marcar_revisada(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare v preventas%rowtype; v_ver jsonb; v_nombre text;
begin
  perform exigir_equipo();
  select * into v from preventas where id = p_id for update;
  if not found then raise exception 'La preventa no existe'; end if;
  if v.estado <> 'revision' then raise exception 'Esta preventa ya no está en revisión'; end if;
  if v.creado_por = auth.uid() then raise exception 'Quien creó la preventa no puede darla por revisada. Debe hacerlo otra persona.'; end if;
  if v.deudas_ok is distinct from true then raise exception 'Falta dejar en orden la revisión de deudas del cliente'; end if;
  v_ver := verificar_preventa(p_id);
  if exists (select 1 from jsonb_array_elements(v_ver->'inhem') e where (e->>'ok')::boolean is not true) then
    raise exception 'Hay productos sin INHEM vigente';
  end if;
  if (v_ver->'licencia'->>'estado') not in ('vigente', 'por_vencer') then
    raise exception 'El cliente no tiene licencia sanitaria vigente. Actualízala en Catálogos, apartado Clientes';
  end if;
  if (v_ver->'acreditado'->>'ok')::boolean is not true then
    raise exception 'El cliente no está acreditado en esa importadora. Agrégalo en Catálogos, apartado Clientes';
  end if;
  if exists (select 1 from jsonb_array_elements(v_ver->'saldo') e where e->>'estado' = 'bloqueado') then
    raise exception 'El cliente no tiene contenedores suficientes en su demanda. Registra una demanda nueva';
  end if;
  update preventas set estado = 'revisada', revisada_por = auth.uid(), revisada_en = now(),
    devuelta_por = null, devuelta_en = null, devuelta_nota = null where id = p_id;
  select nombre into v_nombre from perfiles where id = auth.uid();
  perform notificar('preventa_revisada', 'Preventa revisada y lista para enviar',
    etiqueta_preventa(p_id) || '. Revisada por ' || coalesce(v_nombre, 'el equipo') || '.', p_id, true);
end $$;

create function devolver_preventa(p_id uuid, p_nota text) returns void language plpgsql security definer set search_path = public as $$
declare v_nota text := nullif(trim(p_nota), ''); v_nombre text;
begin
  perform exigir_equipo();
  if v_nota is null then raise exception 'Explica qué hay que corregir'; end if;
  update preventas set estado = 'revision', revisada_por = null, revisada_en = null,
    devuelta_por = auth.uid(), devuelta_en = now(), devuelta_nota = v_nota
  where id = p_id and estado = 'revisada';
  if not found then raise exception 'Esta preventa no está revisada'; end if;
  select nombre into v_nombre from perfiles where id = auth.uid();
  perform notificar('preventa_devuelta', 'Preventa devuelta a revisión',
    etiqueta_preventa(p_id) || '. ' || coalesce(v_nombre, 'Alguien del equipo') || ' pide corregir: ' || v_nota, p_id, false);
end $$;

create or replace function cancelar_preventa(p_id uuid, p_motivo text) returns void language plpgsql security definer set search_path = public as $$
declare v_nombre text;
begin
  perform exigir_equipo();
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo'; end if;
  update preventas set estado = 'cancelada', motivo = trim(p_motivo), cancelada_por = auth.uid(), cancelada_en = now()
  where id = p_id and estado in ('revision', 'revisada');
  if not found then raise exception 'Esta preventa ya no se puede cancelar'; end if;
  select nombre into v_nombre from perfiles where id = auth.uid();
  perform notificar('preventa_cancelada', 'Preventa cancelada',
    etiqueta_preventa(p_id) || '. Cancelada por ' || coalesce(v_nombre, 'el equipo') || ': ' || trim(p_motivo), p_id, false);
end $$;

create or replace function convertir_preventa(p_id uuid, p_salida date, p_eta date, p_bl text, p_numeros jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v preventas%rowtype; v_bl text; v_ver jsonb; v_envio uuid;
begin
  perform exigir_equipo();
  select * into v from preventas where id = p_id for update;
  if not found then raise exception 'La preventa no existe'; end if;
  if v.estado = 'revision' then raise exception 'Primero hay que marcar la preventa como revisada'; end if;
  if v.estado <> 'revisada' then raise exception 'Esta preventa ya no está pendiente de enviar'; end if;
  if v.deudas_ok is distinct from true then
    raise exception 'Falta dejar en orden la revisión de deudas del cliente';
  end if;
  if p_salida is null or p_eta is null then raise exception 'Indica la fecha de salida y la ETA a Cuba'; end if;
  if p_eta < p_salida then raise exception 'La ETA no puede ser anterior a la fecha de salida'; end if;
  perform pg_advisory_xact_lock(v.cliente_id); -- dos preventas del mismo cliente no gastan la misma demanda
  update preventa_contenedores pc set numero = upper(trim(n.value))
    from jsonb_each_text(coalesce(p_numeros, '{}'::jsonb)) n
    where pc.preventa_id = p_id and pc.id::text = n.key and coalesce(trim(n.value), '') <> '';
  if exists (select 1 from preventa_contenedores where preventa_id = p_id and numero is null) then
    raise exception 'Faltan números de contenedor';
  end if;
  v_bl := coalesce(nullif(upper(trim(p_bl)), ''), v.bl);
  if v_bl is null then raise exception 'Falta el número de BL'; end if;
  v_ver := verificar_preventa(p_id);
  if exists (select 1 from jsonb_array_elements(v_ver->'inhem') e where (e->>'ok')::boolean is not true) then
    raise exception 'Hay productos sin INHEM vigente';
  end if;
  if (v_ver->'licencia'->>'estado') not in ('vigente', 'por_vencer') then
    raise exception 'El cliente no tiene licencia sanitaria vigente. Actualízala en Catálogos, apartado Clientes';
  end if;
  if (v_ver->'acreditado'->>'ok')::boolean is not true then
    raise exception 'El cliente no está acreditado en esa importadora. Agrégalo en Catálogos, apartado Clientes';
  end if;
  if exists (select 1 from jsonb_array_elements(v_ver->'saldo') e where e->>'estado' = 'bloqueado') then
    raise exception 'El cliente no tiene contenedores suficientes en su demanda. Registra una demanda nueva';
  end if;
  v_envio := guardar_envio(jsonb_build_object(
    'bl', v_bl, 'tipo', v.tipo, 'eta', p_eta::text, 'notas', coalesce(v.notas, ''),
    'naviera', (select nombre from navieras where id = v.naviera_id),
    'importadora', (select nombre from importadoras where id = v.importadora_id),
    'nacionalizadora', (select nombre from nacionalizadoras where id = v.nacionalizadora_id),
    'cliente', (select nombre from clientes where id = v.cliente_id),
    'contenedores', (select jsonb_agg(jsonb_build_object('numero', pc.numero, 'producto', pr.nombre, 'marca', m.nombre, 'corte', ct.nombre) order by pc.numero)
      from preventa_contenedores pc join productos pr on pr.id = pc.producto_id join marcas m on m.id = pc.marca_id
      left join cortes ct on ct.id = pc.corte_id where pc.preventa_id = p_id)));
  insert into consumos_demanda (cliente_id, producto_id, cantidad, preventa_id)
    select v.cliente_id, producto_id, count(*), p_id from preventa_contenedores where preventa_id = p_id group by producto_id;
  -- El Packing List y demás documentos de la preventa pasan a los documentos del envío.
  insert into documentos (envio_id, nombre, path, tamano, subido_por, subido_en, quitado)
    select v_envio, nombre, path, tamano, subido_por, subido_en, quitado from preventa_documentos where preventa_id = p_id;
  update preventas set estado = 'enviada', bl = v_bl, salida = p_salida, eta = p_eta, envio_id = v_envio,
    revisado_por = auth.uid(), revisado_en = now() where id = p_id;
  perform notificar('preventa_enviada', 'Preventa pasada a Envíos', etiqueta_preventa(p_id) || '. Ya está en Envíos con el BL ' || v_bl || '.', p_id, false);
  return v_envio;
end $$;

revoke execute on function marcar_revisada(uuid), devolver_preventa(uuid, text) from public, anon;
grant execute on function marcar_revisada(uuid), devolver_preventa(uuid, text) to authenticated;

commit;
