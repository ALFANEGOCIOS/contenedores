import { describe, expect, it } from "vitest";
import { repositorioDemo } from "../src/lib/demo";
import { SIN_FILTROS, agruparEnvios, diasHasta, digitoControl, errorArchivo, errorDocumento, erroresEnvio, filtrar, formatoValido, llevaCorte, nombreProducto, normalizarNumero, ordenar, validarNombre, estadoSaldo, venceInhem, inhemVigente, verificarLocal, pendientesPreventa, paresCompletos, marcasDe } from "../src/lib/reglas";

describe("número de contenedor", () => {
  it("normaliza mayúsculas y espacios", () => expect(normalizarNumero(" smlu463176 3 ")).toBe("SMLU4631763"));
  it("exige 4 letras y 7 números", () => {
    expect(formatoValido("SMLU4631763")).toBe(true);
    expect(formatoValido("SML4631763")).toBe(false);
  });
  it("calcula el dígito ISO 6346", () => expect(digitoControl("CSQU305438")).toBe(3));
});

describe("archivos", () => {
  it("la pre-cita solo en PDF y máximo 5 MB", () => {
    expect(errorArchivo({ type: "image/png", size: 1 }, "precita")).toBeTruthy();
    expect(errorArchivo({ type: "image/png", size: 1 }, "factura")).toBeNull();
    expect(errorArchivo({ type: "application/pdf", size: 6e6 }, "precita")).toBeTruthy();
  });
});

describe("documentos de respaldo", () => {
  it("acepta por extensión y limita a 10 MB", () => {
    expect(errorDocumento({ name: "Permiso.DOCX", size: 1000 })).toBeNull();
    expect(errorDocumento({ name: "virus.exe", size: 1 })).toBeTruthy();
    expect(errorDocumento({ name: "a.pdf", size: 11 * 1024 * 1024 })).toBeTruthy();
  });
  it("guarda, quita y restaura en la demostración", async () => {
    const repo = repositorioDemo();
    const c = (await repo.contenedores())[0];
    await repo.subirDocumento(c.envioId, c.id, new File(["x"], "permiso.pdf"));
    const [d] = await repo.documentos();
    await repo.quitarDocumento(d.id, true);
    expect((await repo.documentos())[0].quitado).toBe(true);
  });
});

describe("lista por BL", () => {
  it("agrupa los contenedores de un BL en una sola fila", async () => {
    const envios = agruparEnvios(await repositorioDemo().contenedores(), "activos");
    expect(envios).toHaveLength(4);
    const doble = envios.find((e) => e.bl === "SMLU9342416A")!;
    expect(doble.contenedores.map((c) => c.numero)).toEqual(["SMLU4631763", "SMLU7932400"]);
  });
  it("busca un BL por el número de cualquiera de sus contenedores", async () => {
    const envios = agruparEnvios(await repositorioDemo().contenedores(), "activos");
    expect(filtrar(envios, { ...SIN_FILTROS, texto: "smlu 793240 0" }).map((e) => e.bl)).toEqual(["SMLU9342416A"]);
    expect(filtrar(envios, { ...SIN_FILTROS, texto: "alitas" })).toHaveLength(1);
    expect(filtrar(envios, { ...SIN_FILTROS, tipo: "consignacion" })).toHaveLength(1);
  });
  it("ordena por ETA", async () => {
    const etas = ordenar(agruparEnvios(await repositorioDemo().contenedores(), "activos"), "eta", true).map((e) => e.eta);
    expect(etas).toEqual([...etas].sort());
  });
  it("el estado del BL sigue a sus contenedores", async () => {
    const repo = repositorioDemo();
    const ids = (await repo.contenedores()).filter((c) => c.bl === "SMLU9342416A").map((c) => c.id);
    await repo.marcarLlegada([ids[0]]);
    const e = agruparEnvios(await repo.contenedores(), "activos").find((x) => x.bl === "SMLU9342416A")!;
    expect(e.estado).toBe("en_cuba");
    expect(e.conteo).toEqual({ enviado: 1, en_cuba: 1, listo: 0 });
  });
  it("un BL archivado solo aparece en archivados", async () => {
    const repo = repositorioDemo();
    const todos = await repo.contenedores();
    await repo.archivar(todos.filter((c) => c.bl === "CWPS26303232").map((c) => c.id), true);
    const despues = await repo.contenedores();
    expect(agruparEnvios(despues, "activos")).toHaveLength(3);
    expect(agruparEnvios(despues, "archivados").map((e) => e.bl)).toEqual(["CWPS26303232"]);
  });
  it("cuenta días sin desfase", () => expect(diasHasta("2026-12-15", new Date(2026, 11, 14, 23, 59))).toBe(1));
});

