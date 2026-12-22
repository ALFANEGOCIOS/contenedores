"use client";
import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { TIPOS, digitoCorrecto, erroresPreventa, formatoValido, llevaCorte, marcasDe, normalizarNumero, paresDe, productosDeMarca, sinTildes } from "@/lib/reglas";
import type { Catalogos, Contenedor, ItemCatalogo, Lista, Preventa, PreventaEntrada } from "@/lib/types";
import { Modal } from "./ui";
import SelectConOtro from "./SelectConOtro";

let serie = 0;
const fila = (producto = "", marca = "") => ({ clave: `p${++serie}`, id: null as string | null, numero: "", producto, marca, corte: "" });
const activos = (v: ItemCatalogo[]) => v.filter((x) => x.activo);
const existente = (v: ItemCatalogo[], nombre: string) => v.find((x) => sinTildes(x.nombre) === sinTildes(nombre.trim()))?.nombre;

/** Una preventa lleva lo mismo que un envío, salvo lo que solo se sabe al enviarla: ETA, fecha de salida y, si aún no existen, el BL y los números. */
export default function FormularioPreventa({ preventa, preventas, contenedores, catalogos, onCerrar, onGuardar }: {
  preventa: Preventa | null; preventas: Preventa[]; contenedores: Contenedor[]; catalogos: Catalogos;
  onCerrar: () => void; onGuardar: (e: PreventaEntrada) => Promise<void>;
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
  const pares = useMemo(() => paresDe(contenedores, preventas), [contenedores, preventas]);
  const [datos, setDatos] = useState(inicial.datos);
  const [filas, setFilas] = useState(inicial.filas);
  const [errores, setErrores] = useState<string[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [confirmarSalida, setConfirmarSalida] = useState(false);
  const cambiado = JSON.stringify([datos, filas]) !== JSON.stringify([inicial.datos, inicial.filas]);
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

  async function guardar(ev: React.FormEvent) {
    ev.preventDefault();
    const entrada: PreventaEntrada = {
      id: preventa?.id ?? null, ...datos,
      contenedores: filas.map(({ id, numero, producto, marca, corte }) => ({
        id, numero: normalizarNumero(numero), producto, marca, corte: llevaCorte(producto, catalogos.productos) ? corte : "",
      })),
    };
    const problemas = erroresPreventa(entrada, preventas, contenedores, catalogos);
    setErrores(problemas);
    if (problemas.length) return;
    setGuardando(true);
    try { await onGuardar(entrada); } catch (e) { setErrores([(e as Error).message]); setGuardando(false); }
  }

  const catalogo = (campo: "naviera" | "importadora" | "nacionalizadora" | "cliente", lista: Lista, etiqueta: string) => {
    const valor = datos[campo].trim();
    const igual = existente(catalogos[lista], valor);
    return (
      <label className="campo">
        <span>{etiqueta}</span>
        <input list={`dlp-${lista}`} value={datos[campo]} autoComplete="off"
          onChange={(e) => poner(campo, e.target.value)} onBlur={() => poner(campo, igual ?? valor)} />
        {valor && !igual && <small>Nombre nuevo: se agregará a la lista.</small>}
      </label>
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
        {(["clientes", "importadoras", "navieras", "nacionalizadoras"] as Lista[]).map((l) => (
          <datalist key={l} id={`dlp-${l}`}>{activos(catalogos[l]).map((x) => <option key={x.id} value={x.nombre} />)}</datalist>
        ))}
        {preventa && <p className="tenue">Al guardar los cambios, las revisiones de deudas y licencia se vuelven a pedir.</p>}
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
                onCambio={(v) => cambiarProducto(f.clave, v)} />
              <SelectConOtro key={`m-${f.clave}-${sinTildes(f.producto)}`} etiqueta="Marca" aria={`Marca del contenedor ${i + 1}`} valor={f.marca}
                opciones={marcasDe(f.producto, pares, activos(catalogos.marcas).map((x) => x.nombre))}
                deshabilitado={f.producto.trim() === ""} placeholder={f.producto.trim() ? "Elige la marca" : "Elige primero el producto"}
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
