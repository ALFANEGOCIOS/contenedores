// Modo demostración: datos de ejemplo guardados en este navegador. No toca Supabase.
import { normalizarNumero, pareceDePollo, sinTildes } from "./reglas";
import type { CambioEstado, Catalogos, Contenedor, Documento, Estado, ItemCatalogo, Lista, Repositorio, Tipo } from "./types";

let YO = "Usuario demo";
const archivos = new Map<string, string>();

const iso = (dias: number) => {
  const d = new Date(Date.now() + dias * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

interface Datos { c: Contenedor[]; h: Record<string, CambioEstado[]>; d: Documento[]; cat: Catalogos }

function semilla(): Datos {
  // Las dos primeras filas del Excel «REPORTE LOGISTICA» comparten BL; la tercera tiene el suyo.
  // Las marcas, los tipos de envío y los dos últimos BL son de ejemplo.
  // [BL, tipo, naviera, importadora, cliente, ETA, entrega docs, contenedores [número, producto, marca, corte]]
  const envios: [string, Tipo, string, string, string, string, string | null, [string, string, string, string | null][]][] = [
    ["SMLU9342416A", "comercial", "Seaboard Marine", "MAPRINTER", "LORKIN", "2026-12-11", "2026-12-09",
      [["SMLU4631763", "SODA RITZ", "Ritz", null], ["SMLU7932400", "SODA RITZ", "Ritz", null]]],
    ["CWPS26303232", "comercial", "Crowley", "MAPRINTER", "LORKIN", "2026-12-15", null, [["CMCU5580606", "CLQ", "Marca de ejemplo", null]]],
    ["CMDU-GGZ4410872", "consignacion", "CMA CGM", "ALIMPORT", "LA PALMA", iso(6), iso(2),
      [["MSCU7182048", "Pollo", "Marca de ejemplo", "Cuartos"], ["TCLU8451204", "Pollo", "Marca de ejemplo", "Cuartos"],
       ["FCIU5589134", "Pollo", "Marca de ejemplo", "Muslos"], ["MEDU9024557", "Pollo", "Marca de ejemplo", "Alitas"],
       ["TGHU2905611", "Pollo", "Marca de ejemplo", "Pechuga"]]],
    ["MEDU-QK5820931", "comercial", "MSC", "MERCOTEX", "BRISAMAR", iso(14), null,
      [["MSCU1033774", "Aceite vegetal", "Marca de ejemplo", null]]],
  ];
  const creado = new Date().toISOString();
  const c: Contenedor[] = [];
  const h: Record<string, CambioEstado[]> = {};
  const nombres = (k: keyof Contenedor) => [...new Set(c.map((x) => x[k] as string).filter(Boolean))].sort();
  envios.forEach(([bl, tipo, naviera, importadora, cliente, eta, entregaDocumentos, cajas]) =>
    cajas.forEach(([numero, producto, marca, corte]) => {
      const id = `c-${numero}`;
      c.push({
        id, envioId: `e-${bl}`, numero, producto, marca, corte, estado: "enviado", llegadaEn: null, llegadaPor: null,
        listoEn: null, listoPor: null, precitaPath: null, facturaPath: null, archivado: false, bl, tipo, naviera,
        importadora, nacionalizadora: "SLEO", cliente, eta, entregaDocumentos, notas: "", creadoPor: YO, creadoEn: creado,
      });
      h[id] = [{ id: `${id}-0`, anterior: null, nuevo: "enviado", usuario: YO, fecha: creado }];
    }));
  const lista = (v: string[], extra?: (n: string) => Partial<ItemCatalogo>): ItemCatalogo[] =>
    v.map((nombre, i) => ({ id: `${nombre}-${i}`, nombre, activo: true, ...extra?.(nombre) }));
  return {
    c, h, d: [],
    cat: {
      clientes: lista(nombres("cliente")), importadoras: lista(nombres("importadora")), navieras: lista(nombres("naviera")),
      nacionalizadoras: lista(nombres("nacionalizadora")), marcas: lista(nombres("marca")),
      productos: lista(nombres("producto"), (n) => ({ llevaCorte: pareceDePollo(n) })),
      cortes: lista(["Cuartos", "Muslos", "Pechuga", "Alitas"]),
    },
  };
}

const CLAVE = "contenedores-demo-v3";

export function repositorioDemo(): Repositorio {
  let datos: Datos | null = null;
  const leer = (): Datos => {
    if (datos) return datos;
    try {
      const guardado = localStorage.getItem(CLAVE);
      if (guardado) return (datos = JSON.parse(guardado));
    } catch { /* sin almacenamiento: se trabaja en memoria */ }
    return (datos = semilla());
  };
  const persistir = () => {
    try { localStorage.setItem(CLAVE, JSON.stringify(datos)); } catch { /* en memoria */ }
  };
  const cambiar = (c: Contenedor, nuevo: Estado) => {
    const { h } = leer();
    (h[c.id] ??= []).push({ id: crypto.randomUUID(), anterior: c.estado, nuevo, usuario: YO, fecha: new Date().toISOString() });
    c.estado = nuevo;
  };
  const buscar = (id: string) => {
    const c = leer().c.find((x) => x.id === id);
    if (!c) throw new Error("No se encontró el contenedor.");
    return c;
  };
  /** Devuelve el nombre ya guardado (sin importar mayúsculas) o lo agrega; un nombre desactivado se reactiva. */
  const asegurar = (lista: Lista, nombre: string): string => {
    const v = nombre.trim();
    const items = leer().cat[lista];
    const hay = items.find((x) => sinTildes(x.nombre) === sinTildes(v));
    if (hay) { hay.activo = true; return hay.nombre; }
    items.push({ id: crypto.randomUUID(), nombre: v, activo: true, ...(lista === "productos" ? { llevaCorte: pareceDePollo(v) } : {}) });
    return v;
  };

  return {
    demo: true,
    async usuario() { return { nombre: YO, correo: "demo@ejemplo.com" }; },
    async actualizarPerfil(nombre) { YO = nombre.replace(/\s+/g, " ").trim(); },
    async contenedores() { return leer().c.map((c) => ({ ...c })); },
    async catalogos() { return JSON.parse(JSON.stringify(leer().cat)); },
    async historial(id) { return [...(leer().h[id] ?? [])].reverse(); },
    async guardarEnvio(e) {
      const d = leer();
      const envioId = e.id ?? crypto.randomUUID();
      const comunes = {
        bl: e.bl.trim().toUpperCase(), tipo: e.tipo as Tipo, naviera: asegurar("navieras", e.naviera),
        importadora: asegurar("importadoras", e.importadora), nacionalizadora: asegurar("nacionalizadoras", e.nacionalizadora),
        cliente: asegurar("clientes", e.cliente), eta: e.eta, entregaDocumentos: e.entregaDocumentos, notas: e.notas.trim(),
      };
      const quedan = new Set(e.contenedores.map((x) => x.id));
      d.c.forEach((c) => {
        if (c.envioId !== envioId) return;
        Object.assign(c, comunes);
        if (!quedan.has(c.id)) c.archivado = true;
      });
      for (const x of e.contenedores) {
        const producto = asegurar("productos", x.producto);
        const lleva = d.cat.productos.find((p) => p.nombre === producto)?.llevaCorte;
        const propios = {
          numero: normalizarNumero(x.numero), producto, marca: asegurar("marcas", x.marca),
          corte: lleva && x.corte.trim() ? asegurar("cortes", x.corte) : null,
        };
        if (x.id) Object.assign(buscar(x.id), propios);
        else {
          const id = crypto.randomUUID();
          const ahora = new Date().toISOString();
          d.c.push({
            id, envioId, ...propios, estado: "enviado", llegadaEn: null, llegadaPor: null,
            listoEn: null, listoPor: null, precitaPath: null, facturaPath: null, archivado: false,
            ...comunes, creadoPor: YO, creadoEn: ahora,
          });
          d.h[id] = [{ id: `${id}-0`, anterior: null, nuevo: "enviado", usuario: YO, fecha: ahora }];
        }
      }
      persistir();
    },
    async marcarLlegada(ids) {
      for (const id of ids) {
        const c = buscar(id);
        if (c.estado !== "enviado") continue;
        cambiar(c, "en_cuba");
        c.llegadaEn = new Date().toISOString();
        c.llegadaPor = YO;
      }
      persistir();
    },
    async marcarListo(id, precita, factura) {
      const c = buscar(id);
      if (c.estado !== "en_cuba") throw new Error("Primero marca que el contenedor llegó a Cuba.");
      const subir = (f: File) => {
        const path = `demo/${crypto.randomUUID()}-${f.name}`;
        archivos.set(path, URL.createObjectURL(f));
        return path;
      };
      c.precitaPath = subir(precita);
      c.facturaPath = subir(factura);
      cambiar(c, "listo");
      c.listoEn = new Date().toISOString();
      c.listoPor = YO;
      persistir();
    },
    async deshacerEstado(id, esperado) {
      const c = buscar(id);
      if (c.estado !== esperado) throw new Error("Otra persona cambió este contenedor. Se actualizó la pantalla: revisa su estado y vuelve a intentarlo.");
      if (c.estado === "listo") {
        cambiar(c, "en_cuba");
        Object.assign(c, { listoEn: null, listoPor: null, precitaPath: null, facturaPath: null });
      } else if (c.estado === "en_cuba") {
        cambiar(c, "enviado");
        Object.assign(c, { llegadaEn: null, llegadaPor: null });
      }
      persistir();
    },
    async archivar(ids, archivado) { ids.forEach((id) => (buscar(id).archivado = archivado)); persistir(); },
    async urlArchivo(path) {
      const url = archivos.get(path);
      if (!url) throw new Error("En la demostración los archivos se pierden al recargar la página.");
      return url;
    },
    async documentos() { return leer().d.map((x) => ({ ...x })); },
    async subirDocumento(envioId, contenedorId, archivo) {
      const path = `demo/${crypto.randomUUID()}`;
      archivos.set(path, URL.createObjectURL(archivo));
      leer().d.push({
        id: crypto.randomUUID(), envioId, contenedorId, nombre: archivo.name, path, tamano: archivo.size,
        subidoPor: YO, subidoEn: new Date().toISOString(), quitado: false,
      });
      persistir();
    },
    async quitarDocumento(id, quitado) {
      const doc = leer().d.find((x) => x.id === id);
      if (doc) doc.quitado = quitado;
      persistir();
    },
    async urlDocumento(path) {
      const url = archivos.get(path);
      if (!url) throw new Error("En la demostración los archivos se pierden al recargar la página.");
      return url;
    },
    async agregarCatalogo(lista, nombre) {
      if (!nombre.trim()) throw new Error("Escribe un nombre.");
      asegurar(lista, nombre);
      persistir();
    },
    async renombrarCatalogo(lista, id, nombre) {
      const items = leer().cat[lista];
      const item = items.find((x) => x.id === id);
      const nuevo = nombre.trim();
      if (!item || !nuevo) throw new Error("Escribe un nombre.");
      if (items.some((x) => x.id !== id && sinTildes(x.nombre) === sinTildes(nuevo))) throw new Error("Ya existe un registro con ese nombre.");
      const campo = { clientes: "cliente", importadoras: "importadora", navieras: "naviera", nacionalizadoras: "nacionalizadora", productos: "producto", marcas: "marca", cortes: "corte" }[lista] as keyof Contenedor;
      leer().c.forEach((c) => { if (c[campo] === item.nombre) (c[campo] as string) = nuevo; });
      item.nombre = nuevo;
      persistir();
    },
    async activarCatalogo(lista, id, activo) {
      const item = leer().cat[lista].find((x) => x.id === id);
      if (item) item.activo = activo;
      persistir();
    },
    async productoLlevaCorte(id, valor) {
      const item = leer().cat.productos.find((x) => x.id === id);
      if (item) item.llevaCorte = valor;
      persistir();
    },
    async salir() { datos = null; try { localStorage.removeItem(CLAVE); } catch { /* nada */ } },
  };
}
