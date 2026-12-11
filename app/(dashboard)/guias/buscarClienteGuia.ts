import type { DatosGuia } from "./extraerDatosGuias";

export type EstadoIdentificacion =
  | "coincidencia_alta"
  | "revision_manual"
  | "conflicto"
  | "sin_coincidencia"
  | "bloqueado";

export type CandidatoERP = {
  idCliente: number;
  nombre: string;
  telefonoParcial: string;
  activo: boolean;
  puntuacion: number;
  nivel: "alta" | "revision" | "conflicto" | "bloqueado";
  motivos: string[];
  conflictos: string[];
  identidadFirmada: string | null;
  identidadExpiraEn: string | null;
};

export type RespuestaIdentificacion = {
  success: true;
  estado: EstadoIdentificacion;
  sugeridoId: number | null;
  candidatos: CandidatoERP[];
  totalCandidatos: number;
  resultadosRecortados: boolean;
  requiereConfirmacion: true;
  envioAutorizado: false;
};

export type EntradaIdentificacion = Pick<
  DatosGuia,
  | "destinatario"
  | "telefono"
  | "direccion"
  | "colonia"
  | "codigoPostal"
  | "ciudad"
  | "estado"
>;

export function prepararIdentificacion(
  datos: DatosGuia
): EntradaIdentificacion {
  return {
    destinatario: datos.destinatario.trim(),
    telefono: datos.telefono.trim(),
    direccion: datos.direccion.trim(),
    colonia: datos.colonia.trim(),
    codigoPostal: datos.codigoPostal.trim(),
    ciudad: datos.ciudad.trim(),
    estado: datos.estado.trim(),
  };
}

export function firmaIdentificacion(
  datos: DatosGuia
): string {
  return JSON.stringify(prepararIdentificacion(datos));
}

function esObjeto(
  valor: unknown
): valor is Record<string, unknown> {
  return (
    typeof valor === "object" &&
    valor !== null &&
    !Array.isArray(valor)
  );
}

function esId(valor: unknown): valor is number {
  return (
    typeof valor === "number" &&
    Number.isSafeInteger(valor) &&
    valor > 0
  );
}

function esListaTexto(valor: unknown): valor is string[] {
  return (
    Array.isArray(valor) &&
    valor.every((item) => typeof item === "string")
  );
}

function identidadValida(
  valor: Record<string, unknown>
): boolean {

  const token = valor.identidadFirmada;
  const expira = valor.identidadExpiraEn;

  if (token === null && expira === null) {
    return true;
  }

  if (
    typeof token !== "string" ||
    token.length > 4096 ||
    !/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token) ||
    typeof expira !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(expira)
  ) {
    return false;
  }

  const fecha = Date.parse(expira);

  return (
    Number.isFinite(fecha) &&
    new Date(fecha).toISOString() === expira &&
    valor.activo === true &&
    typeof valor.telefonoParcial === "string" &&
    /^\*{6}\d{4}$/.test(valor.telefonoParcial) &&
    Array.isArray(valor.conflictos) &&
    valor.conflictos.length === 0 &&
    (valor.nivel === "alta" || valor.nivel === "revision")
  );
}

export function identidadFirmadaVigente(
  candidato: CandidatoERP,
  ahora = Date.now()
): boolean {

  if (
    !identidadValida(candidato) ||
    !candidato.identidadFirmada ||
    !candidato.identidadExpiraEn
  ) {
    return false;
  }

  const expira = Date.parse(candidato.identidadExpiraEn);

  return (
    Number.isFinite(ahora) &&
    expira > ahora &&
    expira <= ahora + 600000
  );
}
function esCandidato(valor: unknown): valor is CandidatoERP {
  if (!esObjeto(valor)) return false;

  return (
    esId(valor.idCliente) &&
    typeof valor.nombre === "string" &&
    typeof valor.telefonoParcial === "string" &&
    (
      valor.telefonoParcial === "" ||
      /^\*{6}\d{4}$/.test(valor.telefonoParcial)
    ) &&
    typeof valor.activo === "boolean" &&
    typeof valor.puntuacion === "number" &&
    Number.isFinite(valor.puntuacion) &&
    valor.puntuacion >= 0 &&
    valor.puntuacion <= 100 &&
    typeof valor.nivel === "string" &&
    ["alta", "revision", "conflicto", "bloqueado"]
      .includes(valor.nivel) &&
    esListaTexto(valor.motivos) &&
    esListaTexto(valor.conflictos) &&
    identidadValida(valor) &&
    !("telefono" in valor) &&
    !("telefono_whatsapp" in valor)
  );
}

