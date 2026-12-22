-- Para una base que ya tiene el esquema anterior. Solo AÑADE tablas, vistas y funciones nuevas:
-- no modifica ni borra nada existente, y va en una transacción (si algo falla, no queda nada a medias).
-- La app que ya tienes desplegada sigue funcionando igual si la ejecutas antes de actualizarla.
begin;

-- ===== Preventas, INHEM y demandas =====
-- Todo lo de aquí es nuevo: no modifica ninguna tabla, vista ni función que ya exista.

-- Productos registrados en INHEM. Duran 5 años desde la fecha de registro.
-- Sin marca = vale para cualquier marca. Titular «importadora» = se usa el INHEM de esa importadora.
create table inhem_registros (
  id bigint generated always as identity primary key,
  producto_id bigint not null references productos,
  marca_id bigint references marcas,
  titular text not null check (titular in ('propio', 'importadora')),
  importadora_id bigint references importadoras,
  numero text,
  registrado_en date not null,
  activo boolean not null default true,
  creado_por uuid default auth.uid() references perfiles,
  creado_en timestamptz not null default now(),
  constraint titular_coherente check ((titular = 'importadora') = (importadora_id is not null))
);
create index on inhem_registros (producto_id);

-- Demandas: contenedores que el cliente tiene disponibles por producto. Se descuentan al pasar una preventa a envío.
create table demandas (
  id bigint generated always as identity primary key,
  cliente_id bigint not null references clientes,
  producto_id bigint not null references productos,
  cantidad integer not null check (cantidad > 0),
  nota text,
  activo boolean not null default true,
  creado_por uuid default auth.uid() references perfiles,
  creado_en timestamptz not null default now()
);
create index on demandas (cliente_id, producto_id);

create table preventas (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('comercial', 'consignacion')),
  bl text,
  naviera_id bigint not null references navieras,
  importadora_id bigint not null references importadoras,
  nacionalizadora_id bigint not null references nacionalizadoras,
  cliente_id bigint not null references clientes,
  notas text,
  estado text not null default 'revision' check (estado in ('revision', 'enviada', 'cancelada')),
  creado_por uuid not null default auth.uid() references perfiles,
  creado_en timestamptz not null default now(),
  -- revisiones a mano: null = pendiente, true = en orden, false = con problema
  deudas_ok boolean, deudas_nota text, deudas_por uuid references perfiles, deudas_en timestamptz,
  licencia_ok boolean, licencia_nota text, licencia_por uuid references perfiles, licencia_en timestamptz,
  -- quien la dio por lista para enviar
  revisado_por uuid references perfiles, revisado_en timestamptz,
  salida date, eta date,
  envio_id uuid references envios,
  cancelada_por uuid references perfiles, cancelada_en timestamptz, motivo text,
  constraint enviada_completa check (estado <> 'enviada' or (envio_id is not null and salida is not null and eta is not null and revisado_por is not null)),
  constraint cancelada_con_motivo check (estado <> 'cancelada' or coalesce(motivo, '') <> '')
);
create unique index on preventas (upper(bl)) where bl is not null and estado <> 'cancelada';

create table preventa_contenedores (
  id uuid primary key default gen_random_uuid(),
  preventa_id uuid not null references preventas,
  numero text check (numero is null or numero ~ '^[A-Z]{4}[0-9]{7}$'),
  producto_id bigint not null references productos,
  marca_id bigint not null references marcas,
  corte_id bigint references cortes
);
create index on preventa_contenedores (preventa_id);

create table consumos_demanda (
  id bigint generated always as identity primary key,
  cliente_id bigint not null references clientes,
  producto_id bigint not null references productos,
  cantidad integer not null check (cantidad > 0),
  preventa_id uuid not null references preventas,
  creado_en timestamptz not null default now(),
  unique (preventa_id, producto_id)
);

-- Vistas de lectura (con los nombres ya resueltos).
create view saldo_demandas with (security_invoker = true) as
select k.id as cliente_id, k.nombre as cliente, p.id as producto_id, p.nombre as producto,
  coalesce(d.total, 0)::int as total, coalesce(u.usado, 0)::int as consumido,
  (coalesce(d.total, 0) - coalesce(u.usado, 0))::int as restante
from (select cliente_id, producto_id from demandas union select cliente_id, producto_id from consumos_demanda) cp
join clientes k on k.id = cp.cliente_id
join productos p on p.id = cp.producto_id
left join (select cliente_id, producto_id, sum(cantidad) as total from demandas where activo group by 1, 2) d
  on d.cliente_id = cp.cliente_id and d.producto_id = cp.producto_id
