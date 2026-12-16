export type Estado = "enviado" | "en_cuba" | "listo";
export type Tipo = "comercial" | "consignacion";
export type Lista = "clientes" | "importadoras" | "navieras" | "nacionalizadoras" | "productos" | "marcas" | "cortes";

export interface ItemCatalogo {
  id: string;
  nombre: string;
  activo: boolean;
  /** Solo en productos: pide el corte al registrarlo (pollo). */
  llevaCorte?: boolean;
}
export type Catalogos = Record<Lista, ItemCatalogo[]>;

/** Un contenedor junto con los datos de su envío (BL). */
export interface Contenedor {
  id: string;
  envioId: string;
  numero: string;
  producto: string;
  marca: string;
  corte: string | null;
  estado: Estado;
  llegadaEn: string | null;
  llegadaPor: string | null;
  listoEn: string | null;
  listoPor: string | null;
  precitaPath: string | null;
  facturaPath: string | null;
  archivado: boolean;
  bl: string;
  tipo: Tipo;
  naviera: string;
  importadora: string;
  nacionalizadora: string;
  cliente: string;
  eta: string; // AAAA-MM-DD
  entregaDocumentos: string | null;
  notas: string;
  creadoPor: string;
  creadoEn: string;
}

/** Un envío (BL) con sus contenedores activos. */
export interface Envio {
  envioId: string;
  bl: string;
  tipo: Tipo;
  naviera: string;
  importadora: string;
  nacionalizadora: string;
  cliente: string;
  eta: string;
  entregaDocumentos: string | null;
  notas: string;
  contenedores: Contenedor[];
  estado: Estado;
  conteo: Record<Estado, number>;
}

/** Archivo guardado como respaldo. Sin contenedorId pertenece al envío completo. */
export interface Documento {
  id: string;
  envioId: string;
  contenedorId: string | null;
  nombre: string;
  path: string;
  tamano: number;
  subidoPor: string;
  subidoEn: string;
  quitado: boolean;
}

export interface EnvioEntrada {
  id: string | null;
  bl: string;
  tipo: Tipo | "";
  naviera: string;
  importadora: string;
  nacionalizadora: string;
  cliente: string;
  eta: string;
  entregaDocumentos: string | null;
  notas: string;
  contenedores: { id: string | null; numero: string; producto: string; marca: string; corte: string }[];
}

export interface CambioEstado {
  id: string;
  anterior: Estado | null;
  nuevo: Estado;
  usuario: string;
  fecha: string;
}

export interface Repositorio {
  demo: boolean;
  usuario(): Promise<{ nombre: string; correo: string }>;
  actualizarPerfil(nombre: string): Promise<void>;
  contenedores(): Promise<Contenedor[]>;
  catalogos(): Promise<Catalogos>;
  historial(contenedorId: string): Promise<CambioEstado[]>;
  guardarEnvio(envio: EnvioEntrada): Promise<void>;
  marcarLlegada(ids: string[]): Promise<void>;
  marcarListo(id: string, precita: File, factura: File): Promise<void>;
  deshacerEstado(id: string, esperado: Estado): Promise<void>;
  archivar(ids: string[], archivado: boolean): Promise<void>;
  urlArchivo(path: string): Promise<string>;
  documentos(): Promise<Documento[]>;
  subirDocumento(envioId: string, contenedorId: string | null, archivo: File): Promise<void>;
  quitarDocumento(id: string, quitado: boolean): Promise<void>;
  urlDocumento(path: string): Promise<string>;
  agregarCatalogo(lista: Lista, nombre: string): Promise<void>;
  renombrarCatalogo(lista: Lista, id: string, nombre: string): Promise<void>;
  activarCatalogo(lista: Lista, id: string, activo: boolean): Promise<void>;
  productoLlevaCorte(id: string, valor: boolean): Promise<void>;
  salir(): Promise<void>;
}
