import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verificarSesionAdmin } from "@/lib/vipack-auth";

import {
  identificarClienteGuia,
  normalizarNombre,
  normalizarTelefono,
  normalizarCodigoPostal,
  type ClienteCandidato,
  type DatosIdentificacion,
} from "@/app/(dashboard)/guias/identificarClienteGuia";

import {
  generarIdentidadFirmada
} from "@/lib/guias-imagenes-identidad-firmada";

import {
  normalizarTelefonoRegistrado
} from "@/lib/guias-imagenes-cliente";

import {
  firmarDatosIdentificacion
} from "@/lib/guias-imagenes-firma-datos";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TAMANO_PAGINA = 500;
const MAXIMO_REGISTROS = 20000;
const MAXIMO_BODY = 8192;

type Fila = Record<string, unknown>;

function responder(
  datos: unknown,
  status = 200
) {
  return NextResponse.json(datos, {
    status,
    headers: {
      "Cache-Control": "no-store, private",
    },
  });
}

function errorJson(
  mensaje: string,
  status: number
) {
  return responder(
    {
      success: false,
      error: mensaje,
      envioAutorizado: false,
    },
    status
  );
}

function texto(valor: unknown): string {
  return typeof valor === "string"
    ? valor.trim()
    : "";
}

function obtenerId(valor: unknown): number | null {
  if (
    typeof valor !== "number" &&
    typeof valor !== "string"
  ) {
    return null;
  }

  const id = Number(valor);

  return Number.isSafeInteger(id) && id > 0
    ? id
    : null;
}

function validarEntrada(
  entrada: unknown
): DatosIdentificacion | null {
  if (
    !entrada ||
    typeof entrada !== "object" ||
    Array.isArray(entrada)
  ) {
    return null;
  }

  const datos = entrada as Fila;

  const limites = {
    destinatario: 200,
    telefono: 30,
    direccion: 300,
    colonia: 150,
    codigoPostal: 10,
    ciudad: 150,
    estado: 100,
  } as const;

  for (const campo of Object.keys(limites)) {
    const clave = campo as keyof typeof limites;
    const valor = datos[clave];

    if (valor === undefined || valor === null) {
      continue;
    }

    if (
      typeof valor !== "string" ||
      valor.length > limites[clave]
    ) {
      return null;
    }
  }

  const resultado: DatosIdentificacion = {
    destinatario: texto(datos.destinatario),
    telefono: texto(datos.telefono),
    direccion: texto(datos.direccion),
    colonia: texto(datos.colonia),
    codigoPostal: texto(datos.codigoPostal),
    ciudad: texto(datos.ciudad),
    estado: texto(datos.estado),
  };

  if (
    resultado.telefono &&
    !normalizarTelefono(resultado.telefono)
  ) {
    return null;
  }

  if (
    resultado.codigoPostal &&
    !normalizarCodigoPostal(resultado.codigoPostal)
  ) {
    return null;
  }

  if (
    !normalizarNombre(resultado.destinatario) &&
    !normalizarTelefono(resultado.telefono)
  ) {
    return null;
  }

  return resultado;
}

function supabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error("Configuracion incompleta");
  }

  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

async function leerCatalogo(
  supabase: ReturnType<typeof supabaseAdmin>,
  tabla: string,
  columnas: string
): Promise<Fila[]> {
  const filas: Fila[] = [];

  let totalEsperado: number | null = null;

  for (
    let inicio = 0;
    inicio <= MAXIMO_REGISTROS;
    inicio += TAMANO_PAGINA
  ) {
    const { data, error, count } = await supabase
      .from(tabla)
      .select(columnas, { count: "exact" })
      .order("id_cliente", { ascending: true })
      .range(
        inicio,
        inicio + TAMANO_PAGINA - 1
      );

    if (error || count === null) {
      throw new Error("Catalogo no disponible");
    }

    if (count > MAXIMO_REGISTROS) {
      throw new Error("Catalogo excede limite seguro");
    }

    if (totalEsperado === null) {
      totalEsperado = count;
    } else if (totalEsperado !== count) {
      throw new Error("Catalogo cambio durante consulta");
    }

    const pagina = (data ?? []) as unknown as Fila[];

    filas.push(...pagina);

    if (filas.length === totalEsperado) {
      return filas;
    }

    if (
      filas.length > totalEsperado ||
      pagina.length !== TAMANO_PAGINA
    ) {
      throw new Error("Catalogo incompleto");
    }
  }

  throw new Error("Paginacion incompleta");
}

function prepararClientes(
  clientes: Fila[],
  domicilios: Fila[]
): ClienteCandidato[] {
  const direcciones = new Map<number, Fila>();

  for (const domicilio of domicilios) {
    const id = obtenerId(domicilio.id_cliente);

    if (id === null) {
      throw new Error("Domicilio con ID invalido");
    }

    if (direcciones.has(id)) {
      throw new Error("Domicilios duplicados");
    }

    direcciones.set(id, domicilio);
  }

  return clientes.map((cliente) => {
    const id = obtenerId(cliente.id_cliente);

    if (id === null) {
      throw new Error("Cliente con ID invalido");
    }

    const domicilio = direcciones.get(id);

    const calle = texto(domicilio?.calle);
    const exterior = texto(domicilio?.numero_exterior);
    const interior = texto(domicilio?.numero_interior);

    const direccion = [
      calle,
      exterior,
      interior ? `INT ${interior}` : "",
    ]
      .filter(Boolean)
      .join(" ");

    return {
      idCliente: id,
      nombre: texto(cliente.nombre),
      telefono: texto(cliente.telefono_whatsapp),
      activo: cliente.activo === true,
      direccion,
      colonia: texto(domicilio?.colonia),
      codigoPostal: texto(domicilio?.codigo_postal),
      ciudad: texto(domicilio?.ciudad),
      estado: texto(domicilio?.estado),
    };
  });
}