left join (select cliente_id, producto_id, sum(cantidad) as usado from consumos_demanda group by 1, 2) u
  on u.cliente_id = cp.cliente_id and u.producto_id = cp.producto_id;

create view demandas_legibles with (security_invoker = true) as
select d.id, k.nombre as cliente, p.nombre as producto, d.cantidad, d.nota, d.activo, pf.nombre as creado_por, d.creado_en
from demandas d join clientes k on k.id = d.cliente_id join productos p on p.id = d.producto_id
left join perfiles pf on pf.id = d.creado_por;

create view inhem_legibles with (security_invoker = true) as
select r.id, p.nombre as producto, m.nombre as marca, r.titular, i.nombre as importadora, r.numero, r.registrado_en,
  (r.registrado_en + interval '5 years')::date as vence_en, r.activo,
  (r.activo and (r.registrado_en + interval '5 years')::date >= (now() at time zone 'America/Havana')::date) as vigente
from inhem_registros r join productos p on p.id = r.producto_id
left join marcas m on m.id = r.marca_id left join importadoras i on i.id = r.importadora_id;

create view preventas_legibles with (security_invoker = true) as
select v.id, v.tipo, v.bl, n.nombre as naviera, i.nombre as importadora, z.nombre as nacionalizadora, k.nombre as cliente, v.notas,
  v.estado, v.creado_por as creado_por_id, pc.nombre as creado_por, v.creado_en,
  v.deudas_ok, v.deudas_nota, pd.nombre as deudas_por, v.deudas_en,
  v.licencia_ok, v.licencia_nota, pl.nombre as licencia_por, v.licencia_en,
  pr.nombre as revisado_por, v.revisado_en, v.salida, v.eta, v.envio_id, v.motivo, px.nombre as cancelada_por, v.cancelada_en
from preventas v
join navieras n on n.id = v.naviera_id join importadoras i on i.id = v.importadora_id
join nacionalizadoras z on z.id = v.nacionalizadora_id join clientes k on k.id = v.cliente_id
left join perfiles pc on pc.id = v.creado_por left join perfiles pd on pd.id = v.deudas_por
left join perfiles pl on pl.id = v.licencia_por left join perfiles pr on pr.id = v.revisado_por
left join perfiles px on px.id = v.cancelada_por;

create view preventa_contenedores_legibles with (security_invoker = true) as
select c.id, c.preventa_id, c.numero, p.nombre as producto, m.nombre as marca, ct.nombre as corte
from preventa_contenedores c join productos p on p.id = c.producto_id join marcas m on m.id = c.marca_id
left join cortes ct on ct.id = c.corte_id;