describe("productos", () => {
  it("el pollo pide corte y el producto se muestra completo", async () => {
    const cat = await repositorioDemo().catalogos();
    expect(llevaCorte("Pollo", cat.productos)).toBe(true);
    expect(llevaCorte("POLLO ahumado", cat.productos)).toBe(true);
    expect(llevaCorte("Soda Ritz", cat.productos)).toBe(false);
    expect(nombreProducto({ producto: "Pollo", marca: "X", corte: "Cuartos" })).toBe("Pollo, cuartos, X");
    expect(nombreProducto({ producto: "Soda Ritz", marca: "Ritz", corte: null })).toBe("Soda Ritz, Ritz");
  });
});

describe("envío", () => {
  const base = { id: null, bl: "NUEVO1", tipo: "comercial" as const, naviera: "a", importadora: "b", nacionalizadora: "c", cliente: "d", eta: "2026-12-20", entregaDocumentos: null, notas: "" };
  it("rechaza BL y contenedor repetidos", async () => {
    const repo = repositorioDemo();
    const todos = await repo.contenedores();
    const x = todos[0];
    const errores = erroresEnvio({ ...base, bl: x.bl, contenedores: [{ id: null, numero: x.numero, producto: "SODA RITZ", marca: "m", corte: "" }] }, todos, await repo.catalogos());
    expect(errores).toHaveLength(2);
  });
  it("exige tipo, marca y, en el pollo, el corte", async () => {
    const repo = repositorioDemo();
    const cat = await repo.catalogos();
    const sin = erroresEnvio({ ...base, tipo: "", contenedores: [{ id: null, numero: "TGHU2905612", producto: "Pollo", marca: "", corte: "" }] }, [], cat);
    expect(sin).toEqual(expect.arrayContaining([expect.stringContaining("tipo de envío"), expect.stringContaining("marca"), expect.stringContaining("corte")]));
    expect(erroresEnvio({ ...base, contenedores: [{ id: null, numero: "TGHU2905611", producto: "Pollo", marca: "m", corte: "Alitas" }] }, [], cat)).toEqual([]);
  });
  it("un producto, marca y cliente nuevos se agregan solos al guardar, sin duplicar", async () => {
    const repo = repositorioDemo();
    await repo.guardarEnvio({ ...base, cliente: "lorkin", contenedores: [{ id: null, numero: "TGHU2905611", producto: "Aceite", marca: "Marca Nueva", corte: "" }] });
    await repo.guardarEnvio({ ...base, bl: "NUEVO2", cliente: "LORKIN", contenedores: [{ id: null, numero: "FCIU5589134", producto: "ACEITE", marca: "marca nueva", corte: "" }] });
    const cat = await repo.catalogos();
    expect(cat.productos.filter((p) => p.nombre.toLowerCase() === "aceite")).toHaveLength(1);
    expect(cat.marcas.filter((p) => p.nombre.toLowerCase() === "marca nueva")).toHaveLength(1);
    expect(cat.clientes.filter((p) => p.nombre.toLowerCase() === "lorkin")).toHaveLength(1);
  });
});

describe("catálogos", () => {
  it("renombrar cambia los envíos que lo usan y desactivar los conserva", async () => {
    const repo = repositorioDemo();
    const cat = await repo.catalogos();
    const marca = cat.marcas.find((m) => m.nombre === "Ritz")!;
    await repo.renombrarCatalogo("marcas", marca.id, "Ritz Original");
    expect((await repo.contenedores()).some((c) => c.marca === "Ritz Original")).toBe(true);
    await repo.activarCatalogo("marcas", marca.id, false);
    expect((await repo.catalogos()).marcas.find((m) => m.id === marca.id)!.activo).toBe(false);
    expect((await repo.contenedores()).some((c) => c.marca === "Ritz Original")).toBe(true);
    await expect(repo.renombrarCatalogo("marcas", marca.id, "marca de ejemplo")).rejects.toThrow();
    await repo.agregarCatalogo("cortes", "Pollo entero");
    expect((await repo.catalogos()).cortes).toHaveLength(5);
  });
});