export async function POST(
  request: NextRequest
) {
  if (!verificarSesionAdmin(request)) {
    return errorJson("Sesion no autorizada", 401);
  }

  const origen = request.headers.get("origin");

  if (
    origen &&
    origen !== request.nextUrl.origin
  ) {
    return errorJson("Origen no permitido", 403);
  }

  if (
    process.env.VIPACK_GUIAS_IMAGENES_BUSQUEDA !== "true"
  ) {
    return errorJson(
      "Busqueda de clientes deshabilitada",
      503
    );
  }

  try {
    const contentType =
      request.headers.get("content-type") ?? "";

    if (
      !contentType.toLowerCase().startsWith(
        "application/json"
      )
    ) {
      return errorJson("Formato no permitido", 415);
    }

    const longitud = Number(
      request.headers.get("content-length") ?? "0"
    );

    if (
      !Number.isFinite(longitud) ||
      longitud < 0 ||
      longitud > MAXIMO_BODY
    ) {
      return errorJson("Solicitud demasiado grande", 413);
    }

    const cuerpo = await request.text();

    if (
      Buffer.byteLength(cuerpo, "utf8") > MAXIMO_BODY
    ) {
      return errorJson("Solicitud demasiado grande", 413);
    }

    let entrada: unknown;

    try {
      entrada = JSON.parse(cuerpo);
    } catch {
      return errorJson("JSON invalido", 400);
    }

    const guia = validarEntrada(entrada);

    if (!guia) {
      return errorJson(
        "Datos de identificacion invalidos",
        400
      );
    }

    const supabase = supabaseAdmin();

    const [clientes, domicilios] = await Promise.all([
      leerCatalogo(
        supabase,
        "clientes_inventario",
        "id_cliente,nombre,telefono_whatsapp,activo"
      ),
      leerCatalogo(
        supabase,
        "remisiones_direcciones",
        "id_cliente,calle,numero_exterior,numero_interior,colonia,codigo_postal,ciudad,estado"
      ),
    ]);

    const catalogo = prepararClientes(
      clientes,
      domicilios
    );

    const resultado = identificarClienteGuia(
      guia,
      catalogo
    );

    const candidatos = resultado.candidatos
      .slice(0, 20)
      .map((item) => {
        const telefono = normalizarTelefono(
          item.cliente.telefono
        );

        return {
          idCliente: item.cliente.idCliente,
          nombre: item.cliente.nombre,
          telefonoParcial: telefono
            ? `******${telefono.slice(-4)}`
            : "",
          activo: item.cliente.activo,
          puntuacion: item.puntuacion,
          nivel: item.nivel,
          motivos: item.motivos,
          conflictos: item.conflictos,
        };
      });

    const firmaGuia = firmarDatosIdentificacion(guia);

    const identidadHabilitada =
      process.env.VIPACK_GUIAS_AUTORIZACION_ENABLED === "true";

    const candidatosFirmados = candidatos.map(candidato => {

      const registro = catalogo.find(
        c => c.idCliente === candidato.idCliente
      );

      const telefono = normalizarTelefonoRegistrado(
        registro?.telefono
      );

      const coincidenciasTelefono = telefono
        ? catalogo.filter(
            c => normalizarTelefonoRegistrado(c.telefono) === telefono
          ).length
        : 0;

      const coincidenciasId = catalogo.filter(
        c => c.idCliente === candidato.idCliente
      ).length;

      const elegible =
        identidadHabilitada &&
        resultado.candidatos.length <= 20 &&
        registro &&
        registro.activo &&
        telefono &&
        coincidenciasTelefono === 1 &&
        coincidenciasId === 1 &&
        candidato.conflictos.length === 0 &&
        (
          (
            resultado.estado === "coincidencia_alta" &&
            resultado.sugeridoId === candidato.idCliente
          ) ||
          (
            resultado.estado === "revision_manual" &&
            normalizarNombre(guia.destinatario) ===
              normalizarNombre(registro.nombre)
          )
        );

      if (!elegible || !registro || !telefono) {
        return {
          ...candidato,
          identidadFirmada: null,
          identidadExpiraEn: null
        };
      }

      const identidad = generarIdentidadFirmada(
        {
          idCliente: registro.idCliente,
          nombre: registro.nombre,
          telefono,
          telefonoParcial: `******${telefono.slice(-4)}`
        },
        firmaGuia
      );

      return {
        ...candidato,
        identidadFirmada: identidad.token,
        identidadExpiraEn: identidad.expiraEn
      };
    });

    return responder({
      success: true,
      estado: resultado.estado,
      sugeridoId: resultado.sugeridoId,
      candidatos: candidatosFirmados,
      totalCandidatos: resultado.candidatos.length,
      resultadosRecortados:
        resultado.candidatos.length > candidatos.length,
      requiereConfirmacion: true,
      envioAutorizado: false,
    });

  } catch {
    console.error(
      "[GUIAS-IMAGENES] Error de identificacion"
    );

    return errorJson(
      "No se pudo verificar el catalogo de clientes",
      503
    );
  }
}