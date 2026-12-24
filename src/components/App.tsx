"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Archive, ArrowDown, ArrowUp, Bell, Boxes, ClipboardCheck, Download, LogOut, Menu, MoreHorizontal, Paperclip, Plus, Search, ShieldCheck, SlidersHorizontal, Tags, UserRound, X } from "lucide-react";
import { exportarExcel } from "@/lib/excel";
import { ESTADOS, SIN_FILTROS, TIPOS, agruparEnvios, diasHasta, fecha, filtrar, nombreEstado, ordenar, paresCompletos, pasoEstado, type Columna, type Filtros, type ParProductoMarca } from "@/lib/reglas";
import type { Catalogos, Contenedor, Documento, Envio, EnvioEntrada, Notificacion, Repositorio } from "@/lib/types";
import Catalogos_ from "./Catalogos";
import DetalleEnvio, { type Acciones } from "./DetalleEnvio";
import DialogoListo from "./DialogoListo";
import FormularioEnvio, { type Adjuntos } from "./FormularioEnvio";
import Notificaciones from "./Notificaciones";
import Perfil from "./Perfil";
import Preventas from "./Preventas";
import Seguridad from "./Seguridad";
import { Avance, Modal, Tipo } from "./ui";

const POR_PAGINA = 50;
const COLUMNAS: [Columna, string][] = [
  ["bl", "BL"], ["tipo", "Tipo"], ["cliente", "Cliente"], ["importadora", "Importadora"], ["naviera", "Naviera"],
  ["eta", "ETA"], ["contenedores", "Contenedores"], ["estado", "Estado"],
];
const VACIO: Catalogos = { importadoras: [], nacionalizadoras: [], clientes: [], navieras: [], productos: [], marcas: [], cortes: [] };

function cuando(e: Envio) {
  if (e.estado !== "enviado") return null;
  const d = diasHasta(e.eta);
  if (d < 0) return <small className="texto-aviso">ETA pasada hace {-d} {d === -1 ? "día" : "días"}</small>;
  return <small>{d === 0 ? "Hoy" : d === 1 ? "Mañana" : `En ${d} días`}</small>;
}

type Confirmacion = { titulo: string; texto: string; boton: string; accion: () => Promise<void> };

