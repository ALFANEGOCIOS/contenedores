// Contrato con la base de datos. Los nombres de aquí coinciden con supabase/esquema.sql.
import { TIPOS_DOCUMENTO, extension, normalizarNumero } from "./reglas";
import { clienteSupabase } from "./supabase";
import type { Catalogos, Contenedor, Documento, Lista, Repositorio } from "./types";

const BUCKET = "documentos"; // pre-cita y factura
const ADJUNTOS = "adjuntos"; // documentos de respaldo
const PAGINA = 1000; // tope por consulta de Supabase
const LISTAS: Lista[] = ["clientes", "importadoras", "navieras", "nacionalizadoras", "productos", "marcas", "cortes"];

function fallo(error: { message: string; code?: string } | null): asserts error is null {
  if (!error) return;
  if (error.code === "23505") throw new Error("Ya existe un registro con ese nombre, BL o número.");
  if (error.code === "42501") throw new Error("Tu cuenta no tiene permiso para esto.");
  throw new Error(error.message);
}

export function repositorioSupabase(): Repositorio {
  const sb = clienteSupabase();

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
      return { nombre: perfil?.nombre ?? "", correo: data.user?.email ?? "" };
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
      await Promise.all(LISTAS.map(async (lista) => {
        const { data, error } = await sb.from(lista).select("*").order("nombre");
        fallo(error);
        cat[lista] = (data ?? []).map((x) => ({
          id: String(x.id), nombre: x.nombre, activo: x.activo, ...(lista === "productos" ? { llevaCorte: x.lleva_corte } : {}),
        }));
      }));
      return cat;
    },
    async historial(id) {
      const { data, error } = await sb.from("historial_legible").select("*").eq("contenedor_id", id).order("fecha", { ascending: false });
      fallo(error);
      return (data ?? []).map((r) => ({ id: String(r.id), anterior: r.estado_anterior, nuevo: r.estado_nuevo, usuario: r.usuario ?? "", fecha: r.fecha }));
    },
    async guardarEnvio(e) {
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
    async salir() {
      await sb.auth.signOut();
      window.location.assign("/login");
    },
  };
}
