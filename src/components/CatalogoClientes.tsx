"use client";
import { useMemo, useState } from "react";
import { Pencil, Plus, Search } from "lucide-react";
import { estadoLicencia, fecha, sinTildes } from "@/lib/reglas";
import type { Catalogos, ClienteEntrada, EstadoLicencia, ItemCatalogo, Repositorio } from "@/lib/types";
import { Modal } from "./ui";

const ETIQUETA: Record<EstadoLicencia, string> = { vigente: "Vigente", por_vencer: "Por vencer", vencida: "Vencida", sin_registro: "Sin registrar" };

export function PastillaLicencia({ vence }: { vence: string | null | undefined }) {
  const e = estadoLicencia(vence);
  return <span className={`pastilla ${e}`}>{ETIQUETA[e]}</span>;
}

/** Clientes: licencia sanitaria con su vencimiento y las importadoras donde está acreditado cada uno. Un cliente, varias importadoras. */
export default function CatalogoClientes({ catalogos, repo, onCambio, onError }: {
  catalogos: Catalogos; repo: Repositorio; onCambio: () => Promise<void>; onError: (m: string) => void;
}) {
  const [buscar, setBuscar] = useState("");
  const [editando, setEditando] = useState<ClienteEntrada | null>(null);
  const clientes = useMemo(
    () => catalogos.clientes.filter((c) => !buscar.trim() || sinTildes(c.nombre).includes(sinTildes(buscar.trim()))),
    [catalogos.clientes, buscar],
  );
  const conAviso = catalogos.clientes.filter((c) => c.activo && ["vencida", "sin_registro", "por_vencer"].includes(estadoLicencia(c.licenciaVence))).length;
  const hacer = (accion: () => Promise<void>) => accion().then(onCambio).catch((e) => onError(e.message));
  const abrir = (c?: ItemCatalogo) => setEditando({
    id: c?.id ?? null, nombre: c?.nombre ?? "", licenciaNumero: c?.licenciaNumero ?? "", licenciaVence: c?.licenciaVence ?? "", importadoras: [...(c?.importadoras ?? [])],
  });

  return (
    <div className="contenido">
      <div className="barra-clientes">
        <label className="buscador"><Search size={16} aria-hidden /><input type="search" aria-label="Buscar cliente" placeholder="Buscar cliente" value={buscar} onChange={(e) => setBuscar(e.target.value)} /></label>
        <button className="boton principal" onClick={() => abrir()}><Plus size={16} /> Nuevo cliente</button>
      </div>
      <p className="tenue">
        Un cliente se registra una sola vez, aunque trabaje con varias importadoras. Aquí queda su licencia sanitaria y dónde está acreditado; la preventa lo comprueba sola.
        {conAviso > 0 && <b> {conAviso === 1 ? "1 cliente tiene" : `${conAviso} clientes tienen`} la licencia vencida, por vencer o sin registrar.</b>}
      </p>
      {clientes.length === 0 ? <p className="tenue">{buscar ? "Ningún cliente coincide con la búsqueda." : "Todavía no hay clientes."}</p> : (
        <div className="tabla-scroll">
          <table className="tabla-clientes">
            <thead><tr><th>Cliente</th><th>Licencia sanitaria</th><th>Acreditado en</th><th><span className="solo-lectores">Acciones</span></th></tr></thead>
            <tbody>
              {clientes.map((c) => (
                <tr key={c.id} className={c.activo ? "" : "apagado"}>
                  <td data-etiqueta="Cliente"><b>{c.nombre}</b>{!c.activo && <small>Desactivado</small>}</td>
                  <td data-etiqueta="Licencia sanitaria">
                    <PastillaLicencia vence={c.licenciaVence} />
                    <small>{c.licenciaVence ? `Vence el ${fecha(c.licenciaVence)}` : "Falta la fecha de vencimiento"}{c.licenciaNumero ? ` · ${c.licenciaNumero}` : ""}</small>
                  </td>
                  <td data-etiqueta="Acreditado en">
                    {c.importadoras?.length ? <span className="chips-imp">{c.importadoras.map((i) => <span key={i} className="chip">{i}</span>)}</span> : <small className="sin-dato">Sin importadoras</small>}
                  </td>
                  <td>
                    <div className="acciones">
                      <button className="icono" aria-label={`Editar ${c.nombre}`} onClick={() => abrir(c)}><Pencil size={16} /></button>
                      <button className="boton chico" onClick={() => hacer(() => repo.activarCatalogo("clientes", c.id, !c.activo))}>{c.activo ? "Desactivar" : "Activar"}</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="tenue">Desactivar quita el nombre del autocompletar, pero los envíos que ya lo usan lo conservan.</p>
      {editando && <FormularioCliente inicial={editando} catalogos={catalogos} onCerrar={() => setEditando(null)}
        onGuardar={async (c) => { await repo.guardarCliente(c); setEditando(null); await onCambio(); }} />}
    </div>
  );
}

function FormularioCliente({ inicial, catalogos, onCerrar, onGuardar }: {
  inicial: ClienteEntrada; catalogos: Catalogos; onCerrar: () => void; onGuardar: (c: ClienteEntrada) => Promise<void>;
}) {
  const [c, setC] = useState(inicial);
  const [otra, setOtra] = useState("");
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  const opciones = useMemo(() => {
    const activas = catalogos.importadoras.filter((i) => i.activo).map((i) => i.nombre);
    return [...activas, ...c.importadoras.filter((s) => !activas.some((a) => sinTildes(a) === sinTildes(s)))];
  }, [catalogos.importadoras, c.importadoras]);
  const marcada = (n: string) => c.importadoras.some((s) => sinTildes(s) === sinTildes(n));
  const alternar = (n: string) => setC((x) => ({ ...x, importadoras: marcada(n) ? x.importadoras.filter((s) => sinTildes(s) !== sinTildes(n)) : [...x.importadoras, n] }));
  const agregarOtra = () => {
    const n = otra.trim();
    if (!n) return;
    const hay = catalogos.importadoras.find((i) => sinTildes(i.nombre) === sinTildes(n))?.nombre ?? n;
    if (!marcada(hay)) setC((x) => ({ ...x, importadoras: [...x.importadoras, hay] }));
    setOtra("");
  };
  async function guardar(ev: React.FormEvent) {
    ev.preventDefault();
    if (!c.nombre.trim()) return setError("Escribe el nombre del cliente.");
    if (c.licenciaNumero.trim() && !c.licenciaVence) return setError("Indica la fecha de vencimiento de la licencia.");
    setGuardando(true);
    try { await onGuardar({ ...c, importadoras: c.importadoras }); } catch (e) { setError((e as Error).message); setGuardando(false); }
  }
  return (
    <Modal clase="formulario" titulo={inicial.id ? "Editar cliente" : "Nuevo cliente"} onCerrar={onCerrar} pie={
      <>
        <button type="button" className="boton" onClick={onCerrar}>Cancelar</button>
        <button type="submit" form="cliente" className="boton principal" disabled={guardando}>{guardando ? "Guardando…" : "Guardar cliente"}</button>
      </>
    }>
      <form id="cliente" onSubmit={guardar} noValidate onChange={() => error && setError("")}>
        <div className="rejilla">
          <label className="campo entera"><span>Nombre del cliente</span><input value={c.nombre} autoComplete="off" onChange={(e) => setC({ ...c, nombre: e.target.value })} /></label>
          <label className="campo"><span>Licencia sanitaria: número (opcional)</span><input value={c.licenciaNumero} autoComplete="off" onChange={(e) => setC({ ...c, licenciaNumero: e.target.value })} /></label>
          <label className="campo"><span>Vence el</span><input type="date" value={c.licenciaVence} onChange={(e) => setC({ ...c, licenciaVence: e.target.value })} /></label>
        </div>
        <fieldset className="campo importadoras-cliente">
          <legend>Importadoras donde está acreditado</legend>
          {opciones.length === 0 && <p className="tenue">Todavía no hay importadoras. Agrégala abajo.</p>}
          <div className="marcas-imp">
            {opciones.map((n) => (
              <label key={n} className={marcada(n) ? "marcado" : ""}>
                <input type="checkbox" checked={marcada(n)} onChange={() => alternar(n)} />{n}
              </label>
            ))}
          </div>
          <div className="otra-imp">
            <input aria-label="Otra importadora" placeholder="Otra importadora" value={otra} autoComplete="off" onChange={(e) => setOtra(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); agregarOtra(); } }} />
            <button type="button" className="boton" onClick={agregarOtra} disabled={!otra.trim()}>Agregar</button>
          </div>
          {otra.trim() && <small>Pulsa «Agregar» para marcarla. Si es nueva, se registra al guardar.</small>}
        </fieldset>
        {error && <div className="aviso error" role="alert">{error}</div>}
      </form>
    </Modal>
  );
}
