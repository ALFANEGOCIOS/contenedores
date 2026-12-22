"use client";
import { useCallback, useEffect, useState } from "react";
import { RESERVA, fecha } from "@/lib/reglas";
import type { Catalogos, Demanda, Repositorio, Saldo } from "@/lib/types";

/** Demandas: contenedores que cada cliente tiene disponibles por producto. Se descuentan solos al enviar una preventa. */
export default function CatalogoDemandas({ repo, catalogos, onError, onCambio }: { repo: Repositorio; catalogos: Catalogos; onError: (m: string) => void; onCambio: () => Promise<void> }) {
  const [saldos, setSaldos] = useState<Saldo[] | null>(null);
  const [demandas, setDemandas] = useState<Demanda[]>([]);
  const [f, setF] = useState({ cliente: "", producto: "", cantidad: "", nota: "" });
  const cargar = useCallback(
    () => Promise.all([repo.saldos(), repo.demandas()]).then(([s, d]) => { setSaldos(s); setDemandas(d); }).catch((e) => onError(e.message)),
    [repo, onError],
  );
  useEffect(() => { cargar(); }, [cargar]);

  async function guardar(ev: React.FormEvent) {
    ev.preventDefault();
    const n = Number(f.cantidad);
    if (!f.cliente.trim() || !f.producto.trim()) return onError("Indica el cliente y el producto.");
    if (!Number.isInteger(n) || n < 1) return onError("La cantidad debe ser un número entero mayor que cero.");
    try { await repo.agregarDemanda(f.cliente, f.producto, n, f.nota); setF({ cliente: "", producto: "", cantidad: "", nota: "" }); await Promise.all([cargar(), onCambio()]); }
    catch (e) { onError((e as Error).message); }
  }
  const poner = (c: keyof typeof f, v: string) => setF((x) => ({ ...x, [c]: v }));

  return (
    <div className="contenido">
      <p className="tenue">Cuando se hace una orden de compra para un cliente, regístrala aquí como una demanda. Cada preventa enviada descuenta sus contenedores. Con {RESERVA} o menos de reserva se avisa en rojo, y no se puede enviar más hasta registrar una demanda nueva.</p>
      <form onSubmit={guardar} className="form-catalogo">
        <datalist id="dld-c">{catalogos.clientes.filter((x) => x.activo).map((x) => <option key={x.id} value={x.nombre} />)}</datalist>
        <datalist id="dld-p">{catalogos.productos.filter((x) => x.activo).map((x) => <option key={x.id} value={x.nombre} />)}</datalist>
        <label className="campo"><span>Cliente</span><input list="dld-c" value={f.cliente} autoComplete="off" onChange={(e) => poner("cliente", e.target.value)} /></label>
        <label className="campo"><span>Producto</span><input list="dld-p" value={f.producto} autoComplete="off" onChange={(e) => poner("producto", e.target.value)} /></label>
        <label className="campo"><span>Contenedores</span><input type="number" min={1} max={10000} inputMode="numeric" value={f.cantidad} onChange={(e) => poner("cantidad", e.target.value)} /></label>
        <label className="campo"><span>Nota (opcional)</span><input value={f.nota} autoComplete="off" onChange={(e) => poner("nota", e.target.value)} /></label>
        <div className="botones-form"><button className="boton principal">Registrar demanda</button></div>
      </form>

      <h3>Contenedores restantes</h3>
      {!saldos ? <p className="tenue">Cargando…</p> : saldos.length === 0 ? <p className="tenue">Todavía no hay demandas registradas.</p> : (
        <ul className="saldos">
          {saldos.map((s) => (
            <li key={`${s.cliente}|${s.producto}`} className={s.restante <= RESERVA ? "bajo" : ""}>
              <span><b>{s.cliente}</b> <small>{s.producto}</small></span>
              <span className="cifra"><b>{s.restante}</b> restan <small>de {s.total}</small></span>
              {s.restante <= RESERVA && <span className="alerta-roja">{s.restante <= 0 ? "Sin contenedores" : `Quedan ${s.restante}`}: hace falta una demanda nueva</span>}
            </li>
          ))}
        </ul>
      )}

      <h3>Demandas registradas</h3>
      {demandas.length === 0 ? <p className="tenue">Nada todavía.</p> : (
        <ul className="lista-catalogo">
          {demandas.map((d) => (
            <li key={d.id} className={d.activo ? "" : "apagado"}>
              <span className="nombre">{d.cantidad} de {d.producto} para {d.cliente} <small>{fecha(d.creadoEn)} · {d.creadoPor}{d.nota ? ` · ${d.nota}` : ""}{!d.activo ? " · Anulada" : ""}</small></span>
              <button className="boton chico" onClick={() => repo.activarDemanda(d.id, !d.activo).then(() => Promise.all([cargar(), onCambio()])).catch((e) => onError(e.message))}>{d.activo ? "Anular" : "Reactivar"}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
