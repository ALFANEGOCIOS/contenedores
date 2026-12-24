"use client";
import { useCallback, useEffect, useState } from "react";
import { Check, CircleAlert, CircleDashed, Pencil, RefreshCw, Undo2, X } from "lucide-react";
import { RESERVA, fecha, fechaHora, hoyIso, nombreProducto, normalizarNumero, pendientesPreventa } from "@/lib/reglas";
import type { Documento, Preventa, Repositorio, Revision, VerificacionPreventa } from "@/lib/types";
import CampoFecha from "./CampoFecha";
import Documentos from "./Documentos";
import { Modal, Tipo } from "./ui";

type Estado = "ok" | "mal" | "alerta" | "pendiente";
const ICONO = { ok: Check, mal: X, alerta: CircleAlert, pendiente: CircleDashed };

function Fila({ estado, titulo, children }: { estado: Estado; titulo: string; children?: React.ReactNode }) {
  const Icono = ICONO[estado];
  return (
    <li className={`check ${estado}`}>
      <span className="marca" aria-hidden><Icono size={15} /></span>
      <div><b>{titulo}</b>{children}</div>
    </li>
  );
}

/** Revisión que se hace fuera de la app (deudas y licencia): se marca a mano y queda quién la hizo. */
function RevisionManual({ titulo, ayuda, rev, bloqueada, onMarcar }: {
  titulo: string; ayuda: string; rev: Revision; bloqueada: boolean; onMarcar: (ok: boolean | null, nota: string) => Promise<void>;
}) {
  const [problema, setProblema] = useState(false);
  const [nota, setNota] = useState("");
  const [trabajando, setTrabajando] = useState(false);
  const marcar = async (ok: boolean | null, n = "") => {
    setTrabajando(true);
    try { await onMarcar(ok, n); setProblema(false); setNota(""); } finally { setTrabajando(false); }
  };
  const estado: Estado = rev.ok === true ? "ok" : rev.ok === false ? "mal" : "pendiente";
  return (
    <Fila estado={estado} titulo={titulo}>
      <small>{rev.ok === null ? ayuda : `${rev.ok ? "En orden" : "Con problema"}: ${rev.por}, ${rev.en ? fechaHora(rev.en) : ""}`}</small>
      {rev.nota && <small className="nota-check">{rev.nota}</small>}
      {rev.ok === null && !bloqueada && !problema && (
        <span className="botones">
          <button className="boton chico" disabled={trabajando} onClick={() => marcar(true)}>En orden</button>
          <button className="boton chico" disabled={trabajando} onClick={() => setProblema(true)}>Hay un problema</button>
        </span>
      )}
      {rev.ok === null && bloqueada && <small>La debe revisar otra persona, no quien creó la preventa.</small>}
      {problema && (
        <span className="problema">
          <textarea rows={2} aria-label={`Problema en ${titulo}`} placeholder="Explica brevemente cuál es el problema" value={nota} onChange={(e) => setNota(e.target.value)} />
          <span className="botones">
            <button className="boton chico principal" disabled={trabajando || !nota.trim()} onClick={() => marcar(false, nota)}>Guardar</button>
            <button className="boton chico" onClick={() => setProblema(false)}>Cancelar</button>
          </span>
        </span>
      )}
      {rev.ok !== null && !bloqueada && <span className="botones"><button className="boton chico fantasma" disabled={trabajando} onClick={() => marcar(null)}>Quitar marca</button></span>}
    </Fila>
  );
}

