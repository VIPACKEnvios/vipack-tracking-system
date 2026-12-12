export type ClienteCandidato = {
  idCliente: number;
  nombre: string;
  telefono: string;
  activo: boolean;
  direccion?: string;
  colonia?: string;
  codigoPostal?: string;
  ciudad?: string;
  estado?: string;
};

export type DatosIdentificacion = {
  destinatario: string;
  telefono?: string;
  direccion?: string;
  colonia?: string;
  codigoPostal?: string;
  ciudad?: string;
  estado?: string;
};

export type NivelCoincidencia =
  | "alta"
  | "revision"
  | "conflicto"
  | "bloqueado";

export type CoincidenciaCliente = {
  cliente: ClienteCandidato;
  puntuacion: number;
  nivel: NivelCoincidencia;
  motivos: string[];
  conflictos: string[];
};

export type ResultadoIdentificacion = {
  estado:
    | "coincidencia_alta"
    | "revision_manual"
    | "conflicto"
    | "sin_coincidencia"
    | "bloqueado";
  candidatos: CoincidenciaCliente[];
  sugeridoId: number | null;
  requiereConfirmacion: true;
  envioAutorizado: false;
};

export function normalizarNombre(valor: unknown): string {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function normalizarTelefono(valor: unknown): string {
  let numero = String(valor ?? "").replace(/\D/g, "");

  if (numero.length === 13 && numero.startsWith("521")) {
    numero = numero.slice(3);
  } else if (
    numero.length === 12 &&
    numero.startsWith("52")
  ) {
    numero = numero.slice(2);
  }

  return /^\d{10}$/.test(numero) ? numero : "";
}

export function normalizarCodigoPostal(valor: unknown): string {
  const codigo = String(valor ?? "").trim();

  return /^\d{5}$/.test(codigo) ? codigo : "";
}

export function identificarClienteGuia(
  guia: DatosIdentificacion,
  clientes: ClienteCandidato[]
): ResultadoIdentificacion {

  const resultado: ResultadoIdentificacion = {
    estado: "sin_coincidencia",
    candidatos: [],
    sugeridoId: null,
    requiereConfirmacion: true,
    envioAutorizado: false,
  };

  const nombre = normalizarNombre(guia.destinatario);
  const telefono = normalizarTelefono(guia.telefono);

  if (!nombre || !telefono) {
    return resultado;
  }

  const coincidencias = clientes.filter(
    (cliente) =>
      normalizarNombre(cliente.nombre) === nombre &&
      normalizarTelefono(cliente.telefono) === telefono
  );

  if (coincidencias.length === 0) {
    return resultado;
  }

  const telefonoCompartido = clientes.filter(
    (cliente) =>
      normalizarTelefono(cliente.telefono) === telefono
  ).length !== 1;

  resultado.candidatos = coincidencias.map((cliente) => {

    const conflictos: string[] = [];

    const idValido =
      Number.isSafeInteger(cliente.idCliente) &&
      cliente.idCliente > 0;

    const idDuplicado = clientes.filter(
      (otro) => otro.idCliente === cliente.idCliente
    ).length !== 1;

    if (!idValido || idDuplicado) {
      conflictos.push("Identificador de cliente no unico");
    }

    if (telefonoCompartido || coincidencias.length !== 1) {
      conflictos.push("Cliente o telefono duplicado");
    }

    if (cliente.activo !== true) {
      conflictos.push("Cliente inactivo");
    }

    const nivel: NivelCoincidencia =
      cliente.activo !== true
        ? "bloqueado"
        : conflictos.length > 0
          ? "conflicto"
          : "alta";

    return {
      cliente,
      puntuacion: nivel === "alta" ? 100 : 0,
      nivel,
      motivos: [
        "Nombre completo coincidente",
        "Telefono registrado coincidente",
      ],
      conflictos,
    };
  });

  if (
    resultado.candidatos.length === 1 &&
    resultado.candidatos[0].nivel === "alta"
  ) {
    resultado.estado = "coincidencia_alta";
    resultado.sugeridoId =
      resultado.candidatos[0].cliente.idCliente;

    return resultado;
  }

  resultado.estado = resultado.candidatos.every(
    (candidato) => candidato.nivel === "bloqueado"
  )
    ? "bloqueado"
    : "conflicto";

  return resultado;
}
