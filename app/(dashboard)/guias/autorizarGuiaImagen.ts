import { prepararIdentificacion } from "./buscarClienteGuia";
import type { DatosGuia } from "./extraerDatosGuias";

export type EntradaAutorizacionGuia = {
    archivo: File;
    huella: string;
    datos: DatosGuia;
    cliente: {
        idCliente: number;
        nombre: string;
        telefonoParcial: string;
        identidadFirmada: string;
        identidadExpiraEn: string;
    };
    consentimiento: {
        consentimientoConfirmado: boolean;
        revisionConfirmada: boolean;
        origen: string;
        evidencia: string;
    };
};

export type ResultadoAutorizacionGuia =
    | {
        estado: "autorizado";
        idNotificacion: string;
        envioAutorizado: false;
    }
    | {
        estado: "rechazado" | "incierto";
        mensaje: string;
        envioAutorizado: false;
    };

const TOKEN =
    /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/;

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

function objeto(
    valor: unknown
): valor is Record<string, unknown> {
    return Boolean(
        valor &&
        typeof valor === "object" &&
        !Array.isArray(valor)
    );
}

function base64url(texto: string): string {

    const bytes = new TextEncoder().encode(texto);

    return btoa(
        Array.from(
            bytes,
            byte => String.fromCharCode(byte)
        ).join("")
    )
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
}

function rechazo(
    mensaje: string
): ResultadoAutorizacionGuia {

    return {
        estado: "rechazado",
        mensaje,
        envioAutorizado: false
    };
}

function incierto(): ResultadoAutorizacionGuia {

    return {
        estado: "incierto",
        mensaje:
            "No se pudo confirmar el registro. " +
            "No reintentes hasta conciliar su estado.",
        envioAutorizado: false
    };
}

async function leerRespuesta(
    respuesta: Response
): Promise<Record<string, unknown> | null> {

    try {

        const valor: unknown =
            await respuesta.json();

        return objeto(valor) ? valor : null;

    } catch {

        return null;
    }
}

