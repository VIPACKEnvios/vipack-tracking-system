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

function extraerCastores(texto: string): DatosGuia {
  const datos = crearDatos("Castores");
  const lineas = obtenerLineas(texto);

  // Talon: aceptar encabezado y numero en la misma linea
  // o en la linea inmediatamente posterior.
  const talones = [...new Set(
    Array.from(
      texto.matchAll(
        /\b(?:NUMERO\s+DE\s+)?TAL[O0]N\s*[:.]?\s*(\d{11})\b/g
      ),
      m => m[1]
    )
  )];

  const aislados = [...new Set(
    lineas.filter(linea => /^\d{11}$/.test(linea))
  )];

  const candidatos = [...new Set([...talones, ...aislados])];

  if (candidatos.length === 1) {
    datos.rastreo = candidatos[0];
  } else if (candidatos.length > 1) {
    datos.advertencias.push(
      "Se encontraron varios posibles talones."
    );
  }

  datos.fechaEnvio = fechaCastores(texto);

  // Limitar la lectura al bloque del destinatario.
  const bloque = capturar(
    texto,
    /\bDESTINATARIO[ \t]*:?[ \t]*([\s\S]*?)(?=\b(?:CONTENIDO|NUMERO\s+DE\s+TAL[O0]N|TOTAL\s+DE\s+BULTOS|REMITENTE)\b|$)/
  );

  const domicilio = obtenerLineas(bloque);
  const nombre = domicilio
    .slice(0, 10)
    .filter(linea =>
      /^[A-Z]{2,}(?:[ \t]+[A-Z]{2,}){2,7}$/.test(linea) &&
      !/\b(?:REMITENTE|DESTINATARIO|CONTENIDO|ENTREGA|BULTOS|DESTINO|TALON|CALLE|AVENIDA)\b/.test(linea)
    )[0] ?? "";

  if (
    /^[A-Z]+(?:[ \t]+[A-Z]+){1,8}$/.test(nombre) &&
    !/\b(?:ENTREGA|REMISION|DESTINO|BULTOS)\b/.test(nombre)
  ) {
    datos.destinatario = nombre;
  }

  datos.codigoPostal = capturar(
    bloque,
    /\bC\.?\s*P\.?\s*:?\s*(\d{5})\b/
  );

  const indiceCP = domicilio.findIndex(
    linea => /^C\.?\s*P\.?\s*:?\s*\d{5}/.test(linea)
  );

  if (indiceCP >= 2) {
    datos.direccion = domicilio[1] ?? "";
  }

  if (indiceCP === 3) {
    datos.colonia = domicilio[2] ?? "";
  }

  datos.telefono = capturar(
    bloque,
    /\b(?:TEL|TELEFONO)\s*[:.]?\s*(\d{10})\b/
  );

  // Estados de Mexico: sin destinos fijos.
  const estados = [
    "BAJA CALIFORNIA SUR",
    "BAJA CALIFORNIA",
    "COAHUILA DE ZARAGOZA",
    "VERACRUZ DE IGNACIO DE LA LLAVE",
    "MICHOACAN DE OCAMPO",
    "QUERETARO DE ARTEAGA",
    "ESTADO DE MEXICO",
    "CIUDAD DE MEXICO",
    "SAN LUIS POTOSI",
    "QUINTANA ROO",
    "NUEVO LEON",
    "AGUASCALIENTES",
    "CAMPECHE",
    "CHIAPAS",
    "CHIHUAHUA",
    "COAHUILA",
    "COLIMA",
    "DURANGO",
    "GUANAJUATO",
    "GUERRERO",
    "HIDALGO",
    "JALISCO",
    "MEXICO",
    "MICHOACAN",
    "MORELOS",
    "NAYARIT",
    "OAXACA",
    "PUEBLA",
    "QUERETARO",
    "SINALOA",
    "SONORA",
    "TABASCO",
    "TAMAULIPAS",
    "TLAXCALA",
    "VERACRUZ",
    "YUCATAN",
    "ZACATECAS",
    "CDMX"
  ];

  const encabezado = texto.split(
    /\bREMITENTE\b|\bDESTINATARIO\b/
  )[0];

  const destinos = obtenerLineas(encabezado)
    .map(linea => linea.replace(/^DESTINO\s*:?\s*/, ""))
    .filter(linea =>
      !/\b(?:CASTORES|SUCURSAL|ORIGEN)\b/.test(linea)
    );

  for (let i = 0; i < destinos.length; i++) {
    const linea = destinos[i];

    for (const estado of estados) {
      if (linea.endsWith(" " + estado)) {
        const ciudad = linea.slice(
          0, -(estado.length + 1)
        ).trim();

        if (/^[A-Z ]{3,80}$/.test(ciudad)) {
          datos.ciudad = ciudad;
          datos.estado = estado;
          break;
        }
      }

      if (linea === estado && i > 0) {
        const ciudad = destinos[i - 1];

        if (/^[A-Z ]{3,80}$/.test(ciudad)) {
          datos.ciudad = ciudad;
          datos.estado = estado;
          break;
        }
      }
    }

    if (datos.ciudad) break;
  }

  // Admitir estado antes de ciudad cuando el OCR
  // altera el orden visual de las columnas.
  if (!datos.ciudad) {
    for (let i = 0; i < destinos.length - 1; i++) {
      const estado = destinos[i];

      if (!estados.includes(estado)) continue;

      const ciudad = destinos[i + 1]
        .replace(/^[A-Z]\s+/, "")
        .trim();

      if (
        /^[A-Z]{3,}(?:\s+[A-Z]{2,}){0,7}$/.test(ciudad) &&
        !estados.includes(ciudad)
      ) {
        datos.estado = estado;
        datos.ciudad = ciudad;
        break;
      }
    }
  }

  // Compatibilidad con destinos entre parentesis.
  if (!datos.ciudad) {
    for (const estado of estados) {
      const expresion = new RegExp(
        "\\(([A-Z ]+)\\s+" + estado + "\\)"
      );

      const ciudad = capturar(encabezado, expresion);

      if (ciudad) {
        datos.ciudad = ciudad;
        datos.estado = estado;
        break;
      }
    }
  }

  // Tabla de bultos: numero de pieza y total.
  const tablas = Array.from(
    texto.matchAll(
      /\bTOTAL\s+DE\s+BULTOS[ \t]*:?[ \t]*\n?[ \t]*([1-9]\d{0,2})[ \t|/]+([1-9]\d{0,2})\b/g
    )
  );

  const totales = [...new Set(
    tablas
      .filter(m => Number(m[1]) <= Number(m[2]))
      .map(m => Number(m[2]))
  )];

  if (totales.length === 1) {
    datos.cantidadCajas = totales[0];
  } else if (totales.length > 1) {
    datos.advertencias.push(
      "Totales de bultos contradictorios."
    );
  }

  // Respaldo para etiquetas anteriores.
  if (tablas.length === 0) {
    const cantidad = capturar(
      texto,
      /(?:^|\n)\s*([1-9]\d{0,2})\s+ROPA\b/
    );

    if (cantidad) {
      datos.cantidadCajas = Number(cantidad);
    }
  }

  // Respaldo por contenido cuando la tabla de bultos
  // no pudo ser reconocida.
  if (datos.cantidadCajas === null && tablas.length === 0) {
    const partidas = Array.from(
      texto.matchAll(
        /(?:^|\n)[ \t]*([1-9]\d{0,2})[ \t]+(?:HIGIENE PERSONAL|ROPA|CALZADO|JUGUETES|MERCANCIA|ARTICULOS|TEXTILES|ACCESORIOS)\b/g
      ),
      m => Number(m[1])
    );

    if (partidas.length === 1) {
      datos.cantidadCajas = partidas[0];
      datos.advertencias.push(
        "Cantidad obtenida del contenido; confirmar total de bultos."
      );
    }
  }

  datos.advertencias.push(
    "Confirmar cantidad de bultos contra la fotografia."
  );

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