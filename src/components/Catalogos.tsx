"use client";
import { useState } from "react";
import { Pencil } from "lucide-react";
import type { Catalogos as Cat, ItemCatalogo, Lista, Repositorio } from "@/lib/types";
import CatalogoDemandas from "./CatalogoDemandas";
import CatalogoInhem from "./CatalogoInhem";

type Pestana = Lista | "inhem" | "demandas";

const LISTAS: { lista: Lista; titulo: string; nuevo: string; ayuda?: string }[] = [
  { lista: "clientes", titulo: "Clientes", nuevo: "Nuevo cliente" },
  { lista: "importadoras", titulo: "Importadoras", nuevo: "Nueva importadora" },
  { lista: "navieras", titulo: "Navieras", nuevo: "Nueva naviera" },
  { lista: "nacionalizadoras", titulo: "Nacionalizadoras", nuevo: "Nueva empresa que nacionaliza" },
  { lista: "productos", titulo: "Productos", nuevo: "Nuevo producto", ayuda: "Un producto nuevo también se agrega solo al guardar un envío. Los que piden corte (pollo) muestran el campo «Corte» al registrar el contenedor." },
  { lista: "marcas", titulo: "Marcas", nuevo: "Nueva marca" },
  { lista: "cortes", titulo: "Cortes de pollo", nuevo: "Nuevo corte" },
];

export default function Catalogos({ catalogos, repo, onCambio, onError }: {
  catalogos: Cat; repo: Repositorio; onCambio: () => Promise<void>; onError: (m: string) => void;
}) {
  const [pestana, setPestana] = useState<Pestana>("clientes");
  const actual: Lista = pestana === "inhem" || pestana === "demandas" ? "clientes" : pestana;
  const setActual = (l: Lista) => setPestana(l);
  const [nombre, setNombre] = useState("");
  const [editando, setEditando] = useState<{ id: string; nombre: string } | null>(null);
  const def = LISTAS.find((l) => l.lista === actual)!;
  const items = catalogos[actual];

  const hacer = (accion: () => Promise<void>) => accion().then(onCambio).catch((e) => onError(e.message));
  const agregar = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!nombre.trim()) return;
    hacer(() => repo.agregarCatalogo(actual, nombre)).then(() => setNombre(""));
  };
  const renombrar = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (editando) hacer(() => repo.renombrarCatalogo(actual, editando.id, editando.nombre)).then(() => setEditando(null));
  };
  const fila = (x: ItemCatalogo) => (
    <li key={x.id} className={x.activo ? "" : "apagado"}>
      {editando?.id === x.id ? (
        <form onSubmit={renombrar} className="renombrar">
          <input autoFocus aria-label="Nuevo nombre" value={editando.nombre} onChange={(e) => setEditando({ id: x.id, nombre: e.target.value })} />
          <button className="boton chico principal">Guardar</button>
          <button type="button" className="boton chico" onClick={() => setEditando(null)}>Cancelar</button>
        </form>
      ) : (
        <>
          <span className="nombre">{x.nombre}{!x.activo && <small> Desactivado</small>}</span>
          {actual === "productos" && (
            <label className="pide-corte">
              <input type="checkbox" checked={!!x.llevaCorte} onChange={(e) => hacer(() => repo.productoLlevaCorte(x.id, e.target.checked))} /> Pide corte
            </label>
          )}
          <button className="icono" aria-label={`Renombrar ${x.nombre}`} onClick={() => setEditando({ id: x.id, nombre: x.nombre })}><Pencil size={16} /></button>
          <button className="boton chico" onClick={() => hacer(() => repo.activarCatalogo(actual, x.id, !x.activo))}>{x.activo ? "Desactivar" : "Activar"}</button>
        </>
      )}
    </li>
  );

  return (
    <section className="catalogos tabla-caja">
      <div className="pestanas" role="tablist" aria-label="Listas">
        {LISTAS.map((l) => (
          <button key={l.lista} role="tab" aria-selected={pestana === l.lista} className={pestana === l.lista ? "activo" : ""}
            onClick={() => { setActual(l.lista); setNombre(""); setEditando(null); }}>
            {l.titulo} <small>{catalogos[l.lista].filter((x) => x.activo).length}</small>
          </button>
        ))}
        {(["inhem", "demandas"] as const).map((t) => (
          <button key={t} role="tab" aria-selected={pestana === t} className={pestana === t ? "activo" : ""} onClick={() => { setPestana(t); setNombre(""); setEditando(null); }}>
            {t === "inhem" ? "INHEM" : "Demandas"}
          </button>
        ))}
      </div>
      {pestana === "inhem" ? <CatalogoInhem repo={repo} catalogos={catalogos} onError={onError} onCambio={onCambio} />
        : pestana === "demandas" ? <CatalogoDemandas repo={repo} catalogos={catalogos} onError={onError} onCambio={onCambio} />
        : <div className="contenido">
        <form onSubmit={agregar} className="agregar">
          <label className="campo"><span>{def.nuevo}</span>
            <input value={nombre} autoComplete="off" onChange={(e) => setNombre(e.target.value)} />
          </label>
          <button className="boton principal" disabled={!nombre.trim()}>Agregar</button>
        </form>
        {def.ayuda && <p className="tenue">{def.ayuda}</p>}
        {items.length === 0 ? <p className="tenue">Todavía no hay nada en esta lista.</p> : <ul className="lista-catalogo">{items.map(fila)}</ul>}
        <p className="tenue">Desactivar quita el nombre del autocompletar, pero los envíos que ya lo usan lo conservan.</p>
      </div>}
    </section>
  );
}
