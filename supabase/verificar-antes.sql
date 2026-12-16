-- Solo lectura. Ejecútala ANTES de la migración y pega el resultado si quieres que lo revise.
select 'funcion_actual' as dato, pg_get_function_identity_arguments(p.oid) as detalle
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'deshacer_estado'
union all
select 'objetos_que_dependen_de_ella', count(*)::text
from pg_depend d join pg_proc p on p.oid = d.refobjid
where p.proname = 'deshacer_estado' and d.deptype = 'n'
union all
select 'ya_existe_la_nueva', exists (
  select 1 from pg_proc where proname = 'deshacer_estado' and pronargs = 2)::text;
