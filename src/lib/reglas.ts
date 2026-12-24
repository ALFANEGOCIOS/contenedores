import type { Catalogos, Contenedor, Envio, EnvioEntrada, Estado, EstadoLicencia, EstadoSaldo, Inhem, ItemCatalogo, Preventa, PreventaEntrada, Saldo, Tipo, VerificacionPreventa } from "./types";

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
  errores.push(...erroresOrigen(e.contenedores, e.origenes, catalogos));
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

/** Un producto nuevo (que no está en el catálogo) necesita su país de origen. */
export function erroresOrigen(contenedores: { producto: string }[], origenes: Record<string, string> | undefined, catalogos: Catalogos): string[] {
  const faltan = new Set<string>();
  for (const c of contenedores) {
    const p = c.producto.trim();
    if (!p || catalogos.productos.some((x) => sinTildes(x.nombre) === sinTildes(p))) continue;
    const o = Object.entries(origenes ?? {}).find(([k]) => sinTildes(k) === sinTildes(p))?.[1];
    if (!o?.trim()) faltan.add(p);
  }
  return [...faltan].map((p) => `Indica el país de origen del producto nuevo «${p}».`);
}

/** Estado de la licencia sanitaria de un cliente. Con 30 días o menos se avisa; vencida o sin fecha no vale. */
export function estadoLicencia(vence: string | null | undefined, hoy = hoyIso()): EstadoLicencia {
  if (!vence) return "sin_registro";
  if (vence < hoy) return "vencida";
  const dias = Math.round((Date.parse(vence) - Date.parse(hoy)) / 86400000);
  return dias <= 30 ? "por_vencer" : "vigente";
}

/** Nombre de perfil limpio (espacios sobrantes fuera) o el motivo por el que no vale. */
export function validarNombre(valor: string): { nombre: string; error?: string } {
  const nombre = valor.replace(/\s+/g, " ").trim();
  if (nombre.length < 2 || nombre.length > 60) return { nombre, error: "El nombre debe tener entre 2 y 60 letras." };
  return { nombre };
}

// ---------- Preventas ----------

/** Con esta reserva o menos no se puede enviar más a un cliente hasta que tenga una demanda nueva. */
export const RESERVA = 5;

/** bloqueado: restan RESERVA o menos, o menos de los que pide la preventa. alerta: tras este envío quedarán RESERVA o menos. */
export function estadoSaldo(restante: number, solicitados: number): EstadoSaldo {
  if (restante <= RESERVA || restante < solicitados) return "bloqueado";
  return restante - solicitados <= RESERVA ? "alerta" : "ok";
}

