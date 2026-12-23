"use client";
import { useState } from "react";
import { Pencil, X } from "lucide-react";
import type { Catalogos as Cat, ItemCatalogo, Lista, Repositorio } from "@/lib/types";
import CatalogoClientes from "./CatalogoClientes";
import { ListaPaises } from "./ui";
import CatalogoDemandas from "./CatalogoDemandas";
import CatalogoInhem from "./CatalogoInhem";

type Pestana = Lista | "inhem" | "demandas";

const LISTAS: { lista: Lista; titulo: string; nuevo: string; ayuda?: string }[] = [
  { lista: "clientes", titulo: "Clientes", nuevo: "Nuevo cliente" },
  { lista: "importadoras", titulo: "Importadoras", nuevo: "Nueva importadora" },
  { lista: "navieras", titulo: "Navieras", nuevo: "Nueva naviera" },
  { lista: "nacionalizadoras", titulo: "Nacionalizadoras", nuevo: "Nueva empresa que nacionaliza" },
  { lista: "productos", titulo: "Productos", nuevo: "Nuevo producto", ayuda: "Cada producto lleva su país de origen, que pide la importadora. Un producto nuevo también se puede agregar al guardar un envío (pide el origen ahí mismo). Los que piden corte (pollo) muestran el campo «Corte» al registrar el contenedor. Cada producto tiene sus propias marcas: son las únicas que se ofrecen al elegir ese producto." },
  { lista: "marcas", titulo: "Marcas", nuevo: "Nueva marca", ayuda: "Cada marca pertenece a uno o más productos. Se agregan desde Productos (o al guardar un envío) y en los formularios solo salen las marcas del producto elegido." },
  { lista: "cortes", titulo: "Cortes de pollo", nuevo: "Nuevo corte" },
];