describe("ciclo de estados en la demostración", () => {
  it("no permite «listo» sin haber llegado y deja historial al deshacer", async () => {
    const repo = repositorioDemo();
    const c = (await repo.contenedores()).find((x) => x.estado === "enviado")!;
    const f = new File(["x"], "a.pdf", { type: "application/pdf" });
    await expect(repo.marcarListo(c.id, f, f)).rejects.toThrow();
    await repo.marcarLlegada([c.id]);
    await repo.marcarListo(c.id, f, f);
    await expect(repo.deshacerEstado(c.id, "en_cuba")).rejects.toThrow("Otra persona");
    await repo.deshacerEstado(c.id, "listo");
    await expect(repo.deshacerEstado(c.id, "listo")).rejects.toThrow("Otra persona");
    const despues = (await repo.contenedores()).find((x) => x.id === c.id)!;
    expect(despues.estado).toBe("en_cuba");
    expect(despues.precitaPath).toBeNull();
    expect(await repo.historial(c.id)).toHaveLength(4);
  });
});

describe("validarNombre", () => {
  it("limpia espacios", () => expect(validarNombre("  Ana   López ")).toEqual({ nombre: "Ana López" }));
  it("rechaza vacío, corto y largo", () => {
    expect(validarNombre("   ").error).toBeTruthy();
    expect(validarNombre("A").error).toBeTruthy();
    expect(validarNombre("x".repeat(61)).error).toBeTruthy();
  });
});

describe("saldo de demanda", () => {
  it("bloquea con 5 o menos o si piden más de los que restan", () => {
    expect(estadoSaldo(5, 1)).toBe("bloqueado");
    expect(estadoSaldo(0, 1)).toBe("bloqueado");
    expect(estadoSaldo(8, 9)).toBe("bloqueado");
  });
  it("avisa en rojo si tras el envío quedan 5 o menos, y deja pasar", () => {
    expect(estadoSaldo(6, 1)).toBe("alerta");
    expect(estadoSaldo(8, 3)).toBe("alerta");
  });
  it("sin problema cuando sobra reserva", () => {
    expect(estadoSaldo(7, 1)).toBe("ok");
    expect(estadoSaldo(20, 2)).toBe("ok");
  });
});

describe("INHEM", () => {
  it("dura 5 años", () => {
    expect(venceInhem("2024-03-10")).toBe("2029-03-10");
    expect(venceInhem("2024-02-29")).toBe("2029-02-28");
  });
  it("vigente hasta el día del vencimiento y solo si está activo", () => {
    expect(inhemVigente({ activo: true, registradoEn: "2021-06-01" }, "2026-06-01")).toBe(true);
    expect(inhemVigente({ activo: true, registradoEn: "2021-06-01" }, "2026-06-02")).toBe(false);
    expect(inhemVigente({ activo: false, registradoEn: "2025-06-01" }, "2026-06-02")).toBe(false);
  });
});

describe("verificar preventa", () => {
  const reg = (o: object) => ({ id: "1", producto: "Pollo", marca: null, titular: "propio" as const, importadora: null, numero: "", registradoEn: "2025-01-01", venceEn: "", activo: true, ...o });
  const p = { importadora: "ALIMPORT", cliente: "LA PALMA", contenedores: [{ producto: "Pollo", marca: "X" }, { producto: "pollo", marca: "x" }] };
  const CL = [{ id: "1", nombre: "la palma", activo: true, licenciaNumero: "LS-1", licenciaVence: "2027-06-01", importadoras: ["Alimport"] }];
  const saldo = (restante: number) => [{ cliente: "la palma", producto: "POLLO", total: 20, consumido: 20 - restante, restante }];
  it("INHEM propio sin marca sirve para cualquier marca", () => {
    expect(verificarLocal(p, [reg({})], saldo(20), CL, "2026-12-01").inhem).toEqual([{ producto: "Pollo", marca: "X", ok: true }]);
  });
  it("el de otra importadora no sirve, el de la misma sí", () => {
    expect(verificarLocal(p, [reg({ titular: "importadora", importadora: "MERCOTEX" })], saldo(20), CL, "2026-12-01").inhem[0].ok).toBe(false);
    expect(verificarLocal(p, [reg({ titular: "importadora", importadora: "alimport" })], saldo(20), CL, "2026-12-01").inhem[0].ok).toBe(true);
  });
  it("cuenta los contenedores por producto y sin demanda queda bloqueado", () => {
    expect(verificarLocal(p, [], saldo(20), CL, "2026-12-01").saldo).toEqual([{ producto: "Pollo", solicitados: 2, restante: 20, estado: "ok" }]);
    expect(verificarLocal(p, [], [], CL, "2026-12-01").saldo[0].estado).toBe("bloqueado");
  });
  it("pendientes: quien la creó no la da por lista y faltan revisiones", () => {
    const base = { creadoPorId: "ana", deudas: { ok: null } } as never;
    const v = verificarLocal(p, [reg({})], saldo(20), CL, "2026-12-01");
    expect(pendientesPreventa(base, v, "ana")).toHaveLength(2);
    expect(pendientesPreventa(base, v, "luis")).toHaveLength(1);
    expect(pendientesPreventa({ ...(base as object), deudas: { ok: true } } as never, v, "luis")).toHaveLength(0);
  });
});

