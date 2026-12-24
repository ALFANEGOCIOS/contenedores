-- Esquema que la app espera. Ejecutar una vez en Supabase > SQL Editor (proyecto nuevo).
-- Todo lo que cambia datos pasa por funciones, para que las reglas se cumplan también
-- si alguien llama a la base sin usar la web.

create table perfiles (
  id uuid primary key references auth.users on delete cascade,
  nombre text not null,
  activo boolean not null default true
);

-- Crea el perfil al invitar a alguien desde el panel.
create function crear_perfil() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into perfiles (id, nombre)
  values (new.id, coalesce(new.raw_user_meta_data->>'nombre', split_part(new.email, '@', 1)));
  return new;
end $$;
create trigger al_crear_usuario after insert on auth.users for each row execute function crear_perfil();
-- Perfiles para las cuentas que ya existieran antes de ejecutar este archivo.
insert into perfiles (id, nombre)
select id, coalesce(raw_user_meta_data->>'nombre', split_part(email, '@', 1)) from auth.users
on conflict (id) do nothing;

-- Acceso: perfil activo y, si la cuenta tiene verificación en dos pasos, sesión verificada.
create function es_equipo() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfiles where id = auth.uid() and activo)
    and (
      coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors where user_id = auth.uid() and status = 'verified')
    )
$$;

-- Catálogos. Nunca se borran: «activo = false» los oculta del autocompletar y los envíos viejos los conservan.
create table importadoras     (id bigint generated always as identity primary key, nombre text not null, activo boolean not null default true);
create table nacionalizadoras (id bigint generated always as identity primary key, nombre text not null, activo boolean not null default true);
create table clientes         (id bigint generated always as identity primary key, nombre text not null, activo boolean not null default true);
create table navieras         (id bigint generated always as identity primary key, nombre text not null, activo boolean not null default true);
create table marcas           (id bigint generated always as identity primary key, nombre text not null, activo boolean not null default true);
create table cortes           (id bigint generated always as identity primary key, nombre text not null, activo boolean not null default true);
-- lleva_corte: el producto pide corte al registrarlo (pollo)
create table productos        (id bigint generated always as identity primary key, nombre text not null, activo boolean not null default true,
                               lleva_corte boolean not null default false);
create unique index on importadoras (lower(nombre));
create unique index on nacionalizadoras (lower(nombre));
create unique index on clientes (lower(nombre));
create unique index on navieras (lower(nombre));
create unique index on marcas (lower(nombre));
create unique index on cortes (lower(nombre));
create unique index on productos (lower(nombre));
insert into cortes (nombre) values ('Cuartos'), ('Muslos'), ('Pechuga'), ('Alitas');

create table envios (
  id uuid primary key default gen_random_uuid(),
  bl text not null unique,
  tipo text not null check (tipo in ('comercial', 'consignacion')),
  naviera_id bigint not null references navieras,
  importadora_id bigint not null references importadoras,
  nacionalizadora_id bigint not null references nacionalizadoras,
  cliente_id bigint not null references clientes,
  eta date not null,
  entrega_documentos date,
  notas text,
  creado_por uuid default auth.uid() references perfiles,
  creado_en timestamptz not null default now()
);

create table contenedores (
  id uuid primary key default gen_random_uuid(),
  envio_id uuid not null references envios,
  numero text not null unique check (numero ~ '^[A-Z]{4}[0-9]{7}$'),
  producto_id bigint not null references productos,
  marca_id bigint not null references marcas,
  corte_id bigint references cortes,
  estado text not null default 'enviado' check (estado in ('enviado', 'en_cuba', 'listo')),
  llegada_en timestamptz,
  llegada_por uuid references perfiles,
  listo_en timestamptz,
  listo_por uuid references perfiles,
  precita_path text,
  factura_path text,
  archivado boolean not null default false,
  constraint listo_con_documentos check (estado <> 'listo' or (precita_path is not null and factura_path is not null))
);
create index on contenedores (envio_id);

