"use client";
import { useCallback, useEffect, useState } from "react";
import { Archive, ArchiveRestore, ChevronDown, Pencil, Undo2 } from "lucide-react";
import { fecha, fechaHora, nombreEstado, nombreProducto } from "@/lib/reglas";
import type { CambioEstado, Contenedor, Documento, Envio, Repositorio } from "@/lib/types";
import Documentos from "./Documentos";
import { Insignia, Modal, Numero, Tipo } from "./ui";

export interface Acciones {
  ver: (e: Envio) => void;
  llegada: (c: Contenedor) => void;
  llegadaTodos: (e: Envio) => void;
  listo: (c: Contenedor) => void;
  deshacer: (c: Contenedor) => void;
  editar: (e: Envio) => void;
  archivar: (e: Envio) => void;
}

function Historial({ c, repo, onError }: { c: Contenedor; repo: Repositorio; onError: (m: string) => void }) {
  const [h, setH] = useState<CambioEstado[] | null>(null);
  useEffect(() => {
    let vigente = true;
    repo.historial(c.id).then((x) => vigente && setH(x)).catch((e) => onError(e.message));
    return () => { vigente = false; };
  }, [c.id, c.estado, repo, onError]);
  if (!h) return <p className="tenue">Cargando…</p>;
  return (
    <ol className="historial">
      {h.map((x) => (
        <li key={x.id} className={x.nuevo}>
          <b>{x.anterior === null ? "Registrado como enviado" : nombreEstado(x.nuevo)}</b>
          <span>{x.usuario}, {fechaHora(x.fecha)}</span>
        </li>
      ))}
    </ol>
  );
}

export default function DetalleEnvio({ envio: e, docs, repo, acciones, onCerrar, onCambio }: {
  envio: Envio; docs: Documento[]; repo: Repositorio; acciones: Acciones; onCerrar: () => void; onCambio: () => Promise<void>;
}) {
  const [fallo, setFallo] = useState("");
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const avisar = useCallback((m: string) => setFallo(m), []);
  const archivado = e.contenedores.every((c) => c.archivado);
  const porLlegar = e.contenedores.filter((c) => c.estado === "enviado" && !c.archivado);
  const delEnvio = docs.filter((d) => d.envioId === e.envioId && !d.contenedorId);

  const dato = (nombre: string, valor: string) => <div><dt>{nombre}</dt><dd>{valor || "—"}</dd></div>;
  const alternar = (id: string) => setAbiertos((x) => { const n = new Set(x); if (!n.delete(id)) n.add(id); return n; });

  return (
    <Modal clase="panel ancho" titulo={<span className="titulo-bl">{e.bl} <Tipo tipo={e.tipo} /></span>} onCerrar={onCerrar} pie={
      <>
        {porLlegar.length > 0 && !archivado && (
          <button className="boton principal ancho" onClick={() => acciones.llegadaTodos(e)}>
            {porLlegar.length === 1 ? "Marcar «Llegó a Cuba»" : `Marcar los ${porLlegar.length} como «Llegó a Cuba»`}
          </button>
        )}
        <button className="boton" onClick={() => acciones.editar(e)}><Pencil size={16} /> Editar envío</button>
        <button className="boton" onClick={() => acciones.archivar(e)}>
          {archivado ? <><ArchiveRestore size={16} /> Restaurar</> : <><Archive size={16} /> Archivar</>}
        </button>
      </>
    }>
      <dl className="ficha">
        {dato("Cliente", e.cliente)}
        {dato("Importadora", e.importadora)}
        {dato("Naviera", e.naviera)}
        {dato("Nacionaliza", e.nacionalizadora)}
        {dato("ETA Cuba", fecha(e.eta))}
        {dato("Entrega de documentos", fecha(e.entregaDocumentos))}
      </dl>
      {e.notas && <p className="notas">{e.notas}</p>}
      {fallo && <p className="aviso error" role="alert">{fallo}</p>}

      <h3>Contenedores ({e.contenedores.length})</h3>
      <ul className="contenedores-lista">
        {e.contenedores.map((c) => (
          <li key={c.id} className={c.estado}>
            <div className="cabeza">
              <Numero n={c.numero} />
              <Insignia estado={c.estado} />
            </div>
            <p className="producto">{nombreProducto(c)}</p>
            {!c.archivado && (
              <div className="botones">
                {c.estado === "enviado" && <button className="boton chico" onClick={() => acciones.llegada(c)}>Llegó a Cuba</button>}
                {c.estado === "en_cuba" && <button className="boton chico destacado" onClick={() => acciones.listo(c)}>Marcar listo para recoger</button>}
                {c.estado !== "enviado" && <button className="boton chico fantasma" onClick={() => acciones.deshacer(c)}><Undo2 size={14} /> Deshacer</button>}
              </div>
            )}
            <button type="button" className="ver-quitados" aria-expanded={abiertos.has(c.id)} onClick={() => alternar(c.id)}>
              Historial <ChevronDown size={14} className={abiertos.has(c.id) ? "girado" : ""} />
            </button>
            {abiertos.has(c.id) && <Historial c={c} repo={repo} onError={avisar} />}
          </li>
        ))}
      </ul>

      <h3>Documentos enviados</h3>
      <p className="tenue">Todo lo que se ha subido de este envío. Toca un archivo para abrirlo o descargarlo.</p>
      <Documentos titulo={`Del envío ${e.bl}`} docs={delEnvio} envioId={e.envioId} contenedorId={null} repo={repo} onCambio={onCambio} onError={avisar} />
      {e.contenedores.map((c) => (
        <Documentos key={c.id} titulo={`Del contenedor ${c.numero}`} docs={docs.filter((d) => d.contenedorId === c.id)}
          fijos={[
            ...(c.precitaPath ? [{ nombre: "Pre-cita", path: c.precitaPath }] : []),
            ...(c.facturaPath ? [{ nombre: "Factura", path: c.facturaPath }] : []),
          ]}
          envioId={c.envioId} contenedorId={c.id} repo={repo} onCambio={onCambio} onError={avisar} />
      ))}
    </Modal>
  );
}
