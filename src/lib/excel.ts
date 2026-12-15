import writeXlsxFile from "write-excel-file/browser";
import { nombreEstado, nombreTipo } from "./reglas";
import type { Contenedor } from "./types";

const dia = (v: string | null) =>
  v ? { value: new Date(`${v.slice(0, 10)}T00:00:00Z`), type: Date, format: "dd/mm/yyyy" } : null;

export async function exportarExcel(filas: Contenedor[]) {
  const columnas: [string, number, (c: Contenedor) => unknown][] = [
    ["BL", 22, (c) => ({ value: c.bl })],
    ["Tipo de envío", 14, (c) => ({ value: nombreTipo(c.tipo) })],
    ["Contenedor", 16, (c) => ({ value: c.numero })],
    ["Cliente", 18, (c) => ({ value: c.cliente })],
    ["Importadora", 18, (c) => ({ value: c.importadora })],
    ["Nacionaliza", 18, (c) => ({ value: c.nacionalizadora })],
    ["Producto", 20, (c) => ({ value: c.producto })],
    ["Marca", 18, (c) => ({ value: c.marca })],
    ["Corte", 12, (c) => ({ value: c.corte ?? "" })],
    ["Naviera", 18, (c) => ({ value: c.naviera })],
    ["ETA Cuba", 12, (c) => dia(c.eta)],
    ["Entrega de documentos", 22, (c) => dia(c.entregaDocumentos)],
    ["Estado", 18, (c) => ({ value: nombreEstado(c.estado) })],
    ["Llegó a Cuba", 14, (c) => dia(c.llegadaEn)],
    ["Listo para recoger", 18, (c) => dia(c.listoEn)],
    ["Archivado", 10, (c) => ({ value: c.archivado ? "Sí" : "No" })],
    ["Notas", 40, (c) => ({ value: c.notas })],
  ];
  const datos = [
    columnas.map(([titulo]) => ({ value: titulo, fontWeight: "bold" })),
    ...filas.map((c) => columnas.map(([, , celda]) => celda(c))),
  ];
  const hoy = new Date().toLocaleDateString("sv");
  await writeXlsxFile(datos as never, { columns: columnas.map(([, width]) => ({ width })) }).toFile(`contenedores-${hoy}.xlsx`);
}
