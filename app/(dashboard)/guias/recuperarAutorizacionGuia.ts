const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

const MAX_BYTES = 4 * 1024 * 1024;

const ESTADOS = [
    "pendiente",
    "autorizado",
    "procesando",
    "aceptado",
    "enviado",
    "entregado",
    "fallido",
    "incierto",
    "cancelado"
] as const;

export type EstadoPersistente =
    typeof ESTADOS[number];

export type EntradaConsultaPersistente = {
    idCliente: number;
    paqueteria: "paquetexpress" | "castores";
    rastreo: string;
    sha256Imagen: string;
};

export type ResultadoConsultaPersistente =
    | {
        tipo: "sin_registro";
        envioAutorizado: false;
    }
    | {
        tipo: "registro";
        idNotificacion: string;
        estado: EstadoPersistente;
        intentos: number;
        estadoImagen:
            | "eliminada"
            | "pendiente_verificacion"
            | "sin_imagen";
        requiereConciliacion: boolean;
        actualizadoEn: string;
        datosRegistrados: {
            cantidadBultos: number;
            servicio: "domicilio" | "ocurre";
            destino: string;
        };
        envioAutorizado: false;
    }
    | {
        tipo: "conflicto" | "error";
        mensaje: string;
        envioAutorizado: false;
    };

export type ResultadoRecuperacionImagen =
    | {
        tipo: "disponible";
        idNotificacion: string;
        imagenRecuperada: boolean;
        recuperaciones?: number;
        envioAutorizado: false;
    }
    | {
        tipo: "rechazado" | "incierto";
        mensaje: string;
        envioAutorizado: false;
    };

function objeto(
    valor: unknown
): Record<string, unknown> | null {

    if (
        !valor ||
        typeof valor !== "object" ||
        Array.isArray(valor)
    ) {
        return null;
    }

    return valor as Record<string, unknown>;
}

function idValido(valor: unknown): valor is number {

    return (
        typeof valor === "number" &&
        Number.isSafeInteger(valor) &&
        valor > 0
    );
}

function uuidValido(valor: unknown): valor is string {

    return (
        typeof valor === "string" &&
        UUID.test(valor)
    );
}

function shaValido(valor: unknown): valor is string {

    return (
        typeof valor === "string" &&
        /^[a-f0-9]{64}$/.test(valor)
    );
}

function estadoValido(
    valor: unknown
): valor is EstadoPersistente {

    return (
        typeof valor === "string" &&
        ESTADOS.some(estado => estado === valor)
    );
}

async function shaArchivo(
    archivo: File
): Promise<string> {

    const bytes = await archivo.arrayBuffer();

    const hash = await crypto.subtle.digest(
        "SHA-256",
        bytes
    );

    return Array.from(new Uint8Array(hash))
        .map(byte => byte.toString(16).padStart(2, "0"))
        .join("");
}

