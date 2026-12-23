"use client";
import { useEffect, useId, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { fecha, hoyIso } from "@/lib/reglas";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DIAS = ["L", "M", "X", "J", "V", "S", "D"];
const iso = (a: number, m: number, d: number) => `${a}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const partes = (v: string) => { const [a, m, d] = v.split("-").map(Number); return { a, m: m - 1, d }; };

/** Fecha elegida en un calendario, en español, sin escribir nada. El valor va como AAAA-MM-DD, vacío si no hay fecha. */
export default function CampoFecha({ etiqueta, valor, onCambio, min, max, opcional = false, ayuda }: {
  etiqueta: string; valor: string; onCambio: (v: string) => void; min?: string; max?: string; opcional?: boolean; ayuda?: string;
}) {
  const id = useId();
  const [abierto, setAbierto] = useState(false);
  const base = valor || hoyIso();
  const [mes, setMes] = useState(() => ({ a: partes(base).a, m: partes(base).m }));
  const caja = useRef<HTMLDivElement>(null);
  const hoy = hoyIso();

  useEffect(() => {
    if (!abierto) return;
    const t = setTimeout(() => caja.current?.querySelector(".calendario")?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 30);
    const fuera = (e: MouseEvent) => { if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false); };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setAbierto(false); } };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", tecla, true);
    return () => { clearTimeout(t); document.removeEventListener("mousedown", fuera); document.removeEventListener("keydown", tecla, true); };
  }, [abierto]);

  const abrir = () => { if (!abierto) { const p = partes(valor || hoyIso()); setMes({ a: p.a, m: p.m }); } setAbierto(!abierto); };
  const mover = (n: number) => setMes(({ a, m }) => { const t = m + n; return { a: a + Math.floor(t / 12), m: ((t % 12) + 12) % 12 }; });
  const primero = (new Date(Date.UTC(mes.a, mes.m, 1)).getUTCDay() + 6) % 7; // lunes = 0
  const dias = new Date(Date.UTC(mes.a, mes.m + 1, 0)).getUTCDate();
  const fuera = (v: string) => (min !== undefined && min !== "" && v < min) || (max !== undefined && max !== "" && v > max);
  const elegir = (v: string) => { onCambio(v); setAbierto(false); };

  return (
    <div className="campo campo-fecha" ref={caja}>
      <span id={`${id}-et`}>{etiqueta}</span>
      <button type="button" className={`entrada-fecha ${valor ? "" : "vacia"}`} aria-labelledby={`${id}-et ${id}-v`} aria-expanded={abierto} aria-haspopup="dialog" onClick={abrir}>
        <CalendarDays size={16} aria-hidden />
        <span id={`${id}-v`}>{valor ? fecha(valor) : "Elegir fecha"}</span>
      </button>
      {ayuda && <small>{ayuda}</small>}
      {abierto && (
        <div className="calendario" role="dialog" aria-label={`Calendario: ${etiqueta}`}>
          <div className="cal-cabeza">
            <button type="button" className="icono" aria-label="Mes anterior" onClick={() => mover(-1)}><ChevronLeft size={18} /></button>
            <b aria-live="polite">{MESES[mes.m]} {mes.a}</b>
            <button type="button" className="icono" aria-label="Mes siguiente" onClick={() => mover(1)}><ChevronRight size={18} /></button>
          </div>
          <div className="cal-rejilla" role="grid">
            {DIAS.map((d) => <span key={d} className="cal-dia-semana" aria-hidden>{d}</span>)}
            {Array.from({ length: primero }, (_, i) => <span key={`v${i}`} />)}
            {Array.from({ length: dias }, (_, i) => {
              const d = i + 1, v = iso(mes.a, mes.m, d);
              return (
                <button key={v} type="button" disabled={fuera(v)} aria-pressed={v === valor} aria-label={`${d} de ${MESES[mes.m]} de ${mes.a}`}
                  className={`cal-dia ${v === valor ? "elegido" : ""} ${v === hoy ? "hoy" : ""}`} onClick={() => elegir(v)}>{d}</button>
              );
            })}
          </div>
          <div className="cal-pie">
            <button type="button" className="boton chico" disabled={fuera(hoy)} onClick={() => elegir(hoy)}>Hoy</button>
            {(opcional || valor === "") && valor !== "" && <button type="button" className="boton chico fantasma" onClick={() => elegir("")}>Quitar fecha</button>}
            <button type="button" className="boton chico fantasma" onClick={() => setAbierto(false)}>Cerrar</button>
          </div>
        </div>
      )}
    </div>
  );
}