export default function PreventaDetalle({ p, docs, repo, miId, revisorDistinto, onCambio, onEditar, onEnviada, onCerrar, avisar }: {
  p: Preventa; docs: Documento[]; repo: Repositorio; miId: string; revisorDistinto: boolean; onCambio: () => Promise<void>; onEditar: () => void;
  onEnviada: (bl: string) => Promise<void>; onCerrar: () => void; avisar: (m: string, error?: boolean) => void;
}) {
  const [ver, setVer] = useState<VerificacionPreventa | null>(null);
  const [errorVer, setErrorVer] = useState("");
  const [fallo, setFallo] = useState("");
  const [cancelando, setCancelando] = useState(false);
  const [devolviendo, setDevolviendo] = useState(false);
  const [notaDevolucion, setNotaDevolucion] = useState("");
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const enRevision = p.estado === "revision";
  const esCreador = p.creadoPorId === miId && revisorDistinto; // sin la regla, quien la creó también puede revisarla

  // Se vuelve a comprobar sola cuando cambian los contenedores (al editar), al volver a la pestaña y cada medio minuto,
  // para que nadie dependa de acordarse de pulsar «Volver a comprobar».
  const huella = p.contenedores.map((c) => `${c.producto}|${c.marca}`).join(";");
  const comprobar = useCallback((limpiar = false) => {
    setErrorVer("");
    if (limpiar) setVer(null);
    repo.verificarPreventa(p.id).then(setVer).catch((e) => setErrorVer(e.message));
  }, [repo, p.id]);
  useEffect(() => { if (enRevision) comprobar(true); }, [enRevision, comprobar, huella, p.deudas.ok, p.licencia.ok]);
  useEffect(() => {
    if (!enRevision) return;
    const volver = () => { if (document.visibilityState === "visible") comprobar(); };
    document.addEventListener("visibilitychange", volver);
    const reloj = setInterval(volver, 30000);
    return () => { document.removeEventListener("visibilitychange", volver); clearInterval(reloj); };
  }, [enRevision, comprobar]);

  const hacer = async (accion: () => Promise<void>) => {
    setFallo("");
    try { await accion(); await onCambio(); } catch (e) { setFallo((e as Error).message); await onCambio().catch(() => {}); }
  };
  const faltan = enRevision ? pendientesPreventa(p, ver, miId, revisorDistinto) : [];

  return (
    <Modal clase="panel ancho" titulo={<span className="titulo-bl">{p.cliente} <Tipo tipo={p.tipo} /></span>} onCerrar={onCerrar} pie={
      enRevision ? (
        <>
          <button className="boton principal ancho" disabled={faltan.length > 0}
            onClick={() => hacer(() => repo.marcarRevisada(p.id).then(() => avisar("Preventa revisada. Se avisó al equipo que está lista para enviar.")))}>Marcar como revisada</button>
          <button className="boton" onClick={onEditar}><Pencil size={16} /> Editar</button>
          <button className="boton peligro" onClick={() => setCancelando(true)}>Cancelar preventa</button>
        </>
      ) : p.estado === "revisada" ? (
        <>
          <button className="boton principal ancho" onClick={() => setEnviando(true)}>Pasar a Envíos</button>
          <button className="boton" onClick={() => setDevolviendo(true)}><Undo2 size={16} /> Devolver a revisión</button>
          <button className="boton peligro" onClick={() => setCancelando(true)}>Cancelar preventa</button>
        </>
      ) : undefined
    }>
      <p className={`estado-preventa ${p.estado}`}>
        {p.estado === "revision" ? "En revisión" : p.estado === "revisada" ? "Revisada" : p.estado === "enviada" ? "Enviada" : "Cancelada"}
      </p>
      <dl className="ficha">
        <div><dt>BL</dt><dd>{p.bl ?? "Aún sin BL"}</dd></div>
        <div><dt>Importadora</dt><dd>{p.importadora}</dd></div>
        <div><dt>Naviera</dt><dd>{p.naviera}</dd></div>
        <div><dt>Nacionaliza</dt><dd>{p.nacionalizadora}</dd></div>
        <div><dt>Creada por</dt><dd>{p.creadoPor}, {fecha(p.creadoEn)}</dd></div>
        {(p.estado === "revisada" || p.estado === "enviada") && p.revisadaPor && (
          <div><dt>Revisada por</dt><dd>{p.revisadaPor}, {p.revisadaEn ? fecha(p.revisadaEn) : ""}</dd></div>
        )}
        {p.estado === "enviada" && <>
          <div><dt>Pasada a Envíos por</dt><dd>{p.revisadoPor}, {p.revisadoEn ? fecha(p.revisadoEn) : ""}</dd></div>
          <div><dt>Salida</dt><dd>{fecha(p.salida)}</dd></div>
          <div><dt>ETA Cuba</dt><dd>{fecha(p.eta)}</dd></div>
        </>}
        {p.estado === "cancelada" && <div><dt>Cancelada por</dt><dd>{p.canceladaPor}</dd></div>}
      </dl>
      {p.notas && <p className="notas">{p.notas}</p>}
      {p.estado === "cancelada" && <p className="aviso error">Motivo: {p.motivo}</p>}
      {enRevision && p.devueltaNota && (
        <p className="aviso error">Devuelta a revisión por {p.devueltaPor}{p.devueltaEn ? `, ${fecha(p.devueltaEn)}` : ""}. Hay que corregir: {p.devueltaNota}</p>
      )}
      {p.estado === "revisada" && <p className="aviso exito">Está revisada y bloqueada. Si algo hay que corregir, devuélvela a revisión; si todo está bien, pásala a Envíos.</p>}
      {p.estado === "enviada" && <p className="aviso exito">Ya está en Envíos con el BL {p.bl}.</p>}
      {fallo && <p className="aviso error" role="alert">{fallo}</p>}

      <h3>Contenedores ({p.contenedores.length})</h3>
      <ul className="lineas-preventa">
        {p.contenedores.map((c) => (
          <li key={c.id}><span>{nombreProducto(c)}</span><small>{c.numero ?? "Número pendiente"}</small></li>
        ))}
      </ul>

      <h3>Packing List y documentos</h3>
      <p className="tenue">{enRevision ? "Quien crea la preventa sube aquí el Packing List y lo que tenga; quien revisa lo abre y lo comprueba antes del envío. Si hay algo que corregir, se devuelve a revisión y se sube el corregido. Pasan al envío al enviarla." : "Los documentos de esta preventa."}</p>
      <Documentos titulo="" docs={docs} envioId={p.id} contenedorId={null} repo={repo} onCambio={onCambio} onError={(m) => avisar(m, true)}
        alSubir={(f) => repo.subirDocumentoPreventa(p.id, f)} alQuitar={(id, q) => repo.quitarDocumentoPreventa(id, q)}
        soloLectura={!enRevision} vacio="Todavía no se ha subido ningún documento." />

      {enRevision && (<>
        <h3>Verificaciones</h3>
        {esCreador && <p className="aviso info">La creaste tú. Las revisiones y marcarla como revisada lo hace otra persona del equipo.</p>}
        <ul className="checks">
          {errorVer && <Fila estado="mal" titulo="No se pudo comprobar"><small>{errorVer}</small></Fila>}
          {!ver && !errorVer && <Fila estado="pendiente" titulo="Comprobando INHEM, contenedores restantes, licencia y acreditación…" />}
          {ver?.inhem.map((x) => (
            <Fila key={`${x.producto}|${x.marca}`} estado={x.ok ? "ok" : "mal"} titulo={`INHEM: ${nombreProducto({ ...x, corte: null })}`}>
              <small>{x.ok ? "Tiene registro vigente." : "No hay registro vigente. Regístralo en Catálogos, apartado INHEM."}</small>
            </Fila>
          ))}
          {ver && <Fila estado={ver.acreditado.ok ? "ok" : "mal"} titulo={`Cliente acreditado en ${ver.acreditado.importadora}`}>
            <small>
              {ver.acreditado.ok ? "El cliente está acreditado en esta importadora."
                : ver.acreditado.importadoras.length
                  ? `No está acreditado aquí. Está acreditado en: ${ver.acreditado.importadoras.join(", ")}. Agrégalo en Catálogos, apartado Clientes.`
                  : "El cliente no tiene importadoras registradas. Agrégalas en Catálogos, apartado Clientes."}
            </small>
          </Fila>}
          {ver && <Fila estado={ver.licencia.estado === "vigente" ? "ok" : ver.licencia.estado === "por_vencer" ? "alerta" : "mal"} titulo="Licencia sanitaria del cliente">
            <small>
              {ver.licencia.estado === "sin_registro" ? "Falta registrar la fecha de vencimiento. Hazlo en Catálogos, apartado Clientes."
                : ver.licencia.estado === "vencida" ? `Venció el ${fecha(ver.licencia.vence)}. Actualízala en Catálogos, apartado Clientes.`
                : ver.licencia.estado === "por_vencer" ? `Vigente hasta el ${fecha(ver.licencia.vence)}: vence pronto, conviene renovarla.`
                : `Vigente hasta el ${fecha(ver.licencia.vence)}.`}
              {ver.licencia.numero ? ` Licencia ${ver.licencia.numero}.` : ""}
            </small>
          </Fila>}
          {ver?.saldo.map((x) => {
            const quedan = x.restante - x.solicitados;
            return (
              <Fila key={x.producto} estado={x.estado === "ok" ? "ok" : x.estado === "alerta" ? "alerta" : "mal"} titulo={`Contenedores restantes de ${x.producto}`}>
                <small>
                  {x.estado === "bloqueado"
                    ? x.restante <= RESERVA
                      ? `Al cliente le restan ${x.restante}. Con ${RESERVA} o menos no se puede enviar hasta registrar una demanda nueva.`
                      : `Al cliente le restan ${x.restante} y esta preventa pide ${x.solicitados}. Hace falta una demanda nueva.`
                    : `Restan ${x.restante}; esta preventa usa ${x.solicitados}, quedarán ${quedan}.${x.estado === "alerta" ? ` Quedan ${RESERVA} o menos: hay que registrar una demanda nueva antes de la próxima preventa.` : ""}`}
                </small>
              </Fila>
            );
          })}
          <RevisionManual titulo="Deudas del cliente en la importadora" ayuda="Confirma con la importadora que el cliente no tiene deudas pendientes."
            rev={p.deudas} bloqueada={esCreador} onMarcar={(ok, n) => hacer(() => repo.revisarPreventa(p.id, "deudas", ok, n))} />
        </ul>
        <button className="boton chico fantasma" onClick={() => comprobar()}><RefreshCw size={14} /> Volver a comprobar</button>
        {faltan.length > 0 && (
          <div className="faltan">
            <b>Para poder enviarla falta:</b>
            <ul>{faltan.map((f) => <li key={f}>{f}</li>)}</ul>
          </div>
        )}
      </>)}

      {cancelando && (
        <Modal titulo="Cancelar preventa" onCerrar={() => setCancelando(false)} pie={
          <>
            <button className="boton" onClick={() => setCancelando(false)}>Volver</button>
            <button className="boton peligro" disabled={!motivo.trim()}
              onClick={() => { setCancelando(false); hacer(() => repo.cancelarPreventa(p.id, motivo).then(() => avisar("Preventa cancelada."))); }}>Cancelar preventa</button>
          </>
        }>
          <label className="campo"><span>Motivo</span><textarea rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></label>
          <p className="tenue">Queda guardada como cancelada, con quién la canceló.</p>
        </Modal>
      )}
      {devolviendo && (
        <Modal titulo="Devolver a revisión" onCerrar={() => setDevolviendo(false)} pie={
          <>
            <button className="boton" onClick={() => setDevolviendo(false)}>Volver</button>
            <button className="boton principal" disabled={!notaDevolucion.trim()}
              onClick={() => { setDevolviendo(false); hacer(() => repo.devolverPreventa(p.id, notaDevolucion).then(() => avisar("Preventa devuelta a revisión. Se avisó al equipo."))); }}>Devolver a revisión</button>
          </>
        }>
          <label className="campo"><span>¿Qué hay que corregir?</span>
            <textarea rows={3} value={notaDevolucion} placeholder="Por ejemplo: el Packing List no coincide con el BL" onChange={(e) => setNotaDevolucion(e.target.value)} /></label>
          <p className="tenue">La preventa vuelve a «En revisión»: quien la creó puede editarla y subir el Packing List corregido, y después hay que revisarla otra vez.</p>
        </Modal>
      )}
      {enviando && <EnviarPreventa p={p} repo={repo} onCerrar={() => setEnviando(false)}
        onEnviada={async (bl) => { setEnviando(false); await onEnviada(bl); }} />}
    </Modal>
  );
}

