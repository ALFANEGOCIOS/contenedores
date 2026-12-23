"use client";
import { useState } from "react";
import { FileCheck2, Upload } from "lucide-react";
import { reducirImagen } from "@/lib/archivos";
import { errorArchivo } from "@/lib/reglas";
import type { Contenedor } from "@/lib/types";
import { Modal, Numero } from "./ui";

type Clase = "precita" | "factura";

export default function DialogoListo({ bl, cs, onCerrar, onConfirmar }: {
  bl: string; cs: Contenedor[]; onCerrar: () => void; onConfirmar: (precita: File, factura: File) => Promise<void>;
}) {
  const [archivos, setArchivos] = useState<Record<Clase, File | null>>({ precita: null, factura: null });
  const [errores, setErrores] = useState<Record<Clase, string | null>>({ precita: null, factura: null });
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function elegir(clase: Clase, f: File | undefined) {
    if (!f) return;
    const listo = clase === "factura" ? await reducirImagen(f) : f;
    const problema = errorArchivo(listo, clase);
    setErrores((x) => ({ ...x, [clase]: problema }));
    setArchivos((x) => ({ ...x, [clase]: problema ? null : listo }));
  }

  async function confirmar() {
    setEnviando(true);
    setError("");
    try {
      await onConfirmar(archivos.precita!, archivos.factura!);
    } catch (e) {
      setError((e as Error).message);
      setEnviando(false);
    }
  }

  const campo = (clase: Clase, nombre: string, ayuda: string, accept: string) => (
    <label className={`soltar ${archivos[clase] ? "puesto" : ""}`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); elegir(clase, e.dataTransfer.files[0]); }}>
      {archivos[clase] ? <FileCheck2 size={22} /> : <Upload size={22} />}
      <span>
        <b>{nombre}</b>
        <small className={errores[clase] ? "texto-error" : ""}>{errores[clase] ?? archivos[clase]?.name ?? ayuda}</small>
      </span>
      <input type="file" accept={accept} onChange={(e) => elegir(clase, e.target.files?.[0])} />
    </label>
  );

  return (
    <Modal titulo="Listo para recoger" onCerrar={onCerrar} pie={
      <>
        <button className="boton" onClick={onCerrar}>Cancelar</button>
        <button className="boton principal" disabled={!archivos.precita || !archivos.factura || enviando} onClick={confirmar}>
          {enviando ? "Subiendo…" : "Marcar listo para recoger"}
        </button>
      </>
    }>
      <p className="resumen"><b>{bl}</b> <span>{cs[0]?.cliente}</span></p>
      <p className="tenue">
        {cs.length === 1 ? "Se adjunta al contenedor " : `Los mismos archivos se adjuntan a los ${cs.length} contenedores: `}
        {cs.map((c, i) => <span key={c.id}>{i > 0 && ", "}<Numero n={c.numero} /></span>)}.
      </p>
      {campo("precita", "Pre-cita", "PDF, hasta 5 MB", "application/pdf")}
      {campo("factura", "Factura", "PDF, JPG o PNG, hasta 5 MB", "application/pdf,image/jpeg,image/png")}
      {error && <p className="aviso error" role="alert">{error}</p>}
    </Modal>
  );
}
