"use client";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { TIPOS, digitoCorrecto, erroresEnvio, formatoValido, llevaCorte, marcasDe, normalizarNumero, productosDeMarca, sinTildes, type ParProductoMarca } from "@/lib/reglas";
import type { Catalogos, Contenedor, Documento, EnvioEntrada, ItemCatalogo, Lista } from "@/lib/types";
import { Adjuntar, Pendientes } from "./Documentos";
import { Modal } from "./ui";
import SelectConOtro from "./SelectConOtro";
import { ListaPaises } from "./ui";

/** Archivos elegidos en el formulario; los de contenedor van por número. */
export interface Adjuntos { envio: File[]; porNumero: [string, File[]][] }

let serie = 0;
const fila = (producto = "", marca = "") => ({ clave: `n${++serie}`, id: null as string | null, numero: "", producto, marca, corte: "" });
const activos = (v: ItemCatalogo[]) => v.filter((x) => x.activo);
const existente = (v: ItemCatalogo[], nombre: string) => v.find((x) => sinTildes(x.nombre) === sinTildes(nombre.trim()))?.nombre;

export default function FormularioEnvio({ envioId, contenedores, pares, documentos, catalogos, onCerrar, onGuardar }: {
  envioId: string | null; contenedores: Contenedor[]; pares: ParProductoMarca[]; documentos: Documento[]; catalogos: Catalogos;
  onCerrar: () => void; onGuardar: (e: EnvioEntrada, a: Adjuntos) => Promise<void>;
}) {
  const [inicial] = useState(() => {
    const propios = contenedores.filter((c) => c.envioId === envioId);
    const p = propios[0];
    return {
      datos: {
        bl: p?.bl ?? "", tipo: (p?.tipo ?? "") as EnvioEntrada["tipo"], naviera: p?.naviera ?? "", importadora: p?.importadora ?? "",
        nacionalizadora: p?.nacionalizadora ?? "", cliente: p?.cliente ?? "", eta: p?.eta ?? "",
        entregaDocumentos: p?.entregaDocumentos ?? "", notas: p?.notas ?? "",
      },
      filas: p
        ? propios.filter((c) => !c.archivado).map((c) => ({ clave: c.id, id: c.id as string | null, numero: c.numero, producto: c.producto, marca: c.marca, corte: c.corte ?? "" }))
        : [fila()],
    };
  });
  const [datos, setDatos] = useState(inicial.datos);
  const [filas, setFilas] = useState(inicial.filas);
  const [origenes, setOrigenes] = useState<Record<string, string>>({});
  const [errores, setErrores] = useState<string[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [delEnvio, setDelEnvio] = useState<File[]>([]);
  const [porFila, setPorFila] = useState<Record<string, File[]>>({});
  const [confirmarSalida, setConfirmarSalida] = useState(false);
  const cambiado = delEnvio.length > 0 || Object.values(porFila).some((x) => x.length) ||
    JSON.stringify([datos, filas]) !== JSON.stringify([inicial.datos, inicial.filas]);
  const cerrar = () => (cambiado ? setConfirmarSalida(true) : onCerrar());

  const guardados = (contenedorId: string | null) =>
    documentos.filter((d) => !d.quitado && d.envioId === envioId && d.contenedorId === contenedorId).length;
  const yaHay = (n: number) => n > 0 && <small>{n === 1 ? "1 archivo guardado" : `${n} archivos guardados`}. Se ven en el detalle del envío.</small>;

  const poner = (campo: keyof typeof datos, v: string) => setDatos((d) => ({ ...d, [campo]: v }));
  const ponerFila = (clave: string, campo: "numero" | "producto" | "marca" | "corte", v: string) =>
    setFilas((f) => f.map((x) => (x.clave === clave ? { ...x, [campo]: v } : x)));

  const cambiarProducto = (clave: string, producto: string) =>
    setFilas((f) => f.map((x) => {
      if (x.clave !== clave) return x;
      const validas = marcasDe(producto, pares, activos(catalogos.marcas).map((m) => m.nombre));
      return { ...x, producto, marca: validas.includes(x.marca) ? x.marca : "" };
    }));
  // Una marca escrita a mano que ya existe, pero con otros productos, se avisa (no se bloquea).
  const avisoMarca = (producto: string, marca: string) => {
    const m = existente(catalogos.marcas, marca);
    if (!m || !producto.trim()) return undefined;
    if (marcasDe(producto, pares, [m]).length) return undefined;
    const otros = productosDeMarca(m, pares);
    return otros.length ? `«${m}» se ha usado con ${otros.join(", ")}, no con ${producto.trim()}. Revísala; si es correcta, se registrará también para este producto.` : undefined;
  };

  /** Origen de cada producto que aún no está en el catálogo (se registra junto con el envío). */
  const esNuevoProducto = (p: string) => p.trim() !== "" && !existente(catalogos.productos, p);
  const origenDe = (p: string) => origenes[sinTildes(p.trim())] ?? "";
  const origenesNuevos = () => Object.fromEntries(filas.filter((f) => esNuevoProducto(f.producto)).map((f) => [f.producto.trim(), origenDe(f.producto).trim()]));

  async function guardar(ev: React.FormEvent) {
    ev.preventDefault();
    const envio: EnvioEntrada = {
      id: envioId, ...datos, entregaDocumentos: datos.entregaDocumentos || null,
      contenedores: filas.map(({ id, numero, producto, marca, corte }) => ({
        id, numero: normalizarNumero(numero), producto, marca, corte: llevaCorte(producto, catalogos.productos) ? corte : "",
      })),
      origenes: origenesNuevos(),
    };
    const problemas = erroresEnvio(envio, contenedores, catalogos);
    setErrores(problemas);
    if (problemas.length) return;
    setGuardando(true);
    try {
      await onGuardar(envio, {
        envio: delEnvio,
        porNumero: filas.map((f): [string, File[]] => [normalizarNumero(f.numero), porFila[f.clave] ?? []]).filter(([, a]) => a.length),
      });
    } catch (e) { setErrores([(e as Error).message]); setGuardando(false); }
  }

  // Autocompletar: si escriben un nombre que ya existe con otras mayúsculas, se usa el que ya está.
  const catalogo = (campo: "naviera" | "importadora" | "nacionalizadora" | "cliente", lista: Lista, etiqueta: string) => {
    const otro = { cliente: "Nuevo cliente", naviera: "Nueva naviera", importadora: "Nueva importadora", nacionalizadora: "Nueva empresa que nacionaliza" }[campo];
    return (
      <SelectConOtro etiqueta={etiqueta} aria={etiqueta} valor={datos[campo]} textoOtro={otro}
        opciones={activos(catalogos[lista]).map((x) => x.nombre)} placeholder={`Elige ${etiqueta.toLowerCase()}`}
        normalizar={(v) => existente(catalogos[lista], v) ?? v.trim()} existe={(v) => !!existente(catalogos[lista], v)}
        nuevo="Nombre nuevo: se agregará a la lista." onCambio={(v) => poner(campo, v)} />
    );
  };

  return (
    <Modal clase="formulario" titulo={envioId ? "Editar envío" : "Nuevo envío"} onCerrar={cerrar} pie={
      confirmarSalida ? (
        <>
          <span className="pregunta">¿Salir sin guardar los cambios?</span>
          <button className="boton" onClick={() => setConfirmarSalida(false)}>Seguir editando</button>
          <button className="boton peligro" onClick={onCerrar}>Salir sin guardar</button>
        </>
      ) : (
        <>
          <button type="button" className="boton" onClick={cerrar}>Cancelar</button>
          <button type="submit" form="envio" className="boton principal" disabled={guardando}>{guardando ? "Guardando…" : "Guardar envío"}</button>
        </>
      )
    }>
      <form id="envio" onSubmit={guardar} onChange={() => errores.length && setErrores([])} noValidate>
                <ListaPaises />
        <div className="rejilla">
          <label className="campo">
            <span>Número de BL</span>
            <input value={datos.bl} autoCapitalize="characters" autoComplete="off" onChange={(e) => poner("bl", e.target.value.toUpperCase())} />
          </label>
          <fieldset className="campo doble tipo-envio">
            <legend>Tipo de envío</legend>
            <div>
              {TIPOS.map((t) => (
                <label key={t.valor} className={datos.tipo === t.valor ? "marcado" : ""}>
                  <input type="radio" name="tipo" value={t.valor} checked={datos.tipo === t.valor} onChange={() => poner("tipo", t.valor)} />
                  {t.nombre}
                </label>
              ))}
            </div>
          </fieldset>
          {catalogo("naviera", "navieras", "Naviera")}
          {catalogo("cliente", "clientes", "Cliente")}
          {catalogo("importadora", "importadoras", "Importadora")}
          {catalogo("nacionalizadora", "nacionalizadoras", "Empresa que nacionaliza")}
          <label className="campo"><span>ETA Cuba</span><input type="date" value={datos.eta} onChange={(e) => poner("eta", e.target.value)} /></label>
          <label className="campo"><span>Entrega de documentos (opcional)</span><input type="date" value={datos.entregaDocumentos} onChange={(e) => poner("entregaDocumentos", e.target.value)} /></label>
          <div className="campo doble">
            <span>Documentos del envío (opcional)</span>
            <Adjuntar etiqueta="Subir documentos del envío" onElegir={(a) => setDelEnvio((x) => [...x, ...a])} />
            {yaHay(guardados(null))}
            <Pendientes archivos={delEnvio} onQuitar={(i) => setDelEnvio((x) => x.filter((_, j) => j !== i))} />
          </div>
          <label className="campo entera"><span>Notas (opcional)</span><textarea rows={2} value={datos.notas} onChange={(e) => poner("notas", e.target.value)} /></label>
        </div>

        <h3>Contenedores ({filas.length})</h3>
        {filas.map((f, i) => {
          const n = normalizarNumero(f.numero);
          const pideCorte = f.producto.trim() !== "" && llevaCorte(f.producto, catalogos.productos);
          return (
            <div className="fila-contenedor" key={f.clave}>
              <label className="campo">
                <span>Contenedor {i + 1}</span>
                <input className="mayus" value={f.numero} placeholder="ABCU1234567" autoCapitalize="characters" autoComplete="off" spellCheck={false}
                  onChange={(e) => ponerFila(f.clave, "numero", e.target.value.toUpperCase())} onBlur={() => ponerFila(f.clave, "numero", n)} />
                {formatoValido(n) && !digitoCorrecto(n) && <small className="texto-aviso">El dígito de control no cuadra. Revísalo; puedes guardar igual.</small>}
              </label>
              <SelectConOtro etiqueta="Producto" aria={`Producto del contenedor ${i + 1}`} valor={f.producto}
                opciones={activos(catalogos.productos).map((x) => x.nombre)} placeholder="Elige el producto"
                normalizar={(v) => existente(catalogos.productos, v) ?? v.trim()} existe={(v) => !!existente(catalogos.productos, v)}
                nuevo="Producto nuevo: se agregará a la lista."
                extra={<label className="campo"><span>País de origen</span>
                  <input list="paises" aria-label={`País de origen de ${f.producto.trim() || "producto nuevo"}`} value={origenDe(f.producto)} autoComplete="off" placeholder="Ej.: EE. UU."
                    onChange={(e) => setOrigenes((o) => ({ ...o, [sinTildes(f.producto.trim())]: e.target.value }))} />
                </label>}
                onCambio={(v) => cambiarProducto(f.clave, v)} />
              <SelectConOtro key={`m-${f.clave}-${sinTildes(f.producto)}`} etiqueta="Marca" aria={`Marca del contenedor ${i + 1}`} valor={f.marca}
                opciones={marcasDe(f.producto, pares, activos(catalogos.marcas).map((x) => x.nombre))}
                deshabilitado={f.producto.trim() === ""} placeholder={f.producto.trim() ? "Elige la marca" : "Primero el producto"}
                normalizar={(v) => existente(catalogos.marcas, v) ?? v.trim()} existe={(v) => !!existente(catalogos.marcas, v)}
                nuevo="Marca nueva: se agregará a la lista."
                ayuda={avisoMarca(f.producto, f.marca)}
                onCambio={(v) => ponerFila(f.clave, "marca", v)} />
              {pideCorte ? (
                <label className="campo">
                  <span>Corte de pollo</span>
                  <select aria-label={`Corte del contenedor ${i + 1}`} value={f.corte} onChange={(e) => ponerFila(f.clave, "corte", e.target.value)}>
                    <option value="">Elige el corte</option>
                    {activos(catalogos.cortes).map((c) => <option key={c.id}>{c.nombre}</option>)}
                    {f.corte && !activos(catalogos.cortes).some((c) => c.nombre === f.corte) && <option>{f.corte}</option>}
                  </select>
                </label>
              ) : <div className="vacio-celda" />}
              <button type="button" className="icono" aria-label={`Quitar contenedor ${i + 1}`} disabled={filas.length === 1}
                onClick={() => { setFilas((x) => x.filter((y) => y.clave !== f.clave)); setPorFila((x) => ({ ...x, [f.clave]: [] })); }}><Trash2 size={18} /></button>
              <div className="docs-fila">
                <Adjuntar etiqueta="Documentos del contenedor" onElegir={(a) => setPorFila((x) => ({ ...x, [f.clave]: [...(x[f.clave] ?? []), ...a] }))} />
                {f.id && yaHay(guardados(f.id))}
                <Pendientes archivos={porFila[f.clave] ?? []} onQuitar={(j) => setPorFila((x) => ({ ...x, [f.clave]: x[f.clave].filter((_, k) => k !== j) }))} />
              </div>
            </div>
          );
        })}
        <button type="button" className="boton" onClick={() => setFilas((f) => [...f, fila(f[f.length - 1]?.producto, f[f.length - 1]?.marca)])}><Plus size={16} /> Agregar contenedor</button>
        {envioId && <p className="tenue">Los contenedores que quites pasan a «Archivados».</p>}
        {errores.length > 0 && (
          <div className="aviso error" role="alert">
            <b>No se guardó. Corrige esto:</b>
            <ul>{errores.map((e) => <li key={e}>{e}</li>)}</ul>
          </div>
        )}
      </form>
    </Modal>
  );
}
