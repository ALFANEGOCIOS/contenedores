"use client";
import { useState } from "react";
import { FileText, Paperclip, X } from "lucide-react";
import { reducirImagen } from "@/lib/archivos";
import { ACEPTA_DOCUMENTO, errorDocumento, fecha, peso } from "@/lib/reglas";
import type { Documento, Repositorio } from "@/lib/types";

/** Botón para elegir uno o varios archivos; reduce las fotos y avisa de los que no sirven. */
export function Adjuntar({ etiqueta, onElegir, ocupado }: { etiqueta: string; onElegir: (f: File[]) => void; ocupado?: boolean }) {
  const [errores, setErrores] = useState<string[]>([]);
  async function elegir(input: HTMLInputElement) {
    const elegidos = [...(input.files ?? [])];
    input.value = "";
    const listos = await Promise.all(elegidos.map((f) => reducirImagen(f, 2200)));
    setErrores(listos.map(errorDocumento).filter((e): e is string => e !== null));
    const buenos = listos.filter((f) => !errorDocumento(f));
    if (buenos.length) onElegir(buenos);
  }
  return (
    <div className="adjuntar">
      <label className={`boton ${ocupado ? "ocupado" : ""}`}>
        <Paperclip size={16} /> {ocupado ? "Subiendo…" : etiqueta}
        <input type="file" multiple accept={ACEPTA_DOCUMENTO} disabled={ocupado} onChange={(e) => elegir(e.currentTarget)} />
      </label>
      {errores.map((e) => <small key={e} className="texto-error" role="alert">{e}</small>)}
    </div>
  );
}

/** Archivos elegidos en el formulario que se subirán al guardar. */
export function Pendientes({ archivos, onQuitar }: { archivos: File[]; onQuitar: (i: number) => void }) {
  if (!archivos.length) return null;
  return (
    <ul className="lista-docs">
      {archivos.map((f, i) => (
        <li key={`${f.name}-${i}`}>
          <FileText size={16} />
          <span><b>{f.name}</b><small>{peso(f.size)}, se sube al guardar</small></span>
          <button type="button" className="icono" aria-label={`No subir ${f.name}`} onClick={() => onQuitar(i)}><X size={16} /></button>
        </li>
      ))}
    </ul>
  );
}

/** Documentos ya guardados, con subida inmediata. */
export default function Documentos({ titulo, docs, fijos = [], envioId, contenedorId, repo, onCambio, onError, alSubir, alQuitar, soloLectura = false, vacio }: {
  titulo: string; fijos?: { nombre: string; path: string }[]; docs: Documento[]; envioId: string; contenedorId: string | null;
  repo: Repositorio; onCambio: () => Promise<void>; onError: (m: string) => void;
  /** Para documentos que no son de un envío (los de una preventa). */
  alSubir?: (f: File) => Promise<void>; alQuitar?: (id: string, quitado: boolean) => Promise<void>;
  soloLectura?: boolean; vacio?: string;
}) {
  const [ocupado, setOcupado] = useState(false);
  const [enlace, setEnlace] = useState<{ id: string; url: string } | null>(null);
  const [verQuitados, setVerQuitados] = useState(false);
  const activos = docs.filter((d) => !d.quitado);
  const quitados = docs.filter((d) => d.quitado);

  async function subir(archivos: File[]) {
    setOcupado(true);
    const fallidos: string[] = [];
    for (const f of archivos) await (alSubir ? alSubir(f) : repo.subirDocumento(envioId, contenedorId, f)).catch(() => fallidos.push(f.name));
    await onCambio().catch(() => {});
    setOcupado(false);
    if (fallidos.length) onError(`No se pudo subir: ${fallidos.join(", ")}. Revisa la conexión y vuelve a intentarlo.`);
  }
  const abrirFijo = (f: { nombre: string; path: string }) => repo.urlArchivo(f.path).then((url) => setEnlace({ id: f.path, url })).catch((e) => onError(e.message));
  const marcar = (d: Documento, quitado: boolean) => (alQuitar ? alQuitar(d.id, quitado) : repo.quitarDocumento(d.id, quitado)).then(onCambio).catch((e) => onError(e.message));
  const abrir = (d: Documento) => repo.urlDocumento(d.path).then((url) => setEnlace({ id: d.id, url })).catch((e) => onError(e.message));

  return (
    <section>
      {titulo && <h4>{titulo}</h4>}
      {(activos.length > 0 || fijos.length > 0) && (
        <ul className="lista-docs">
          {fijos.map((f) => (
            <li key={f.path}>
              <FileText size={16} />
              <span>
                {enlace?.id === f.path
                  ? <a className="enlace" href={enlace.url} target="_blank" rel="noreferrer" download={f.nombre}>Abrir {f.nombre}</a>
                  : <button type="button" className="nombre-doc" onClick={() => abrirFijo(f)}>{f.nombre}</button>}
                <small>Se adjuntó al marcarlo listo para recoger</small>
              </span>
            </li>
          ))}
          {activos.map((d) => (
            <li key={d.id}>
              <FileText size={16} />
              <span>
                {enlace?.id === d.id
                  ? <a className="enlace" href={enlace.url} target="_blank" rel="noreferrer" download={d.nombre}>Abrir {d.nombre}</a>
                  : <button type="button" className="nombre-doc" onClick={() => abrir(d)}>{d.nombre}</button>}
                <small>{peso(d.tamano)}, {fecha(d.subidoEn)}, {d.subidoPor}</small>
              </span>
              {!soloLectura && <button type="button" className="icono" aria-label={`Quitar ${d.nombre}`} onClick={() => marcar(d, true)}><X size={16} /></button>}
            </li>
          ))}
        </ul>
      )}
      {activos.length === 0 && fijos.length === 0 && vacio && <p className="tenue">{vacio}</p>}
      {!soloLectura && <Adjuntar etiqueta="Subir archivos" ocupado={ocupado} onElegir={subir} />}
      {!soloLectura && quitados.length > 0 && (
        <>
          <button type="button" className="ver-quitados" onClick={() => setVerQuitados(!verQuitados)}>Quitados ({quitados.length})</button>
          {verQuitados && (
            <ul className="lista-docs">
              {quitados.map((d) => (
                <li key={d.id}><FileText size={16} /><span><b>{d.nombre}</b></span><button type="button" className="boton chico" onClick={() => marcar(d, false)}>Restaurar</button></li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
