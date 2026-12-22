"use client";
import { useCallback, useEffect, useState } from "react";
import { Pencil } from "lucide-react";
import { fecha, hoyIso, inhemVigente } from "@/lib/reglas";
import type { Catalogos, Inhem, InhemEntrada, Repositorio } from "@/lib/types";

const VACIO: InhemEntrada = { id: null, producto: "", marca: "", titular: "propio", importadora: "", numero: "", registradoEn: "" };

/** Productos registrados en INHEM. Cada registro dura 5 años; el de una importadora solo sirve para esa importadora. */
export default function CatalogoInhem({ repo, catalogos, onError, onCambio }: { repo: Repositorio; catalogos: Catalogos; onError: (m: string) => void; onCambio: () => Promise<void> }) {
  const [lista, setLista] = useState<Inhem[] | null>(null);
  const [form, setForm] = useState<InhemEntrada>(VACIO);
  const [editando, setEditando] = useState(false);
  const cargar = useCallback(() => repo.inhem().then(setLista).catch((e) => onError(e.message)), [repo, onError]);
  useEffect(() => { cargar(); }, [cargar]);
  const poner = (campo: keyof InhemEntrada, v: string) => setForm((f) => ({ ...f, [campo]: v }));

  async function guardar(ev: React.FormEvent) {
    ev.preventDefault();
    if (!form.producto.trim() || !form.registradoEn) return onError("Indica el producto y la fecha de registro.");
    if (form.titular === "importadora" && !form.importadora.trim()) return onError("Indica la importadora dueña del INHEM.");
    try { await repo.guardarInhem(form); setForm(VACIO); setEditando(false); await Promise.all([cargar(), onCambio()]); } catch (e) { onError((e as Error).message); }
  }
  const editar = (r: Inhem) => { setForm({ id: r.id, producto: r.producto, marca: r.marca ?? "", titular: r.titular, importadora: r.importadora ?? "", numero: r.numero, registradoEn: r.registradoEn }); setEditando(true); window.scrollTo({ top: 0 }); };

  return (
    <div className="contenido">
      <p className="tenue">Productos con INHEM registrado. Duran 5 años desde la fecha de registro. Una preventa solo se puede enviar si cada producto tiene uno vigente.</p>
      <form onSubmit={guardar} className="form-catalogo">
        <datalist id="dli-p">{catalogos.productos.filter((x) => x.activo).map((x) => <option key={x.id} value={x.nombre} />)}</datalist>
        <datalist id="dli-m">{catalogos.marcas.filter((x) => x.activo).map((x) => <option key={x.id} value={x.nombre} />)}</datalist>
        <datalist id="dli-i">{catalogos.importadoras.filter((x) => x.activo).map((x) => <option key={x.id} value={x.nombre} />)}</datalist>
        <label className="campo"><span>Producto</span><input list="dli-p" value={form.producto} autoComplete="off" onChange={(e) => poner("producto", e.target.value)} /></label>
        <label className="campo"><span>Marca (vacío = cualquiera)</span><input list="dli-m" value={form.marca} autoComplete="off" onChange={(e) => poner("marca", e.target.value)} /></label>
        <fieldset className="campo tipo-envio">
          <legend>¿De quién es el INHEM?</legend>
          <div>
            {([["propio", "Nuestro"], ["importadora", "De la importadora"]] as const).map(([v, n]) => (
              <label key={v} className={form.titular === v ? "marcado" : ""}>
                <input type="radio" name="titular-inhem" checked={form.titular === v} onChange={() => poner("titular", v)} />{n}
              </label>
            ))}
          </div>
        </fieldset>
        {form.titular === "importadora" && <label className="campo"><span>Importadora</span><input list="dli-i" value={form.importadora} autoComplete="off" onChange={(e) => poner("importadora", e.target.value)} /></label>}
        <label className="campo"><span>Fecha de registro</span><input type="date" max={hoyIso()} value={form.registradoEn} onChange={(e) => poner("registradoEn", e.target.value)} /></label>
        <label className="campo"><span>Número (opcional)</span><input value={form.numero} autoComplete="off" onChange={(e) => poner("numero", e.target.value)} /></label>
        <div className="botones-form">
          <button className="boton principal">{editando ? "Guardar cambios" : "Agregar INHEM"}</button>
          {editando && <button type="button" className="boton" onClick={() => { setForm(VACIO); setEditando(false); }}>Cancelar</button>}
        </div>
      </form>
      {!lista ? <p className="tenue">Cargando…</p> : lista.length === 0 ? <p className="tenue">Todavía no hay productos registrados en INHEM.</p> : (
        <ul className="lista-catalogo">
          {lista.map((r) => {
            const vigente = inhemVigente(r);
            return (
              <li key={r.id} className={r.activo ? "" : "apagado"}>
                <span className="nombre">
                  {r.producto}{r.marca ? `, ${r.marca}` : ""} <small>{r.titular === "propio" ? "Nuestro" : `De ${r.importadora}`}{r.numero ? ` · ${r.numero}` : ""}</small>
                  <small className={vigente ? "vigente" : "vencido"}>
                    {!r.activo ? "Desactivado" : vigente ? `Vigente hasta ${fecha(r.venceEn)}` : `Venció el ${fecha(r.venceEn)}`}
                  </small>
                </span>
                <button className="icono" aria-label={`Editar INHEM de ${r.producto}`} onClick={() => editar(r)}><Pencil size={16} /></button>
                <button className="boton chico" onClick={() => repo.activarInhem(r.id, !r.activo).then(() => Promise.all([cargar(), onCambio()])).catch((e) => onError(e.message))}>{r.activo ? "Desactivar" : "Activar"}</button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
