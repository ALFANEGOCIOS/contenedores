// Contrato con la base de datos. Los nombres de aquí coinciden con supabase/esquema.sql.
import { TIPOS_DOCUMENTO, extension, normalizarNumero } from "./reglas";
import { clienteSupabase } from "./supabase";
import type { Catalogos, ClienteEntrada, Contenedor, Demanda, Documento, Inhem, Lista, Notificacion, Preventa, Repositorio, Revision, Saldo, VerificacionPreventa } from "./types";

const BUCKET = "documentos"; // pre-cita y factura
const ADJUNTOS = "adjuntos"; // documentos de respaldo
const PAGINA = 1000; // tope por consulta de Supabase
const LISTAS: Lista[] = ["clientes", "importadoras", "navieras", "nacionalizadoras", "productos", "marcas", "cortes"];

const revision = (r: Record<string, unknown>, c: "deudas" | "licencia"): Revision => ({
  ok: r[`${c}_ok`] as boolean | null, nota: (r[`${c}_nota`] as string) ?? "", por: (r[`${c}_por`] as string) ?? "", en: (r[`${c}_en`] as string) ?? null,
});

function fallo(error: { message: string; code?: string } | null): asserts error is null {
  if (!error) return;
  if (error.code === "23505") throw new Error("Ya existe un registro con ese nombre, BL o número.");
  if (error.code === "42501") throw new Error("Tu cuenta no tiene permiso para esto.");
  throw new Error(error.message);
}

