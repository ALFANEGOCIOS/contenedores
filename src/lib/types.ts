export type Estado = "enviado" | "en_cuba" | "listo";
export type Tipo = "comercial" | "consignacion";
export type Lista = "clientes" | "importadoras" | "navieras" | "nacionalizadoras" | "productos" | "marcas" | "cortes";

export interface ItemCatalogo {
  id: string;
  nombre: string;
  activo: boolean;
  /** Solo en productos: pide el corte al registrarlo (pollo). */
  llevaCorte?: boolean;
  /** Solo en productos: país de origen que pide la importadora. Vacío en los que existían antes de pedirlo. */
  origen?: string;
  /** Solo en productos: marcas registradas para este producto. */
  marcas?: { id: string; nombre: string }[];
  /** Solo en clientes: licencia sanitaria y las importadoras donde está acreditado. */
  licenciaNumero?: string;
  licenciaVence?: string | null;
  importadoras?: string[];
}
export interface ClienteEntrada {
  id: string | null;
  nombre: string;
  licenciaNumero: string;
  licenciaVence: string;
  importadoras: string[];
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
  /** País de origen de los productos nuevos de este envío (por nombre de producto). */
  origenes?: Record<string, string>;
}

export interface CambioEstado {
  id: string;
  anterior: Estado | null;
  nuevo: Estado;
  usuario: string;
  fecha: string;
}

export type EstadoPreventa = "revision" | "revisada" | "enviada" | "cancelada";
/** Revisión hecha a mano. ok null = pendiente, true = en orden, false = con problema. */
export interface Revision { ok: boolean | null; nota: string; por: string; en: string | null }
export interface PreventaContenedor { id: string; numero: string | null; producto: string; marca: string; corte: string | null }
export type TipoNotificacion = "preventa_nueva" | "preventa_revisada" | "preventa_devuelta" | "preventa_enviada" | "preventa_cancelada"
  | "envio_llego" | "envio_listo" | "envio_deshecho";
export interface Notificacion {
  id: string;
  tipo: TipoNotificacion | string;
  titulo: string;
  detalle: string;
  preventaId: string | null;
  /** Envío al que se refiere (cambios de estado), para abrirlo desde el aviso. */
  envioId?: string | null;
  /** Quién la provocó. */
  por: string;
  creadaEn: string;
  leida: boolean;
}
export interface Preventa {
  id: string;
  tipo: Tipo;
  bl: string | null;
  naviera: string;
  importadora: string;
  nacionalizadora: string;
  cliente: string;
  notas: string;
  estado: EstadoPreventa;
  creadoPorId: string;
  creadoPor: string;
  creadoEn: string;
  deudas: Revision;
  licencia: Revision;
  /** Quién la pasó a Envíos. */
  revisadoPor: string | null;
  revisadoEn: string | null;
  /** Quién la marcó como revisada. */
  revisadaPor: string | null;
  revisadaEn: string | null;
  /** Última vez que se devolvió a revisión: quién, cuándo y qué había que corregir. */
  devueltaPor: string | null;
  devueltaEn: string | null;
  devueltaNota: string | null;
  salida: string | null;
  eta: string | null;
  envioId: string | null;
  motivo: string;
  canceladaPor: string | null;
  contenedores: PreventaContenedor[];
}
export interface PreventaEntrada {
  id: string | null;
  bl: string;
  tipo: Tipo | "";
  naviera: string;
  importadora: string;
  nacionalizadora: string;
  cliente: string;
  notas: string;
  contenedores: { id: string | null; numero: string; producto: string; marca: string; corte: string }[];
  origenes?: Record<string, string>;
}
/** Lo que se pide al darla por lista para enviar. Los números y el BL solo si faltaban. */
export interface ConversionDatos { salida: string; eta: string; bl: string; numeros: Record<string, string> }
export type EstadoSaldo = "ok" | "alerta" | "bloqueado";
export type EstadoLicencia = "vigente" | "por_vencer" | "vencida" | "sin_registro";
export interface VerificacionPreventa {
  inhem: { producto: string; marca: string; ok: boolean }[];
  saldo: { producto: string; solicitados: number; restante: number; estado: EstadoSaldo }[];
  licencia: { estado: EstadoLicencia; vence: string | null; numero: string };
  acreditado: { ok: boolean; importadora: string; importadoras: string[] };
}
export interface Inhem {
  id: string;
  producto: string;
  marca: string | null;
  titular: "propio" | "importadora";
  importadora: string | null;
  numero: string;
  registradoEn: string;
  venceEn: string;
  activo: boolean;
}
export interface InhemEntrada {
  id: string | null; producto: string; marca: string; titular: "propio" | "importadora"; importadora: string; numero: string; registradoEn: string;
}
export interface Demanda { id: string; cliente: string; producto: string; cantidad: number; nota: string; activo: boolean; creadoPor: string; creadoEn: string }
export interface Saldo { cliente: string; producto: string; total: number; consumido: number; restante: number }