export default function App({ repo }: { repo: Repositorio }) {
  const [todos, setTodos] = useState<Contenedor[] | null>(null);
  const [catalogos, setCatalogos] = useState<Catalogos>(VACIO);
  const [pares, setPares] = useState<ParProductoMarca[]>([]);
  const [usuario, setUsuario] = useState("");
  const [correo, setCorreo] = useState("");
  const [perfil, setPerfil] = useState(false);
  const [docs, setDocs] = useState<Documento[]>([]);
  const [vista, setVista] = useState<"activos" | "archivados" | "catalogos" | "preventas" | "avisos">("activos");
  const [avisos, setAvisos] = useState<Notificacion[] | null>(null);
  const [abrirPreventa, setAbrirPreventa] = useState<string | null>(null);
  const [revisorDistinto, setRevisorDistinto] = useState(true);
  const [menuAbierto, setMenuAbierto] = useState(false); // menú lateral en el móvil
  const [miId, setMiId] = useState("");
  const [filtros, setFiltros] = useState<Filtros>(SIN_FILTROS);
  const [masFiltros, setMasFiltros] = useState(false);
  const [orden, setOrden] = useState<{ col: Columna; asc: boolean }>({ col: "eta", asc: true });
  const [pagina, setPagina] = useState(0);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [detalle, setDetalle] = useState<string | null>(null);
  const [listo, setListo] = useState<string | null>(null);
  const [formulario, setFormulario] = useState<{ envioId: string | null } | null>(null);
  const [seguridad, setSeguridad] = useState(false);
  const [confirmacion, setConfirmacion] = useState<Confirmacion | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [mensaje, setMensaje] = useState<{ texto: string; error?: boolean } | null>(null);
  const [errorCarga, setErrorCarga] = useState("");

  const avisar = useCallback((texto: string, error = false) => setMensaje({ texto, error }), []);
  const avisarError = useCallback((t: string) => avisar(t, true), [avisar]);

  const cargar = useCallback(async () => {
    const [lista, cat, archivos, preventas] = await Promise.all([
      repo.contenedores(), repo.catalogos(), repo.documentos(),
      repo.preventas().catch(() => []), // si aún no se aplicó la migración de preventas, el resto sigue funcionando
    ]);
    setPares(paresCompletos(lista, preventas, cat.productos));
    repo.ajustes().then((a) => setRevisorDistinto(a.revisorDistinto)).catch(() => {});
    setDocs(archivos);
    setTodos(lista);
    setCatalogos(cat);
    setErrorCarga("");
  }, [repo]);

  // Avisos del equipo: se recargan al cambiar algo, al volver a la pestaña y cada medio minuto.
  // Cuando llega uno nuevo mientras la app está abierta, sale un mensaje corto.
  const vistos = useRef<Set<string> | null>(null);
  const cargarAvisos = useCallback(async () => {
    try {
      const lista = await repo.notificaciones();
      const antes = vistos.current;
      vistos.current = new Set(lista.map((n) => n.id));
      if (antes) {
        const nuevos = lista.filter((n) => !n.leida && !antes.has(n.id));
        if (nuevos.length) avisar(nuevos.length === 1 ? `${nuevos[0].titulo}: ${nuevos[0].detalle}` : `${nuevos.length} avisos nuevos en Notificaciones.`);
      }
      setAvisos(lista);
    } catch { /* los avisos no son imprescindibles: la app sigue funcionando */ }
  }, [repo, avisar]);
  useEffect(() => {
    cargarAvisos();
    const volver = () => { if (document.visibilityState === "visible") cargarAvisos(); };
    document.addEventListener("visibilitychange", volver);
    const reloj = setInterval(volver, 30000);
    return () => { document.removeEventListener("visibilitychange", volver); clearInterval(reloj); };
  }, [cargarAvisos]);
  const sinLeer = (avisos ?? []).filter((n) => !n.leida).length;
  const abierta = useCallback(() => setAbrirPreventa(null), []);
  const leer = async (ids: string[] | null) => { await repo.marcarNotificacionesLeidas(ids).catch((e) => avisar(e.message, true)); await cargarAvisos(); };

  useEffect(() => {
    repo.usuario().then((u) => { setUsuario(u.nombre); setCorreo(u.correo); setMiId(u.id); }).catch(() => {});
    cargar().catch((e) => setErrorCarga(e.message));
    const volver = () => { if (document.visibilityState === "visible") cargar().catch(() => {}); };
    document.addEventListener("visibilitychange", volver);
    return () => document.removeEventListener("visibilitychange", volver);
  }, [repo, cargar]);

  useEffect(() => {
    if (!menuAbierto) return;
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && setMenuAbierto(false);
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [menuAbierto]);

  useEffect(() => {
    if (!mensaje || mensaje.error) return;
    const t = setTimeout(() => setMensaje(null), 4000);
    return () => clearTimeout(t);
  }, [mensaje]);

  useEffect(() => {
    if (!menu) return;
    const cerrar = () => setMenu(null);
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && cerrar();
    window.addEventListener("click", cerrar);
    window.addEventListener("scroll", cerrar, true);
    window.addEventListener("keydown", tecla);
    return () => { window.removeEventListener("click", cerrar); window.removeEventListener("scroll", cerrar, true); window.removeEventListener("keydown", tecla); };
  }, [menu]);

  const envios = useMemo(() => (vista === "catalogos" || vista === "preventas" || vista === "avisos" ? [] : agruparEnvios(todos ?? [], vista)), [todos, vista]);
  const filtrados = useMemo(() => ordenar(filtrar(envios, filtros), orden.col, orden.asc), [envios, filtros, orden]);
  const paginas = Math.max(1, Math.ceil(filtrados.length / POR_PAGINA));
  const paginaReal = Math.min(pagina, paginas - 1);
  const visibles = filtrados.slice(paginaReal * POR_PAGINA, (paginaReal + 1) * POR_PAGINA);
  const seleccion = filtrados.filter((e) => marcados.has(e.envioId));
  const sinEstado = useMemo(() => filtrar(envios, { ...filtros, estado: "" }), [envios, filtros]);
  const porId = (id: string | null) => envios.find((e) => e.envioId === id);
  const porIdContenedor = (id: string | null) => todos?.find((c) => c.id === id);
  const opciones = (k: "importadora" | "cliente") => [...new Set(envios.map((e) => e[k]))].sort();
  const filtrando = JSON.stringify(filtros) !== JSON.stringify(SIN_FILTROS);
  const extras = [filtros.tipo, filtros.importadora, filtros.cliente, filtros.desde, filtros.hasta].filter(Boolean).length;
  const contenedoresDe = (lista: Envio[]) => lista.flatMap((e) => e.contenedores);

  const filtro = (cambio: Partial<Filtros>) => { setFiltros((f) => ({ ...f, ...cambio })); setPagina(0); setMarcados(new Set()); };
  const ir = (v: "activos" | "archivados" | "catalogos" | "preventas" | "avisos") => { setVista(v); setFiltros(SIN_FILTROS); setMarcados(new Set()); setPagina(0); };

  async function ejecutar(accion: () => Promise<void>, exito: string) {
    try {
      await accion();
      await cargar();
      cargarAvisos();
      avisar(exito);
    } catch (e) {
      avisarError((e as Error).message);
      await cargar().catch(() => {}); // la pantalla pudo quedar vieja: se refresca con lo que hay ahora
    }
  }

  const acciones: Acciones = {
    ver: (e) => setDetalle(e.envioId),
    llegada: (e) => {
      const ids = e.contenedores.filter((c) => c.estado === "enviado" && !c.archivado).map((c) => c.id);
      ejecutar(() => repo.marcarLlegada(ids), ids.length === 1 ? `${e.bl} llegó a Cuba.` : `${e.bl} llegó a Cuba, con sus ${ids.length} contenedores.`);
    },
    listo: (e) => setListo(e.envioId),
    editar: (e) => { setDetalle(null); setFormulario({ envioId: e.envioId }); },
    deshacer: (e) => {
      const anterior = ESTADOS[pasoEstado(e.estado) - 1].valor;
      const cs = e.contenedores.filter((c) => c.estado === e.estado && !c.archivado);
      setConfirmacion({
        titulo: "Deshacer estado",
        texto: `${e.bl} volverá a «${nombreEstado(anterior)}»${cs.length > 1 ? `, con sus ${cs.length} contenedores` : ""}.${e.estado === "listo" ? " La pre-cita y la factura dejarán de estar adjuntas y habrá que subirlas otra vez." : ""}`,
        boton: "Deshacer",
        accion: () => ejecutar(async () => { for (const c of cs) await repo.deshacerEstado(c.id, c.estado); }, `${e.bl} volvió a «${nombreEstado(anterior)}».`),
      });
    },
    archivar: (e) => {
      const ids = e.contenedores.map((c) => c.id);
      if (vista === "archivados") { setDetalle(null); ejecutar(() => repo.archivar(ids, false), `Envío ${e.bl} restaurado.`); return; }
      setConfirmacion({
        titulo: "Archivar envío",
        texto: `El envío ${e.bl} y sus ${ids.length} ${ids.length === 1 ? "contenedor saldrán" : "contenedores saldrán"} del listado. Puedes restaurarlo desde «Archivados».`.replace("1 contenedor saldrán", "contenedor saldrá"),
        boton: "Archivar",
        accion: async () => { await ejecutar(() => repo.archivar(ids, true), `Envío ${e.bl} archivado.`); setDetalle(null); },
      });
    },
  };

  async function guardar(envio: EnvioEntrada, adjuntos: Adjuntos) {
    await repo.guardarEnvio(envio);
    // El envío ya está guardado: si un archivo falla, se avisa cuál para subirlo desde el detalle.
    const fallidos: string[] = [];
    if (adjuntos.envio.length || adjuntos.porNumero.length) {
      try {
        const propios = (await repo.contenedores()).filter((c) => c.bl === envio.bl.trim().toUpperCase());
        const subir = (contenedorId: string | null, f: File) =>
          repo.subirDocumento(propios[0].envioId, contenedorId, f).catch(() => { fallidos.push(f.name); });
        for (const f of adjuntos.envio) await subir(null, f);
        for (const [numero, archivos] of adjuntos.porNumero) {
          const id = propios.find((c) => c.numero === numero)!.id;
          for (const f of archivos) await subir(id, f);
        }
      } catch {
        fallidos.push(...adjuntos.envio.map((f) => f.name), ...adjuntos.porNumero.flatMap(([, a]) => a.map((f) => f.name)));
      }
    }
    setFormulario(null);
    await cargar().catch(() => {});
    if (fallidos.length) avisarError(`El envío se guardó, pero no se pudo subir: ${fallidos.join(", ")}. Súbelo desde el detalle del contenedor.`);
    else avisar(`Envío ${envio.bl.trim()} guardado.`);
  }

  // Documentos guardados del envío y de sus contenedores.
  const clip = (e: Envio) => {
    const n = docs.filter((d) => !d.quitado && d.envioId === e.envioId).length;
    return n > 0 && (
      <button className="clip" onClick={() => acciones.ver(e)} aria-label={`${n} documentos de ${e.bl}`}><Paperclip size={13} />{n}</button>
    );
  };

  const exportar = () => {
    // Con selección o filtros se exporta lo que se ve; sin ellos, todo (incluidos archivados) como respaldo.
    const filas = seleccion.length ? contenedoresDe(seleccion) : filtrando || vista === "archivados" ? contenedoresDe(filtrados) : (todos ?? []);
    exportarExcel(filas).then(() => avisar(`Excel con ${filas.length} contenedores generado.`)).catch(() => avisarError("No se pudo generar el Excel."));
  };

  const porLlegar = contenedoresDe(seleccion).filter((c) => c.estado === "enviado" && !c.archivado);

  const marcar = (id: string) => setMarcados((m) => { const n = new Set(m); if (!n.delete(id)) n.add(id); return n; });
  const todosMarcados = visibles.length > 0 && visibles.every((e) => marcados.has(e.envioId));

  const botonMenu = (e: Envio) => (
    <button className="icono" aria-label={`Más acciones para ${e.bl}`} aria-expanded={menu?.id === e.envioId}
      onClick={(ev) => { ev.stopPropagation(); const r = ev.currentTarget.getBoundingClientRect(); setMenu(menu?.id === e.envioId ? null : { id: e.envioId, x: r.right, y: r.bottom }); }}>
      <MoreHorizontal size={18} />
    </button>
  );

  const nav = (
    <nav aria-label="Secciones" onClick={() => setMenuAbierto(false)}>
      <button className={vista === "preventas" ? "activo" : ""} onClick={() => ir("preventas")}><ClipboardCheck size={20} /><span>Preventas</span></button>
      <button className={vista === "avisos" ? "activo" : ""} onClick={() => ir("avisos")} aria-label={sinLeer ? `Notificaciones, ${sinLeer} sin leer` : "Notificaciones"}>
        <span className="con-insignia"><Bell size={20} />{sinLeer > 0 && <em className="contador-avisos">{sinLeer > 9 ? "9+" : sinLeer}</em>}</span><span>Avisos</span>
      </button>
      <button className={vista === "activos" ? "activo" : ""} onClick={() => ir("activos")}><Boxes size={20} /><span>Envíos</span></button>
      <button className={vista === "archivados" ? "activo" : ""} onClick={() => ir("archivados")}><Archive size={20} /><span>Archivados</span></button>
      <button className={vista === "catalogos" ? "activo" : ""} onClick={() => ir("catalogos")}><Tags size={20} /><span>Catálogos</span></button>
      <button onClick={() => setPerfil(true)}><UserRound size={20} /><span>Mi perfil</span></button>
      {repo.cambiarPersonaDemo && (
        <button onClick={() => repo.cambiarPersonaDemo!().then((n) => { setUsuario(n); setMiId(n); cargarAvisos(); avisar(`Ahora eres «${n}». Sirve para probar que una persona crea y otra revisa.`); })}>
          <UserRound size={20} /><span>Cambiar de persona</span>
        </button>
      )}
      <button onClick={() => setSeguridad(true)}><ShieldCheck size={20} /><span>Seguridad</span></button>
      <button className="salir" onClick={() => repo.salir().then(() => { if (repo.demo) { cargar(); avisar("Datos de ejemplo restablecidos."); } })}>
        <LogOut size={20} /><span>{repo.demo ? "Reiniciar demo" : "Salir"}</span>
      </button>
    </nav>
  );

  const menuE = menu && porId(menu.id);
  const titulo = vista === "activos" ? "Envíos" : vista === "archivados" ? "Archivados" : vista === "preventas" ? "Preventas" : vista === "avisos" ? "Notificaciones" : "Catálogos";

  return (
    <div className="marco">
      <div className="barra-movil">
        <button className="icono" aria-label={sinLeer ? `Abrir menú, ${sinLeer} avisos sin leer` : "Abrir menú"} aria-expanded={menuAbierto} aria-controls="menu-lateral" onClick={() => setMenuAbierto(true)}>
          <span className="con-insignia"><Menu size={24} />{sinLeer > 0 && <em className="contador-avisos">{sinLeer > 9 ? "9+" : sinLeer}</em>}</span>
        </button>
        <p className="marca-corta">Control de contenedores</p>
      </div>
      {menuAbierto && <div className="velo" onClick={() => setMenuAbierto(false)} aria-hidden />}
      <aside id="menu-lateral" className={menuAbierto ? "abierto" : ""}>
        <button className="icono cerrar-menu" aria-label="Cerrar menú" onClick={() => setMenuAbierto(false)}><X size={22} /></button>
        <p className="marca"><span aria-hidden><i /><i /><i /></span>Control de contenedores</p>
        {nav}
        <p className="quien">{usuario}{repo.demo && <small>Datos de ejemplo</small>}</p>
      </aside>

      <main>
        <header className="cabecera">
          <h1>{titulo}</h1>
          {repo.demo && <span className="etiqueta-demo">Demostración</span>}
          {vista !== "catalogos" && vista !== "preventas" && vista !== "avisos" && (
            <div>
              <button className="boton" onClick={exportar} disabled={!todos?.length}><Download size={17} /> <span>Exportar a Excel</span></button>
              <button className="boton principal" onClick={() => setFormulario({ envioId: null })} disabled={!todos}><Plus size={17} /> Nuevo envío</button>
            </div>
          )}
        </header>

        {vista === "avisos" ? (
          <Notificaciones lista={avisos}
            onLeer={(n) => leer([n.id])}
            onLeerTodas={() => leer(null)}
            onAbrir={(n) => {
              leer([n.id]);
              if (n.preventaId) { setAbrirPreventa(n.preventaId); ir("preventas"); }
              else if (n.envioId) { ir("activos"); setDetalle(n.envioId); }
            }} />
        ) : vista === "preventas" ? (
          <Preventas repo={repo} catalogos={catalogos} contenedores={todos ?? []} miId={miId} onEnvioCreado={cargar} avisar={avisar}
            abrirId={abrirPreventa} onAbierta={abierta} onAvisos={cargarAvisos} revisorDistinto={revisorDistinto} />
        ) : vista === "catalogos" ? (
          <Catalogos_ catalogos={catalogos} repo={repo} onCambio={cargar} onError={avisarError} />
        ) : (<>
        <div className="ruta" role="group" aria-label="Filtrar por estado">
          {[{ valor: "" as const, nombre: vista === "activos" ? "Todos" : "Archivados" }, ...ESTADOS].map((e) => (
            <button key={e.valor} className={`${e.valor || "todos"} ${filtros.estado === e.valor ? "activo" : ""}`}
              aria-pressed={filtros.estado === e.valor} onClick={() => filtro({ estado: e.valor })}>
              <b>{todos ? sinEstado.filter((x) => !e.valor || x.estado === e.valor).length : "–"}</b>
              <span>{e.nombre}</span>
            </button>
          ))}
        </div>

        <section className="tabla-caja">
          <div className="barra">
            <label className="buscador">
              <Search size={18} aria-hidden />
              <input type="search" placeholder="Buscar BL, contenedor, cliente, producto…" aria-label="Buscar" value={filtros.texto} onChange={(e) => filtro({ texto: e.target.value })} />
            </label>
            <button className="boton solo-movil" aria-expanded={masFiltros} onClick={() => setMasFiltros(!masFiltros)}>
              <SlidersHorizontal size={17} /> Filtros{extras ? ` (${extras})` : ""}
            </button>
            <div className={`filtros ${masFiltros ? "abiertos" : ""}`}>
              <select aria-label="Tipo de envío" value={filtros.tipo} onChange={(e) => filtro({ tipo: e.target.value as Filtros["tipo"] })}>
                <option value="">Todos los tipos</option>
                {TIPOS.map((t) => <option key={t.valor} value={t.valor}>{t.nombre}</option>)}
              </select>
              <select aria-label="Importadora" value={filtros.importadora} onChange={(e) => filtro({ importadora: e.target.value })}>
                <option value="">Todas las importadoras</option>
                {opciones("importadora").map((x) => <option key={x}>{x}</option>)}
              </select>
              <select aria-label="Cliente" value={filtros.cliente} onChange={(e) => filtro({ cliente: e.target.value })}>
                <option value="">Todos los clientes</option>
                {opciones("cliente").map((x) => <option key={x}>{x}</option>)}
              </select>
              <label className="rango">ETA desde <input type="date" value={filtros.desde} onChange={(e) => filtro({ desde: e.target.value })} /></label>
              <label className="rango">hasta <input type="date" value={filtros.hasta} onChange={(e) => filtro({ hasta: e.target.value })} /></label>
              {filtrando && <button className="boton fantasma" onClick={() => filtro(SIN_FILTROS)}>Quitar filtros</button>}
            </div>
          </div>

          {seleccion.length > 0 && (
            <div className="seleccion">
              <button className="icono" aria-label="Quitar selección" onClick={() => setMarcados(new Set())}><X size={18} /></button>
              <b>{seleccion.length} {seleccion.length === 1 ? "envío seleccionado" : "envíos seleccionados"}</b>
              <div>
                {porLlegar.length > 0 && (
                  <button className="boton" onClick={() => setConfirmacion({
                    titulo: "Marcar llegada", texto: `${porLlegar.length} ${porLlegar.length === 1 ? "contenedor pasará" : "contenedores pasarán"} a «Llegó a Cuba».`, boton: "Marcar llegada",
                    accion: () => ejecutar(async () => { await repo.marcarLlegada(porLlegar.map((c) => c.id)); setMarcados(new Set()); }, "Llegada registrada."),
                  })}>Llegó a Cuba ({porLlegar.length})</button>
                )}
                <button className="boton" onClick={exportar}>Exportar</button>
                <button className="boton" onClick={() => {
                  const ids = contenedoresDe(seleccion).map((c) => c.id), restaurar = vista === "archivados";
                  setConfirmacion({
                    titulo: restaurar ? "Restaurar" : "Archivar", boton: restaurar ? "Restaurar" : "Archivar",
                    texto: restaurar ? `${seleccion.length} ${seleccion.length === 1 ? "envío volverá" : "envíos volverán"} al listado.` : `${seleccion.length} ${seleccion.length === 1 ? "envío saldrá" : "envíos saldrán"} del listado. Puedes restaurarlos desde «Archivados».`,
                    accion: () => ejecutar(async () => { await repo.archivar(ids, !restaurar); setMarcados(new Set()); }, restaurar ? "Restaurados." : "Archivados."),
                  });
                }}>{vista === "archivados" ? "Restaurar" : "Archivar"}</button>
              </div>
            </div>
          )}

          {errorCarga ? (
            <div className="vacio"><b>No se pudieron cargar los envíos</b><p>{errorCarga}</p><button className="boton" onClick={() => cargar().catch((e) => setErrorCarga(e.message))}>Reintentar</button></div>
          ) : !todos ? (
            <div className="vacio"><p>Cargando envíos…</p></div>
          ) : filtrados.length === 0 ? (
            <div className="vacio">
              {filtrando ? <><b>Nada coincide con la búsqueda</b><p>Prueba con otro dato o quita los filtros.</p><button className="boton" onClick={() => filtro(SIN_FILTROS)}>Quitar filtros</button></>
                : vista === "archivados" ? <><b>No hay envíos archivados</b><p>Lo que archives aparecerá aquí y podrás restaurarlo.</p></>
                : <><b>Todavía no hay envíos</b><p>Registra el primer BL con sus contenedores.</p><button className="boton principal" onClick={() => setFormulario({ envioId: null })}>Nuevo envío</button></>}
            </div>
          ) : (
            <>
              <div className="desliza">
                <table>
                  <thead>
                    <tr>
                      <th className="marca-fila"><input type="checkbox" aria-label="Seleccionar la página" checked={todosMarcados}
                        onChange={() => setMarcados((m) => { const n = new Set(m); visibles.forEach((e) => (todosMarcados ? n.delete(e.envioId) : n.add(e.envioId))); return n; })} /></th>
                      {COLUMNAS.map(([col, nombre]) => (
                        <th key={col} aria-sort={orden.col === col ? (orden.asc ? "ascending" : "descending") : undefined}>
                          <button onClick={() => setOrden({ col, asc: orden.col === col ? !orden.asc : true })}>
                            {nombre}{orden.col === col && (orden.asc ? <ArrowUp size={13} /> : <ArrowDown size={13} />)}
                          </button>
                        </th>
                      ))}
                      <th><span className="oculto">Acciones</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibles.map((e) => (
                      <tr key={e.envioId} className={marcados.has(e.envioId) || detalle === e.envioId ? "sel" : ""}>
                        <td className="marca-fila"><input type="checkbox" aria-label={`Seleccionar ${e.bl}`} checked={marcados.has(e.envioId)} onChange={() => marcar(e.envioId)} /></td>
                        <td><button className="abrir bl-grande" onClick={() => acciones.ver(e)}>{e.bl}</button>{clip(e)}</td>
                        <td><Tipo tipo={e.tipo} /></td>
                        <td><b>{e.cliente}</b></td>
                        <td>{e.importadora}</td>
                        <td>{e.naviera}</td>
                        <td>{fecha(e.eta)}{cuando(e)}</td>
                        <td>{e.contenedores.length}</td>
                        <td><Avance envio={e} /></td>
                        <td><div className="acciones"><button className="boton chico" onClick={() => acciones.ver(e)}>Abrir</button>{botonMenu(e)}</div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <ul className="tarjetas">
                {visibles.map((e) => (
                  <li key={e.envioId} className={e.estado}>
                    <div>
                      <input type="checkbox" aria-label={`Seleccionar ${e.bl}`} checked={marcados.has(e.envioId)} onChange={() => marcar(e.envioId)} />
                      <button className="abrir bl-grande" onClick={() => acciones.ver(e)}>{e.bl}</button>
                      {clip(e)}
                      {botonMenu(e)}
                    </div>
                    <p><b>{e.cliente}</b> <Tipo tipo={e.tipo} /></p>
                    <p className="tenue">{e.importadora}, ETA {fecha(e.eta)}, {e.contenedores.length} {e.contenedores.length === 1 ? "contenedor" : "contenedores"}</p>
                    <div><Avance envio={e} /><button className="boton chico" onClick={() => acciones.ver(e)}>Abrir</button></div>
                  </li>
                ))}
              </ul>

              <div className="paginas">
                <span>{filtrados.length} {filtrados.length === 1 ? "envío" : "envíos"}</span>
                {paginas > 1 && (
                  <div>
                    <button className="boton chico" disabled={paginaReal === 0} onClick={() => setPagina(paginaReal - 1)}>Anterior</button>
                    <span>Página {paginaReal + 1} de {paginas}</span>
                    <button className="boton chico" disabled={paginaReal >= paginas - 1} onClick={() => setPagina(paginaReal + 1)}>Siguiente</button>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
        </>)}
      </main>

      {menu && menuE && (
        <div className="menu" style={{ left: menu.x, top: Math.min(menu.y + 4, window.innerHeight - 220) }} onClick={() => setMenu(null)}>
          <button onClick={() => acciones.ver(menuE)}>Ver detalle</button>
          {menuE.conteo.enviado > 0 && vista !== "archivados" && <button onClick={() => acciones.llegada(menuE)}>El envío llegó a Cuba</button>}
          {menuE.conteo.enviado === 0 && menuE.conteo.en_cuba > 0 && vista !== "archivados" && <button onClick={() => acciones.listo(menuE)}>Marcar listo para recoger</button>}
          <button onClick={() => acciones.editar(menuE)}>Editar envío</button>
          <button onClick={() => acciones.archivar(menuE)}>{vista === "archivados" ? "Restaurar" : "Archivar"}</button>
        </div>
      )}

      {detalle && porId(detalle) && <DetalleEnvio envio={porId(detalle)!} docs={docs} onCambio={cargar} repo={repo} acciones={acciones} onCerrar={() => setDetalle(null)} />}
      {listo && porId(listo) && (
        <DialogoListo bl={porId(listo)!.bl} cs={porId(listo)!.contenedores.filter((c) => c.estado === "en_cuba" && !c.archivado)} onCerrar={() => setListo(null)} onConfirmar={async (p, f) => {
          const e = porId(listo)!;
          await repo.marcarListoVarios(e.contenedores.filter((c) => c.estado === "en_cuba" && !c.archivado).map((c) => c.id), p, f);
          setListo(null);
          await cargar();
          avisar(`${e.bl} está listo para recoger.`);
        }} />
      )}
      {formulario && <FormularioEnvio documentos={docs} envioId={formulario.envioId} contenedores={todos ?? []} pares={pares} catalogos={catalogos} onCerrar={() => setFormulario(null)} onGuardar={guardar} />}
      {perfil && <Perfil repo={repo} nombre={usuario} correo={correo} onGuardado={(n) => { setUsuario(n); avisar("Nombre actualizado."); cargar().catch(() => {}); }} onCerrar={() => setPerfil(false)} />}
      {seguridad && <Seguridad demo={repo.demo} onCerrar={() => setSeguridad(false)} />}
      {confirmacion && (
        <Modal titulo={confirmacion.titulo} onCerrar={() => setConfirmacion(null)} pie={
          <>
            <button className="boton" onClick={() => setConfirmacion(null)}>Cancelar</button>
            <button className="boton principal" onClick={() => { setConfirmacion(null); confirmacion.accion(); }}>{confirmacion.boton}</button>
          </>
        }><p>{confirmacion.texto}</p></Modal>
      )}
      <div role="status" aria-live="polite">
        {mensaje && (
          <div className={`toast ${mensaje.error ? "error" : ""}`}>
            {mensaje.texto}
            <button className="icono" aria-label="Cerrar aviso" onClick={() => setMensaje(null)}><X size={16} /></button>
          </div>
        )}
      </div>
    </div>
  );
}
