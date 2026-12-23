"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { digitoCorrecto, formatoValido, nombreEstado, pasoEstado } from "@/lib/reglas";
import type { Estado } from "@/lib/types";

/** El número como va pintado en la puerta del contenedor: siglas, serie y dígito de control en su casilla. */
export function Numero({ n, grande }: { n: string; grande?: boolean }) {
  if (!formatoValido(n)) return <span className="numero">{n}</span>;
  const mal = !digitoCorrecto(n);
  return (
    <span className={`numero${grande ? " grande" : ""}`} aria-label={n} title={mal ? "El dígito de control no cuadra" : undefined}>
      <b aria-hidden>{n.slice(0, 4)}</b>
      <span aria-hidden>{n.slice(4, 10)}</span>
      <i aria-hidden className={mal ? "mal" : ""}>{n[10]}</i>
    </span>
  );
}

export function Insignia({ estado }: { estado: Estado }) {
  return (
    <span className={`insignia ${estado}`}>
      <span className="tramos" aria-hidden>
        {[0, 1, 2].map((i) => <span key={i} className={i <= pasoEstado(estado) ? "on" : ""} />)}
      </span>
      {nombreEstado(estado)}
    </span>
  );
}

/** Ventana modal o panel lateral sobre <dialog>: foco atrapado y tecla Escape de serie. */
export function Modal({ titulo, clase = "", onCerrar, children, pie }: {
  titulo: ReactNode; clase?: string; onCerrar: () => void; children: ReactNode; pie?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog ref={ref} className={`modal ${clase}`} onCancel={(e) => { e.preventDefault(); onCerrar(); }}
      onMouseDown={(e) => { if (e.target === ref.current && !clase.includes("formulario")) onCerrar(); }}>
      <div className="caja">
        <header>
          <h2>{titulo}</h2>
          <button type="button" className="icono" onClick={onCerrar} aria-label="Cerrar"><X size={20} /></button>
        </header>
        <div className="cuerpo">{children}</div>
        {pie && <footer>{pie}</footer>}
      </div>
    </dialog>
  );
}

export function Tipo({ tipo }: { tipo: import("@/lib/types").Tipo }) {
  return <span className={`tipo ${tipo}`}>{tipo === "comercial" ? "Comercial" : "Consignación"}</span>;
}

/** Estado de un BL: si todos van igual, el estado; si no, una barra con el avance y el número de contenedores más adelantados. */
export function Avance({ envio }: { envio: import("@/lib/types").Envio }) {
  const { conteo, contenedores } = envio;
  const total = contenedores.length;
  if (conteo[envio.estado] === total) return <Insignia estado={envio.estado} />;
  const texto = conteo.listo > 0 ? `${conteo.listo} de ${total} listos` : `${conteo.en_cuba} de ${total} en Cuba`;
  return (
    <span className="avance" title={`${conteo.listo} listos, ${conteo.en_cuba} en Cuba, ${conteo.enviado} enviados`}>
      <span className="barra" aria-hidden>
        {(["listo", "en_cuba", "enviado"] as const).map((e) => conteo[e] > 0 && <i key={e} className={e} style={{ flex: conteo[e] }} />)}
      </span>
      {texto}
    </span>
  );
}

export const PAISES = ["EE. UU.", "Brasil", "Argentina", "México", "Canadá", "España", "Chile", "Uruguay", "Paraguay", "China", "Panamá", "Colombia"];
/** Sugerencias de país para los campos de origen (se puede escribir cualquier otro). */
export function ListaPaises() {
  return <datalist id="paises">{PAISES.map((p) => <option key={p} value={p} />)}</datalist>;
}