export async function autorizarGuiaImagen(
    entrada: EntradaAutorizacionGuia
): Promise<ResultadoAutorizacionGuia> {

    const {
        archivo,
        huella,
        datos,
        cliente,
        consentimiento
    } = entrada;

    if (
        !["image/jpeg", "image/png"].includes(archivo.type) ||
        archivo.size === 0 ||
        archivo.size > 4 * 1024 * 1024
    ) {
        return rechazo(
            "Selecciona una fotografia JPG o PNG de hasta 4 MiB."
        );
    }

    if (
        !Number.isSafeInteger(cliente.idCliente) ||
        cliente.idCliente <= 0 ||
        !cliente.nombre.trim() ||
        !/^\*{6}\d{4}$/.test(cliente.telefonoParcial) ||
        !TOKEN.test(cliente.identidadFirmada) ||
        cliente.identidadFirmada.length > 4096
    ) {
        return rechazo("Identidad del cliente invalida.");
    }

    const vencimiento = Date.parse(
        cliente.identidadExpiraEn
    );

    if (
        !Number.isFinite(vencimiento) ||
        vencimiento <= Date.now() ||
        vencimiento > Date.now() + 600000
    ) {
        return rechazo(
            "Identidad vencida. Identifica nuevamente al cliente."
        );
    }

    const origen = consentimiento.origen.trim();
    const evidencia = consentimiento.evidencia.trim();

    if (
        consentimiento.consentimientoConfirmado !== true ||
        consentimiento.revisionConfirmada !== true ||
        !origen ||
        origen.length > 100 ||
        !evidencia ||
        evidencia.length > 500 ||
        /[\u0000-\u001f\u007f]/.test(origen) ||
        /[\u0000-\u001f\u007f]/.test(evidencia)
    ) {
        return rechazo(
            "Confirma la revision y el consentimiento real."
        );
    }

    const paqueteria =
        datos.paqueteria === "Paquetexpress"
            ? "paquetexpress"
            : datos.paqueteria === "Castores"
                ? "castores"
                : null;

    const rastreo = datos.rastreo.trim();
    const cantidad = datos.cantidadCajas;
    const servicio = datos.servicio;

    if (
        !paqueteria ||
        !(paqueteria === "paquetexpress"
            ? /^\d{12}$/
            : /^\d{11}$/).test(rastreo) ||
        typeof cantidad !== "number" ||
        !Number.isSafeInteger(cantidad) ||
        cantidad <= 0 ||
        cantidad > 2147483647 ||
        !["domicilio", "ocurre"].includes(servicio)
    ) {
        return rechazo(
            "Revisa paqueteria, rastreo, cantidad y servicio."
        );
    }

    const ciudad = datos.ciudad.trim();
    const estado = datos.estado.trim();

    if (!ciudad || !estado) {
        return rechazo("Destino incompleto.");
    }

    const destino =
        ciudad.toLowerCase() === estado.toLowerCase()
            ? ciudad
            : `${ciudad}, ${estado}`;

    if (
        destino.length > 250 ||
        /[\r\n]/.test(destino)
    ) {
        return rechazo("Destino invalido.");
    }

    let registroIniciado = false;

    const controlador = new AbortController();

    const temporizador = setTimeout(
        () => controlador.abort(),
        90000
    );

    try {

        const digest = await crypto.subtle.digest(
            "SHA-256",
            await archivo.arrayBuffer()
        );

        const sha256 = Array.from(
            new Uint8Array(digest),
            byte => byte.toString(16).padStart(2, "0")
        ).join("");

        if (
            !/^[a-f0-9]{64}$/.test(huella) ||
            sha256 !== huella
        ) {
            return rechazo(
                "La fotografia original no coincide."
            );
        }

        const preparacion = await fetch(
            "/api/guias-imagenes/preparar-autorizacion",
            {
                method: "POST",
                credentials: "same-origin",
                cache: "no-store",
                signal: controlador.signal,
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    idCliente: cliente.idCliente,
                    nombreConfirmado: cliente.nombre,
                    telefonoParcial: cliente.telefonoParcial,
                    identidadFirmada: cliente.identidadFirmada,
                    datosIdentificacion:
                        prepararIdentificacion(datos),
                    paqueteria,
                    rastreo,
                    sha256Imagen: sha256,
                    cantidadBultos: cantidad,
                    servicio,
                    destino
                })
            }
        );

        const preparada =
            await leerRespuesta(preparacion);

        if (
            !preparacion.ok ||
            !preparada ||
            preparada.success !== true ||
            preparada.envioAutorizado !== false ||
            preparada.autorizacionRegistrada !== false ||
            preparada.requiereConsentimiento !== true ||
            preparada.requiereVerificacionIdentidad !== true ||
            !objeto(preparada.cliente) ||
            preparada.cliente.idCliente !== cliente.idCliente ||
            preparada.cliente.nombre !== cliente.nombre ||
            preparada.cliente.telefonoParcial !==
                cliente.telefonoParcial ||
            typeof preparada.referenciaAutorizacion !== "string" ||
            preparada.referenciaAutorizacion.length > 4096 ||
            !TOKEN.test(preparada.referenciaAutorizacion) ||
            typeof preparada.expiraEn !== "string"
        ) {
            return rechazo(
                "No se pudo preparar la autorizacion. " +
                "Verifica la identidad y disponibilidad del servicio."
            );
        }

        const expira = Date.parse(preparada.expiraEn);

        if (
            !Number.isFinite(expira) ||
            expira <= Date.now() ||
            expira > Date.now() + 600000
        ) {
            return rechazo(
                "Referencia de autorizacion vencida o invalida."
            );
        }

        const encabezado = base64url(
            JSON.stringify({
                consentimientoConfirmado: true,
                revisionConfirmada: true,
                origen,
                evidencia
            })
        );

        if (encabezado.length > 4096) {
            return rechazo(
                "La evidencia supera el limite permitido."
            );
        }

        registroIniciado = true;

        const registro = await fetch(
            "/api/guias-imagenes/registrar-autorizacion",
            {
                method: "POST",
                credentials: "same-origin",
                cache: "no-store",
                signal: controlador.signal,
                headers: {
                    "Content-Type": archivo.type,
                    "x-vipack-referencia":
                        preparada.referenciaAutorizacion,
                    "x-vipack-consentimiento": encabezado
                },
                body: archivo
            }
        );

        const resultado = await leerRespuesta(registro);

        if (
            registro.status === 201 &&
            resultado &&
            resultado.success === true &&
            resultado.estado === "autorizado" &&
            resultado.autorizacionRegistrada === true &&
            resultado.consentimientoRegistrado === true &&
            resultado.imagenTemporalRegistrada === true &&
            resultado.envioAutorizado === false &&
            resultado.whatsappEnviado === false &&
            typeof resultado.idNotificacion === "string" &&
            UUID.test(resultado.idNotificacion)
        ) {
            return {
                estado: "autorizado",
                idNotificacion: resultado.idNotificacion,
                envioAutorizado: false
            };
        }

        if (
            resultado?.requiereConciliacion === true ||
            resultado?.estadoRegistro === "incierto" ||
            registro.status >= 500 ||
            registro.ok ||
            !resultado
        ) {
            return incierto();
        }

        if (
            [400, 401, 403, 409, 413, 415].includes(
                registro.status
            ) &&
            resultado.success === false &&
            resultado.envioAutorizado === false
        ) {
            return rechazo(
                "Registro rechazado. Revisa la guia, " +
                "la identidad o si existe una autorizacion previa."
            );
        }

        return incierto();

    } catch {

        return registroIniciado
            ? incierto()
            : rechazo(
                "No se pudo preparar la autorizacion."
            );

    } finally {

        clearTimeout(temporizador);
    }
}