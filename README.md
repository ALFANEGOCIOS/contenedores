# Control de contenedores

App web en español (Next.js + Supabase) para seguir envíos (BL) y contenedores a Cuba.

Sin variables de entorno arranca en **modo demostración**: las filas del Excel de muestra, guardadas solo en tu navegador.

## Conectar Supabase

1. **SQL Editor:** ejecuta completo `supabase/esquema.sql` (pensado para un proyecto sin esas tablas).
   Crea tablas, reglas de acceso, funciones y el almacenes privados `documentos` (pre-cita y factura) y `adjuntos` (respaldo).
2. **Authentication > Sign In / Providers:** desactiva el registro público (*Allow new users to sign up*).
3. **Authentication > URL Configuration:** pon como *Site URL* la dirección donde publiques la app.
4. **Authentication > Users:** invita al equipo (*Invite user*). El enlace del correo abre la app y pide crear la contraseña.
   Para desactivar a alguien: en la tabla `perfiles`, `activo = false`.
5. Pon en el hosting (o en `.env.local`) las variables de `.env.example`:
   `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` (la clave pública, nunca la de servicio).
   Después de cambiarlas hay que volver a publicar.

Cada persona activa la verificación en dos pasos desde **Seguridad** dentro de la app.

## Si ya creaste tus propias tablas

Todo lo que la app pide a la base está en `src/lib/repo-supabase.ts`: tres vistas de lectura, once funciones,
siete catálogos (clientes, importadoras, navieras, nacionalizadoras, productos, marcas y cortes), `perfiles` y los buckets `documentos` y `adjuntos`.

## En tu computadora

    npm install
    npm run dev      # http://localhost:3000
    npm test
    npm run build

## Publicar

En Vercel: sube el proyecto y añade las dos variables. No usa funciones exclusivas de Vercel.
El plan gratis (Hobby) de Vercel es solo para uso no comercial; con datos reales de la empresa corresponde otro plan u otro hosting.

## Decisiones tomadas al construir

- Un número de contenedor sin el formato de 4 letras y 7 números no se guarda; un dígito de control que no cuadra solo avisa.
- Quitar un contenedor al editar un envío lo archiva.
- Al deshacer «Listo para recoger» los archivos se desadjuntan, pero quedan guardados y anotados en el historial.
- Se añadió selección múltiple (marcar llegada, archivar y exportar varios a la vez).
- «Exportar a Excel» sin filtros incluye todo, también lo archivado, como respaldo.

- Documentos de respaldo: PDF, JPG, PNG, Word o Excel, hasta 10 MB cada uno. «Quitar» los oculta y se pueden restaurar.

- La lista principal tiene una fila por BL. Su estado: todos iguales muestra ese estado; si no, «Llegó a Cuba» mientras no estén todos listos.
- Tipo de envío (Comercial o Consignación) obligatorio en cada envío.
- Producto con marca obligatoria. Un producto cuyo nombre contiene «pollo» pide además el corte; se puede cambiar en Catálogos con «Pide corte».
- Productos, marcas, clientes, etc. nuevos se agregan solos al guardar un envío. Los catálogos no se borran, se desactivan.
- Los números de BL no se repiten; en los productos «Soda Ritz» y «SODA RITZ» cuentan como el mismo.

- «Deshacer» comprueba el estado que se veía al confirmar. Si otra persona lo cambió antes, no se deshace y se refresca la pantalla. Si ya corriste el esquema anterior, ejecuta `supabase/migracion-deshacer.sql`.
- «Mi perfil» (barra lateral): cada persona cambia su nombre visible; el correo no se edita. Si ya corriste el esquema anterior, ejecuta `supabase/migracion-perfil.sql`. El historial muestra el nombre actual de cada persona.

## Preventas

Una venta se registra antes de confirmarla y se comprueba antes de enviar desde EE. UU.

- Una persona crea la preventa y **otra distinta** la revisa. Quedan guardados quién la creó y quién la revisó.
- Comprobaciones automáticas: **INHEM** (Catálogos → INHEM: productos registrados, 5 años de vigencia, propios o de la importadora) y **contenedores restantes** (Catálogos → Demandas).
- También automáticas: **licencia sanitaria del cliente** (con su fecha de vencimiento) y **cliente acreditado en la importadora** de la preventa. Ambas se llenan en Catálogos → Clientes. Licencia vencida o sin fecha, o cliente sin acreditar, bloquean; con 30 días o menos para vencer solo avisa.
- A mano queda **deudas en la importadora**. Si hay un problema se anota el motivo.
- Con todo en orden aparece «Listo para enviar»: pide fecha de salida y fecha estimada de llegada, y la preventa pasa a Envíos (BL y números de contenedor se completan ahí si faltaban). La conversión descuenta la demanda del cliente.
- Reserva de 5: si tras esta preventa quedarían 5 o menos, se muestra una alerta roja pero se puede enviar. Con 5 o menos restantes antes de la preventa, o si se piden más de los que restan, queda bloqueada hasta registrar una demanda nueva.
- Un cliente o producto sin demanda registrada cuenta como 0 restantes.
- Editar una preventa borra la revisión manual de deudas. Se puede cancelar con un motivo obligatorio.
- Los envíos creados directamente con «Nuevo envío» no descuentan demanda; solo las preventas convertidas.
- Base de datos: ejecuta `supabase/migracion-preventas.sql` (solo agrega, va en una transacción y no toca lo existente). Se puede aplicar antes de subir la nueva versión.
- En la demo, «Cambiar de persona» alterna entre dos usuarios para probar la revisión.