import { marcasDe as _marcasDe, paresDe as _paresDe, productosDeMarca as _productosDeMarca } from "../src/lib/reglas";
describe("producto y marca", () => {
  const pares = _paresDe(
    [{ producto: "Pollo", marca: "Mi Marca" }, { producto: "pollo", marca: "mi marca" }, { producto: "SODA RITZ", marca: "Ritz" }, { producto: "Pollo", marca: "Otra" }],
    [{ contenedores: [{ producto: "Aceite vegetal", marca: "Sol" }, { producto: "Pollo", marca: "" }] }],
  );
  it("quita repetidos y vacíos", () => expect(pares).toHaveLength(4));
  it("solo ofrece las marcas del producto, con el nombre del catálogo", () => {
    expect(_marcasDe("POLLO", pares, ["Mi Marca", "Otra", "Ritz", "Sol"])).toEqual(["Mi Marca", "Otra"]);
  });
  it("no ofrece marcas desactivadas ni sin producto", () => {
    expect(_marcasDe("Pollo", pares, ["Otra"])).toEqual(["Otra"]);
    expect(_marcasDe("", pares, ["Otra"])).toEqual([]);
  });
  it("dice con qué productos se usó una marca", () => expect(_productosDeMarca("ritz", pares)).toEqual(["SODA RITZ"]));
});

import { erroresOrigen as _erroresOrigen, estadoLicencia as _estadoLicencia } from "../src/lib/reglas";
describe("licencia, acreditación y origen", () => {
  const hoy = "2026-12-22";
  it("estado de la licencia", () => {
    expect(_estadoLicencia(null, hoy)).toBe("sin_registro");
    expect(_estadoLicencia("2026-12-21", hoy)).toBe("vencida");
    expect(_estadoLicencia("2026-12-22", hoy)).toBe("por_vencer");
    expect(_estadoLicencia("2027-01-21", hoy)).toBe("por_vencer");
    expect(_estadoLicencia("2027-01-22", hoy)).toBe("vigente");
  });
  const base = { importadora: "ALIMPORT", cliente: "la palma", contenedores: [{ producto: "Pollo", marca: "X" }] };
  const cli = (extra: object) => [{ id: "1", nombre: "LA PALMA", activo: true, licenciaVence: "2027-06-01", importadoras: ["MERCOTEX"], ...extra }];
  it("acreditado solo en las importadoras del cliente", () => {
    expect(verificarLocal(base, [], [], cli({}), hoy).acreditado).toEqual({ ok: false, importadora: "ALIMPORT", importadoras: ["MERCOTEX"] });
    expect(verificarLocal(base, [], [], cli({ importadoras: ["alimport", "MERCOTEX"] }), hoy).acreditado.ok).toBe(true);
  });
  it("un cliente sin ficha no tiene licencia ni acreditación", () => {
    const v = verificarLocal(base, [], [], [], hoy);
    expect(v.licencia.estado).toBe("sin_registro");
    expect(v.acreditado.ok).toBe(false);
  });
  it("pendientes por licencia vencida y por falta de acreditación", () => {
    const v = verificarLocal(base, [], [], cli({ licenciaVence: "2026-01-01" }), hoy);
    const faltan = pendientesPreventa({ creadoPorId: "ana", deudas: { ok: true } } as never, v, "luis");
    expect(faltan.some((f) => f.includes("licencia sanitaria"))).toBe(true);
    expect(faltan.some((f) => f.includes("no está acreditado en ALIMPORT"))).toBe(true);
  });
  const cat = { productos: [{ id: "1", nombre: "Pollo", activo: true }] } as never;
  it("un producto nuevo necesita origen; uno del catálogo no", () => {
    expect(_erroresOrigen([{ producto: "Pollo" }, { producto: "arroz" }], undefined, cat)).toHaveLength(1);
    expect(_erroresOrigen([{ producto: "Arroz" }], { ARROZ: "Brasil" }, cat)).toHaveLength(0);
    expect(_erroresOrigen([{ producto: "Arroz" }], { Arroz: " " }, cat)).toHaveLength(1);
  });
});

