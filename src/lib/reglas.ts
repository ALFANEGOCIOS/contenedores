import type { Catalogos, Contenedor, Envio, EnvioEntrada, Estado, ItemCatalogo, Tipo } from "./types";

export const ESTADOS: { valor: Estado; nombre: string }[] = [
  { valor: "enviado", nombre: "Enviado" },
  { valor: "en_cuba", nombre: "Llegó a Cuba" },
  { valor: "listo", nombre: "Listo para recoger" },
];
export const nombreEstado = (e: Estado) => ESTADOS.find((x) => x.valor === e)!.nombre;
export const pasoEstado = (e: Estado) => ESTADOS.findIndex((x) => x.valor === e);

export const normalizarNumero = (v: string) => v.toUpperCase().replace(/[\s.\-]/g, "");
export const formatoValido = (n: string) => /^[A-Z]{4}\d{7}$/.test(n);

/** Dígito de control ISO 6346: las letras valen 10..38 saltando los múltiplos de 11. */
export function digitoControl(numero: string): number {
  let suma = 0;
  for (let i = 0; i < 10; i++) {
    const c = numero[i];
    let valor: number;
    if (i < 4) {
      const base = c.charCodeAt(0) - 65 + 10;
      valor = base + Math.floor((base - 1) / 10);
    } else valor = Number(c);
    suma += valor * 2 ** i;
  }
  return (suma % 11) % 10;
}
export const digitoCorrecto = (n: string) => formatoValido(n) && digitoControl(n) === Number(n[10]);

export const MAX_BYTES = 5 * 1024 * 1024;
export const TIPOS_PRECITA = ["application/pdf"];
export const TIPOS_FACTURA = ["application/pdf", "image/jpeg", "image/png"];

export function errorArchivo(f: { type: string; size: number }, clase: "precita" | "factura"): string | null {
  const tipos = clase === "precita" ? TIPOS_PRECITA : TIPOS_FACTURA;
  if (!tipos.includes(f.type))
    return clase === "precita" ? "La pre-cita debe ser un PDF." : "La factura debe ser PDF, JPG o PNG.";
  if (f.size > MAX_BYTES) return "El archivo pesa más de 5 MB. Sube uno más ligero.";
  return null;
}

export const MAX_BYTES_DOCUMENTO = 10 * 1024 * 1024;
export const TIPOS_DOCUMENTO: Record<string, string> = {
  pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
export const ACEPTA_DOCUMENTO = Object.keys(TIPOS_DOCUMENTO).map((e) => `.${e}`).join(",");
export const extension = (nombre: string) => nombre.split(".").pop()!.toLowerCase();

export function errorDocumento(f: { name: string; size: number }): string | null {
  if (!TIPOS_DOCUMENTO[extension(f.name)]) return `${f.name}: solo PDF, fotos (JPG, PNG), Word o Excel.`;
  if (f.size > MAX_BYTES_DOCUMENTO) return `${f.name}: pesa más de 10 MB.`;
  return null;
}
export const peso = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);

export const sinTildes = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
/** "2026-12-09" o fecha ISO completa → "9 dic 2026", sin desfases de zona horaria en fechas sueltas. */
export function fecha(v: string | null): string {
  if (!v) return "—";
  const [a, m, d] = v.length === 10 ? v.split("-").map(Number) : partes(new Date(v));
  return `${d} ${MESES[m - 1]} ${a}`;
}
const partes = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()];
export const fechaHora = (v: string) =>
  `${fecha(v)}, ${new Date(v).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}`;

export function diasHasta(eta: string, hoy = new Date()): number {
  const [a, m, d] = eta.split("-").map(Number);
  return Math.round((Date.UTC(a, m - 1, d) - Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())) / 86400000);
}

export const TIPOS: { valor: Tipo; nombre: string }[] = [
  { valor: "comercial", nombre: "Comercial" },
  { valor: "consignacion", nombre: "Consignación" },
];
export const nombreTipo = (t: Tipo) => TIPOS.find((x) => x.valor === t)!.nombre;

/** Un producto de pollo pide corte. Los demás no. */
export const pareceDePollo = (nombre: string) => sinTildes(nombre).includes("pollo");
export function llevaCorte(nombre: string, productos: ItemCatalogo[]): boolean {
  const existente = productos.find((p) => sinTildes(p.nombre) === sinTildes(nombre.trim()));
  return existente ? !!existente.llevaCorte : pareceDePollo(nombre);
}

/** «Pollo, cuartos, Marca X». Refrescos y demás: «Soda Ritz, Marca X». */
export const nombreProducto = (c: { producto: string; marca: string; corte: string | null }) =>
  [c.producto, c.corte?.toLowerCase(), c.marca].filter(Boolean).join(", ");

