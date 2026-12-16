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

## Pendiente

- Carga inicial desde el Excel «REPORTE LOGISTICA» (hace falta el archivo).
- Probar contra un proyecto Supabase real.
