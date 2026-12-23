"use client";
import { useState, type ReactNode } from "react";

const OTRO = "__otro__";

/** Lista de opciones registradas con «Otro…» al final: al elegirlo aparece un campo para escribir un valor nuevo. */
export default function SelectConOtro({ etiqueta, aria, valor, opciones, onCambio, normalizar, existe, deshabilitado, ayuda, placeholder, nuevo, extra, textoOtro = "Otro…" }: {
  etiqueta: string; aria: string; valor: string; opciones: string[]; onCambio: (v: string) => void;
  normalizar: (v: string) => string; existe: (v: string) => boolean; deshabilitado?: boolean; ayuda?: string; placeholder: string; nuevo: string; extra?: ReactNode; textoOtro?: string;
}) {
  const [otro, setOtro] = useState(false);
  const fueraDeLista = valor.trim() !== "" && !opciones.includes(valor);
  const escribiendo = otro || fueraDeLista;
  const esNuevo = escribiendo && valor.trim() !== "" && !existe(valor);
  return (
    <div className="campo">
      <label>
        <span>{etiqueta}</span>
        <select aria-label={aria} disabled={deshabilitado} value={escribiendo ? OTRO : valor}
          onChange={(e) => {
            if (e.target.value === OTRO) { setOtro(true); onCambio(""); } else { setOtro(false); onCambio(e.target.value); }
          }}>
          <option value="">{placeholder}</option>
          {opciones.map((o) => <option key={o} value={o}>{o}</option>)}
          <option value={OTRO}>{textoOtro}</option>
        </select>
      </label>
      {escribiendo && (
        <input aria-label={`${aria}: escribe el nombre`} placeholder="Escribe el nombre" value={valor} autoComplete="off" autoFocus={otro && !fueraDeLista}
          onChange={(e) => onCambio(e.target.value)} onBlur={() => onCambio(normalizar(valor))} />
      )}
      {escribiendo && esNuevo && <small>{nuevo}</small>}
      {escribiendo && esNuevo && extra}
      {ayuda && <small className="texto-aviso">{ayuda}</small>}
    </div>
  );
}
