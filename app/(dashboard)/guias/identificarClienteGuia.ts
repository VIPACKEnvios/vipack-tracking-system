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

function coinciden(a: unknown, b: unknown): boolean {
  const primero = normalizarNombre(a);
  const segundo = normalizarNombre(b);

  return Boolean(
    primero &&
    segundo &&
    primero === segundo
  );
}

function similitudNombre(a: string, b: string): number {
  const primero = normalizarNombre(a);
  const segundo = normalizarNombre(b);

  if (!primero || !segundo) return 0;
  if (primero === segundo) return 1;

  const palabrasA = new Set(primero.split(" "));
  const palabrasB = new Set(segundo.split(" "));

  const comunes = [...palabrasA].filter(
    (palabra) => palabrasB.has(palabra)
  ).length;

  return (
    (2 * comunes) /
    (palabrasA.size + palabrasB.size)
  );
}

export function identificarClienteGuia(
  guia: DatosIdentificacion,
  clientes: ClienteCandidato[]
): ResultadoIdentificacion {
  const nombreGuia = normalizarNombre(
    guia.destinatario
  );

  const telefonoGuia = normalizarTelefono(
    guia.telefono
  );

  const cpGuia = normalizarCodigoPostal(
    guia.codigoPostal
  );

  const candidatos: CoincidenciaCliente[] = [];

  const evidenciaDirecta = new Set<CoincidenciaCliente>();

  for (const cliente of clientes) {
    if (
      !Number.isSafeInteger(cliente.idCliente) ||
      cliente.idCliente <= 0
    ) {
      continue;
    }

    const nombreCliente = normalizarNombre(
      cliente.nombre
    );

    const telefonoCliente = normalizarTelefono(
      cliente.telefono
    );

    const cpCliente = normalizarCodigoPostal(
      cliente.codigoPostal
    );

    const nombreExacto = Boolean(
      nombreGuia &&
      nombreGuia === nombreCliente
    );

    const telefonoExacto = Boolean(
      telefonoGuia &&
      telefonoGuia === telefonoCliente
    );

    const cpExacto = Boolean(
      cpGuia &&
      cpGuia === cpCliente
    );

    const direccionExacta = coinciden(
      guia.direccion,
      cliente.direccion
    );

    const coloniaExacta = coinciden(
      guia.colonia,
      cliente.colonia
    );

    const ciudadExacta = coinciden(
      guia.ciudad,
      cliente.ciudad
    );

    const estadoExacto = coinciden(
      guia.estado,
      cliente.estado
    );

    const domicilioCompleto = Boolean(
      direccionExacta &&
      coloniaExacta &&
      cpExacto &&
      ciudadExacta &&
      estadoExacto
    );

    const similitud = similitudNombre(
      guia.destinatario,
      cliente.nombre
    );

    if (
      !nombreExacto &&
      !telefonoExacto &&
      !domicilioCompleto &&
      similitud < 0.6
    ) {
      continue;
    }

    let puntuacion = 0;
    const motivos: string[] = [];
    const conflictos: string[] = [];

    if (nombreExacto) {
      puntuacion += 40;
      motivos.push("Nombre completo coincidente");
    } else if (similitud >= 0.6) {
      puntuacion += 20;
      motivos.push("Nombre parcialmente coincidente");
    }

    if (telefonoExacto) {
      puntuacion += 40;
      motivos.push("Telefono registrado coincidente");
    }

    if (domicilioCompleto) {
      puntuacion += 35;
      motivos.push("Domicilio completo coincidente");
    }

    if (cpExacto) {
      puntuacion += 10;
      motivos.push("Codigo postal coincidente");
    }

    if (ciudadExacta && estadoExacto) {
      puntuacion += 5;
      motivos.push("Ciudad y estado coincidentes");
    }

    if (
      telefonoGuia &&
      telefonoCliente &&
      telefonoGuia !== telefonoCliente
    ) {
      conflictos.push("Telefono diferente al registrado");
    }

    if (
      telefonoExacto &&
      nombreGuia &&
      !nombreExacto
    ) {
      conflictos.push(
        "El destinatario difiere del cliente registrado"
      );
    }

    if (!telefonoCliente) {
      conflictos.push(
        "Cliente sin telefono registrado valido"
      );
    }

    if (!nombreCliente) {
      conflictos.push(
        "Cliente sin nombre registrado valido"
      );
    }

    if (cpGuia && cpCliente && !cpExacto) {
      conflictos.push(
        "Codigo postal diferente al registrado"
      );
    }

    const camposDomicilio = [
      {
        guia: guia.direccion,
        cliente: cliente.direccion,
        mensaje: "Direccion diferente a la registrada",
      },
      {
        guia: guia.colonia,
        cliente: cliente.colonia,
        mensaje: "Colonia diferente a la registrada",
      },
      {
        guia: guia.ciudad,
        cliente: cliente.ciudad,
        mensaje: "Ciudad diferente a la registrada",
      },
      {
        guia: guia.estado,
        cliente: cliente.estado,
        mensaje: "Estado diferente al registrado",
      },
    ];

    for (const campo of camposDomicilio) {
      const valorGuia = normalizarNombre(campo.guia);
      const valorCliente = normalizarNombre(campo.cliente);

      if (
        valorGuia &&
        valorCliente &&
        valorGuia !== valorCliente
      ) {
        conflictos.push(campo.mensaje);
      }
    }

    if (
      String(guia.telefono ?? "").trim() &&
      !telefonoGuia
    ) {
      conflictos.push("Telefono de la guia invalido");
    }

    if (
      String(guia.codigoPostal ?? "").trim() &&
      !cpGuia
    ) {
      conflictos.push("Codigo postal de la guia invalido");
    }

    let nivel: NivelCoincidencia = "revision";

    if (cliente.activo !== true) {
      nivel = "bloqueado";
      conflictos.push("Cliente inactivo o no verificado");
    } else if (conflictos.length > 0) {
      nivel = "conflicto";
    } else if (
      nombreExacto &&
      (telefonoExacto || domicilioCompleto)
    ) {
      nivel = "alta";
    }

    const candidato: CoincidenciaCliente = {
      cliente,
      puntuacion: Math.min(puntuacion, 100),
      nivel,
      motivos,
      conflictos,
    };

    candidatos.push(candidato);

    if (
      nombreExacto ||
      telefonoExacto ||
      domicilioCompleto
    ) {
      evidenciaDirecta.add(candidato);
    }
  }

  for (const candidato of candidatos) {
    const cliente = candidato.cliente;

    const nombre = normalizarNombre(cliente.nombre);
    const telefono = normalizarTelefono(cliente.telefono);

    const homonimos = clientes.some(
      (otro) =>
        otro.idCliente !== cliente.idCliente &&
        Boolean(nombre) &&
        normalizarNombre(otro.nombre) === nombre
    );

    const telefonoCompartido = clientes.some(
      (otro) =>
        otro.idCliente !== cliente.idCliente &&
        Boolean(telefono) &&
        normalizarTelefono(otro.telefono) === telefono
    );

    const idDuplicado =
      clientes.filter(
        (otro) => otro.idCliente === cliente.idCliente
      ).length > 1;

    if (homonimos) {
      candidato.conflictos.push(
        "Existen clientes con el mismo nombre"
      );
    }

    if (telefonoCompartido) {
      candidato.conflictos.push(
        "Telefono compartido por diferentes clientes"
      );
    }

    if (idDuplicado) {
      candidato.conflictos.push(
        "Identificador de cliente duplicado en el catalogo"
      );
    }

    if (
      candidato.nivel !== "bloqueado" &&
      candidato.conflictos.length > 0
    ) {
      candidato.nivel = "conflicto";
    }
  }

  candidatos.sort((a, b) => {
    const prioridadA = evidenciaDirecta.has(a) ? 1 : 0;
    const prioridadB = evidenciaDirecta.has(b) ? 1 : 0;

    return (
      prioridadB - prioridadA ||
      b.puntuacion - a.puntuacion ||
      a.cliente.idCliente - b.cliente.idCliente
    );
  });

  const resultado: ResultadoIdentificacion = {
    estado: "sin_coincidencia",
    candidatos,
    sugeridoId: null,
    requiereConfirmacion: true,
    envioAutorizado: false,
  };

  if (candidatos.length === 0) {
    return resultado;
  }

  const directos = candidatos.filter(
    (item) => evidenciaDirecta.has(item)
  );

  const relevantes =
    directos.length > 0 ? directos : candidatos;

  if (
    relevantes.every(
      (item) => item.nivel === "bloqueado"
    )
  ) {
    resultado.estado = "bloqueado";
    return resultado;
  }

  if (directos.length > 1) {
    resultado.estado = "conflicto";
    return resultado;
  }

  if (
    relevantes.some(
      (item) => item.nivel === "conflicto"
    )
  ) {
    resultado.estado = "conflicto";
    return resultado;
  }

  if (
    directos.length === 1 &&
    directos[0].nivel === "alta"
  ) {
    resultado.estado = "coincidencia_alta";
    resultado.sugeridoId =
      directos[0].cliente.idCliente;

    return resultado;
  }

  resultado.estado = "revision_manual";

  return resultado;
}