export function repositorioSupabase(): Repositorio {
  const sb = clienteSupabase();
  /** Un producto nuevo se registra con su país de origen antes de guardar el envío o la preventa. */
  const registrarOrigenes = async (origenes?: Record<string, string>) => {
    for (const [producto, origen] of Object.entries(origenes ?? {})) {
      const { error } = await sb.rpc("registrar_producto", { p_nombre: producto.trim(), p_origen: origen.trim() });
      fallo(error);
    }
  };

  async function subir(contenedorId: string, clase: string, f: File) {
    const ext = f.type === "application/pdf" ? "pdf" : f.type === "image/png" ? "png" : "jpg";
    const path = `${contenedorId}/${clase}-${crypto.randomUUID()}.${ext}`;
    const { error } = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type });
    fallo(error);
    return path;
  }

  return {
    demo: false,
    async usuario() {
      const { data } = await sb.auth.getUser();
      const id = data.user?.id ?? "";
      const { data: perfil, error } = await sb.from("perfiles").select("nombre, activo").eq("id", id).maybeSingle();
      fallo(error); // un corte de red no debe cerrar la sesión
      if (!perfil?.activo) {
        await sb.auth.signOut();
        window.location.assign("/login?motivo=inactivo");
      }
      return { id, nombre: perfil?.nombre ?? "", correo: data.user?.email ?? "" };
    },
    async actualizarPerfil(nombre) {
      const { error } = await sb.rpc("actualizar_mi_perfil", { p_nombre: nombre });
      fallo(error);
    },
    async contenedores() {
      const filas: Contenedor[] = [];
      for (let desde = 0; ; desde += PAGINA) {
        const { data, error } = await sb.from("listado_contenedores").select("*").order("id").range(desde, desde + PAGINA - 1);
        fallo(error);
        for (const r of data ?? [])
          filas.push({
            id: r.id, envioId: r.envio_id, numero: r.numero, producto: r.producto, marca: r.marca, corte: r.corte,
            estado: r.estado, llegadaEn: r.llegada_en, llegadaPor: r.llegada_por, listoEn: r.listo_en, listoPor: r.listo_por,
            precitaPath: r.precita_path, facturaPath: r.factura_path, archivado: r.archivado,
            bl: r.bl, tipo: r.tipo, naviera: r.naviera, importadora: r.importadora, nacionalizadora: r.nacionalizadora,
            cliente: r.cliente, eta: r.eta, entregaDocumentos: r.entrega_documentos, notas: r.notas ?? "",
            creadoPor: r.creado_por ?? "", creadoEn: r.creado_en,
          });
        if ((data?.length ?? 0) < PAGINA) return filas;
      }
    },
    async catalogos() {
      const cat = {} as Catalogos;
      // Acreditaciones cliente-importadora. Si aún no se aplicó migracion-clientes.sql, la tabla no existe y se deja vacío.
      const acreditaciones = await sb.from("cliente_importadoras").select("cliente_id, importadora_id").limit(PAGINA)
        .then((r) => (r.error ? [] : r.data ?? []));
      // Marcas de cada producto. Si aún no se aplicó migracion-producto-marcas.sql, la tabla no existe y se deja vacío.
      const vinculos = await sb.from("producto_marcas").select("producto_id, marca_id").limit(PAGINA)
        .then((r) => (r.error ? [] : r.data ?? []));
      await Promise.all(LISTAS.map(async (lista) => {
        const { data, error } = await sb.from(lista).select("*").order("nombre");
        fallo(error);
        cat[lista] = (data ?? []).map((x) => ({
          id: String(x.id), nombre: x.nombre, activo: x.activo,
          ...(lista === "productos" ? { llevaCorte: x.lleva_corte, origen: x.origen ?? "", marcas: [] as { id: string; nombre: string }[] } : {}),
          ...(lista === "clientes" ? { licenciaNumero: x.licencia_numero ?? "", licenciaVence: x.licencia_vence ?? null, importadoras: [] as string[] } : {}),
        }));
      }));
      const marcaPorId = new Map(cat.marcas.map((m) => [m.id, m.nombre]));
      for (const v of vinculos) {
        const producto = cat.productos.find((p) => p.id === String(v.producto_id));
        const nombre = marcaPorId.get(String(v.marca_id));
        if (producto && nombre) producto.marcas = [...(producto.marcas ?? []), { id: String(v.marca_id), nombre }];
      }
      const nombreImp = new Map(cat.importadoras.map((i) => [i.id, i.nombre]));
      for (const a of acreditaciones) {
        const cliente = cat.clientes.find((c) => c.id === String(a.cliente_id));
        const imp = nombreImp.get(String(a.importadora_id));
        if (cliente && imp) cliente.importadoras = [...(cliente.importadoras ?? []), imp];
      }
      return cat;
    },
    async historial(id) {
      const { data, error } = await sb.from("historial_legible").select("*").eq("contenedor_id", id).order("fecha", { ascending: false });
      fallo(error);
      return (data ?? []).map((r) => ({ id: String(r.id), anterior: r.estado_anterior, nuevo: r.estado_nuevo, usuario: r.usuario ?? "", fecha: r.fecha }));
    },
    async guardarEnvio(e) {
      await registrarOrigenes(e.origenes);
      const { error } = await sb.rpc("guardar_envio", {
        p: {
          id: e.id, bl: e.bl.trim().toUpperCase(), tipo: e.tipo, naviera: e.naviera.trim(), importadora: e.importadora.trim(),
          nacionalizadora: e.nacionalizadora.trim(), cliente: e.cliente.trim(), eta: e.eta,
          entrega_documentos: e.entregaDocumentos, notas: e.notas.trim(),
          contenedores: e.contenedores.map((c) => ({
            id: c.id, numero: normalizarNumero(c.numero), producto: c.producto.trim(), marca: c.marca.trim(), corte: c.corte.trim(),
          })),
        },
      });
      fallo(error);
    },
    async marcarLlegada(ids) {
      const { error } = await sb.rpc("marcar_llegada", { p_ids: ids });
      fallo(error);
    },
    async marcarListo(id, precita, factura) {
      const pre = await subir(id, "precita", precita);
      const fac = await subir(id, "factura", factura);
      const { error } = await sb.rpc("marcar_listo", { p_id: id, p_precita: pre, p_factura: fac });
      fallo(error);
    },
    async marcarListoVarios(ids, precita, factura) {
      // Primero se suben todos los archivos y después se cambia el estado, para no dejar a medias por un fallo de subida.
      const subidos: [string, string, string][] = [];
      for (const id of ids) subidos.push([id, await subir(id, "precita", precita), await subir(id, "factura", factura)]);
      let hechos = 0;
      for (const [id, pre, fac] of subidos) {
        const { error } = await sb.rpc("marcar_listo", { p_id: id, p_precita: pre, p_factura: fac });
        if (error) throw new Error(hechos ? `${error.message} (ya pasaron ${hechos} de ${ids.length}; revisa el envío y repite para el resto)` : error.message);
        hechos++;
      }
    },
    async deshacerEstado(id, esperado) {
      const { error } = await sb.rpc("deshacer_estado", { p_id: id, p_esperado: esperado });
      fallo(error);
    },
    async archivar(ids, archivado) {
      const { error } = await sb.rpc("archivar_contenedores", { p_ids: ids, p_archivado: archivado });
      fallo(error);
    },
    async urlArchivo(path) {
      const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(path, 60);
      fallo(error);
      return data!.signedUrl;
    },
    async documentos() {
      const filas: Documento[] = [];
      for (let desde = 0; ; desde += PAGINA) {
        const { data, error } = await sb.from("documentos_legibles").select("*").order("id").range(desde, desde + PAGINA - 1);
        fallo(error);
        for (const r of data ?? [])
          filas.push({
            id: r.id, envioId: r.envio_id, contenedorId: r.contenedor_id, nombre: r.nombre, path: r.path,
            tamano: r.tamano, subidoPor: r.subido_por ?? "", subidoEn: r.subido_en, quitado: r.quitado,
          });
        if ((data?.length ?? 0) < PAGINA) return filas;
      }
    },
    async subirDocumento(envioId, contenedorId, archivo) {
      const ext = extension(archivo.name);
      const path = `${envioId}/${crypto.randomUUID()}.${ext}`;
      const subida = await sb.storage.from(ADJUNTOS).upload(path, archivo, { contentType: TIPOS_DOCUMENTO[ext] });
      fallo(subida.error);
      const { error } = await sb.rpc("registrar_documento", {
        p_envio: envioId, p_contenedor: contenedorId, p_nombre: archivo.name, p_path: path, p_tamano: archivo.size,
      });
      fallo(error);
    },
    async quitarDocumento(id, quitado) {
      const { error } = await sb.rpc("quitar_documento", { p_id: id, p_quitado: quitado });
      fallo(error);
    },
    async urlDocumento(path) {
      const { data, error } = await sb.storage.from(ADJUNTOS).createSignedUrl(path, 60);
      fallo(error);
      return data!.signedUrl;
    },
    async agregarCatalogo(lista, nombre) {
      const { error } = await sb.rpc("agregar_catalogo", { p_tabla: lista, p_nombre: nombre });
      fallo(error);
    },
    async renombrarCatalogo(lista, id, nombre) {
      const { error } = await sb.rpc("renombrar_catalogo", { p_tabla: lista, p_id: Number(id), p_nombre: nombre });
      fallo(error);
    },
    async activarCatalogo(lista, id, activo) {
      const { error } = await sb.rpc("activar_catalogo", { p_tabla: lista, p_id: Number(id), p_activo: activo });
      fallo(error);
    },
    async productoLlevaCorte(id, valor) {
      const { error } = await sb.rpc("producto_lleva_corte", { p_id: Number(id), p_valor: valor });
      fallo(error);
    },
    async preventas() {
      const [{ data, error }, { data: lineas, error: e2 }] = await Promise.all([
        sb.from("preventas_legibles").select("*").order("creado_en", { ascending: false }).limit(PAGINA),
        sb.from("preventa_contenedores_legibles").select("*").limit(PAGINA * 5),
      ]);
      fallo(error);
      fallo(e2);
      return (data ?? []).map((r): Preventa => ({
        id: r.id, tipo: r.tipo, bl: r.bl, naviera: r.naviera, importadora: r.importadora, nacionalizadora: r.nacionalizadora,
        cliente: r.cliente, notas: r.notas ?? "", estado: r.estado, creadoPorId: r.creado_por_id, creadoPor: r.creado_por ?? "",
        creadoEn: r.creado_en, deudas: revision(r, "deudas"), licencia: revision(r, "licencia"), revisadoPor: r.revisado_por,
        revisadoEn: r.revisado_en, revisadaPor: r.revisada_por ?? null, revisadaEn: r.revisada_en ?? null,
        devueltaPor: r.devuelta_por ?? null, devueltaEn: r.devuelta_en ?? null, devueltaNota: r.devuelta_nota ?? null, salida: r.salida, eta: r.eta, envioId: r.envio_id, motivo: r.motivo ?? "", canceladaPor: r.cancelada_por,
        contenedores: (lineas ?? []).filter((l) => l.preventa_id === r.id)
          .map((l) => ({ id: l.id, numero: l.numero, producto: l.producto, marca: l.marca, corte: l.corte }))
          .sort((a, b) => (a.numero ?? "~").localeCompare(b.numero ?? "~") || a.producto.localeCompare(b.producto)),
      }));
    },
    async guardarPreventa(e) {
      await registrarOrigenes(e.origenes);
      const { data, error } = await sb.rpc("guardar_preventa", {
        p: {
          id: e.id, bl: e.bl.trim().toUpperCase(), tipo: e.tipo, naviera: e.naviera.trim(), importadora: e.importadora.trim(),
          nacionalizadora: e.nacionalizadora.trim(), cliente: e.cliente.trim(), notas: e.notas.trim(),
          contenedores: e.contenedores.map((c) => ({
            id: c.id, numero: normalizarNumero(c.numero), producto: c.producto.trim(), marca: c.marca.trim(), corte: c.corte.trim(),
          })),
        },
      });
      fallo(error);
      return data as string;
    },
    async documentosPreventa() {
      const { data, error } = await sb.from("preventa_documentos_legibles").select("*").order("subido_en").limit(PAGINA);
      if (error) return []; // sin la migración de documentos de preventa la tabla no existe: simplemente no hay documentos
      return (data ?? []).map((r): Documento => ({
        id: r.id, envioId: r.preventa_id, contenedorId: null, nombre: r.nombre, path: r.path,
        tamano: r.tamano, subidoPor: r.subido_por ?? "", subidoEn: r.subido_en, quitado: r.quitado,
      }));
    },
    async subirDocumentoPreventa(preventaId, archivo) {
      const ext = extension(archivo.name);
      const path = `preventas/${preventaId}/${crypto.randomUUID()}.${ext}`;
      const subida = await sb.storage.from(ADJUNTOS).upload(path, archivo, { contentType: TIPOS_DOCUMENTO[ext] });
      fallo(subida.error);
      const { error } = await sb.rpc("registrar_documento_preventa", { p_preventa: preventaId, p_nombre: archivo.name, p_path: path, p_tamano: archivo.size });
      fallo(error);
    },
    async quitarDocumentoPreventa(id, quitado) {
      const { error } = await sb.rpc("quitar_documento_preventa", { p_id: id, p_quitado: quitado });
      fallo(error);
    },
    async revisarPreventa(id, rev, ok, nota) {
      const { error } = await sb.rpc("revisar_preventa", { p_id: id, p_revision: rev, p_ok: ok, p_nota: nota });
      fallo(error);
    },
    async ajustes() {
      // Sin la tabla de ajustes (migración aún sin aplicar) la base sigue exigiendo revisor distinto.
      const { data, error } = await sb.from("ajustes").select("clave, valor");
      if (error) return { revisorDistinto: true };
      return { revisorDistinto: (data ?? []).find((a) => a.clave === "revisor_distinto")?.valor !== "false" };
    },
    async marcarRevisada(id) {
      const { error } = await sb.rpc("marcar_revisada", { p_id: id });
      if (error?.message.includes("marcar_revisada")) throw new Error("Falta aplicar supabase/migracion-flujo-preventas.sql en la base de datos.");
      fallo(error);
    },
    async devolverPreventa(id, nota) {
      const { error } = await sb.rpc("devolver_preventa", { p_id: id, p_nota: nota });
      fallo(error);
    },
    async notificaciones() {
      // Si aún no se aplicó migracion-flujo-preventas.sql no hay tabla: la app sigue funcionando sin avisos.
      const { data, error } = await sb.from("notificaciones_legibles").select("*").order("creada_en", { ascending: false }).limit(100);
      if (error) return [];
      return (data ?? []).map((r): Notificacion => ({
        id: String(r.id), tipo: r.tipo, titulo: r.titulo, detalle: r.detalle ?? "", preventaId: r.preventa_id, envioId: r.envio_id ?? null, por: r.por ?? "", creadaEn: r.creada_en, leida: r.leida,
      }));
    },
    async marcarNotificacionesLeidas(ids) {
      const { error } = await sb.rpc("marcar_notificaciones_leidas", { p_ids: ids ? ids.map(Number) : null });
      fallo(error);
    },
    async cancelarPreventa(id, motivo) {
      const { error } = await sb.rpc("cancelar_preventa", { p_id: id, p_motivo: motivo });
      fallo(error);
    },
    async convertirPreventa(id, d) {
      const { error } = await sb.rpc("convertir_preventa", {
        p_id: id, p_salida: d.salida, p_eta: d.eta, p_bl: d.bl.trim().toUpperCase(),
        p_numeros: Object.fromEntries(Object.entries(d.numeros).map(([k, v]) => [k, normalizarNumero(v)])),
      });
      fallo(error);
    },
    async verificarPreventa(id) {
      const { data, error } = await sb.rpc("verificar_preventa", { p_id: id });
      fallo(error);
      if (!data?.licencia || !data?.acreditado) throw new Error("Falta aplicar supabase/migracion-clientes.sql en la base de datos.");
      return data as VerificacionPreventa;
    },
    async registrarProducto(nombre, origen) {
      const { error } = await sb.rpc("registrar_producto", { p_nombre: nombre.trim(), p_origen: origen.trim() });
      fallo(error);
    },
    async ponerOrigenProducto(id, origen) {
      const { error } = await sb.rpc("poner_origen_producto", { p_id: Number(id), p_origen: origen.trim() });
      fallo(error);
    },
    async agregarMarcaProducto(productoId, marca) {
      const { error } = await sb.rpc("agregar_marca_producto", { p_producto: Number(productoId), p_marca: marca.trim() });
      fallo(error);
    },
    async quitarMarcaProducto(productoId, marcaId) {
      const { error } = await sb.rpc("quitar_marca_producto", { p_producto: Number(productoId), p_marca: Number(marcaId) });
      fallo(error);
    },
    async guardarCliente(c: ClienteEntrada) {
      const { error } = await sb.rpc("guardar_cliente", {
        p: { id: c.id, nombre: c.nombre.trim(), licencia_numero: c.licenciaNumero.trim(), licencia_vence: c.licenciaVence, importadoras: c.importadoras },
      });
      fallo(error);
    },
    async inhem() {
      const { data, error } = await sb.from("inhem_legibles").select("*").order("producto").limit(PAGINA);
      fallo(error);
      return (data ?? []).map((r): Inhem => ({
        id: String(r.id), producto: r.producto, marca: r.marca, titular: r.titular, importadora: r.importadora, numero: r.numero ?? "",
        registradoEn: r.registrado_en, venceEn: r.vence_en, activo: r.activo,
      }));
    },
    async guardarInhem(e) {
      const { error } = await sb.rpc("guardar_inhem", {
        p: { id: e.id, producto: e.producto.trim(), marca: e.marca.trim(), titular: e.titular, importadora: e.importadora.trim(), numero: e.numero.trim(), registrado_en: e.registradoEn },
      });
      fallo(error);
    },
    async activarInhem(id, activo) {
      const { error } = await sb.rpc("activar_inhem", { p_id: Number(id), p_activo: activo });
      fallo(error);
    },
    async demandas() {
      const { data, error } = await sb.from("demandas_legibles").select("*").order("creado_en", { ascending: false }).limit(PAGINA);
      fallo(error);
      return (data ?? []).map((r): Demanda => ({
        id: String(r.id), cliente: r.cliente, producto: r.producto, cantidad: r.cantidad, nota: r.nota ?? "", activo: r.activo,
        creadoPor: r.creado_por ?? "", creadoEn: r.creado_en,
      }));
    },
    async saldos() {
      const { data, error } = await sb.from("saldo_demandas").select("*").order("cliente").limit(PAGINA);
      fallo(error);
      return (data ?? []).map((r): Saldo => ({ cliente: r.cliente, producto: r.producto, total: r.total, consumido: r.consumido, restante: r.restante }));
    },
    async agregarDemanda(cliente, producto, cantidad, nota) {
      const { error } = await sb.rpc("agregar_demanda", { p_cliente: cliente.trim(), p_producto: producto.trim(), p_cantidad: cantidad, p_nota: nota });
      fallo(error);
    },
    async activarDemanda(id, activo) {
      const { error } = await sb.rpc("activar_demanda", { p_id: Number(id), p_activo: activo });
      fallo(error);
    },
    async salir() {
      await sb.auth.signOut();
      window.location.assign("/login");
    },
  };
}
