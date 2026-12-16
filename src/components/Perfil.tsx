"use client";
import { useState } from "react";
import { validarNombre } from "@/lib/reglas";
import type { Repositorio } from "@/lib/types";
import { Modal } from "./ui";

/** Cada persona cambia su nombre visible. El correo es de solo lectura. */
export default function Perfil({ repo, nombre, correo, onGuardado, onCerrar }: {
  repo: Repositorio; nombre: string; correo: string; onGuardado: (nombre: string) => void; onCerrar: () => void;
}) {
  const [valor, setValor] = useState(nombre);
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    const v = validarNombre(valor);
    if (v.error) return setError(v.error);
    setGuardando(true);
    try {
      await repo.actualizarPerfil(v.nombre);
      onGuardado(v.nombre);
      onCerrar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar. Inténtalo de nuevo.");
      setGuardando(false);
    }
  }

  return (
    <Modal titulo="Mi perfil" onCerrar={onCerrar}>
      <form onSubmit={guardar}>
        <label className="campo"><span>Nombre</span>
          <input id="perfil-nombre" autoComplete="name" maxLength={60} value={valor} autoFocus
            onChange={(e) => { setValor(e.target.value); setError(""); }} />
          <small>Es el que verá el equipo en el historial de cada contenedor.</small>
        </label>
        <label className="campo"><span>Correo</span>
          <input id="perfil-correo" value={correo} readOnly disabled />
        </label>
        {error && <p className="aviso error" role="alert">{error}</p>}
        <button className="boton principal" disabled={guardando}>{guardando ? "Guardando…" : "Guardar"}</button>
      </form>
    </Modal>
  );
}