create table historial_estados (
  id bigint generated always as identity primary key,
  contenedor_id uuid not null references contenedores,
  estado_anterior text,
  estado_nuevo text not null,
  usuario_id uuid references perfiles,
  fecha timestamptz not null default now(),
  -- al deshacer «listo» se conservan aquí las rutas de los archivos retirados
  precita_path text,
  factura_path text
);
create index on historial_estados (contenedor_id);

create function registrar_estado() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into historial_estados (contenedor_id, estado_nuevo, usuario_id) values (new.id, new.estado, auth.uid());
  elsif new.estado <> old.estado then
    insert into historial_estados (contenedor_id, estado_anterior, estado_nuevo, usuario_id, precita_path, factura_path)
    values (new.id, old.estado, new.estado, auth.uid(),
            coalesce(new.precita_path, old.precita_path), coalesce(new.factura_path, old.factura_path));
  end if;
  return new;
end $$;
create trigger historial after insert or update on contenedores for each row execute function registrar_estado();

-- Vistas de lectura. security_invoker: respetan las políticas de quien consulta.
create view listado_contenedores with (security_invoker = true) as
select c.id, c.envio_id, c.numero, pr_.nombre as producto, m.nombre as marca, ct.nombre as corte, c.estado,
  c.llegada_en, pl.nombre as llegada_por, c.listo_en, pr.nombre as listo_por,
  c.precita_path, c.factura_path, c.archivado,
  e.bl, e.tipo, n.nombre as naviera, i.nombre as importadora, z.nombre as nacionalizadora, k.nombre as cliente,
  e.eta, e.entrega_documentos, e.notas, pc.nombre as creado_por, e.creado_en
from contenedores c
join envios e on e.id = c.envio_id
join productos pr_ on pr_.id = c.producto_id
join marcas m on m.id = c.marca_id
left join cortes ct on ct.id = c.corte_id
join navieras n on n.id = e.naviera_id
join importadoras i on i.id = e.importadora_id
join nacionalizadoras z on z.id = e.nacionalizadora_id
join clientes k on k.id = e.cliente_id
left join perfiles pl on pl.id = c.llegada_por
left join perfiles pr on pr.id = c.listo_por
left join perfiles pc on pc.id = e.creado_por;

create view historial_legible with (security_invoker = true) as
select h.id, h.contenedor_id, h.estado_anterior, h.estado_nuevo, p.nombre as usuario, h.fecha
from historial_estados h left join perfiles p on p.id = h.usuario_id;

