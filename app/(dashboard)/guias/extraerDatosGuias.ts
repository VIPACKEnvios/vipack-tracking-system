export type PaqueteriaGuia =
  | "Paquetexpress"
  | "Castores"
  | "";

export type DatosGuia = {
  paqueteria: PaqueteriaGuia;
  rastreo: string;
  solicitud: string;
  destinatario: string;
  direccion: string;
  colonia: string;
  ciudad: string;
  estado: string;
  codigoPostal: string;
  telefono: string;
  fechaEnvio: string;
  cantidadCajas: number | null;
  referencia: string;
  servicio: "" | "domicilio" | "ocurre";
  advertencias: string[];
};

function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[—–]/g, "-")
    .replace(/\r/g, "")
    .toUpperCase();
}

function capturar(
  texto: string,
  expresion: RegExp
): string {
  return texto.match(expresion)?.[1]?.trim() ?? "";
}

function obtenerLineas(texto: string): string[] {
  return texto
    .split("\n")
    .map((linea) => linea.trim())
    .filter(Boolean);
}

function fechaValida(fecha: string): string {
  const partes = fecha.match(
    /^(\d{2})\/(\d{2})\/(\d{4})$/
  );

  if (!partes) return "";

  const dia = Number(partes[1]);
  const mes = Number(partes[2]);
  const anio = Number(partes[3]);

  if (anio < 2000 || anio > 2100) return "";

  const valor = new Date(
    Date.UTC(anio, mes - 1, dia)
  );

  if (
    valor.getUTCDate() !== dia ||
    valor.getUTCMonth() !== mes - 1 ||
    valor.getUTCFullYear() !== anio
  ) {
    return "";
  }

  return fecha;
}

function fechaCastores(texto: string): string {
  const meses: Record<string, string> = {
    JAN: "01", ENE: "01",
    FEB: "02",
    MAR: "03",
    APR: "04", ABR: "04",
    MAY: "05",
    JUN: "06",
    JUL: "07",
    AUG: "08", AGO: "08",
    SEP: "09",
    OCT: "10",
    NOV: "11",
    DEC: "12", DIC: "12",
  };

  const resultado = texto.match(
    /\b(\d{1,2})\s*-\s*([A-Z]{3})\.?\s*-\s*(\d{4})\b/
  );

  if (!resultado) return "";

  const mes = meses[resultado[2]];

  if (!mes) return "";

  return fechaValida(
    `${resultado[1].padStart(2, "0")}/${mes}/${resultado[3]}`
  );
}

function crearDatos(
  paqueteria: PaqueteriaGuia
): DatosGuia {
  return {
    paqueteria,
    rastreo: "",
    solicitud: "",
    destinatario: "",
    direccion: "",
    colonia: "",
    ciudad: "",
    estado: "",
    codigoPostal: "",
    telefono: "",
    fechaEnvio: "",
    cantidadCajas: null,
    referencia: "",
    servicio: "",
    advertencias: [],
  };
}

function extraerPaquetexpress(
  texto: string
): DatosGuia {
  const datos = crearDatos("Paquetexpress");

  datos.rastreo = capturar(
    texto,
    /\bRASTREO\s*[:\s]*(\d{12})\b/
  );

  datos.solicitud = capturar(
    texto,
    /SOLICIT\s*UD\s+DE\s+SERVICIO\s+([A-Z0-9]{10,20})\b/
  );

  datos.referencia = capturar(
    texto,
    /REFERENCIA\s*:\s*([A-Z0-9/-]+)/
  );

  datos.fechaEnvio = fechaValida(
    capturar(
      texto,
      /(?:^|\n)\s*FECHA\s*:\s*(\d{2}\/\d{2}\/\d{4})/
    )
  );

  const bloque = capturar(
    texto,
    /(?:^|\n)\s*DESTINATARIO\s*\n([\s\S]*?)(?=\n\s*(?:CANT\b|VALOR DECLARADO|REFERENCIA|OBSERVACIONES)|$)/
  );

  const lineas = obtenerLineas(bloque);

  const indiceCliente = lineas.findIndex(
    (linea) => /^\d{8}$/.test(linea)
  );

  if (indiceCliente >= 0) {
    const nombre = lineas[indiceCliente + 1] ?? "";

    if (/^[A-Z]+(?:\s+[A-Z]+){1,8}$/.test(nombre)) {
      datos.destinatario = nombre;
      datos.direccion =
        lineas[indiceCliente + 2] ?? "";
    }
  }

  const ubicacion = lineas.find(
    (linea) => /,\s*\d{5}$/.test(linea)
  );

  if (ubicacion) {
    const partes = ubicacion
      .split(",")
      .map((parte) => parte.trim());

    datos.codigoPostal =
      partes[partes.length - 1] ?? "";

    if (partes.length === 3) {
      datos.colonia = partes[0];
      datos.ciudad = partes[1];
    }
  }

  datos.estado = capturar(
    bloque,
    /(?:^|\n)\s*([A-Z ]+),\s*MEXICO\b/
  );

  datos.telefono = capturar(
    bloque,
    /\bTEL\s*:\s*(\d{10})\b/
  );

  // Cantidad total de bultos Paquetexpress.
  const observaciones = texto.match(
    /\bOBSERVACIONES\b\s*:?\s*([\s\S]*?)(?=\b(?:REFERENCIA|VALOR DECLARADO|CONDICIONES)\b|$)/
  )?.[1] ?? "";

  const totales = [...new Set(
    Array.from(
      observaciones.matchAll(/\b([1-9]\d{0,2})\s*CAJAS?\b/g),
      (m) => Number(m[1])
    )
  )];

  const tabla = texto.match(
    /(?:^|\n)\s*CANT\b[^\n]*\n([\s\S]*?)(?=\n\s*(?:VALOR DECLARADO|REFERENCIA|OBSERVACIONES)\b|$)/
  )?.[1] ?? "";

  const partidas = Array.from(
    tabla.matchAll(
      /^\s*([1-9]\d{0,2})[ \t]+CAJAS?\b[^\n]*$/gm
    ),
    (m) => Number(m[1])
  );

  const suma = partidas.reduce((a, b) => a + b, 0);

  if (
    totales.length > 1 ||
    (totales.length === 1 && suma > 0 && totales[0] !== suma)
  ) {
    datos.cantidadCajas = null;
    datos.advertencias.push(
      "Las cantidades no coinciden. Revisar fotografia original."
    );
  } else if (totales.length === 1) {
    datos.cantidadCajas = totales[0];
  } else if (suma > 0 && suma <= 999) {
    datos.cantidadCajas = suma;
  }

  datos.advertencias.push(
    "Verificar cantidad de cajas contra la fotografia original."
  );

  return datos;
}