export function validarRespuestaIdentificacion(
  valor: unknown
): valor is RespuestaIdentificacion {

  if (!esObjeto(valor)) return false;

  if (
    valor.success !== true ||
    valor.requiereConfirmacion !== true ||
    valor.envioAutorizado !== false
  ) {
    return false;
  }

  if (
    typeof valor.estado !== "string" ||
    ![
      "coincidencia_alta",
      "revision_manual",
      "conflicto",
      "sin_coincidencia",
      "bloqueado",
    ].includes(valor.estado)
  ) {
    return false;
  }

  if (
    !Array.isArray(valor.candidatos) ||
    valor.candidatos.length > 20 ||
    !valor.candidatos.every(esCandidato)
  ) {
    return false;
  }

  if (
    typeof valor.totalCandidatos !== "number" ||
    !Number.isSafeInteger(valor.totalCandidatos) ||
    valor.totalCandidatos < 0 ||
    valor.candidatos.length !==
      Math.min(valor.totalCandidatos, 20) ||
    typeof valor.resultadosRecortados !== "boolean" ||
    valor.resultadosRecortados !==
      (valor.totalCandidatos > valor.candidatos.length)
  ) {
    return false;
  }

  if (valor.estado === "sin_coincidencia") {
    if (valor.totalCandidatos !== 0) return false;
  } else if (valor.totalCandidatos === 0) {
    return false;
  }

  if (valor.estado === "coincidencia_alta") {

    if (!esId(valor.sugeridoId)) return false;

    const sugeridos = valor.candidatos.filter(
      (item) => item.idCliente === valor.sugeridoId
    );

    if (sugeridos.length !== 1) return false;

    const sugerido = sugeridos[0];

    if (
      sugerido.activo !== true ||
      sugerido.nivel !== "alta" ||
      sugerido.conflictos.length !== 0 ||
      !sugerido.telefonoParcial ||
      valor.candidatos[0]?.idCliente !== valor.sugeridoId
    ) {
      return false;
    }

  } else if (valor.sugeridoId !== null) {
    return false;
  }

  for (const candidato of valor.candidatos) {

    if (!candidato.identidadFirmada) continue;

    if (valor.resultadosRecortados) return false;

    const elegible =
      (
        valor.estado === "coincidencia_alta" &&
        candidato.idCliente === valor.sugeridoId &&
        candidato.nivel === "alta"
      ) ||
      (
        valor.estado === "revision_manual" &&
        candidato.motivos.includes("Nombre completo coincidente")
      );

    if (!elegible) return false;

    if (
      valor.candidatos.filter(
        item => item.idCliente === candidato.idCliente
      ).length !== 1
    ) {
      return false;
    }
  }

  return true;
}

export async function buscarClienteGuia(
  datos: DatosGuia,
  signal?: AbortSignal
): Promise<RespuestaIdentificacion> {

  const entrada = prepararIdentificacion(datos);

  if (!entrada.destinatario && !entrada.telefono) {
    throw new Error(
      "Completa el destinatario o el telefono de la guia."
    );
  }

  const controlador = new AbortController();

  const cancelar = () => controlador.abort();

  if (signal?.aborted) {
    controlador.abort();
  }

  signal?.addEventListener("abort", cancelar, {
    once: true,
  });

  const temporizador = setTimeout(cancelar, 30000);

  try {

    const respuesta = await fetch(
      "/api/guias-imagenes/identificar-cliente",
      {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(entrada),
        signal: controlador.signal,
      }
    );

    if (!respuesta.ok) {

      switch (respuesta.status) {

        case 401:
          throw new Error(
            "Sesion no valida. Inicia sesion nuevamente."
          );

        case 403:
          throw new Error(
            "Consulta no permitida."
          );

        case 400:
          throw new Error(
            "Revisa los datos utilizados para identificar al cliente."
          );

        case 503:
          throw new Error(
            "Busqueda no disponible. Reintenta mas tarde."
          );

        default:
          throw new Error(
            "No se pudo consultar el catalogo de clientes."
          );
      }
    }

    const resultado: unknown = await respuesta.json();

    if (!validarRespuestaIdentificacion(resultado)) {
      throw new Error(
        "Respuesta de identificacion no valida."
      );
    }

    if (controlador.signal.aborted) {
      throw new Error("Busqueda cancelada.");
    }

    return resultado;

  } catch (error) {

    if (controlador.signal.aborted) {
      throw new Error(
        signal?.aborted
          ? "Busqueda cancelada."
          : "Tiempo de consulta agotado. Puedes reintentar."
      );
    }

    throw error;

  } finally {

    clearTimeout(temporizador);

    signal?.removeEventListener("abort", cancelar);
  }
}