-- Seguridad: el equipo solo lee; los cambios van por las funciones de abajo.
do $$
declare t text;
begin
  foreach t in array array['perfiles','importadoras','nacionalizadoras','clientes','navieras','marcas','cortes','productos','envios','contenedores','historial_estados'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy equipo_lee on %I for select to authenticated using (es_equipo())', t);
    execute format('revoke all on %I from anon', t);
    execute format('revoke insert, update, delete, truncate on %I from authenticated', t);
    execute format('grant select on %I to authenticated', t);
  end loop;
end $$;
-- Cada quien puede leer su propio perfil (para avisar si la cuenta está desactivada).
create policy mi_perfil on perfiles for select to authenticated using (id = auth.uid());
revoke all on listado_contenedores, historial_legible from anon;
grant select on listado_contenedores, historial_legible to authenticated;

create function exigir_equipo() returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_equipo() then raise exception 'Sin permiso' using errcode = '42501'; end if;
end $$;

create function id_catalogo(tabla regclass, valor text) returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint; v text := trim(valor);
begin
  if coalesce(v, '') = '' then raise exception 'Falta un dato del envío'; end if;
  execute format('insert into %s (nombre) values ($1) on conflict (lower(nombre)) do update set activo = true', tabla) using v;
  execute format('select id from %s where lower(nombre) = lower($1)', tabla) into v_id using v;
  return v_id;
end $$;

-- Un producto nuevo pide corte si su nombre contiene «pollo»; se puede cambiar desde Catálogos.
create function id_producto(valor text) returns bigint language plpgsql security definer set search_path = public as $$
declare v text := trim(valor); v_id bigint;
begin
  if coalesce(v, '') = '' then raise exception 'Falta el producto'; end if;
  insert into productos (nombre, lleva_corte) values (v, lower(v) like '%pollo%')
  on conflict (lower(nombre)) do update set activo = true;
  select id into v_id from productos where lower(nombre) = lower(v);
  return v_id;
end $$;

-- Guarda el envío y sus contenedores en una sola transacción: entra completo o no entra.
create function guardar_envio(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  c jsonb;
  v_cont uuid;
  v_quedan uuid[];
  v_prod bigint;
  v_marca bigint;
  v_corte bigint;
begin
  perform exigir_equipo();
  if coalesce(jsonb_array_length(p->'contenedores'), 0) = 0 then raise exception 'Agrega al menos un contenedor'; end if;

  if v_id is null then
    insert into envios (bl, tipo, naviera_id, importadora_id, nacionalizadora_id, cliente_id, eta, entrega_documentos, notas)
    values (upper(trim(p->>'bl')), p->>'tipo', id_catalogo('navieras', p->>'naviera'), id_catalogo('importadoras', p->>'importadora'),
      id_catalogo('nacionalizadoras', p->>'nacionalizadora'), id_catalogo('clientes', p->>'cliente'),
      (p->>'eta')::date, nullif(p->>'entrega_documentos', '')::date, nullif(p->>'notas', ''))
    returning id into v_id;
  else
    update envios set bl = upper(trim(p->>'bl')), tipo = p->>'tipo',
      naviera_id = id_catalogo('navieras', p->>'naviera'), importadora_id = id_catalogo('importadoras', p->>'importadora'),
      nacionalizadora_id = id_catalogo('nacionalizadoras', p->>'nacionalizadora'), cliente_id = id_catalogo('clientes', p->>'cliente'),
      eta = (p->>'eta')::date, entrega_documentos = nullif(p->>'entrega_documentos', '')::date, notas = nullif(p->>'notas', '')
    where id = v_id;
    if not found then raise exception 'El envío no existe'; end if;
    -- las filas quitadas en el formulario se archivan, no se borran
    select coalesce(array_agg((x->>'id')::uuid), '{}') into v_quedan
      from jsonb_array_elements(p->'contenedores') x where nullif(x->>'id', '') is not null;
    update contenedores set archivado = true where envio_id = v_id and not (id = any(v_quedan));
  end if;

  for c in select * from jsonb_array_elements(p->'contenedores') loop
    v_cont := nullif(c->>'id', '')::uuid;
    v_prod := id_producto(c->>'producto');
    v_marca := id_catalogo('marcas', c->>'marca');
    if (select lleva_corte from productos where id = v_prod) then
      if coalesce(trim(c->>'corte'), '') = '' then raise exception 'Falta el corte del pollo'; end if;
      v_corte := id_catalogo('cortes', c->>'corte');
    else
      v_corte := null;
    end if;
    if v_cont is null then
      insert into contenedores (envio_id, numero, producto_id, marca_id, corte_id) values (v_id, c->>'numero', v_prod, v_marca, v_corte);
    else
      update contenedores set numero = c->>'numero', producto_id = v_prod, marca_id = v_marca, corte_id = v_corte
      where id = v_cont and envio_id = v_id;
      if not found then raise exception 'Un contenedor no pertenece a este envío'; end if;
    end if;
  end loop;
  return v_id;
end $$;

create function marcar_llegada(p_ids uuid[]) returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_equipo();
  update contenedores set estado = 'en_cuba', llegada_en = now(), llegada_por = auth.uid()
  where id = any(p_ids) and estado = 'enviado';
end $$;

create function marcar_listo(p_id uuid, p_precita text, p_factura text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_equipo();
  -- los dos archivos tienen que existir de verdad en el almacén, dentro de la carpeta del contenedor
  if (select count(*) from storage.objects where bucket_id = 'documentos' and name in (p_precita, p_factura)
        and name like p_id::text || '/%') <> 2
     or p_precita not like '%.pdf' then
    raise exception 'Faltan la pre-cita (PDF) y la factura';
  end if;
  update contenedores set estado = 'listo', listo_en = now(), listo_por = auth.uid(), precita_path = p_precita, factura_path = p_factura
  where id = p_id and estado = 'en_cuba';
  if not found then raise exception 'El contenedor no está en estado «Llegó a Cuba»'; end if;
end $$;

-- p_esperado: el estado que la persona veía al confirmar. Si otra persona ya lo cambió, no se deshace nada.
create function deshacer_estado(p_id uuid, p_esperado text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_equipo();
  update contenedores set
    estado = case estado when 'listo' then 'en_cuba' else 'enviado' end,
    llegada_en = case when estado = 'listo' then llegada_en end,
    llegada_por = case when estado = 'listo' then llegada_por end,
    listo_en = null, listo_por = null, precita_path = null, factura_path = null
  where id = p_id and estado = p_esperado and estado <> 'enviado';
  if not found then
    raise exception 'Otra persona cambió este contenedor. Se actualizó la pantalla: revisa su estado y vuelve a intentarlo.';
  end if;
end $$;

create function archivar_contenedores(p_ids uuid[], p_archivado boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_equipo();
  update contenedores set archivado = p_archivado where id = any(p_ids);
end $$;

create function actualizar_mi_perfil(p_nombre text) returns void language plpgsql security definer set search_path = public as $$
declare v text := regexp_replace(btrim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
begin
  perform exigir_equipo();
  if char_length(v) < 2 or char_length(v) > 60 then
    raise exception 'El nombre debe tener entre 2 y 60 letras.';
  end if;
  update perfiles set nombre = v where id = auth.uid();
end $$;

revoke execute on function crear_perfil(), registrar_estado(), exigir_equipo(), id_catalogo(regclass, text), id_producto(text) from public, anon, authenticated;
revoke execute on function guardar_envio(jsonb), marcar_llegada(uuid[]), marcar_listo(uuid, text, text),
  deshacer_estado(uuid, text), archivar_contenedores(uuid[], boolean), es_equipo(), actualizar_mi_perfil(text) from public, anon;
grant execute on function guardar_envio(jsonb), marcar_llegada(uuid[]), marcar_listo(uuid, text, text),
  deshacer_estado(uuid, text), archivar_contenedores(uuid[], boolean), es_equipo(), actualizar_mi_perfil(text) to authenticated;

-- Archivos: bucket privado, 5 MB, solo PDF/JPG/PNG. Sin permiso de sobrescribir ni borrar.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documentos', 'documentos', false, 5242880, array['application/pdf', 'image/jpeg', 'image/png']);
create policy equipo_lee_documentos on storage.objects for select to authenticated
  using (bucket_id = 'documentos' and public.es_equipo());
create policy equipo_sube_documentos on storage.objects for insert to authenticated
  with check (bucket_id = 'documentos' and public.es_equipo());

-- Documentos de respaldo (permisos y demás). Sin contenedor_id pertenecen al envío completo.
create table documentos (
  id uuid primary key default gen_random_uuid(),
  envio_id uuid not null references envios,
  contenedor_id uuid references contenedores,
  nombre text not null,
  path text not null unique,
  tamano bigint not null,
  subido_por uuid default auth.uid() references perfiles,
  subido_en timestamptz not null default now(),
  quitado boolean not null default false
);
create index on documentos (envio_id);
alter table documentos enable row level security;
create policy equipo_lee on documentos for select to authenticated using (es_equipo());
revoke all on documentos from anon;
revoke insert, update, delete, truncate on documentos from authenticated;
grant select on documentos to authenticated;

create view documentos_legibles with (security_invoker = true) as
select d.id, d.envio_id, d.contenedor_id, d.nombre, d.path, d.tamano, p.nombre as subido_por, d.subido_en, d.quitado
from documentos d left join perfiles p on p.id = d.subido_por;
revoke all on documentos_legibles from anon;
grant select on documentos_legibles to authenticated;

create function registrar_documento(p_envio uuid, p_contenedor uuid, p_nombre text, p_path text, p_tamano bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_equipo();
  if p_contenedor is not null and not exists (select 1 from contenedores where id = p_contenedor and envio_id = p_envio) then
    raise exception 'El contenedor no pertenece a este envío';
  end if;
  if p_path not like p_envio::text || '/%'
     or not exists (select 1 from storage.objects where bucket_id = 'adjuntos' and name = p_path) then
    raise exception 'El archivo no llegó a subirse';
  end if;
  insert into documentos (envio_id, contenedor_id, nombre, path, tamano) values (p_envio, p_contenedor, p_nombre, p_path, p_tamano);
end $$;

-- «Quitar» solo oculta: el archivo se conserva y se puede restaurar.
create function quitar_documento(p_id uuid, p_quitado boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_equipo();
  update documentos set quitado = p_quitado where id = p_id;
end $$;

revoke execute on function registrar_documento(uuid, uuid, text, text, bigint), quitar_documento(uuid, boolean) from public, anon;
grant execute on function registrar_documento(uuid, uuid, text, text, bigint), quitar_documento(uuid, boolean) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('adjuntos', 'adjuntos', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
create policy equipo_lee_adjuntos on storage.objects for select to authenticated
  using (bucket_id = 'adjuntos' and public.es_equipo());
create policy equipo_sube_adjuntos on storage.objects for insert to authenticated
  with check (bucket_id = 'adjuntos' and public.es_equipo());

-- Administración de catálogos desde la app.
create function tabla_catalogo(p_tabla text) returns regclass language plpgsql immutable set search_path = public as $$
begin
  if p_tabla not in ('clientes', 'importadoras', 'navieras', 'nacionalizadoras', 'productos', 'marcas', 'cortes') then
    raise exception 'Catálogo desconocido';
  end if;
  return p_tabla::regclass;
end $$;

create function agregar_catalogo(p_tabla text, p_nombre text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_equipo();
  if p_tabla = 'productos' then perform id_producto(p_nombre);
  else perform id_catalogo(tabla_catalogo(p_tabla), p_nombre); end if;
end $$;

create function renombrar_catalogo(p_tabla text, p_id bigint, p_nombre text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_equipo();
  if coalesce(trim(p_nombre), '') = '' then raise exception 'Escribe un nombre'; end if;
  execute format('update %s set nombre = $1 where id = $2', tabla_catalogo(p_tabla)) using trim(p_nombre), p_id;
end $$;

create function activar_catalogo(p_tabla text, p_id bigint, p_activo boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_equipo();
  execute format('update %s set activo = $1 where id = $2', tabla_catalogo(p_tabla)) using p_activo, p_id;
end $$;

create function producto_lleva_corte(p_id bigint, p_valor boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_equipo();
  update productos set lleva_corte = p_valor where id = p_id;
end $$;

revoke execute on function tabla_catalogo(text), agregar_catalogo(text, text), renombrar_catalogo(text, bigint, text),
  activar_catalogo(text, bigint, boolean), producto_lleva_corte(bigint, boolean) from public, anon;
grant execute on function agregar_catalogo(text, text), renombrar_catalogo(text, bigint, text),
  activar_catalogo(text, bigint, boolean), producto_lleva_corte(bigint, boolean) to authenticated;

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



-- ===== Marcas ligadas a su producto =====
-- Solo agrega una tabla, dos funciones y dos disparadores; no cambia ninguna función existente.
-- Requiere haber aplicado antes migracion-preventas.sql (usa preventa_contenedores).

create table producto_marcas (
  producto_id bigint not null references productos,
  marca_id bigint not null references marcas,
  primary key (producto_id, marca_id)
);
create index on producto_marcas (marca_id);
alter table producto_marcas enable row level security;
revoke all on producto_marcas from anon;
revoke insert, update, delete, truncate on producto_marcas from authenticated;
grant select on producto_marcas to authenticated;
create policy leer on producto_marcas for select to authenticated using (es_equipo());

-- Lo que ya se envió o se vendió: cada marca queda ligada a los productos con los que se usó.
insert into producto_marcas (producto_id, marca_id)
  select distinct producto_id, marca_id from contenedores
  union
  select distinct producto_id, marca_id from preventa_contenedores
on conflict do nothing;

-- A partir de ahora, guardar un contenedor (de envío o de preventa) liga su marca a su producto.
create function ligar_marca_producto() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into producto_marcas (producto_id, marca_id) values (new.producto_id, new.marca_id) on conflict do nothing;
  return new;
end $$;
create trigger liga_marca after insert or update of producto_id, marca_id on contenedores
  for each row execute function ligar_marca_producto();
create trigger liga_marca after insert or update of producto_id, marca_id on preventa_contenedores
  for each row execute function ligar_marca_producto();

-- Desde Catálogos: agrega una marca (nueva o ya existente) a un producto.
create function agregar_marca_producto(p_producto bigint, p_marca text) returns void language plpgsql security definer set search_path = public as $$
declare v_marca bigint;
begin
  perform exigir_equipo();
  if not exists (select 1 from productos where id = p_producto) then raise exception 'El producto no existe'; end if;
  v_marca := id_catalogo('marcas', p_marca);
  insert into producto_marcas (producto_id, marca_id) values (p_producto, v_marca) on conflict do nothing;
end $$;

-- Quita la marca de la lista de ese producto (no borra la marca ni los envíos que ya la usan).
create function quitar_marca_producto(p_producto bigint, p_marca bigint) returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_equipo();
  delete from producto_marcas where producto_id = p_producto and marca_id = p_marca;
end $$;

revoke execute on function agregar_marca_producto(bigint, text), quitar_marca_producto(bigint, bigint), ligar_marca_producto() from public, anon;
grant execute on function agregar_marca_producto(bigint, text), quitar_marca_producto(bigint, bigint) to authenticated;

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

-- ===== Ajuste: ¿quien crea la preventa puede revisarla? =====
-- Por ahora SÍ puede (ajustes.revisor_distinto = 'false'): en el equipo cada quien conoce su función.
-- Para volver a exigir que la revise otra persona: update ajustes set valor = 'true' where clave = 'revisor_distinto';
-- Requiere haber aplicado antes migracion-flujo-preventas.sql. Solo agrega una tabla y una función, y reemplaza dos funciones.

create table ajustes (clave text primary key, valor text not null);
insert into ajustes values ('revisor_distinto', 'false');
alter table ajustes enable row level security;
revoke all on ajustes from anon, authenticated;
grant select on ajustes to authenticated;
create policy equipo_lee on ajustes for select to authenticated using (es_equipo());

create function revisor_distinto() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select valor from ajustes where clave = 'revisor_distinto'), 'true') = 'true'
$$;
revoke execute on function revisor_distinto() from public, anon, authenticated;

-- Marca una revisión a mano (deudas o licencia).
create or replace function revisar_preventa(p_id uuid, p_revision text, p_ok boolean, p_nota text) returns void language plpgsql security definer set search_path = public as $$
declare v_creador uuid; v_estado text; v_nota text := nullif(trim(p_nota), '');
begin
  perform exigir_equipo();
  if p_revision not in ('deudas', 'licencia') then raise exception 'Revisión desconocida'; end if;
  select creado_por, estado into v_creador, v_estado from preventas where id = p_id for update;
  if v_estado is null then raise exception 'La preventa no existe'; end if;
  if v_estado <> 'revision' then raise exception 'Esta preventa ya no está en revisión'; end if;
  if v_creador = auth.uid() and revisor_distinto() then raise exception 'Quien creó la preventa no puede revisarla. Pídele a otra persona que lo haga.'; end if;
  if p_ok is false and v_nota is null then raise exception 'Explica brevemente cuál es el problema'; end if;
  if p_revision = 'deudas' then
    update preventas set deudas_ok = p_ok, deudas_nota = v_nota,
      deudas_por = case when p_ok is null then null else auth.uid() end, deudas_en = case when p_ok is null then null else now() end where id = p_id;
  else
    update preventas set licencia_ok = p_ok, licencia_nota = v_nota,
      licencia_por = case when p_ok is null then null else auth.uid() end, licencia_en = case when p_ok is null then null else now() end where id = p_id;
  end if;
end $$;

create or replace function marcar_revisada(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare v preventas%rowtype; v_ver jsonb; v_nombre text;
begin
  perform exigir_equipo();
  select * into v from preventas where id = p_id for update;
  if not found then raise exception 'La preventa no existe'; end if;
  if v.estado <> 'revision' then raise exception 'Esta preventa ya no está en revisión'; end if;
  if v.creado_por = auth.uid() and revisor_distinto() then raise exception 'Quien creó la preventa no puede darla por revisada. Debe hacerlo otra persona.'; end if;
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

-- ===== Avisos de los cambios de estado de los envíos (llegó a Cuba, listo para recoger, deshacer) =====
-- Requiere haber aplicado antes migracion-flujo-preventas.sql (usa la tabla notificaciones).
-- Solo agrega una columna, un disparador y una función; no cambia ninguna función existente.

alter table notificaciones add column envio_id uuid references envios;

create or replace view notificaciones_legibles with (security_invoker = true) as
select n.id, n.tipo, n.titulo, n.detalle, n.preventa_id, p.nombre as por, n.creada_en,
  exists (select 1 from notificaciones_leidas l where l.notificacion_id = n.id and l.usuario = auth.uid()) as leida,
  n.envio_id
from notificaciones n left join perfiles p on p.id = n.creada_por;

-- Los cambios se hacen por BL, pero la base los ve contenedor por contenedor: los avisos del mismo envío, del mismo tipo
-- y de la misma persona en los últimos 5 minutos se juntan en uno solo (con «2 de 5 contenedores» si faltan).
create function avisar_cambio_estado() returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid(); v_nombre text; v_bl text; v_cliente text;
  v_tipo text; v_titulo text; v_frase text; v_verbo text := 'Lo marcó';
  v_total int; v_hechos int; v_cuenta text := ''; v_detalle text; v_id bigint;
begin
  select e.bl, k.nombre into v_bl, v_cliente from envios e join clientes k on k.id = e.cliente_id where e.id = new.envio_id;
  select count(*) into v_total from contenedores where envio_id = new.envio_id;
  select nombre into v_nombre from perfiles where id = v_actor;
  if old.estado = 'enviado' and new.estado = 'en_cuba' then
    v_tipo := 'envio_llego'; v_titulo := 'Envío llegó a Cuba'; v_frase := 'llegó a Cuba';
    select count(*) into v_hechos from contenedores where envio_id = new.envio_id and estado in ('en_cuba', 'listo');
  elsif old.estado = 'en_cuba' and new.estado = 'listo' then
    v_tipo := 'envio_listo'; v_titulo := 'Envío listo para recoger'; v_frase := 'está listo para recoger';
    select count(*) into v_hechos from contenedores where envio_id = new.envio_id and estado = 'listo';
  else
    v_tipo := 'envio_deshecho'; v_titulo := 'Cambio de estado deshecho'; v_verbo := 'Lo deshizo';
    v_frase := 'volvió a «' || case new.estado when 'en_cuba' then 'Llegó a Cuba' else 'Enviado' end || '»';
    v_hechos := v_total;
  end if;
  if v_hechos < v_total then v_cuenta := format(' (%s de %s contenedores)', v_hechos, v_total); end if;
  v_detalle := format('El envío de %s con el BL %s %s%s. %s %s.', v_cliente, v_bl, v_frase, v_cuenta, v_verbo, coalesce(v_nombre, 'el equipo'));

  select id into v_id from notificaciones
    where tipo = v_tipo and envio_id = new.envio_id and creada_por is not distinct from v_actor and creada_en > now() - interval '5 minutes'
    order by id desc limit 1;
  if v_id is not null then
    update notificaciones set detalle = v_detalle, creada_en = now() where id = v_id;
    delete from notificaciones_leidas where notificacion_id = v_id and usuario is distinct from v_actor; -- vuelve a salir como nuevo
  else
    insert into notificaciones (tipo, titulo, detalle, envio_id, creada_por) values (v_tipo, v_titulo, v_detalle, new.envio_id, v_actor) returning id into v_id;
    if v_actor is not null then insert into notificaciones_leidas (notificacion_id, usuario) values (v_id, v_actor) on conflict do nothing; end if;
  end if;
  return new;
end $$;
create trigger avisa_estado after update of estado on contenedores
  for each row when (old.estado is distinct from new.estado) execute function avisar_cambio_estado();
revoke execute on function avisar_cambio_estado() from public, anon, authenticated;
