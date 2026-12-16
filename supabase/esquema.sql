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