export interface Repositorio {
  demo: boolean;
  usuario(): Promise<{ id: string; nombre: string; correo: string }>;
  /** Solo en la demostración: cambia de persona para probar «crea una, revisa otra». */
  cambiarPersonaDemo?(): Promise<string>;
  actualizarPerfil(nombre: string): Promise<void>;
  contenedores(): Promise<Contenedor[]>;
  catalogos(): Promise<Catalogos>;
  historial(contenedorId: string): Promise<CambioEstado[]>;
  guardarEnvio(envio: EnvioEntrada): Promise<void>;
  marcarLlegada(ids: string[]): Promise<void>;
  marcarListo(id: string, precita: File, factura: File): Promise<void>;
  /** Listo para recoger de todo un BL: los mismos dos archivos quedan adjuntos a cada contenedor. */
  marcarListoVarios(ids: string[], precita: File, factura: File): Promise<void>;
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
  registrarProducto(nombre: string, origen: string): Promise<void>;
  ponerOrigenProducto(id: string, origen: string): Promise<void>;
  /** Registra una marca (nueva o ya existente) para un producto. */
  agregarMarcaProducto(productoId: string, marca: string): Promise<void>;
  /** Quita la marca de la lista de ese producto; no la borra ni toca los envíos. */
  quitarMarcaProducto(productoId: string, marcaId: string): Promise<void>;
  guardarCliente(c: ClienteEntrada): Promise<void>;
  preventas(): Promise<Preventa[]>;
  /** Devuelve el id de la preventa guardada. */
  guardarPreventa(e: PreventaEntrada): Promise<string>;
  documentosPreventa(): Promise<Documento[]>;
  subirDocumentoPreventa(preventaId: string, archivo: File): Promise<void>;
  quitarDocumentoPreventa(id: string, quitado: boolean): Promise<void>;
  /** Da la preventa por revisada (otra persona distinta de quien la creó). Avisa al equipo. */
  marcarRevisada(id: string): Promise<void>;
  /** Ajustes del equipo. revisorDistinto: si es true, quien crea la preventa no puede revisarla. */
  ajustes(): Promise<{ revisorDistinto: boolean }>;
  /** Devuelve una preventa revisada a revisión, con la nota de lo que hay que corregir. */
  devolverPreventa(id: string, nota: string): Promise<void>;
  notificaciones(): Promise<Notificacion[]>;
  /** Sin ids = todas. */
  marcarNotificacionesLeidas(ids: string[] | null): Promise<void>;
  revisarPreventa(id: string, revision: "deudas" | "licencia", ok: boolean | null, nota: string): Promise<void>;
  cancelarPreventa(id: string, motivo: string): Promise<void>;
  convertirPreventa(id: string, datos: ConversionDatos): Promise<void>;
  verificarPreventa(id: string): Promise<VerificacionPreventa>;
  inhem(): Promise<Inhem[]>;
  guardarInhem(e: InhemEntrada): Promise<void>;
  activarInhem(id: string, activo: boolean): Promise<void>;
  demandas(): Promise<Demanda[]>;
  saldos(): Promise<Saldo[]>;
  agregarDemanda(cliente: string, producto: string, cantidad: number, nota: string): Promise<void>;
  activarDemanda(id: string, activo: boolean): Promise<void>;
  salir(): Promise<void>;
}
