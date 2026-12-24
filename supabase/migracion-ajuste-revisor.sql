-- Ajuste: quien crea la preventa puede revisarla (apagable). Ejecutar DESPUÉS de migracion-flujo-preventas.sql. Va en una transacción.
begin;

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

commit;