function extraerCastores(
  texto: string
): DatosGuia {
  const datos = crearDatos("Castores");

  const lineas = obtenerLineas(texto);

  const candidatos = [
    ...new Set(
      lineas.filter(
        (linea) => /^\d{11}$/.test(linea)
      )
    ),
  ];

  if (candidatos.length === 1) {
    datos.rastreo = candidatos[0];
  } else if (candidatos.length > 1) {
    datos.advertencias.push(
      "Se encontraron varios posibles talones."
    );
  }

  datos.codigoPostal = capturar(
    texto,
    /\bC\.?\s*P\.?\s*:?\s*(\d{5})\b/
  );

  datos.fechaEnvio = fechaCastores(texto);

  const indice = lineas.findIndex(
    (linea) => /^DESTINATARIO\s*:?$/.test(linea)
  );

  if (indice >= 0) {
    const nombre = lineas[indice + 1] ?? "";

    if (/^[A-Z]+(?:\s+[A-Z]+){1,8}$/.test(nombre)) {
      datos.destinatario = nombre;
    }

    const posiblesDatos = lineas.slice(indice + 2);

    const indiceCP = posiblesDatos.findIndex(
      (linea) => /^C\.?\s*P\.?/.test(linea)
    );

    const domicilio = indiceCP >= 0
      ? posiblesDatos.slice(0, indiceCP)
      : [];

    if (
      domicilio.length === 2 &&
      domicilio.every(
        (linea) => /^[A-Z0-9 .,#/-]+$/.test(linea)
      ) &&
      domicilio[0].split(/\s+/).length >= 2
    ) {
      datos.direccion = domicilio[0];
      datos.colonia = domicilio[1];
    }
  }

  const destino = capturar(
    texto,
    /\(([A-Z ]+)\s+PUEBLA\)/
  );

  if (destino) {
    datos.ciudad = destino;
    datos.estado = "PUEBLA";
  } else {
    const destinoEtiqueta = lineas.find(
      (linea) =>
        /^SAN JUAN BAUTISTA TUXTEPEC$/.test(linea)
    );

    if (destinoEtiqueta) {
      datos.ciudad = destinoEtiqueta;
    }
  }

  const cantidad = capturar(
    texto,
    /(?:^|\n)\s*(\d{1,3})\s+ROPA\b/
  );

  if (cantidad && Number(cantidad) > 0) {
    datos.cantidadCajas = Number(cantidad);

    datos.advertencias.push(
      "Confirmar cantidad de bultos reconocida."
    );
  }

  datos.advertencias.push(
    "Verificar domicilio y telefono en el ERP."
  );

  return datos;
}

export function extraerDatosGuia(
  textoOriginal: string,
  paqueteria: PaqueteriaGuia
): DatosGuia {
  const texto = normalizar(textoOriginal);

  let datos: DatosGuia;

  if (paqueteria === "Paquetexpress") {
    datos = extraerPaquetexpress(texto);
  } else if (paqueteria === "Castores") {
    datos = extraerCastores(texto);
  } else {
    datos = crearDatos("");

    datos.advertencias.push(
      "Seleccionar paqueteria manualmente."
    );
  }

  if (!datos.rastreo) {
    datos.advertencias.push(
      "Numero de rastreo pendiente de revision."
    );
  }

  if (!datos.destinatario) {
    datos.advertencias.push(
      "Destinatario pendiente de revision."
    );
  }

  if (!datos.codigoPostal) {
    datos.advertencias.push(
      "Codigo postal no identificado."
    );
  }

  if (!datos.telefono) {
    datos.advertencias.push(
      "Telefono pendiente de vinculacion."
    );
  }

  if (!datos.fechaEnvio) {
    datos.advertencias.push(
      "Fecha de envio pendiente de revision."
    );
  }

  if (datos.cantidadCajas === null) {
    datos.advertencias.push(
      "Cantidad de cajas no confirmada."
    );
  }

  return datos;
}