-- Seguridad: igual que el resto, el equipo solo lee y todo cambio pasa por funciones.
do $$
declare t text;
begin
  foreach t in array array['inhem_registros', 'demandas', 'preventas', 'preventa_contenedores', 'consumos_demanda'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy equipo_lee on %I for select to authenticated using (es_equipo())', t);
    execute format('revoke all on %I from anon', t);
    execute format('revoke insert, update, delete, truncate on %I from authenticated', t);
    execute format('grant select on %I to authenticated', t);
  end loop;
end $$;
revoke all on saldo_demandas, demandas_legibles, inhem_legibles, preventas_legibles, preventa_contenedores_legibles from anon;
grant select on saldo_demandas, demandas_legibles, inhem_legibles, preventas_legibles, preventa_contenedores_legibles to authenticated;

-- Reglas de contenedores restantes. Con 5 o menos de reserva no se puede enviar más hasta una nueva demanda.
--   bloqueado: restan 5 o menos, o restan menos de los que pide la preventa
--   alerta:    tras este envío quedarán 5 o menos (se deja pasar, con aviso en rojo)
create function estado_saldo(p_restante int, p_solicitados int) returns text language sql immutable as $$
  select case when p_restante <= 5 or p_restante < p_solicitados then 'bloqueado'
              when p_restante - p_solicitados <= 5 then 'alerta' else 'ok' end
$$;

-- Verificaciones automáticas de una preventa: INHEM vigente por producto y saldo de demanda del cliente.
create function verificar_preventa(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_imp bigint; v_cli bigint; v_inhem jsonb; v_saldo jsonb;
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
  return jsonb_build_object('inhem', v_inhem, 'saldo', v_saldo);
end $$;

-- Crea o edita una preventa (solo mientras está en revisión). Al editar, las revisiones a mano se vuelven a pedir.
create function guardar_preventa(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  v_estado text; c jsonb; v_cont uuid; v_quedan uuid[]; v_prod bigint; v_corte bigint; v_num text;
begin
  perform exigir_equipo();
  if coalesce(jsonb_array_length(p->'contenedores'), 0) = 0 then raise exception 'Agrega al menos un contenedor'; end if;
  if v_id is null then
    insert into preventas (tipo, bl, naviera_id, importadora_id, nacionalizadora_id, cliente_id, notas)
    values (p->>'tipo', nullif(upper(trim(p->>'bl')), ''), id_catalogo('navieras', p->>'naviera'), id_catalogo('importadoras', p->>'importadora'),
      id_catalogo('nacionalizadoras', p->>'nacionalizadora'), id_catalogo('clientes', p->>'cliente'), nullif(trim(p->>'notas'), ''))
    returning id into v_id;
  else
    select estado into v_estado from preventas where id = v_id for update;
    if v_estado is null then raise exception 'La preventa no existe'; end if;
    if v_estado <> 'revision' then raise exception 'Esta preventa ya no se puede editar'; end if;
    update preventas set tipo = p->>'tipo', bl = nullif(upper(trim(p->>'bl')), ''),
      naviera_id = id_catalogo('navieras', p->>'naviera'), importadora_id = id_catalogo('importadoras', p->>'importadora'),
      nacionalizadora_id = id_catalogo('nacionalizadoras', p->>'nacionalizadora'), cliente_id = id_catalogo('clientes', p->>'cliente'),
      notas = nullif(trim(p->>'notas'), ''),
      deudas_ok = null, deudas_nota = null, deudas_por = null, deudas_en = null,
      licencia_ok = null, licencia_nota = null, licencia_por = null, licencia_en = null
    where id = v_id;
    select coalesce(array_agg((x->>'id')::uuid), '{}') into v_quedan
      from jsonb_array_elements(p->'contenedores') x where nullif(x->>'id', '') is not null;
    delete from preventa_contenedores where preventa_id = v_id and not (id = any(v_quedan));
  end if;
  for c in select * from jsonb_array_elements(p->'contenedores') loop
    v_cont := nullif(c->>'id', '')::uuid;
    v_num := nullif(upper(trim(c->>'numero')), '');
    v_prod := id_producto(c->>'producto');
    if (select lleva_corte from productos where id = v_prod) then
      if coalesce(trim(c->>'corte'), '') = '' then raise exception 'Falta el corte del pollo'; end if;
      v_corte := id_catalogo('cortes', c->>'corte');
    else
      v_corte := null;
    end if;
    if v_cont is null then
      insert into preventa_contenedores (preventa_id, numero, producto_id, marca_id, corte_id)
      values (v_id, v_num, v_prod, id_catalogo('marcas', c->>'marca'), v_corte);
    else
      update preventa_contenedores set numero = v_num, producto_id = v_prod, marca_id = id_catalogo('marcas', c->>'marca'), corte_id = v_corte
      where id = v_cont and preventa_id = v_id;
      if not found then raise exception 'Un contenedor no pertenece a esta preventa'; end if;
    end if;
  end loop;
  return v_id;
end $$;

-- Marca una revisión a mano (deudas o licencia). No la puede hacer quien creó la preventa.
create function revisar_preventa(p_id uuid, p_revision text, p_ok boolean, p_nota text) returns void language plpgsql security definer set search_path = public as $$
declare v_creador uuid; v_estado text; v_nota text := nullif(trim(p_nota), '');
begin
  perform exigir_equipo();
  if p_revision not in ('deudas', 'licencia') then raise exception 'Revisión desconocida'; end if;
  select creado_por, estado into v_creador, v_estado from preventas where id = p_id for update;
  if v_estado is null then raise exception 'La preventa no existe'; end if;
  if v_estado <> 'revision' then raise exception 'Esta preventa ya no está en revisión'; end if;
  if v_creador = auth.uid() then raise exception 'Quien creó la preventa no puede revisarla. Pídele a otra persona que lo haga.'; end if;
  if p_ok is false and v_nota is null then raise exception 'Explica brevemente cuál es el problema'; end if;
  if p_revision = 'deudas' then
    update preventas set deudas_ok = p_ok, deudas_nota = v_nota,
      deudas_por = case when p_ok is null then null else auth.uid() end, deudas_en = case when p_ok is null then null else now() end where id = p_id;
  else
    update preventas set licencia_ok = p_ok, licencia_nota = v_nota,
      licencia_por = case when p_ok is null then null else auth.uid() end, licencia_en = case when p_ok is null then null else now() end where id = p_id;
  end if;
end $$;

create function cancelar_preventa(p_id uuid, p_motivo text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_equipo();
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo'; end if;
  update preventas set estado = 'cancelada', motivo = trim(p_motivo), cancelada_por = auth.uid(), cancelada_en = now()
  where id = p_id and estado = 'revision';
  if not found then raise exception 'Esta preventa ya no está en revisión'; end if;
end $$;

-- «Listo para enviar»: comprueba todo otra vez en la base, crea el envío y descuenta la demanda, en una sola transacción.
create function convertir_preventa(p_id uuid, p_salida date, p_eta date, p_bl text, p_numeros jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v preventas%rowtype; v_bl text; v_ver jsonb; v_envio uuid;
begin
  perform exigir_equipo();
  select * into v from preventas where id = p_id for update;
  if not found then raise exception 'La preventa no existe'; end if;
  if v.estado <> 'revision' then raise exception 'Esta preventa ya no está en revisión'; end if;
  if v.creado_por = auth.uid() then raise exception 'Quien creó la preventa no puede darla por lista. Debe hacerlo otra persona.'; end if;
  if v.deudas_ok is distinct from true or v.licencia_ok is distinct from true then
    raise exception 'Faltan revisiones por dejar en orden (deudas y licencia sanitaria)';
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

-- Demandas
create function agregar_demanda(p_cliente text, p_producto text, p_cantidad int, p_nota text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_equipo();
  if p_cantidad is null or p_cantidad < 1 or p_cantidad > 10000 then raise exception 'La cantidad debe estar entre 1 y 10000'; end if;
  insert into demandas (cliente_id, producto_id, cantidad, nota)
  values (id_catalogo('clientes', p_cliente), id_producto(p_producto), p_cantidad, nullif(trim(p_nota), ''));
end $$;

create function activar_demanda(p_id bigint, p_activo boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_equipo();
  update demandas set activo = p_activo where id = p_id;
end $$;

-- INHEM
create function guardar_inhem(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare
  v_id bigint := nullif(p->>'id', '')::bigint;
  v_prod bigint; v_marca bigint; v_imp bigint; v_fecha date := (p->>'registrado_en')::date;
begin
  perform exigir_equipo();
  if v_fecha is null then raise exception 'Indica la fecha de registro'; end if;
  if p->>'titular' not in ('propio', 'importadora') then raise exception 'Indica de quién es el INHEM'; end if;
  v_prod := id_producto(p->>'producto');
  v_marca := case when coalesce(trim(p->>'marca'), '') = '' then null else id_catalogo('marcas', p->>'marca') end;
  v_imp := case when p->>'titular' = 'importadora' then id_catalogo('importadoras', p->>'importadora') end;
  if v_id is null then
    insert into inhem_registros (producto_id, marca_id, titular, importadora_id, numero, registrado_en)
    values (v_prod, v_marca, p->>'titular', v_imp, nullif(trim(p->>'numero'), ''), v_fecha);
  else
    update inhem_registros set producto_id = v_prod, marca_id = v_marca, titular = p->>'titular', importadora_id = v_imp,
      numero = nullif(trim(p->>'numero'), ''), registrado_en = v_fecha where id = v_id;
    if not found then raise exception 'El registro no existe'; end if;
  end if;
end $$;

create function activar_inhem(p_id bigint, p_activo boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_equipo();
  update inhem_registros set activo = p_activo where id = p_id;
end $$;

revoke execute on function estado_saldo(int, int), verificar_preventa(uuid), guardar_preventa(jsonb), revisar_preventa(uuid, text, boolean, text),
  cancelar_preventa(uuid, text), convertir_preventa(uuid, date, date, text, jsonb), agregar_demanda(text, text, int, text),
  activar_demanda(bigint, boolean), guardar_inhem(jsonb), activar_inhem(bigint, boolean) from public, anon;
grant execute on function verificar_preventa(uuid), guardar_preventa(jsonb), revisar_preventa(uuid, text, boolean, text),
  cancelar_preventa(uuid, text), convertir_preventa(uuid, date, date, text, jsonb), agregar_demanda(text, text, int, text),
  activar_demanda(bigint, boolean), guardar_inhem(jsonb), activar_inhem(bigint, boolean) to authenticated;

commit;