/** Agrupa por BL. En «activos» solo cuentan los contenedores activos; en «archivados», los envíos cuyos contenedores están todos archivados. */
export function agruparEnvios(todos: Contenedor[], vista: "activos" | "archivados"): Envio[] {
  const porEnvio = new Map<string, Contenedor[]>();
  for (const c of todos) (porEnvio.get(c.envioId) ?? porEnvio.set(c.envioId, []).get(c.envioId)!).push(c);
  const salida: Envio[] = [];
  for (const [envioId, todosDelEnvio] of porEnvio) {
    const propios = vista === "activos" ? todosDelEnvio.filter((c) => !c.archivado) : todosDelEnvio;
    if (!propios.length || (vista === "archivados" && propios.some((c) => !c.archivado))) continue;
    const p = propios[0];
    const conteo: Record<Estado, number> = { enviado: 0, en_cuba: 0, listo: 0 };
    propios.forEach((c) => conteo[c.estado]++);
    const estado: Estado = conteo.listo === propios.length ? "listo" : conteo.enviado === propios.length ? "enviado" : "en_cuba";
    salida.push({
      envioId, bl: p.bl, tipo: p.tipo, naviera: p.naviera, importadora: p.importadora, nacionalizadora: p.nacionalizadora,
      cliente: p.cliente, eta: p.eta, entregaDocumentos: p.entregaDocumentos, notas: p.notas,
      contenedores: [...propios].sort((a, b) => a.numero.localeCompare(b.numero)), estado, conteo,
    });
  }
  return salida;
}

export interface Filtros {
  texto: string;
  estado: Estado | "";
  tipo: Tipo | "";
  importadora: string;
  cliente: string;
  desde: string;
  hasta: string;
}
export const SIN_FILTROS: Filtros = { texto: "", estado: "", tipo: "", importadora: "", cliente: "", desde: "", hasta: "" };

/** Un BL aparece si coincide por su número, sus datos o cualquiera de sus contenedores. */
export function filtrar(lista: Envio[], f: Filtros): Envio[] {
  const q = sinTildes(f.texto.trim());
  const qNumero = normalizarNumero(f.texto);
  return lista.filter(
    (e) =>
      (!f.estado || e.estado === f.estado) &&
      (!f.tipo || e.tipo === f.tipo) &&
      (!f.importadora || e.importadora === f.importadora) &&
      (!f.cliente || e.cliente === f.cliente) &&
      (!f.desde || e.eta >= f.desde) &&
      (!f.hasta || e.eta <= f.hasta) &&
      (!q ||
        (qNumero !== "" && e.contenedores.some((c) => c.numero.includes(qNumero))) ||
        sinTildes([e.bl, e.cliente, e.importadora, e.naviera, e.nacionalizadora, nombreTipo(e.tipo),
          ...e.contenedores.map((c) => nombreProducto(c))].join(" ")).includes(q)),
  );
}

export type Columna = "bl" | "tipo" | "cliente" | "importadora" | "naviera" | "eta" | "contenedores" | "estado";
export function ordenar(lista: Envio[], col: Columna, asc: boolean): Envio[] {
  const valor = (e: Envio): string | number =>
    col === "estado" ? pasoEstado(e.estado) : col === "contenedores" ? e.contenedores.length : e[col];
  return [...lista].sort((a, b) => {
    const x = valor(a), y = valor(b);
    const r = typeof x === "number" ? x - (y as number) : x.localeCompare(y as string, "es");
    return (asc ? r : -r) || a.bl.localeCompare(b.bl);
  });
}

/** Errores que impiden guardar un envío. Un dígito de control que no cuadra solo advierte. */
export function erroresEnvio(e: EnvioEntrada, existentes: Contenedor[], catalogos: Catalogos): string[] {
  const errores: string[] = [];
  const bl = e.bl.trim().toUpperCase();
  if (!bl) errores.push("Escribe el número de BL.");
  if (!e.tipo) errores.push("Indica el tipo de envío: comercial o consignación.");
  for (const [campo, nombre] of [["naviera", "la naviera"], ["importadora", "la importadora"], ["nacionalizadora", "la empresa que nacionaliza"], ["cliente", "el cliente"]] as const)
    if (!e[campo].trim()) errores.push(`Indica ${nombre}.`);
  if (!e.eta) errores.push("Indica la ETA a Cuba.");
  if (existentes.some((c) => c.bl === bl && c.envioId !== e.id)) errores.push(`Ya existe un envío con el BL ${bl}.`);
  if (!e.contenedores.length) errores.push("Agrega al menos un contenedor.");
  const vistos = new Set<string>();
  e.contenedores.forEach((c, i) => {
    const n = normalizarNumero(c.numero);
    const fila = `Contenedor ${i + 1}`;
    if (!formatoValido(n)) errores.push(`${fila}: el número debe tener 4 letras y 7 números.`);
    else if (vistos.has(n)) errores.push(`${fila}: ${n} está repetido en este envío.`);
    else if (existentes.some((x) => x.numero === n && x.id !== c.id)) errores.push(`${fila}: ${n} ya está registrado.`);
    vistos.add(n);
    if (!c.producto.trim()) errores.push(`${fila}: indica el producto.`);
    if (!c.marca.trim()) errores.push(`${fila}: indica la marca.`);
    if (c.producto.trim() && llevaCorte(c.producto, catalogos.productos) && !c.corte.trim()) errores.push(`${fila}: indica el corte del pollo.`);
  });
  return errores;
}

/** Nombre de perfil limpio (espacios sobrantes fuera) o el motivo por el que no vale. */
export function validarNombre(valor: string): { nombre: string; error?: string } {
  const nombre = valor.replace(/\s+/g, " ").trim();
  if (nombre.length < 2 || nombre.length > 60) return { nombre, error: "El nombre debe tener entre 2 y 60 letras." };
  return { nombre };
}