describe("marcas ligadas a su producto", () => {
  it("ofrece las marcas registradas en el producto aunque aún no se hayan usado", () => {
    const pares = paresCompletos([], [], [{ nombre: "Arroz", marcas: [{ nombre: "Tío Pepe" }] }, { nombre: "Azúcar", marcas: [] }]);
    expect(marcasDe("Arroz", pares, ["Tío Pepe", "Otra"])).toEqual(["Tío Pepe"]);
    expect(marcasDe("Azúcar", pares, ["Tío Pepe", "Otra"])).toEqual([]);
  });
  it("suma las marcas registradas y las ya usadas sin repetir", () => {
    const pares = paresCompletos([{ producto: "Arroz", marca: "Otra" }, { producto: "Arroz", marca: "tio pepe" }], [], [{ nombre: "Arroz", marcas: [{ nombre: "Tío Pepe" }] }]);
    expect(marcasDe("arroz", pares, ["Tío Pepe", "Otra"])).toEqual(["Otra", "Tío Pepe"]);
  });
});

describe("flujo de preventas: revisada antes de enviar, devolver y avisos", () => {
  it("no se puede enviar sin revisar; revisada se bloquea, se devuelve con nota y luego pasa a Envíos", async () => {
    const repo = repositorioDemo();
    const [p] = await repo.preventas();
    await repo.revisarPreventa(p.id, "deudas", true, "");
    const datos = { salida: "2030-01-01", eta: "2030-02-01", bl: "BLFLUJO1", numeros: Object.fromEntries(p.contenedores.map((c, i) => [c.id, `ABCU12345${60 + i}`])) };
    await expect(repo.convertirPreventa(p.id, datos)).rejects.toThrow("Primero hay que marcar la preventa como revisada");

    await repo.marcarRevisada(p.id);
    expect((await repo.preventas())[0].estado).toBe("revisada");
    await expect(repo.devolverPreventa(p.id, "  ")).rejects.toThrow("qué hay que corregir");
    await repo.devolverPreventa(p.id, "El Packing List no coincide");
    const devuelta = (await repo.preventas())[0];
    expect(devuelta.estado).toBe("revision");
    expect(devuelta.devueltaNota).toBe("El Packing List no coincide");

    await repo.marcarRevisada(p.id);
    await repo.convertirPreventa(p.id, datos); // cualquiera del equipo puede pasarla a Envíos
    expect((await repo.preventas())[0].estado).toBe("enviada");

    const tipos = (await repo.notificaciones()).map((n) => n.tipo);
    expect(tipos).toEqual(expect.arrayContaining(["preventa_revisada", "preventa_devuelta", "preventa_enviada"]));
  });

  it("a quien provoca el aviso le sale leído y al resto sin leer; marcar leído lo apaga", async () => {
    const repo = repositorioDemo();
    const [p] = await repo.preventas();
    await repo.cancelarPreventa(p.id, "Cliente desistió");
    const mio = (await repo.notificaciones()).find((n) => n.tipo === "preventa_cancelada")!;
    expect(mio.leida).toBe(true);
    await repo.cambiarPersonaDemo!();
    const suyo = (await repo.notificaciones()).find((n) => n.tipo === "preventa_cancelada")!;
    expect(suyo.leida).toBe(false);
    await repo.marcarNotificacionesLeidas(null);
    expect((await repo.notificaciones()).every((n) => n.leida)).toBe(true);
    await repo.cambiarPersonaDemo!();
  });

  it("los cambios de estado de un envío avisan al equipo con cliente, BL y quién lo hizo", async () => {
    const repo = repositorioDemo();
    const todos = await repo.contenedores();
    const c0 = todos.find((c) => c.estado === "enviado")!;
    const e = { envioId: c0.envioId, bl: c0.bl, cliente: c0.cliente };
    await repo.marcarLlegada(todos.filter((c) => c.envioId === c0.envioId).map((c) => c.id));
    await repo.cambiarPersonaDemo!();
    const n = (await repo.notificaciones()).find((x) => x.tipo === "envio_llego" && x.envioId === e.envioId)!;
    expect(n.detalle).toBe(`El envío de ${e.cliente} con el BL ${e.bl} llegó a Cuba. Lo marcó Usuario demo.`);
    expect(n.leida).toBe(false);
    await repo.cambiarPersonaDemo!();
  });
});
