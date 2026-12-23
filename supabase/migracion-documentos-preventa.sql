-- Packing List de las preventas.
-- Ejecutar DESPUÉS de migracion-preventas.sql y migracion-clientes.sql. Va en una transacción.
begin;
-- ===== Packing List y demás documentos de una preventa =====
-- Solo agrega una tabla y funciones; reemplaza convertir_preventa para que, al pasar a envío, los documentos pasen con ella.
-- Requiere haber aplicado antes migracion-preventas.sql y migracion-clientes.sql.

create table preventa_documentos (
  id uuid primary key default gen_random_uuid(),
  preventa_id uuid not null references preventas,
  nombre text not null,
  path text not null unique,
  tamano bigint not null,
  subido_por uuid default auth.uid() references perfiles,
  subido_en timestamptz not null default now(),
  quitado boolean not null default false
);
create index on preventa_documentos (preventa_id);
alter table preventa_documentos enable row level security;
create policy equipo_lee on preventa_documentos for select to authenticated using (es_equipo());
revoke all on preventa_documentos from anon;
revoke insert, update, delete, truncate on preventa_documentos from authenticated;
grant select on preventa_documentos to authenticated;

create view preventa_documentos_legibles with (security_invoker = true) as
select d.id, d.preventa_id, d.nombre, d.path, d.tamano, p.nombre as subido_por, d.subido_en, d.quitado
from preventa_documentos d left join perfiles p on p.id = d.subido_por;
revoke all on preventa_documentos_legibles from anon;
grant select on preventa_documentos_legibles to authenticated;

-- Los archivos van al almacén «adjuntos», en la carpeta preventas/<id de la preventa>/.
create function registrar_documento_preventa(p_preventa uuid, p_nombre text, p_path text, p_tamano bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_estado text;
begin
  perform exigir_equipo();
  select estado into v_estado from preventas where id = p_preventa;
  if v_estado is null then raise exception 'La preventa no existe'; end if;
  if v_estado <> 'revision' then raise exception 'Esta preventa ya no admite documentos nuevos'; end if;
  if p_path not like 'preventas/' || p_preventa::text || '/%'
     or not exists (select 1 from storage.objects where bucket_id = 'adjuntos' and name = p_path) then
    raise exception 'El archivo no llegó a subirse';
  end if;
  insert into preventa_documentos (preventa_id, nombre, path, tamano) values (p_preventa, p_nombre, p_path, p_tamano);
end $$;

create function quitar_documento_preventa(p_id uuid, p_quitado boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_equipo();
  update preventa_documentos set quitado = p_quitado
  where id = p_id and exists (select 1 from preventas where id = preventa_id and estado = 'revision');
  if not found then raise exception 'No se puede cambiar: la preventa ya no está en revisión'; end if;
end $$;

revoke execute on function registrar_documento_preventa(uuid, text, text, bigint), quitar_documento_preventa(uuid, boolean) from public, anon;
grant execute on function registrar_documento_preventa(uuid, text, text, bigint), quitar_documento_preventa(uuid, boolean) to authenticated;

-- «Listo para enviar»: igual que antes, y además los documentos de la preventa pasan al envío.
create or replace function convertir_preventa(p_id uuid, p_salida date, p_eta date, p_bl text, p_numeros jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v preventas%rowtype; v_bl text; v_ver jsonb; v_envio uuid;
begin
  perform exigir_equipo();
  select * into v from preventas where id = p_id for update;
  if not found then raise exception 'La preventa no existe'; end if;
  if v.estado <> 'revision' then raise exception 'Esta preventa ya no está en revisión'; end if;
  if v.creado_por = auth.uid() then raise exception 'Quien creó la preventa no puede darla por lista. Debe hacerlo otra persona.'; end if;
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
  return v_envio;
end $$;



commit;