/** Al pasarla a Envíos: fecha de salida, ETA y lo que aún falte (BL y números de contenedor). */
function EnviarPreventa({ p, repo, onCerrar, onEnviada }: { p: Preventa; repo: Repositorio; onCerrar: () => void; onEnviada: (bl: string) => Promise<void> }) {
  const [salida, setSalida] = useState(hoyIso());
  const [eta, setEta] = useState("");
  const [bl, setBl] = useState(p.bl ?? "");
  const [numeros, setNumeros] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [trabajando, setTrabajando] = useState(false);
  const sinNumero = p.contenedores.filter((c) => !c.numero);

  async function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    if (!salida || !eta) return setError("Indica la fecha de salida y la ETA a Cuba.");
    if (eta < salida) return setError("La ETA no puede ser anterior a la fecha de salida.");
    if (!bl.trim()) return setError("Escribe el número de BL.");
    if (sinNumero.some((c) => !normalizarNumero(numeros[c.id] ?? ""))) return setError("Escribe el número de cada contenedor.");
    setTrabajando(true);
    try {
      await repo.convertirPreventa(p.id, { salida, eta, bl, numeros });
      await onEnviada(bl.trim().toUpperCase());
    } catch (e) { setError((e as Error).message); setTrabajando(false); }
  }

  return (
    <Modal titulo="Pasar a Envíos" onCerrar={onCerrar} pie={
      <>
        <button className="boton" onClick={onCerrar}>Volver</button>
        <button type="submit" form="enviar-preventa" className="boton principal" disabled={trabajando}>{trabajando ? "Enviando…" : "Pasar a Envíos"}</button>
      </>
    }>
      <form id="enviar-preventa" onSubmit={enviar} onChange={() => setError("")} noValidate>
        <p className="tenue">La preventa pasa a Envíos con estado «Enviado» y se descuentan los contenedores de la demanda del cliente.</p>
        <div className="rejilla dos">
          <CampoFecha etiqueta="Fecha de salida" valor={salida} onCambio={setSalida} />
          <CampoFecha etiqueta="ETA a Cuba" valor={eta} min={salida} onCambio={setEta} />
          {!p.bl && <label className="campo entera"><span>Número de BL</span><input value={bl} autoCapitalize="characters" autoComplete="off" onChange={(e) => setBl(e.target.value.toUpperCase())} /></label>}
          {sinNumero.map((c) => (
            <label className="campo entera" key={c.id}><span>Número del contenedor: {nombreProducto(c)}</span>
              <input className="mayus" placeholder="ABCU1234567" autoCapitalize="characters" autoComplete="off" value={numeros[c.id] ?? ""}
                onChange={(e) => setNumeros((n) => ({ ...n, [c.id]: e.target.value.toUpperCase() }))} /></label>
          ))}
        </div>
        {error && <p className="aviso error" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}
