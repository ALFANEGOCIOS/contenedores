"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { fecha, nombreProducto } from "@/lib/reglas";
import type { Catalogos, Contenedor, Documento, EstadoPreventa, Preventa, PreventaEntrada, Repositorio, Revision } from "@/lib/types";
import FormularioPreventa from "./FormularioPreventa";
import PreventaDetalle from "./PreventaDetalle";
import { Tipo } from "./ui";

const PESTANAS: { valor: EstadoPreventa; nombre: string; vacio: string }[] = [
  { valor: "revision", nombre: "En revisión", vacio: "No hay preventas en revisión. Crea una con «Nueva preventa»." },
  { valor: "revisada", nombre: "Revisadas", vacio: "No hay preventas revisadas esperando pasar a Envíos." },
  { valor: "enviada", nombre: "Enviadas", vacio: "Todavía no se ha enviado ninguna preventa." },
  { valor: "cancelada", nombre: "Canceladas", vacio: "No hay preventas canceladas." },
];

const chip = (nombre: string, r: Revision) => (
  <span className={`mini ${r.ok === true ? "ok" : r.ok === false ? "mal" : ""}`} title={r.ok === null ? "Pendiente" : r.ok ? "En orden" : "Con problema"}>{nombre}</span>
);

/** Pantalla de preventas: ventas registradas antes de confirmarse, que otra persona revisa antes de pasarlas a Envíos. */
export default function Preventas({ repo, catalogos, contenedores, miId, onEnvioCreado, avisar, abrirId, onAbierta, onAvisos, revisorDistinto }: {
  repo: Repositorio; catalogos: Catalogos; contenedores: Contenedor[]; miId: string;
  onEnvioCreado: () => Promise<void>; avisar: (m: string, error?: boolean) => void;
  /** Preventa que hay que abrir al entrar (viene de una notificación). */
  abrirId?: string | null; onAbierta?: () => void;
  /** Se llama después de cada cambio para refrescar los avisos. */
  onAvisos?: () => void;
  /** Si es true, quien creó la preventa no puede revisarla. */
  revisorDistinto: boolean;
}) {
  const [lista, setLista] = useState<Preventa[] | null>(null);
  const [docs, setDocs] = useState<Documento[]>([]);
  const [error, setError] = useState("");
  const [pestana, setPestana] = useState<EstadoPreventa>("revision");
  const [abierta, setAbierta] = useState<string | null>(null);
  const [formulario, setFormulario] = useState<{ preventa: Preventa | null } | null>(null);

  const cargar = useCallback(async () => {
    try { const [l, d] = await Promise.all([repo.preventas(), repo.documentosPreventa().catch(() => [])]); setLista(l); setDocs(d); setError(""); onAvisos?.(); } catch (e) { setError((e as Error).message); }
  }, [repo, onAvisos]);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => {
    const p = abrirId ? lista?.find((x) => x.id === abrirId) : null;
    if (!p) return;
    setPestana(p.estado); setAbierta(p.id); onAbierta?.();
  }, [abrirId, lista, onAbierta]);

  const visibles = useMemo(() => (lista ?? []).filter((p) => p.estado === pestana), [lista, pestana]);
  const cuenta = (e: EstadoPreventa) => (lista ?? []).filter((p) => p.estado === e).length;
  const docsDe = (id: string) => docs.filter((d) => d.envioId === id && !d.quitado).length;
  const actual = lista?.find((p) => p.id === abierta) ?? null;
  const estadoActual = actual?.estado;
  useEffect(() => { if (estadoActual) setPestana(estadoActual); }, [estadoActual]); // al marcarla revisada, la lista sigue a la preventa

  async function guardar(e: PreventaEntrada, archivos: File[]) {
    const id = await repo.guardarPreventa(e);
    const fallidos: string[] = [];
    for (const f of archivos) await repo.subirDocumentoPreventa(id, f).catch(() => fallidos.push(f.name));
    setFormulario(null);
    await Promise.all([cargar(), onEnvioCreado()]); // también refresca los catálogos: la preventa pudo crear nombres nuevos
    if (fallidos.length) avisar(`La preventa se guardó, pero no se pudo subir: ${fallidos.join(", ")}. Súbelo desde el detalle de la preventa.`, true);
    else avisar(e.id ? "Preventa actualizada." : "Preventa creada. Quedó en revisión y se avisó al equipo.");
  }

  return (
    <>
      <div className="preventas-barra">
        <div className="pestanas" role="tablist" aria-label="Estado de las preventas">
          {PESTANAS.map((t) => (
            <button key={t.valor} role="tab" aria-selected={pestana === t.valor} className={pestana === t.valor ? "activo" : ""} onClick={() => setPestana(t.valor)}>
              {t.nombre} <small>{lista ? cuenta(t.valor) : "–"}</small>
            </button>
          ))}
        </div>
        <button className="boton principal" onClick={() => setFormulario({ preventa: null })} disabled={!lista}><Plus size={17} /> Nueva preventa</button>
      </div>

      <section className="tabla-caja">
        {error ? (
          <div className="vacio"><b>No se pudieron cargar las preventas</b><p>{error}</p><button className="boton" onClick={cargar}>Reintentar</button></div>
        ) : !lista ? (
          <div className="vacio"><p>Cargando preventas…</p></div>
        ) : visibles.length === 0 ? (
          <div className="vacio"><p>{PESTANAS.find((t) => t.valor === pestana)!.vacio}</p></div>
        ) : (
          <ul className="lista-preventas">
            {visibles.map((p) => (
              <li key={p.id}>
                <button className="abrir" onClick={() => setAbierta(p.id)}>
                  <span className="cliente"><b>{p.cliente}</b> <Tipo tipo={p.tipo} /></span>
                  <span className="resumen">
                    {p.contenedores.length} {p.contenedores.length === 1 ? "contenedor" : "contenedores"}: {[...new Set(p.contenedores.map((c) => nombreProducto(c)))].slice(0, 2).join(" · ")}
                    {new Set(p.contenedores.map((c) => nombreProducto(c))).size > 2 ? "…" : ""}
                  </span>
                  <span className="meta">{p.bl ?? "Sin BL"} · {p.importadora} · creada por {p.creadoPor}, {fecha(p.creadoEn)}{docsDe(p.id) > 0 && ` · ${docsDe(p.id)} ${docsDe(p.id) === 1 ? "documento" : "documentos"}`}</span>
                  {p.estado === "revision" && <span className="chips">{chip("Deudas", p.deudas)}</span>}
                  {p.estado === "revision" && p.devueltaNota && <span className="meta devuelta">Devuelta por {p.devueltaPor}: {p.devueltaNota}</span>}
                  {p.estado === "revisada" && <span className="meta">Revisada por {p.revisadaPor}, {fecha(p.revisadaEn)}. Lista para pasar a Envíos.</span>}
                  {p.estado === "enviada" && <span className="meta">Revisada por {p.revisadaPor ?? p.revisadoPor}. Salida {fecha(p.salida)}, ETA {fecha(p.eta)}</span>}
                  {p.estado === "cancelada" && <span className="meta">Cancelada por {p.canceladaPor}: {p.motivo}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {actual && (
        <PreventaDetalle key={actual.id} p={actual} docs={docs.filter((d) => d.envioId === actual.id)} repo={repo} miId={miId} revisorDistinto={revisorDistinto} onCambio={cargar} avisar={avisar}
          onEditar={() => setFormulario({ preventa: actual })} onCerrar={() => setAbierta(null)}
          onEnviada={async (bl) => { setAbierta(null); setPestana("enviada"); await Promise.all([cargar(), onEnvioCreado()]); avisar(`Preventa enviada. El BL ${bl} ya está en Envíos.`); }} />
      )}
      {formulario && (
        <FormularioPreventa preventa={formulario.preventa} preventas={lista ?? []} contenedores={contenedores} catalogos={catalogos}
          onCerrar={() => setFormulario(null)} onGuardar={guardar} />
      )}
    </>
  );
}
