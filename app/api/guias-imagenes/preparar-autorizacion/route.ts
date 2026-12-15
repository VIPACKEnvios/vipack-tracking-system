import { NextRequest, NextResponse } from "next/server";
import { createHmac, randomUUID } from "node:crypto";

import { verificarSesionAdmin } from "@/lib/vipack-auth";

import {
    obtenerClienteGuiaVerificado
} from "@/lib/guias-imagenes-cliente";

import {
    verificarIdentidadFirmada
} from "@/lib/guias-imagenes-identidad-firmada";

import {
    firmarDatosIdentificacion
} from "@/lib/guias-imagenes-firma-datos";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 16384;
const VIGENCIA_SEGUNDOS = 600;

function responder(
    datos: Record<string, unknown>,
    status = 200
) {
    return NextResponse.json(
        {
            ...datos,
            envioAutorizado: false
        },
        {
            status,
            headers: {
                "Cache-Control": "no-store, private"
            }
        }
    );
}

function errorJson(
    mensaje: string,
    status: number
) {
    return responder(
        {
            success: false,
            error: mensaje
        },
        status
    );
}

export async function POST(
    request: NextRequest
) {

    if (!verificarSesionAdmin(request)) {
        return errorJson(
            "Sesion no autorizada",
            401
        );
    }

    if (
        request.headers.get("origin") !==
        request.nextUrl.origin
    ) {
        return errorJson(
            "Origen no permitido",
            403
        );
    }

    if (
        process.env.VIPACK_GUIAS_AUTORIZACION_ENABLED
            !== "true"
    ) {
        return errorJson(
            "Autorizacion deshabilitada",
            503
        );
    }

    const secreto =
        process.env.VIPACK_GUIAS_AUTORIZACION_SECRET;

    if (
        !secreto ||
        Buffer.byteLength(secreto, "utf8") < 32
    ) {
        return errorJson(
            "Configuracion no disponible",
            503
        );
    }

    const tipo = (
        request.headers.get("content-type") ?? ""
    ).split(";")[0].trim().toLowerCase();

    if (tipo !== "application/json") {
        return errorJson(
            "Formato no permitido",
            415
        );
    }

    const longitud = Number(
        request.headers.get("content-length") ?? "0"
    );

    if (
        !Number.isSafeInteger(longitud) ||
        longitud < 0 ||
        longitud > MAX_BODY
    ) {
        return errorJson(
            "Solicitud demasiado grande",
            413
        );
    }

    try {

        if (!request.body) {
            return errorJson("Solicitud vacia", 400);
        }

        const lector = request.body.getReader();
        const partes: Uint8Array[] = [];

        let bytes = 0;

        try {
            while (true) {
                const resultado = await lector.read();

                if (resultado.done) break;

                bytes += resultado.value.byteLength;

                if (bytes > MAX_BODY) {
                    await lector.cancel();

                    return errorJson(
                        "Solicitud demasiado grande",
                        413
                    );
                }

                partes.push(resultado.value);
            }
        } finally {
            lector.releaseLock();
        }

        let entrada: unknown;

        try {
            entrada = JSON.parse(
                Buffer.concat(partes).toString("utf8")
            );
        } catch {
            return errorJson("JSON invalido", 400);
        }

        if (
            !entrada ||
            typeof entrada !== "object" ||
            Array.isArray(entrada)
        ) {
            return errorJson("Datos invalidos", 400);
        }

        const datos = entrada as Record<string, unknown>;

        const camposPermitidos = new Set([
            "idCliente",
            "nombreConfirmado",
            "identidadFirmada",
            "datosIdentificacion",
            "telefonoParcial",
            "paqueteria",
            "rastreo",
            "sha256Imagen",
            "cantidadBultos",
            "servicio",
            "destino"
        ]);

        if (
            Object.keys(datos).some(
                campo => !camposPermitidos.has(campo)
            )
        ) {
            return errorJson(
                "Campos no permitidos",
                400
            );
        }

        const {
            idCliente,
            nombreConfirmado,
            identidadFirmada,
            datosIdentificacion,
            telefonoParcial,
            paqueteria,
            rastreo,
            sha256Imagen,
            cantidadBultos,
            servicio,
            destino
        } = datos;

        if (
            typeof idCliente !== "number" ||
            !Number.isSafeInteger(idCliente) ||
            idCliente <= 0 ||

            typeof nombreConfirmado !== "string" ||
            !nombreConfirmado.trim() ||
            nombreConfirmado.length > 200 ||

            typeof telefonoParcial !== "string" ||
            !/^\*{6}\d{4}$/.test(telefonoParcial) ||

            typeof rastreo !== "string" ||

            typeof sha256Imagen !== "string" ||
            !/^[a-f0-9]{64}$/.test(sha256Imagen) ||

            typeof cantidadBultos !== "number" ||
            !Number.isSafeInteger(cantidadBultos) ||
            cantidadBultos <= 0 ||
            cantidadBultos > 2147483647 ||

            (servicio !== "domicilio" &&
             servicio !== "ocurre") ||

            typeof destino !== "string" ||
            !destino.trim() ||
            destino.length > 250 ||
            /[\r\n]/.test(destino)
        ) {
            return errorJson(
                "Datos de guia invalidos",
                400
            );
        }

        const rastreoValido =
            (
                paqueteria === "paquetexpress" &&
                /^\d{12}$/.test(rastreo)
            ) ||
            (
                paqueteria === "castores" &&
                /^\d{11}$/.test(rastreo)
            );

        if (!rastreoValido) {
            return errorJson(
                "Paqueteria o rastreo invalido",
                400
            );
        }

        if (
            typeof identidadFirmada !== "string" ||
            !identidadFirmada ||
            identidadFirmada.length > 4096
        ) {
            return errorJson(
                "Identidad firmada requerida",
                400
            );
        }

        let cliente: Awaited<
            ReturnType<typeof obtenerClienteGuiaVerificado>
        >;

        try {

            const firmaGuia =
                firmarDatosIdentificacion(
                    datosIdentificacion
                );

            const identidad =
                await verificarIdentidadFirmada(
                    identidadFirmada,
                    idCliente,
                    firmaGuia
                );

            cliente = identidad.cliente;

        } catch {

            return errorJson(
                "Identidad vencida, modificada o no verificable. Vuelve a identificar al cliente.",
                409
            );
        }

        if (
            cliente.nombre !== nombreConfirmado.trim() ||
            cliente.telefonoParcial !== telefonoParcial
        ) {
            return errorJson(
                "Los datos del cliente cambiaron. Vuelve a identificarlo.",
                409
            );
        }

        const expira =
            Math.floor(Date.now() / 1000) +
            VIGENCIA_SEGUNDOS;

        const referencia = randomUUID();

        const datosFirmados = {
            version: 1,
            referencia,
            expira,
            idCliente: cliente.idCliente,
            nombre: cliente.nombre,
            paqueteria,
            rastreo,
            sha256Imagen,
            cantidadBultos,
            servicio,
            destino: destino.trim()
        };

        const payload = Buffer.from(
            JSON.stringify(datosFirmados),
            "utf8"
        ).toString("base64url");

        const firma = createHmac(
            "sha256",
            secreto
        ).update(
            JSON.stringify([
                "vipack-guias-autorizacion:v1",
                payload,
                cliente.telefono
            ])
        ).digest("base64url");

        return responder({
            success: true,
            cliente: {
                idCliente: cliente.idCliente,
                nombre: cliente.nombre,
                telefonoParcial: cliente.telefonoParcial
            },
            referenciaAutorizacion:
                `v1.${payload}.${firma}`,
            expiraEn: new Date(
                expira * 1000
            ).toISOString(),
            requiereRevisionAdministrativa: true,
            requiereVerificacionIdentidad: true,
            autorizacionRegistrada: false
        });

    } catch {

        return errorJson(
            "No se pudo verificar el cliente registrado",
            503
        );

    }
}