export async function consultarAutorizacionPersistente(
    entrada: EntradaConsultaPersistente
): Promise<ResultadoConsultaPersistente> {

    const error = (
        mensaje: string
    ): ResultadoConsultaPersistente => ({
        tipo: "error",
        mensaje,
        envioAutorizado: false
    });

    if (
        !idValido(entrada.idCliente) ||
        !shaValido(entrada.sha256Imagen) ||
        typeof entrada.rastreo !== "string" ||
        !(
            (
                entrada.paqueteria === "paquetexpress" &&
                /^\d{12}$/.test(entrada.rastreo)
            ) ||
            (
                entrada.paqueteria === "castores" &&
                /^\d{11}$/.test(entrada.rastreo)
            )
        )
    ) {
        return error("Datos de consulta invalidos.");
    }

    const controlador = new AbortController();

    const limite = setTimeout(
        () => controlador.abort(),
        30000
    );

    try {

        const respuesta = await fetch(
            "/api/guias-imagenes/consultar-autorizacion",
            {
                method: "POST",
                credentials: "same-origin",
                cache: "no-store",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    idCliente: entrada.idCliente,
                    paqueteria: entrada.paqueteria,
                    rastreo: entrada.rastreo,
                    sha256Imagen: entrada.sha256Imagen
                }),
                signal: controlador.signal
            }
        );

        const datos = objeto(await respuesta.json());

        if (
            !datos ||
            datos.envioAutorizado !== false
        ) {
            return error("Respuesta no verificable.");
        }

        if (
            respuesta.status === 409 &&
            datos.success === false &&
            datos.estado === "conflicto" &&
            datos.existeRegistro === true &&
            datos.requiereConciliacion === true
        ) {
            return {
                tipo: "conflicto",
                mensaje:
                    "Existe un registro incompatible. No continuar.",
                envioAutorizado: false
            };
        }

        if (
            respuesta.status !== 200 ||
            datos.success !== true
        ) {
            return error(
                "No se pudo verificar el registro anterior."
            );
        }

        if (
            datos.estado === "sin_registro" &&
            datos.existeRegistro === false &&
            datos.requiereConciliacion === false
        ) {
            return {
                tipo: "sin_registro",
                envioAutorizado: false
            };
        }

        if (
            datos.existeRegistro !== true ||
            !uuidValido(datos.idNotificacion) ||
            !estadoValido(datos.estado) ||
            (
                datos.intentos !== 0 &&
                datos.intentos !== 1
            ) ||
            (
                datos.estadoImagen !== "eliminada" &&
                datos.estadoImagen !== "pendiente_verificacion" &&
                datos.estadoImagen !== "sin_imagen"
            ) ||
            typeof datos.requiereConciliacion !== "boolean" ||
            typeof datos.actualizadoEn !== "string" ||
            !Number.isFinite(Date.parse(datos.actualizadoEn))
        ) {
            return error("Registro persistente no verificable.");
        }

        const registrados = objeto(datos.datosRegistrados);

        if (
            !registrados ||
            !idValido(registrados.cantidadBultos) ||
            registrados.cantidadBultos > 2147483647 ||
            (
                registrados.servicio !== "domicilio" &&
                registrados.servicio !== "ocurre"
            ) ||
            typeof registrados.destino !== "string" ||
            !registrados.destino.trim() ||
            registrados.destino !== registrados.destino.trim() ||
            registrados.destino.length > 250 ||
            /[\r\n]/.test(registrados.destino)
        ) {
            return error("Datos registrados no verificables.");
        }

        const requiereConciliacion =
            datos.estado === "pendiente" ||
            datos.estado === "procesando" ||
            datos.estado === "incierto";

        if (
            datos.requiereConciliacion !==
            requiereConciliacion
        ) {
            return error("Estado de conciliacion inconsistente.");
        }

        return {
            tipo: "registro",
            idNotificacion: datos.idNotificacion,
            estado: datos.estado,
            intentos: datos.intentos,
            estadoImagen: datos.estadoImagen,
            requiereConciliacion,
            actualizadoEn: datos.actualizadoEn,
            datosRegistrados: {
                cantidadBultos: registrados.cantidadBultos,
                servicio: registrados.servicio,
                destino: registrados.destino
            },
            envioAutorizado: false
        };

    } catch {

        return error(
            "Consulta interrumpida. No registrar nuevamente."
        );

    } finally {

        clearTimeout(limite);
    }
}