export default function Catalogos({ catalogos, repo, onCambio, onError }: {
  catalogos: Cat; repo: Repositorio; onCambio: () => Promise<void>; onError: (m: string) => void;
}) {
  const [pestana, setPestana] = useState<Pestana>("clientes");
  const actual: Lista = pestana === "inhem" || pestana === "demandas" ? "clientes" : pestana;
  const setActual = (l: Lista) => setPestana(l);
  const [nombre, setNombre] = useState("");
  const [origenNuevo, setOrigenNuevo] = useState("");
  const [marcaNueva, setMarcaNueva] = useState<Record<string, string>>({});
  const [editando, setEditando] = useState<{ id: string; nombre: string; origen: string } | null>(null);
  const def = LISTAS.find((l) => l.lista === actual)!;
  const items = catalogos[actual];

  const hacer = (accion: () => Promise<void>) => accion().then(onCambio).catch((e) => onError(e.message));
  const agregar = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!nombre.trim()) return;
    if (actual === "productos") {
      if (!origenNuevo.trim()) return onError("Indica el país de origen del producto.");
      return void hacer(() => repo.registrarProducto(nombre, origenNuevo)).then(() => { setNombre(""); setOrigenNuevo(""); });
    }
    hacer(() => repo.agregarCatalogo(actual, nombre)).then(() => setNombre(""));
  };
  const renombrar = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!editando) return;
    if (actual === "productos" && !editando.origen.trim()) return onError("Indica el país de origen del producto.");
    hacer(async () => {
      await repo.renombrarCatalogo(actual, editando.id, editando.nombre);
      if (actual === "productos") await repo.ponerOrigenProducto(editando.id, editando.origen);
    }).then(() => setEditando(null));
  };
  const productosDeMarca = (marcaId: string) =>
    catalogos.productos.filter((p) => p.activo && p.marcas?.some((m) => m.id === marcaId)).map((p) => p.nombre);
  const agregarMarca = (p: ItemCatalogo, ev: React.FormEvent) => {
    ev.preventDefault();
    const m = (marcaNueva[p.id] ?? "").trim();
    if (!m) return;
    hacer(() => repo.agregarMarcaProducto(p.id, m)).then(() => setMarcaNueva((v) => ({ ...v, [p.id]: "" })));
  };
  const fila = (x: ItemCatalogo) => (
    <li key={x.id} className={x.activo ? "" : "apagado"}>
      {editando?.id === x.id ? (
        <form onSubmit={renombrar} className="renombrar">
          <input autoFocus aria-label="Nuevo nombre" value={editando.nombre} onChange={(e) => setEditando({ ...editando, nombre: e.target.value })} />
          {actual === "productos" && <input aria-label="País de origen" placeholder="País de origen" list="paises" value={editando.origen} onChange={(e) => setEditando({ ...editando, origen: e.target.value })} />}
          <button className="boton chico principal">Guardar</button>
          <button type="button" className="boton chico" onClick={() => setEditando(null)}>Cancelar</button>
        </form>
      ) : (
        <>
          <span className="nombre">{x.nombre}{!x.activo && <small> Desactivado</small>}
            {actual === "productos" && (x.origen ? <small>Origen: {x.origen}</small> : <small className="vencido">Falta el país de origen</small>)}
            {actual === "marcas" && (() => { const ps = productosDeMarca(x.id); return ps.length ? <small>Productos: {ps.join(", ")}</small> : <small>Sin producto asignado: agrégala desde Productos</small>; })()}
          </span>
          {actual === "productos" && (
            <label className="pide-corte">
              <input type="checkbox" checked={!!x.llevaCorte} onChange={(e) => hacer(() => repo.productoLlevaCorte(x.id, e.target.checked))} /> Pide corte
            </label>
          )}
          <button className="icono" aria-label={`Renombrar ${x.nombre}`} onClick={() => setEditando({ id: x.id, nombre: x.nombre, origen: x.origen ?? "" })}><Pencil size={16} /></button>
          <button className="boton chico" onClick={() => hacer(() => repo.activarCatalogo(actual, x.id, !x.activo))}>{x.activo ? "Desactivar" : "Activar"}</button>
          {actual === "productos" && (
            <div className="marcas-producto">
              <span className="etiqueta-mini">Marcas de {x.nombre}</span>
              <div className="chips-imp">
                {(x.marcas ?? []).length === 0 && <small className="tenue">Sin marcas registradas</small>}
                {(x.marcas ?? []).map((m) => (
                  <span key={m.id} className="chip chip-quitar">{m.nombre}
                    <button type="button" aria-label={`Quitar ${m.nombre} de ${x.nombre}`} onClick={() => hacer(() => repo.quitarMarcaProducto(x.id, m.id))}><X size={12} /></button>
                  </span>
                ))}
              </div>
              <form className="agregar-marca" onSubmit={(ev) => agregarMarca(x, ev)}>
                <input aria-label={`Nueva marca para ${x.nombre}`} placeholder="Nueva marca" autoComplete="off" value={marcaNueva[x.id] ?? ""} onChange={(e) => setMarcaNueva((v) => ({ ...v, [x.id]: e.target.value }))} />
                <button className="boton chico" disabled={!(marcaNueva[x.id] ?? "").trim()}>Agregar marca</button>
              </form>
            </div>
          )}
        </>
      )}
    </li>
  );

  return (
    <section className="catalogos tabla-caja">
      <div className="pestanas" role="tablist" aria-label="Listas">
        {LISTAS.map((l) => (
          <button key={l.lista} role="tab" aria-selected={pestana === l.lista} className={pestana === l.lista ? "activo" : ""}
            onClick={() => { setActual(l.lista); setNombre(""); setOrigenNuevo(""); setEditando(null); }}>
            {l.titulo} <small>{catalogos[l.lista].filter((x) => x.activo).length}</small>
          </button>
        ))}
        {(["inhem", "demandas"] as const).map((t) => (
          <button key={t} role="tab" aria-selected={pestana === t} className={pestana === t ? "activo" : ""} onClick={() => { setPestana(t); setNombre(""); setEditando(null); }}>
            {t === "inhem" ? "INHEM" : "Demandas"}
          </button>
        ))}
      </div>
      {pestana === "clientes" ? <CatalogoClientes catalogos={catalogos} repo={repo} onCambio={onCambio} onError={onError} />
        : pestana === "inhem" ? <CatalogoInhem repo={repo} catalogos={catalogos} onError={onError} onCambio={onCambio} />
        : pestana === "demandas" ? <CatalogoDemandas repo={repo} catalogos={catalogos} onError={onError} onCambio={onCambio} />
        : <div className="contenido">
        <form onSubmit={agregar} className="agregar">
          <label className="campo"><span>{def.nuevo}</span>
            <input value={nombre} autoComplete="off" onChange={(e) => setNombre(e.target.value)} />
          </label>
          {actual === "productos" && (
            <label className="campo"><span>País de origen</span>
              <input list="paises" value={origenNuevo} autoComplete="off" onChange={(e) => setOrigenNuevo(e.target.value)} />
            </label>
          )}
          <button className="boton principal" disabled={!nombre.trim() || (actual === "productos" && !origenNuevo.trim())}>Agregar</button>
        </form>
        <ListaPaises />
        {def.ayuda && <p className="tenue">{def.ayuda}</p>}
        {items.length === 0 ? <p className="tenue">Todavía no hay nada en esta lista.</p> : <ul className="lista-catalogo">{items.map(fila)}</ul>}
        <p className="tenue">Desactivar quita el nombre del autocompletar, pero los envíos que ya lo usan lo conservan.</p>
      </div>}
    </section>
  );
}
