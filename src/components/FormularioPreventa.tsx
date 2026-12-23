"use client";
import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { TIPOS, digitoCorrecto, erroresPreventa, formatoValido, llevaCorte, marcasDe, normalizarNumero, paresCompletos, productosDeMarca, sinTildes } from "@/lib/reglas";
import type { Catalogos, Contenedor, ItemCatalogo, Lista, Preventa, PreventaEntrada } from "@/lib/types";
import { Modal } from "./ui";
import { Adjuntar, Pendientes } from "./Documentos";
import SelectConOtro from "./SelectConOtro";
import { ListaPaises } from "./ui";

let serie = 0;
const fila = (producto = "", marca = "") => ({ clave: `p${++serie}`, id: null as string | null, numero: "", producto, marca, corte: "" });
const activos = (v: ItemCatalogo[]) => v.filter((x) => x.activo);
const existente = (v: ItemCatalogo[], nombre: string) => v.find((x) => sinTildes(x.nombre) === sinTildes(nombre.trim()))?.nombre;

/** Una preventa lleva lo mismo que un envío, salvo lo que solo se sabe al enviarla: ETA, fecha de salida y, si aún no existen, el BL y los números. */
export default function FormularioPreventa({ preventa, preventas, contenedores, catalogos, onCerrar, onGuardar }: {
  preventa: Preventa | null; preventas: Preventa[]; contenedores: Contenedor[]; catalogos: Catalogos;
  onCerrar: () => void; onGuardar: (e: PreventaEntrada, archivos: File[]) => Promise<void>;
}) {
  const [inicial] = useState(() => ({
    datos: {
      bl: preventa?.bl ?? "", tipo: (preventa?.tipo ?? "") as PreventaEntrada["tipo"], naviera: preventa?.naviera ?? "", importadora: preventa?.importadora ?? "",
      nacionalizadora: preventa?.nacionalizadora ?? "", cliente: preventa?.cliente ?? "", notas: preventa?.notas ?? "",
    },
    filas: preventa
      ? preventa.contenedores.map((c) => ({ clave: c.id, id: c.id as string | null, numero: c.numero ?? "", producto: c.producto, marca: c.marca, corte: c.corte ?? "" }))
      : [fila()],
  }));
  const pares = useMemo(() => paresCompletos(contenedores, preventas, catalogos.productos), [contenedores, preventas, catalogos.productos]);
  const [datos, setDatos] = useState(inicial.datos);
  const [filas, setFilas] = useState(inicial.filas);
  const [archivos, setArchivos] = useState<File[]>([]);
  const [origenes, setOrigenes] = useState<Record<string, string>>({});
  const [errores, setErrores] = useState<string[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [confirmarSalida, setConfirmarSalida] = useState(false);
  const cambiado = archivos.length > 0 || JSON.stringify([datos, filas]) !== JSON.stringify([inicial.datos, inicial.filas]);
  const cerrar = () => (cambiado ? setConfirmarSalida(true) : onCerrar());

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
    const entrada: PreventaEntrada = {
      id: preventa?.id ?? null, ...datos,
      contenedores: filas.map(({ id, numero, producto, marca, corte }) => ({
        id, numero: normalizarNumero(numero), producto, marca, corte: llevaCorte(producto, catalogos.productos) ? corte : "",
      })),
      origenes: origenesNuevos(),
    };
    const problemas = erroresPreventa(entrada, preventas, contenedores, catalogos);
    setErrores(problemas);
    if (problemas.length) return;
    setGuardando(true);
    try { await onGuardar(entrada, archivos); } catch (e) { setErrores([(e as Error).message]); setGuardando(false); }
  }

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
    <Modal clase="formulario" titulo={preventa ? "Editar preventa" : "Nueva preventa"} onCerrar={cerrar} pie={
      confirmarSalida ? (
        <>
          <span className="pregunta">¿Salir sin guardar los cambios?</span>
          <button className="boton" onClick={() => setConfirmarSalida(false)}>Seguir editando</button>
          <button className="boton peligro" onClick={onCerrar}>Salir sin guardar</button>
        </>
      ) : (
        <>
          <button type="button" className="boton" onClick={cerrar}>Cancelar</button>
          <button type="submit" form="preventa" className="boton principal" disabled={guardando}>{guardando ? "Guardando…" : "Guardar preventa"}</button>
        </>
      )
    }>
      <form id="preventa" onSubmit={guardar} onChange={() => errores.length && setErrores([])} noValidate>
                {preventa && <p className="tenue">Al guardar los cambios, la revisión de deudas se vuelve a pedir.</p>}
        <ListaPaises />
        <div className="rejilla">
          <label className="campo">
            <span>Número de BL (si ya lo tienes)</span>
            <input value={datos.bl} autoCapitalize="characters" autoComplete="off" onChange={(e) => poner("bl", e.target.value.toUpperCase())} />
          </label>
          <fieldset className="campo doble tipo-envio">
            <legend>Tipo de envío</legend>
            <div>
              {TIPOS.map((t) => (
                <label key={t.valor} className={datos.tipo === t.valor ? "marcado" : ""}>
                  <input type="radio" name="tipo-preventa" value={t.valor} checked={datos.tipo === t.valor} onChange={() => poner("tipo", t.valor)} />
                  {t.nombre}
                </label>
              ))}
            </div>
          </fieldset>
          {catalogo("cliente", "clientes", "Cliente")}
          {catalogo("importadora", "importadoras", "Importadora")}
          {catalogo("naviera", "navieras", "Naviera")}
          {catalogo("nacionalizadora", "nacionalizadoras", "Empresa que nacionaliza")}
          <label className="campo entera"><span>Notas (opcional)</span><textarea rows={2} value={datos.notas} onChange={(e) => poner("notas", e.target.value)} /></label>
        </div>

        <h3>Contenedores ({filas.length})</h3>
        <p className="tenue">El número del contenedor se puede dejar vacío y completar al darla por lista para enviar.</p>
        {filas.map((f, i) => {
          const n = normalizarNumero(f.numero);
          const pideCorte = f.producto.trim() !== "" && llevaCorte(f.producto, catalogos.productos);
          return (
            <div className="fila-contenedor" key={f.clave}>
              <label className="campo">
                <span>Contenedor {i + 1} (opcional)</span>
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
                onClick={() => setFilas((x) => x.filter((y) => y.clave !== f.clave))}><Trash2 size={18} /></button>
            </div>
          );
        })}
        <button type="button" className="boton" onClick={() => setFilas((f) => [...f, fila(f[f.length - 1]?.producto, f[f.length - 1]?.marca)])}><Plus size={16} /> Agregar contenedor</button>
        <h3>Packing List y documentos (opcional)</h3>
        <p className="tenue">Sube ahora el Packing List y los documentos que tengas, para que quien revise la preventa pueda comprobarlos antes del envío. También se pueden subir después, desde el detalle.</p>
        <Adjuntar etiqueta="Subir Packing List y documentos" onElegir={(f) => setArchivos((a) => [...a, ...f])} />
        <Pendientes archivos={archivos} onQuitar={(i) => setArchivos((a) => a.filter((_, k) => k !== i))} />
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