- Producto y marca son listas con «Otro…» al final (en envíos y preventas). Las marcas que salen son las ya usadas con ese producto en envíos y preventas; una marca nueva se escribe con «Otro…» y se registra al guardar. Si escriben una marca que existe pero se usó con otros productos, la app avisa sin bloquear. No requiere cambios en la base de datos.
- En una preventa en revisión, las verificaciones se recalculan solas al editarla, al volver a la pestaña y cada 30 segundos; «Volver a comprobar» sigue disponible.

## Clientes y origen de los productos

- Catálogos → **Clientes** es una tabla: licencia sanitaria (número, vencimiento y estado: vigente, por vencer, vencida o sin registrar) y las importadoras donde está acreditado. Un cliente se registra una sola vez aunque trabaje con varias importadoras.
- Cada producto lleva su **país de origen** (lo pide la importadora). Un producto nuevo, ya sea desde Catálogos o al guardar un envío o preventa con «Otro…», pide el origen en ese momento. Los productos que ya existían muestran «Falta el país de origen» hasta completarlos.
- Los envíos que se crean directamente con «Nuevo envío» no comprueban licencia ni acreditación; solo las preventas.
- Base de datos: `supabase/migracion-clientes.sql`, después de `migracion-preventas.sql`. Agrega columnas opcionales, una tabla y funciones, y reemplaza `verificar_preventa` y `convertir_preventa`. Hasta aplicarla, la nueva versión de la app no puede comprobar preventas.

## Nombres desde el catálogo

- En envíos y preventas, cliente, naviera, importadora y empresa que nacionaliza son listas con lo que hay en Catálogos, más al final «Nuevo cliente», «Nueva naviera», «Nueva importadora» o «Nueva empresa que nacionaliza» para escribir uno nuevo, que queda registrado al guardar. Un cliente nuevo queda sin licencia ni importadoras acreditadas hasta completarlos en Catálogos → Clientes.

## Estados por BL

- Los cambios de estado se hacen una sola vez, desde el BL (en el detalle o en el menú de la fila): «El envío llegó a Cuba», «Marcar listo para recoger» y «Deshacer». Afectan a todos los contenedores del BL.
- «Listo para recoger» pide una pre-cita (PDF) y una factura una sola vez; los mismos archivos quedan adjuntos a cada contenedor.
- No requiere cambios en la base de datos.
- Si un BL quedó con contenedores en estados distintos (datos anteriores), cada botón actúa sobre los que están en ese paso.

## Pendiente

- Carga inicial desde el Excel «REPORTE LOGISTICA» (hace falta el archivo).
- Probar contra un proyecto Supabase real.

## Packing List en las preventas

Quien crea una preventa puede subir el **Packing List** y los demás documentos (PDF, JPG, PNG, máx. 5 MB) al crearla o más tarde desde el detalle. Quien revisa los ve y los abre en el detalle. Son opcionales y no bloquean «Listo para enviar». Solo se pueden añadir o quitar mientras la preventa está en revisión. Al pasar a Envíos se copian a los documentos del envío.

**Migración nueva:** `supabase/migracion-documentos-preventa.sql`. Se ejecuta DESPUÉS de `migracion-preventas.sql` y `migracion-clientes.sql`. Es aditiva y va en una transacción (tabla `preventa_documentos`, dos funciones y reemplazo de `convertir_preventa`). Sin ella, subir un documento a una preventa da error.

## Selector de fecha

ETA Cuba, Entrega de documentos, fecha de salida, ETA a Cuba (al marcar «Listo para enviar»), vencimiento de la licencia y fecha de registro INHEM usan un calendario en español (semana desde el lunes) con «Hoy» y «Quitar fecha». Los filtros de ETA desde/hasta de la lista siguen siendo el selector nativo.

## Marcas ligadas a su producto

Cada producto tiene sus marcas (Catálogos → Productos → «Marcas de …»). Al registrar un contenedor, en envíos y preventas, el selector de marca solo ofrece las del producto elegido; «Otro…» permite crear una nueva, que queda ligada a ese producto al guardar. Una marca puede servir a varios productos. Quitar una marca de un producto no la borra ni toca los envíos que ya la usan. En Catálogos → Marcas se ve a qué productos pertenece cada una.

**Migración nueva:** `supabase/migracion-producto-marcas.sql` (después de `migracion-preventas.sql`). Es aditiva y va en una transacción: tabla `producto_marcas`, dos funciones y dos disparadores. Rellena sola las marcas con los productos con que ya se usaron. Sin ella, la app sigue funcionando con las marcas ya usadas, pero no se pueden registrar marcas desde Catálogos.
