-- Clientes con licencia e importadoras acreditadas, origen de productos.
-- Ejecutar DESPUÉS de migracion-preventas.sql. Va en una transacción: si algo falla, no queda nada a medias.
begin;
-- ===== Clientes con licencia sanitaria e importadoras acreditadas; origen de los productos =====
-- Solo agrega columnas opcionales, una tabla y funciones. Reemplaza verificar_preventa y convertir_preventa (de la migración de preventas).
-- Requiere haber aplicado antes migracion-preventas.sql.

alter table clientes add column if not exists licencia_numero text;
alter table clientes add column if not exists licencia_vence date;
-- País de origen del producto (lo pide la importadora). Vacío en los productos que ya existían hasta que se complete.
alter table productos add column if not exists origen text;

-- En qué importadoras está acreditado cada cliente.
create table cliente_importadoras (
  cliente_id bigint not null references clientes on delete cascade,
  importadora_id bigint not null references importadoras on delete cascade,
  creado_en timestamptz not null default now(),
  primary key (cliente_id, importadora_id)
);
create index on cliente_importadoras (importadora_id);
alter table cliente_importadoras enable row level security;
create policy equipo_lee on cliente_importadoras for select to authenticated using (es_equipo());
revoke all on cliente_importadoras from anon;
revoke insert, update, delete, truncate on cliente_importadoras from authenticated;
grant select on cliente_importadoras to authenticated;

-- Crea o edita un cliente: nombre, licencia sanitaria (número y vencimiento) e importadoras donde está acreditado.
-- p = {id?, nombre, licencia_numero, licencia_vence, importadoras: [nombres]}
create function guardar_cliente(p jsonb) returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_id bigint := nullif(p->>'id', '')::bigint;
  v_nombre text := trim(p->>'nombre');
  v_vence date := nullif(trim(p->>'licencia_vence'), '')::date;
  v_imp text; v_quedan bigint[] := '{}'; v_iid bigint;
begin
  perform exigir_equipo();
  if coalesce(v_nombre, '') = '' then raise exception 'Escribe el nombre del cliente'; end if;
  if v_id is null then
    v_id := id_catalogo('clientes', v_nombre);
  else
    if exists (select 1 from clientes where lower(nombre) = lower(v_nombre) and id <> v_id) then
      raise exception 'Ya existe otro cliente con ese nombre';
    end if;
    update clientes set nombre = v_nombre where id = v_id;
    if not found then raise exception 'El cliente no existe'; end if;
  end if;
  update clientes set licencia_numero = nullif(trim(p->>'licencia_numero'), ''), licencia_vence = v_vence where id = v_id;
  for v_imp in select jsonb_array_elements_text(coalesce(p->'importadoras', '[]'::jsonb)) loop
    v_iid := id_catalogo('importadoras', v_imp);
    v_quedan := v_quedan || v_iid;
    insert into cliente_importadoras (cliente_id, importadora_id) values (v_id, v_iid) on conflict do nothing;
  end loop;
  delete from cliente_importadoras where cliente_id = v_id and not (importadora_id = any(v_quedan));
  return v_id;
end $$;

-- Producto con su origen. Si el producto es nuevo lo crea; si ya existía sin origen, se lo pone.
create function registrar_producto(p_nombre text, p_origen text) returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  perform exigir_equipo();
  if coalesce(trim(p_origen), '') = '' then raise exception 'Indica el país de origen del producto'; end if;
  v_id := id_producto(p_nombre);
  update productos set origen = trim(p_origen) where id = v_id and coalesce(origen, '') = '';
  return v_id;
end $$;

create function poner_origen_producto(p_id bigint, p_origen text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_equipo();
  if coalesce(trim(p_origen), '') = '' then raise exception 'Indica el país de origen del producto'; end if;
  update productos set origen = trim(p_origen) where id = p_id;
  if not found then raise exception 'El producto no existe'; end if;
end $$;

-- Estado de la licencia sanitaria: sin_registro | vencida | por_vencer (30 días o menos) | vigente
create function estado_licencia(p_vence date, p_hoy date) returns text language sql immutable as $$
  select case when p_vence is null then 'sin_registro' when p_vence < p_hoy then 'vencida'
              when p_vence - p_hoy <= 30 then 'por_vencer' else 'vigente' end
$$;

-- Verificaciones automáticas: INHEM, saldo de demanda, licencia sanitaria del cliente y acreditación en la importadora.
create or replace function verificar_preventa(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_imp bigint; v_cli bigint; v_inhem jsonb; v_saldo jsonb; v_lic jsonb; v_acr jsonb;
  hoy date := (now() at time zone 'America/Havana')::date;
begin
  perform exigir_equipo();
  select importadora_id, cliente_id into v_imp, v_cli from preventas where id = p_id;
  if not found then raise exception 'La preventa no existe'; end if;
  select coalesce(jsonb_agg(x order by x->>'producto', x->>'marca'), '[]') into v_inhem from (
    select jsonb_build_object('producto', pr.nombre, 'marca', m.nombre, 'ok', exists (
      select 1 from inhem_registros r
      where r.activo and r.producto_id = g.producto_id and (r.marca_id is null or r.marca_id = g.marca_id)
        and (r.registrado_en + interval '5 years')::date >= hoy
        and (r.titular = 'propio' or r.importadora_id = v_imp))) as x
    from (select distinct producto_id, marca_id from preventa_contenedores where preventa_id = p_id) g
    join productos pr on pr.id = g.producto_id join marcas m on m.id = g.marca_id) t;
  select coalesce(jsonb_agg(x order by x->>'producto'), '[]') into v_saldo from (
    select jsonb_build_object('producto', pr.nombre, 'solicitados', g.n, 'restante', coalesce(s.restante, 0),
      'estado', estado_saldo(coalesce(s.restante, 0), g.n)) as x
    from (select producto_id, count(*)::int as n from preventa_contenedores where preventa_id = p_id group by 1) g
    join productos pr on pr.id = g.producto_id
    left join saldo_demandas s on s.cliente_id = v_cli and s.producto_id = g.producto_id) t;
  select jsonb_build_object('estado', estado_licencia(c.licencia_vence, hoy), 'vence', c.licencia_vence, 'numero', coalesce(c.licencia_numero, ''))
    into v_lic from clientes c where c.id = v_cli;
  select jsonb_build_object('ok', exists (select 1 from cliente_importadoras ci where ci.cliente_id = v_cli and ci.importadora_id = v_imp),
    'importadora', (select nombre from importadoras where id = v_imp),
    'importadoras', coalesce((select jsonb_agg(i.nombre order by i.nombre) from cliente_importadoras ci join importadoras i on i.id = ci.importadora_id
      where ci.cliente_id = v_cli), '[]'::jsonb)) into v_acr;
  return jsonb_build_object('inhem', v_inhem, 'saldo', v_saldo, 'licencia', v_lic, 'acreditado', v_acr);
end $$;

-- «Listo para enviar»: igual que antes, pero la licencia y la acreditación se comprueban solas.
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
  update preventas set estado = 'enviada', bl = v_bl, salida = p_salida, eta = p_eta, envio_id = v_envio,
    revisado_por = auth.uid(), revisado_en = now() where id = p_id;
  return v_envio;
end $$;


revoke execute on function guardar_cliente(jsonb), registrar_producto(text, text), poner_origen_producto(bigint, text), estado_licencia(date, date) from public, anon;
grant execute on function guardar_cliente(jsonb), registrar_producto(text, text), poner_origen_producto(bigint, text) to authenticated;

commit;
