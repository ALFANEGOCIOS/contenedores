-- Marcas ligadas a su producto.
-- Ejecutar DESPUÉS de migracion-preventas.sql (puede ir antes o después de las otras). Va en una transacción.
begin;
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

commit;
