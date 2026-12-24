"use client";
import { Ban, CheckCheck, ClipboardCheck, ClipboardPlus, PackageCheck, Send, Ship, Undo2 } from "lucide-react";
import { fechaHora } from "@/lib/reglas";
import type { Notificacion } from "@/lib/types";

const ICONO: Record<string, typeof Send> = {
  preventa_nueva: ClipboardPlus, preventa_revisada: ClipboardCheck, preventa_devuelta: Undo2, preventa_enviada: Send, preventa_cancelada: Ban,
  envio_llego: Ship, envio_listo: PackageCheck, envio_deshecho: Undo2,
};

/** Centro de notificaciones: todos los avisos del equipo en un solo lugar, con lo leído y lo pendiente. */
export default function Notificaciones({ lista, onAbrir, onLeer, onLeerTodas }: {
  lista: Notificacion[] | null;
  onAbrir: (n: Notificacion) => void;
  onLeer: (n: Notificacion) => void;
  onLeerTodas: () => void;
}) {
  const sinLeer = (lista ?? []).filter((n) => !n.leida).length;
  return (
    <section className="tabla-caja notificaciones">
      <div className="barra-avisos">
        <p>{!lista ? "Cargando avisos…" : sinLeer ? `${sinLeer} ${sinLeer === 1 ? "aviso sin leer" : "avisos sin leer"}` : "Estás al día"}</p>
        <button className="boton" onClick={onLeerTodas} disabled={!sinLeer}><CheckCheck size={16} /> Marcar todo como leído</button>
      </div>
      {lista && lista.length === 0 ? (
        <div className="vacio"><b>Todavía no hay avisos</b><p>Aquí aparecerá cuando una preventa se cree, se revise, se devuelva, se cancele o pase a Envíos, y cuando un envío llegue a Cuba o quede listo para recoger.</p></div>
      ) : (
        <ul className="lista-avisos">
          {(lista ?? []).map((n) => {
            const Icono = ICONO[n.tipo] ?? ClipboardCheck;
            return (
              <li key={n.id} className={`${n.leida ? "leida" : "nueva"} ${n.tipo}`}>
                <button className="aviso-fila" onClick={() => (n.preventaId || n.envioId ? onAbrir(n) : onLeer(n))}>
                  <span className="aviso-icono" aria-hidden><Icono size={18} /></span>
                  <span className="aviso-texto">
                    <b>{n.titulo}{!n.leida && <i className="punto" aria-label="Sin leer" />}</b>
                    <span>{n.detalle}</span>
                    <small>{n.por ? `${n.por} · ` : ""}{fechaHora(n.creadaEn)}</small>
                  </span>
                </button>
                {!n.leida && <button className="boton chico fantasma" onClick={() => onLeer(n)}>Marcar leído</button>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