export async function recuperarImagenAutorizada(
    entrada: {
        archivo: File;
        idCliente: number;
        sha256Imagen: string;
        registro: ResultadoConsultaPersistente;
    }
): Promise<ResultadoRecuperacionImagen> {

    const rechazado = (
        mensaje: string
    ): ResultadoRecuperacionImagen => ({
        tipo: "rechazado",
        mensaje,
        envioAutorizado: false
    });

    const incierto = (): ResultadoRecuperacionImagen => ({
        tipo: "incierto",
        mensaje:
            "Resultado incierto. Consultar antes de continuar.",
        envioAutorizado: false
    });

    const { archivo, registro } = entrada;

    if (
        registro.tipo !== "registro" ||
        registro.estado !== "autorizado" ||
        registro.intentos !== 0 ||
        registro.requiereConciliacion ||
        registro.estadoImagen !== "pendiente_verificacion" ||
        !uuidValido(registro.idNotificacion) ||
        !idValido(entrada.idCliente) ||
        !shaValido(entrada.sha256Imagen) ||
        !archivo ||
        archivo.size <= 0 ||
        archivo.size > MAX_BYTES ||
        (
            archivo.type !== "image/jpeg" &&
            archivo.type !== "image/png"
        )
    ) {
        return rechazado(
            "La fotografia no cumple las condiciones de recuperacion."
        );
    }

    let iniciada = false;

    const controlador = new AbortController();

    const limite = setTimeout(
        () => controlador.abort(),
        90000
    );

    try {

        const hash = await shaArchivo(archivo);

        if (hash !== entrada.sha256Imagen) {
            return rechazado(
                "La fotografia no coincide con el original."
            );
        }

        if (controlador.signal.aborted) {
            return rechazado(
                "Tiempo de preparacion agotado."
            );
        }

        iniciada = true;

        const respuesta = await fetch(
            "/api/guias-imagenes/recuperar-imagen",
            {
                method: "POST",
                credentials: "same-origin",
                cache: "no-store",
                headers: {
                    "Content-Type": archivo.type,
                    "x-vipack-notificacion":
                        registro.idNotificacion,
                    "x-vipack-cliente":
                        String(entrada.idCliente)
                },
                body: archivo,
                signal: controlador.signal
            }
        );

        const datos = objeto(await respuesta.json());

        if (
            !datos ||
            datos.envioAutorizado !== false ||
            datos.whatsappEnviado !== false
        ) {
            return incierto();
        }

        if (
            respuesta.status === 200 &&
            datos.success === true &&
            datos.estado === "autorizado" &&
            datos.idNotificacion === registro.idNotificacion &&
            datos.estadoImagen === "existente" &&
            datos.requiereConciliacion === false &&
            typeof datos.imagenRecuperada === "boolean"
        ) {

            if (
                datos.imagenRecuperada &&
                !idValido(datos.recuperaciones)
            ) {
                return incierto();
            }

            return {
                tipo: "disponible",
                idNotificacion: registro.idNotificacion,
                imagenRecuperada: datos.imagenRecuperada,
                ...(idValido(datos.recuperaciones)
                    ? { recuperaciones: datos.recuperaciones }
                    : {}),
                envioAutorizado: false
            };
        }

        if (
            datos.success === false &&
            datos.requiereConciliacion === false &&
            [400, 401, 403, 404, 409, 413, 415]
                .includes(respuesta.status)
        ) {
            return rechazado(
                "Recuperacion rechazada. Verificar el registro."
            );
        }

        return incierto();

    } catch {

        return iniciada
            ? incierto()
            : rechazado("No se pudo preparar la fotografia.");

    } finally {

        clearTimeout(limite);
    }
}
export function coincidenDatosRegistrados(
    registro: ResultadoConsultaPersistente,
    actuales: {
        cantidadBultos: number | null;
        servicio: string;
        ciudad: string;
        estado: string;
    }
): boolean {

    if (
        registro.tipo !== "registro" ||
        !idValido(actuales.cantidadBultos) ||
        (
            actuales.servicio !== "domicilio" &&
            actuales.servicio !== "ocurre"
        )
    ) {
        return false;
    }

    const ciudad = actuales.ciudad.trim();
    const estado = actuales.estado.trim();

    if (!ciudad || !estado) return false;

    const destino =
        ciudad.toUpperCase() === estado.toUpperCase()
            ? ciudad
            : `${ciudad}, ${estado}`;

    return (
        registro.datosRegistrados.cantidadBultos ===
            actuales.cantidadBultos &&
        registro.datosRegistrados.servicio ===
            actuales.servicio &&
        registro.datosRegistrados.destino === destino
    );
}
