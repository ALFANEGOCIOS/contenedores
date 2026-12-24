// Modo demostración: datos de ejemplo guardados en este navegador. No toca Supabase.
import { hoyIso, normalizarNumero, pareceDePollo, sinTildes, venceInhem, verificarLocal } from "./reglas";
import type { CambioEstado, Catalogos, Contenedor, Demanda, Documento, Estado, Inhem, ItemCatalogo, Lista, Notificacion, Preventa, Repositorio, Saldo, Tipo } from "./types";

let YO = "Usuario demo";
const archivos = new Map<string, string>();

const iso = (dias: number) => {
  const d = new Date(Date.now() + dias * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

interface Consumo { cliente: string; producto: string; cantidad: number; preventaId: string }
interface Datos {
  c: Contenedor[]; h: Record<string, CambioEstado[]>; d: Documento[]; cat: Catalogos;
  p: Preventa[]; pd: Documento[]; inh: Inhem[]; dem: Demanda[]; cons: Consumo[];
  /** Avisos del equipo; cada persona tiene su propio «leído». */
  n: (Notificacion & { leidaPor: string[] })[];
}
/** Igual que en la base: por ahora quien crea la preventa también puede revisarla. */
const REVISOR_DISTINTO = false;
const SIN_REVISAR = { ok: null, nota: "", por: "", en: null };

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
  const ahora = new Date().toISOString();
  const inhem = (producto: string, marca: string | null, titular: "propio" | "importadora", importadora: string | null, registradoEn: string): Inhem =>
    ({ id: crypto.randomUUID(), producto, marca, titular, importadora, numero: "", registradoEn, venceEn: venceInhem(registradoEn), activo: true });
  const demanda = (cliente: string, producto: string, cantidad: number, nota: string): Demanda =>
    ({ id: crypto.randomUUID(), cliente, producto, cantidad, nota, activo: true, creadoPor: "Ana (ejemplo)", creadoEn: ahora });
  // Ejemplos para ver cada caso: INHEM propio vigente (pollo), de la importadora (aceite) y vencido (soda); demanda amplia, justa y casi agotada.
  const preventaEjemplo: Preventa = {
    id: "pv-ejemplo", tipo: "consignacion", bl: null, naviera: "CMA CGM", importadora: "ALIMPORT", nacionalizadora: "SLEO", cliente: "LA PALMA",
    notas: "Salida prevista la próxima semana.", estado: "revision", creadoPorId: "Ana (ejemplo)", creadoPor: "Ana (ejemplo)", creadoEn: ahora,
    deudas: SIN_REVISAR, licencia: SIN_REVISAR, revisadoPor: null, revisadoEn: null, revisadaPor: null, revisadaEn: null, devueltaPor: null, devueltaEn: null, devueltaNota: null, salida: null, eta: null, envioId: null, motivo: "", canceladaPor: null,
    contenedores: [
      { id: "pvc-1", numero: null, producto: "Pollo", marca: "Marca de ejemplo", corte: "Cuartos" },
      { id: "pvc-2", numero: null, producto: "Pollo", marca: "Marca de ejemplo", corte: "Muslos" },
    ],
  };
  return {
    c, h, d: [], p: [preventaEjemplo], pd: [], cons: [],
    n: [{ id: "n-ejemplo", tipo: "preventa_nueva", titulo: "Nueva preventa por revisar", detalle: "LA PALMA. Otra persona del equipo debe revisarla.", preventaId: "pv-ejemplo",
      por: "Ana (ejemplo)", creadaEn: ahora, leida: false, leidaPor: ["Ana (ejemplo)"] }],
    inh: [inhem("Pollo", null, "propio", null, "2024-03-10"), inhem("Aceite vegetal", null, "importadora", "MERCOTEX", "2023-09-01"), inhem("SODA RITZ", null, "propio", null, "2020-05-01")],
    dem: [demanda("LA PALMA", "Pollo", 12, "Orden de compra de diciembre"), demanda("BRISAMAR", "Aceite vegetal", 6, ""), demanda("LORKIN", "SODA RITZ", 20, "")],
    cat: {
      // Ejemplos: LA PALMA con la licencia por vencer, BRISAMAR vigente y LORKIN vencida; cada uno con sus importadoras.
      clientes: lista(nombres("cliente"), (n) => ({
        licenciaNumero: { "LA PALMA": "LS-2025-0418", BRISAMAR: "LS-2025-0771", LORKIN: "LS-2024-0230" }[n] ?? "",
        licenciaVence: { "LA PALMA": iso(20), BRISAMAR: iso(400), LORKIN: iso(-60) }[n] ?? null,
        importadoras: ({ "LA PALMA": ["ALIMPORT", "MERCOTEX"], BRISAMAR: ["MERCOTEX"], LORKIN: ["MAPRINTER"] } as Record<string, string[]>)[n] ?? [],
      })), importadoras: lista(nombres("importadora")), navieras: lista(nombres("naviera")),
      nacionalizadoras: lista(nombres("nacionalizadora")), marcas: lista(nombres("marca")),
      productos: lista(nombres("producto"), (n) => ({
        llevaCorte: pareceDePollo(n), origen: { Pollo: "EE. UU.", "Aceite vegetal": "Brasil", "SODA RITZ": "México" }[n] ?? "",
      })),
      cortes: lista(["Cuartos", "Muslos", "Pechuga", "Alitas"]),
    },
  };
}

const CLAVE = "contenedores-demo-v9";

export function repositorioDemo(): Repositorio {
  let datos: Datos | null = null;
  const leer = (): Datos => {
    if (datos) return datos;
    try {
      const guardado = localStorage.getItem(CLAVE);
      if (guardado) return (datos = JSON.parse(guardado));
    } catch { /* sin almacenamiento: se trabaja en memoria */ }
    datos = semilla();
    for (const x of [...datos.c, ...datos.p.flatMap((p) => p.contenedores)]) ligar(x.producto, x.marca);
    return datos;
  };
  const persistir = () => {
    try { localStorage.setItem(CLAVE, JSON.stringify(datos)); } catch { /* en memoria */ }
  };
  const cambiar = (c: Contenedor, nuevo: Estado) => {
    const { h } = leer();
    (h[c.id] ??= []).push({ id: crypto.randomUUID(), anterior: c.estado, nuevo, usuario: YO, fecha: new Date().toISOString() });
    const anterior = c.estado;
    c.estado = nuevo;
    avisarEstado(c, anterior);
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
    items.push({ id: crypto.randomUUID(), nombre: v, activo: true,
      ...(lista === "productos" ? { llevaCorte: pareceDePollo(v), origen: "" } : {}),
      ...(lista === "clientes" ? { licenciaNumero: "", licenciaVence: null, importadoras: [] } : {}) });
    return v;
  };
  /** Liga una marca a un producto (la base lo hace con el disparador liga_marca). */
  const ligar = (producto: string, marca: string) => {
    const p = datos?.cat.productos.find((x) => x.nombre === producto);
    const m = datos?.cat.marcas.find((x) => x.nombre === marca);
    if (!p || !m) return;
    p.marcas ??= [];
    if (!p.marcas.some((x) => x.id === m.id)) p.marcas.push({ id: m.id, nombre: m.nombre });
  };
  const ligado = (producto: string, marca: string) => { ligar(producto, marca); return marca; };
  /** Pone el origen a los productos nuevos de un envío o preventa (la base lo hace con registrar_producto). */
  const aplicarOrigenes = (origenes?: Record<string, string>) => {
    for (const [producto, origen] of Object.entries(origenes ?? {})) {
      const nombre = asegurar("productos", producto);
      const item = leer().cat.productos.find((x) => x.nombre === nombre);
      if (item && !item.origen && origen.trim()) item.origen = origen.trim();
    }
  };

  const nuevaDemo = (cat: Lista, nombre: string) => asegurar(cat, nombre);
  const saldos = (): Saldo[] => {
    const d = leer();
    const claves = new Map<string, { cliente: string; producto: string }>();
    [...d.dem, ...d.cons].forEach((x) => claves.set(`${sinTildes(x.cliente)}|${sinTildes(x.producto)}`, { cliente: x.cliente, producto: x.producto }));
    return [...claves.entries()].map(([k, v]) => {
      const total = d.dem.filter((x) => x.activo && `${sinTildes(x.cliente)}|${sinTildes(x.producto)}` === k).reduce((n, x) => n + x.cantidad, 0);
      const consumido = d.cons.filter((x) => `${sinTildes(x.cliente)}|${sinTildes(x.producto)}` === k).reduce((n, x) => n + x.cantidad, 0);
      return { ...v, total, consumido, restante: total - consumido };
    });
  };
  const preventa = (id: string) => {
    const p = leer().p.find((x) => x.id === id);
    if (!p) throw new Error("La preventa no existe");
    return p;
  };
  const enRevision = (id: string) => {
    const p = preventa(id);
    if (p.estado !== "revision") throw new Error("Esta preventa ya no está en revisión");
    return p;
  };
  /** Aviso por cambio de estado de un envío; los del mismo envío, tipo y persona en 5 minutos se juntan en uno (igual que la base). */
  const avisarEstado = (c: Contenedor, anterior: Estado) => {
    const d = leer();
    const del = d.c.filter((x) => x.envioId === c.envioId);
    let tipo = "envio_deshecho", titulo = "Cambio de estado deshecho", verbo = "Lo deshizo", hechos = del.length;
    let frase = `volvió a «${c.estado === "en_cuba" ? "Llegó a Cuba" : "Enviado"}»`;
    if (anterior === "enviado" && c.estado === "en_cuba") {
      tipo = "envio_llego"; titulo = "Envío llegó a Cuba"; verbo = "Lo marcó"; frase = "llegó a Cuba";
      hechos = del.filter((x) => x.estado === "en_cuba" || x.estado === "listo").length;
    } else if (anterior === "en_cuba" && c.estado === "listo") {
      tipo = "envio_listo"; titulo = "Envío listo para recoger"; verbo = "Lo marcó"; frase = "está listo para recoger";
      hechos = del.filter((x) => x.estado === "listo").length;
    }
    const cuenta = hechos < del.length ? ` (${hechos} de ${del.length} contenedores)` : "";
    const detalle = `El envío de ${c.cliente} con el BL ${c.bl} ${frase}${cuenta}. ${verbo} ${YO}.`;
    const lista = (d.n ??= []);
    const previo = lista.find((n) => n.tipo === tipo && n.envioId === c.envioId && n.por === YO && Date.now() - Date.parse(n.creadaEn) < 5 * 60 * 1000);
    if (previo) Object.assign(previo, { detalle, creadaEn: new Date().toISOString(), leidaPor: [YO] });
    else lista.unshift({ id: crypto.randomUUID(), tipo, titulo, detalle, preventaId: null, envioId: c.envioId, por: YO, creadaEn: new Date().toISOString(), leida: false, leidaPor: [YO] });
  };
  const etiqueta = (p: Preventa) => `${p.cliente}${p.bl ? ` · BL ${p.bl}` : ""}`;
  /** Crea un aviso para todo el equipo; quien lo provoca ya lo tiene leído (la base lo hace con notificar()). */
  const avisarEquipo = (tipo: string, titulo: string, detalle: string, preventaId: string) => {
    (leer().n ??= []).unshift({ id: crypto.randomUUID(), tipo, titulo, detalle, preventaId, por: YO, creadaEn: new Date().toISOString(), leida: false, leidaPor: [YO] });
  };
  /** Las mismas comprobaciones que hace la base antes de dar la preventa por revisada y antes de enviarla. */
  const comprobarEnvio = (p: Preventa) => {
    const d = leer();
    if (p.deudas.ok !== true) throw new Error("Falta dejar en orden la revisión de deudas del cliente");
    const v = verificarLocal({ ...p, contenedores: p.contenedores }, d.inh, saldos(), d.cat.clientes);
    if (v.inhem.some((i) => !i.ok)) throw new Error("Hay productos sin INHEM vigente");
    if (v.licencia.estado === "vencida" || v.licencia.estado === "sin_registro") throw new Error("El cliente no tiene licencia sanitaria vigente. Actualízala en Catálogos, apartado Clientes");
    if (!v.acreditado.ok) throw new Error("El cliente no está acreditado en esa importadora. Agrégalo en Catálogos, apartado Clientes");
    if (v.saldo.some((s) => s.estado === "bloqueado")) throw new Error("El cliente no tiene contenedores suficientes en su demanda. Registra una demanda nueva");
    return v;
  };
  const rev = (ok: boolean | null, nota: string) => ({ ok, nota: nota.trim(), por: ok === null ? "" : YO, en: ok === null ? null : new Date().toISOString() });

  const repo: Repositorio = {
    demo: true,
    async usuario() { return { id: YO, nombre: YO, correo: "demo@ejemplo.com" }; },
    async cambiarPersonaDemo() { YO = YO === "Usuario demo" ? "Compañero demo" : "Usuario demo"; return YO; },
    async actualizarPerfil(nombre) { YO = nombre.replace(/\s+/g, " ").trim(); },
    async contenedores() { return leer().c.map((c) => ({ ...c })); },
    async catalogos() { return JSON.parse(JSON.stringify(leer().cat)); },
    async historial(id) { return [...(leer().h[id] ?? [])].reverse(); },
    async guardarEnvio(e) {
      const d = leer();
      aplicarOrigenes(e.origenes);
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
          numero: normalizarNumero(x.numero), producto, marca: ligado(producto, asegurar("marcas", x.marca)),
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
    async marcarListoVarios(ids, precita, factura) {
      for (const id of ids) if (buscar(id).estado !== "en_cuba") throw new Error("Primero marca que el envío llegó a Cuba.");
      for (const id of ids) await this.marcarListo(id, precita, factura);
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
    async registrarProducto(nombre, origen) {
      if (!origen.trim()) throw new Error("Indica el país de origen del producto");
      aplicarOrigenes({ [nombre]: origen });
      persistir();
    },
    async ponerOrigenProducto(id, origen) {
      const item = leer().cat.productos.find((x) => x.id === id);
      if (!item) throw new Error("El producto no existe");
      if (!origen.trim()) throw new Error("Indica el país de origen del producto");
      item.origen = origen.trim();
      persistir();
    },
    async agregarMarcaProducto(productoId, marca) {
      if (!marca.trim()) throw new Error("Escribe el nombre de la marca");
      const p = leer().cat.productos.find((x) => x.id === productoId);
      if (!p) throw new Error("El producto no existe");
      ligar(p.nombre, asegurar("marcas", marca));
      persistir();
    },
    async quitarMarcaProducto(productoId, marcaId) {
      const p = leer().cat.productos.find((x) => x.id === productoId);
      if (p) p.marcas = (p.marcas ?? []).filter((m) => m.id !== marcaId);
      persistir();
    },
    async guardarCliente(c) {
      const clientes = leer().cat.clientes;
      const nombre = c.nombre.trim();
      if (!nombre) throw new Error("Escribe el nombre del cliente");
      let item = c.id ? clientes.find((x) => x.id === c.id) : undefined;
      if (clientes.some((x) => x.id !== item?.id && sinTildes(x.nombre) === sinTildes(nombre))) {
        if (c.id) throw new Error("Ya existe otro cliente con ese nombre");
        item = clientes.find((x) => sinTildes(x.nombre) === sinTildes(nombre));
      }
      if (!item) { asegurar("clientes", nombre); item = clientes.find((x) => x.nombre === nombre)!; }
      if (c.id && item.nombre !== nombre) {
        leer().c.forEach((x) => { if (x.cliente === item!.nombre) x.cliente = nombre; });
        leer().dem.forEach((x) => { if (x.cliente === item!.nombre) x.cliente = nombre; });
        leer().cons.forEach((x) => { if (x.cliente === item!.nombre) x.cliente = nombre; });
        leer().p.forEach((x) => { if (x.cliente === item!.nombre) x.cliente = nombre; });
        item.nombre = nombre;
      }
      item.activo = true;
      item.licenciaNumero = c.licenciaNumero.trim();
      item.licenciaVence = c.licenciaVence || null;
      item.importadoras = [...new Set(c.importadoras.map((i) => asegurar("importadoras", i)))];
      persistir();
    },
    async productoLlevaCorte(id, valor) {
      const item = leer().cat.productos.find((x) => x.id === id);
      if (item) item.llevaCorte = valor;
      persistir();
    },
    async preventas() { return JSON.parse(JSON.stringify(leer().p)); },
    async documentosPreventa() { return (leer().pd ?? []).map((x) => ({ ...x })); },
    async subirDocumentoPreventa(preventaId, archivo) {
      const p = enRevision(preventaId);
      const path = `demo/${crypto.randomUUID()}`;
      archivos.set(path, URL.createObjectURL(archivo));
      (leer().pd ??= []).push({ id: crypto.randomUUID(), envioId: p.id, contenedorId: null, nombre: archivo.name, path, tamano: archivo.size, subidoPor: YO, subidoEn: new Date().toISOString(), quitado: false });
      persistir();
    },
    async quitarDocumentoPreventa(id, quitado) {
      const doc = (leer().pd ?? []).find((x) => x.id === id);
      if (doc) { enRevision(doc.envioId); doc.quitado = quitado; }
      persistir();
    },
    async guardarPreventa(e) {
      aplicarOrigenes(e.origenes);
      const d = leer();
      let p = e.id ? preventa(e.id) : null;
      if (p && p.estado !== "revision") throw new Error("Esta preventa ya no se puede editar");
      if (e.contenedores.length === 0) throw new Error("Agrega al menos un contenedor");
      const campos = {
        tipo: e.tipo as Tipo, bl: e.bl.trim().toUpperCase() || null, naviera: nuevaDemo("navieras", e.naviera),
        importadora: nuevaDemo("importadoras", e.importadora), nacionalizadora: nuevaDemo("nacionalizadoras", e.nacionalizadora),
        cliente: nuevaDemo("clientes", e.cliente), notas: e.notas.trim(),
        contenedores: e.contenedores.map((x) => {
          const producto = asegurar("productos", x.producto);
          const lleva = d.cat.productos.find((q) => q.nombre === producto)?.llevaCorte;
          if (lleva && !x.corte.trim()) throw new Error("Falta el corte del pollo");
          return { id: x.id ?? crypto.randomUUID(), numero: normalizarNumero(x.numero) || null, producto, marca: ligado(producto, asegurar("marcas", x.marca)), corte: lleva ? asegurar("cortes", x.corte) : null };
        }),
      };
      if (p) Object.assign(p, campos, { deudas: SIN_REVISAR, licencia: SIN_REVISAR });
      else {
        p = { id: crypto.randomUUID(), ...campos, estado: "revision", creadoPorId: YO, creadoPor: YO, creadoEn: new Date().toISOString(),
          deudas: SIN_REVISAR, licencia: SIN_REVISAR, revisadoPor: null, revisadoEn: null, revisadaPor: null, revisadaEn: null, devueltaPor: null, devueltaEn: null, devueltaNota: null, salida: null, eta: null, envioId: null, motivo: "", canceladaPor: null };
        d.p.unshift(p);
        avisarEquipo("preventa_nueva", "Nueva preventa por revisar", `${p.cliente}${p.bl ? ` · BL ${p.bl}` : ""}. Otra persona del equipo debe revisarla.`, p.id);
      }
      persistir();
      return p.id;
    },
    async revisarPreventa(id, revision, ok, nota) {
      const p = enRevision(id);
      if (p.creadoPorId === YO && REVISOR_DISTINTO) throw new Error("Quien creó la preventa no puede revisarla. Pídele a otra persona que lo haga.");
      if (ok === false && !nota.trim()) throw new Error("Explica brevemente cuál es el problema");
      p[revision] = rev(ok, nota);
      persistir();
    },
    async ajustes() { return { revisorDistinto: REVISOR_DISTINTO }; },
    async marcarRevisada(id) {
      const p = enRevision(id);
      if (p.creadoPorId === YO && REVISOR_DISTINTO) throw new Error("Quien creó la preventa no puede darla por revisada. Debe hacerlo otra persona.");
      comprobarEnvio(p);
      Object.assign(p, { estado: "revisada", revisadaPor: YO, revisadaEn: new Date().toISOString(), devueltaPor: null, devueltaEn: null, devueltaNota: null });
      avisarEquipo("preventa_revisada", "Preventa revisada y lista para enviar", `${etiqueta(p)}. Revisada por ${YO}.`, p.id);
      persistir();
    },
    async devolverPreventa(id, nota) {
      const p = preventa(id);
      if (!nota.trim()) throw new Error("Explica qué hay que corregir");
      if (p.estado !== "revisada") throw new Error("Esta preventa no está revisada");
      Object.assign(p, { estado: "revision", revisadaPor: null, revisadaEn: null, devueltaPor: YO, devueltaEn: new Date().toISOString(), devueltaNota: nota.trim() });
      avisarEquipo("preventa_devuelta", "Preventa devuelta a revisión", `${etiqueta(p)}. ${YO} pide corregir: ${nota.trim()}`, p.id);
      persistir();
    },
    async notificaciones() {
      return (leer().n ?? []).map(({ leidaPor, ...n }) => ({ ...n, leida: leidaPor.includes(YO) }));
    },
    async marcarNotificacionesLeidas(ids) {
      for (const n of leer().n ?? []) if ((!ids || ids.includes(n.id)) && !n.leidaPor.includes(YO)) n.leidaPor.push(YO);
      persistir();
    },
    async cancelarPreventa(id, motivo) {
      const p = preventa(id);
      if (p.estado !== "revision" && p.estado !== "revisada") throw new Error("Esta preventa ya no se puede cancelar");
      if (!motivo.trim()) throw new Error("Escribe el motivo");
      Object.assign(p, { estado: "cancelada", motivo: motivo.trim(), canceladaPor: YO });
      avisarEquipo("preventa_cancelada", "Preventa cancelada", `${etiqueta(p)}. Cancelada por ${YO}: ${motivo.trim()}`, p.id);
      persistir();
    },
    async verificarPreventa(id) { const d = leer(); return verificarLocal(preventa(id), d.inh, saldos(), d.cat.clientes); },
    async convertirPreventa(id, x) {
      const d = leer();
      const p = preventa(id);
      if (p.estado === "revision") throw new Error("Primero hay que marcar la preventa como revisada");
      if (p.estado !== "revisada") throw new Error("Esta preventa ya no está pendiente de enviar");
      if (!x.salida || !x.eta) throw new Error("Indica la fecha de salida y la ETA a Cuba");
      if (x.eta < x.salida) throw new Error("La ETA no puede ser anterior a la fecha de salida");
      const numeros = p.contenedores.map((c) => normalizarNumero(x.numeros[c.id] ?? "") || c.numero);
      if (numeros.some((n) => !n)) throw new Error("Faltan números de contenedor");
      const bl = x.bl.trim().toUpperCase() || p.bl;
      if (!bl) throw new Error("Falta el número de BL");
      const v = comprobarEnvio(p);
      await repo.guardarEnvio({
        id: null, bl, tipo: p.tipo, naviera: p.naviera, importadora: p.importadora, nacionalizadora: p.nacionalizadora, cliente: p.cliente,
        eta: x.eta, entregaDocumentos: null, notas: p.notas,
        contenedores: p.contenedores.map((c, i) => ({ id: null, numero: numeros[i]!, producto: c.producto, marca: c.marca, corte: c.corte ?? "" })),
      });
      const envioId = d.c.find((c) => c.bl === bl)!.envioId;
      // El Packing List y demás documentos pasan a los documentos del envío.
      (d.pd ?? []).filter((x) => x.envioId === id).forEach((x) => d.d.push({ ...x, id: crypto.randomUUID(), envioId }));
      v.saldo.forEach((s) => d.cons.push({ cliente: p.cliente, producto: s.producto, cantidad: s.solicitados, preventaId: id }));
      Object.assign(p, { estado: "enviada", bl, salida: x.salida, eta: x.eta, envioId, revisadoPor: YO, revisadoEn: new Date().toISOString() });
      p.contenedores.forEach((c, i) => (c.numero = numeros[i]));
      avisarEquipo("preventa_enviada", "Preventa pasada a Envíos", `${etiqueta(p)}. Ya está en Envíos con el BL ${bl}.`, p.id);
      persistir();
    },
    async inhem() { return leer().inh.map((r) => ({ ...r })); },
    async guardarInhem(e) {
      const d = leer();
      if (!e.registradoEn) throw new Error("Indica la fecha de registro");
      if (e.titular === "importadora" && !e.importadora.trim()) throw new Error("Falta un dato del envío");
      const campos = {
        producto: asegurar("productos", e.producto), marca: e.marca.trim() ? asegurar("marcas", e.marca) : null, titular: e.titular,
        importadora: e.titular === "importadora" ? asegurar("importadoras", e.importadora) : null, numero: e.numero.trim(),
        registradoEn: e.registradoEn, venceEn: venceInhem(e.registradoEn),
      };
      const previo = e.id ? d.inh.find((r) => r.id === e.id) : null;
      if (e.id && !previo) throw new Error("El registro no existe");
      if (previo) Object.assign(previo, campos);
      else d.inh.push({ id: crypto.randomUUID(), activo: true, ...campos });
      persistir();
    },
    async activarInhem(id, activo) { const r = leer().inh.find((x) => x.id === id); if (r) r.activo = activo; persistir(); },
    async demandas() { return leer().dem.map((x) => ({ ...x })).reverse(); },
    async saldos() { return saldos(); },
    async agregarDemanda(cliente, producto, cantidad, nota) {
      if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 10000) throw new Error("La cantidad debe estar entre 1 y 10000");
      leer().dem.push({ id: crypto.randomUUID(), cliente: asegurar("clientes", cliente), producto: asegurar("productos", producto), cantidad, nota: nota.trim(), activo: true, creadoPor: YO, creadoEn: new Date().toISOString() });
      persistir();
    },
    async activarDemanda(id, activo) { const x = leer().dem.find((q) => q.id === id); if (x) x.activo = activo; persistir(); },
    async salir() { datos = null; try { localStorage.removeItem(CLAVE); } catch { /* nada */ } },
  };
  return repo;
}