export function hoyIso(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** El INHEM de un producto dura 5 años. Un 29 de febrero vence el 28, igual que en la base de datos. */
export function venceInhem(registrado: string): string {
  const [a, m, d] = registrado.split("-").map(Number);
  return `${a + 5}-${String(m).padStart(2, "0")}-${String(m === 2 && d === 29 ? 28 : d).padStart(2, "0")}`;
}
export const inhemVigente = (r: Pick<Inhem, "activo" | "registradoEn">, hoy = hoyIso()) => r.activo && venceInhem(r.registradoEn) >= hoy;

/** Misma comprobación que hace la base de datos: INHEM vigente por producto y saldo de demanda del cliente. */
export function verificarLocal(
  p: { importadora: string; cliente: string; contenedores: { producto: string; marca: string }[] },
  inhem: Inhem[], saldos: Saldo[], clientes: ItemCatalogo[], hoy = hoyIso(),
): VerificacionPreventa {
  const igual = (a: string | null, b: string) => a !== null && sinTildes(a.trim()) === sinTildes(b.trim());
  const cliente = clientes.find((c) => igual(c.nombre, p.cliente));
  const pares = new Map<string, { producto: string; marca: string }>();
  p.contenedores.forEach((c) => { const k = `${sinTildes(c.producto)}|${sinTildes(c.marca)}`; if (!pares.has(k)) pares.set(k, { producto: c.producto, marca: c.marca }); });
  const cuenta = new Map<string, { producto: string; n: number }>();
  p.contenedores.forEach((c) => {
    const k = sinTildes(c.producto);
    cuenta.set(k, { producto: cuenta.get(k)?.producto ?? c.producto, n: (cuenta.get(k)?.n ?? 0) + 1 });
  });
  return {
    inhem: [...pares.values()].sort((a, b) => a.producto.localeCompare(b.producto) || a.marca.localeCompare(b.marca)).map((x) => ({
      ...x,
      ok: inhem.some((r) => inhemVigente(r, hoy) && igual(r.producto, x.producto) && (r.marca === null || igual(r.marca, x.marca)) &&
        (r.titular === "propio" || igual(r.importadora, p.importadora))),
    })),
    saldo: [...cuenta.values()].sort((a, b) => a.producto.localeCompare(b.producto)).map(({ producto, n }) => {
      const restante = saldos.find((s) => igual(s.cliente, p.cliente) && igual(s.producto, producto))?.restante ?? 0;
      return { producto, solicitados: n, restante, estado: estadoSaldo(restante, n) };
    }),
    licencia: {
      estado: estadoLicencia(cliente?.licenciaVence, hoy), vence: cliente?.licenciaVence ?? null, numero: cliente?.licenciaNumero ?? "",
    },
    acreditado: {
      ok: (cliente?.importadoras ?? []).some((i) => igual(i, p.importadora)), importadora: p.importadora,
      importadoras: [...(cliente?.importadoras ?? [])].sort((a, b) => a.localeCompare(b, "es")),
    },
  };
}

/** Qué falta para poder darla por lista para enviar. Vacío = se puede. */
export function pendientesPreventa(p: Preventa, v: VerificacionPreventa | null, miId: string, revisorDistinto = true): string[] {
  const faltan: string[] = [];
  if (revisorDistinto && p.creadoPorId === miId) faltan.push("La debe revisar otra persona, no quien la creó.");
  if (p.deudas.ok !== true) faltan.push("Deudas del cliente en la importadora: falta dejarlo en orden.");
  if (!v) { faltan.push("Comprobando INHEM, contenedores restantes, licencia y acreditación…"); return faltan; }
  if (v.licencia.estado === "sin_registro") faltan.push("El cliente no tiene fecha de licencia sanitaria. Regístrala en Catálogos, apartado Clientes.");
  if (v.licencia.estado === "vencida") faltan.push(`La licencia sanitaria del cliente venció el ${fecha(v.licencia.vence)}. Actualízala en Catálogos, apartado Clientes.`);
  if (!v.acreditado.ok) faltan.push(`El cliente no está acreditado en ${v.acreditado.importadora}. Agrégalo en Catálogos, apartado Clientes.`);
  v.inhem.filter((x) => !x.ok).forEach((x) => faltan.push(`Sin INHEM vigente: ${nombreProducto({ ...x, corte: null })}.`));
  v.saldo.filter((x) => x.estado === "bloqueado").forEach((x) =>
    faltan.push(`${x.producto}: al cliente le restan ${x.restante} y piden ${x.solicitados}. Hace falta una demanda nueva.`));
  return faltan;
}

/** Errores que impiden guardar una preventa. El BL y los números de contenedor son opcionales hasta enviarla. */
export function erroresPreventa(e: PreventaEntrada, preventas: Preventa[], contenedores: Contenedor[], catalogos: Catalogos): string[] {
  const errores: string[] = [];
  const bl = e.bl.trim().toUpperCase();
  if (!e.tipo) errores.push("Indica el tipo de envío: comercial o consignación.");
  for (const [campo, nombre] of [["naviera", "la naviera"], ["importadora", "la importadora"], ["nacionalizadora", "la empresa que nacionaliza"], ["cliente", "el cliente"]] as const)
    if (!e[campo].trim()) errores.push(`Indica ${nombre}.`);
  if (bl && (contenedores.some((c) => c.bl === bl) || preventas.some((p) => p.id !== e.id && p.estado !== "cancelada" && p.bl?.toUpperCase() === bl)))
    errores.push(`Ya existe un envío o una preventa con el BL ${bl}.`);
  if (!e.contenedores.length) errores.push("Agrega al menos un contenedor.");
  const vistos = new Set<string>();
  errores.push(...erroresOrigen(e.contenedores, e.origenes, catalogos));
  e.contenedores.forEach((c, i) => {
    const n = normalizarNumero(c.numero);
    const fila = `Contenedor ${i + 1}`;
    if (n) {
      if (!formatoValido(n)) errores.push(`${fila}: el número debe tener 4 letras y 7 números.`);
      else if (vistos.has(n)) errores.push(`${fila}: ${n} está repetido.`);
      else if (contenedores.some((x) => x.numero === n)) errores.push(`${fila}: ${n} ya está registrado en un envío.`);
      else if (preventas.some((p) => p.id !== e.id && p.estado === "revision" && p.contenedores.some((x) => x.numero === n))) errores.push(`${fila}: ${n} ya está en otra preventa.`);
      vistos.add(n);
    }
    if (!c.producto.trim()) errores.push(`${fila}: indica el producto.`);
    if (!c.marca.trim()) errores.push(`${fila}: indica la marca.`);
    if (c.producto.trim() && llevaCorte(c.producto, catalogos.productos) && !c.corte.trim()) errores.push(`${fila}: indica el corte del pollo.`);
  });
  return errores;
}

/** Pares producto + marca que ya se han usado en envíos y preventas. */
export interface ParProductoMarca { producto: string; marca: string }
export function paresDe(contenedores: { producto: string; marca: string }[], preventas: { contenedores: { producto: string; marca: string }[] }[]): ParProductoMarca[] {
  const vistos = new Set<string>();
  const salida: ParProductoMarca[] = [];
  for (const c of [...contenedores, ...preventas.flatMap((p) => p.contenedores)]) {
    if (!c.producto.trim() || !c.marca.trim()) continue;
    const clave = `${sinTildes(c.producto.trim())}|${sinTildes(c.marca.trim())}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    salida.push({ producto: c.producto.trim(), marca: c.marca.trim() });
  }
  return salida;
}

/** Pares ya usados en envíos y preventas más las marcas registradas para cada producto en Catálogos. */
export function paresCompletos(
  contenedores: { producto: string; marca: string }[],
  preventas: { contenedores: { producto: string; marca: string }[] }[],
  productos: { nombre: string; marcas?: { nombre: string }[] }[],
): ParProductoMarca[] {
  const registrados = productos.flatMap((p) => (p.marcas ?? []).map((m) => ({ producto: p.nombre, marca: m.nombre })));
  return paresDe([...registrados, ...contenedores], preventas);
}

/** Marcas registradas (activas en el catálogo) que ya se usan con ese producto. */
export function marcasDe(producto: string, pares: ParProductoMarca[], marcasActivas: string[]): string[] {
  const p = sinTildes(producto.trim());
  if (!p) return [];
  const resultado: string[] = [];
  for (const par of pares) {
    if (sinTildes(par.producto) !== p) continue;
    const nombre = marcasActivas.find((m) => sinTildes(m) === sinTildes(par.marca));
    if (nombre && !resultado.includes(nombre)) resultado.push(nombre);
  }
  return resultado.sort((a, b) => a.localeCompare(b, "es"));
}

/** Productos con los que ya se ha usado esa marca. */
export function productosDeMarca(marca: string, pares: ParProductoMarca[]): string[] {
  const m = sinTildes(marca.trim());
  return [...new Set(pares.filter((x) => sinTildes(x.marca) === m).map((x) => x.producto))];
}
