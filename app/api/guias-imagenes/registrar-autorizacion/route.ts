import { NextRequest, NextResponse } from "next/server";

import { verificarSesionAdmin } from "@/lib/vipack-auth";

import { getSupabaseAdmin } from "@/lib/supabase-admin";

import {
    verificarReferenciaAutorizacion
} from "@/lib/guias-imagenes-autorizacion";

import {
    verificarIdentidadExclusiva
} from "@/lib/guias-imagenes-identidad";

import {
    detectarTipoImagen,
    hashImagen,
    guardarImagenTemporal,
    eliminarImagenTemporal
} from "@/lib/guias-imagenes-r2";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 4 * 1024 * 1024;

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

class ErrorSolicitud extends Error {

    constructor(
        public readonly status: number,
        mensaje: string
    ) {
        super(mensaje);
    }
}

function responder(
    datos: Record<string, unknown>,
    status = 200
) {

    return NextResponse.json(datos, {
        status,
        headers: {
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer"
        }
    });
}

function error(
    mensaje: string,
    status: number
) {

    return responder({
        success: false,
        error: mensaje,
        envioAutorizado: false
    }, status);
}

function leerTexto(
    valor: unknown,
    maximo: number
): string {

    if (
        typeof valor !== "string" ||
        !valor.trim() ||
        valor.trim().length > maximo ||
        /[\u0000-\u001f\u007f]/.test(valor)
    ) {
        throw new ErrorSolicitud(
            400,
            "Datos de consentimiento invalidos."
        );
    }

    return valor.trim();
}

function leerConsentimiento(request: NextRequest) {

    const encabezado = request.headers.get(
        "x-vipack-consentimiento"
    );

    if (
        !encabezado ||
        encabezado.length > 4096 ||
        !/^[A-Za-z0-9_-]+$/.test(encabezado)
    ) {
        throw new ErrorSolicitud(
            400,
            "Consentimiento requerido."
        );
    }

    let valor: unknown;

    try {

        const bytes = Buffer.from(
            encabezado,
            "base64url"
        );

        if (
            bytes.toString("base64url") !== encabezado
        ) {
            throw new Error("Codificacion invalida");
        }

        valor = JSON.parse(
            new TextDecoder("utf-8", {
                fatal: true
            }).decode(bytes)
        );

    } catch {

        throw new ErrorSolicitud(
            400,
            "Consentimiento invalido."
        );
    }

    if (
        !valor ||
        typeof valor !== "object" ||
        Array.isArray(valor)
    ) {
        throw new ErrorSolicitud(
            400,
            "Consentimiento invalido."
        );
    }

    const d = valor as Record<string, unknown>;

    const campos = [
        "consentimientoConfirmado",
        "revisionConfirmada",
        "origen",
        "evidencia"
    ];

    if (
        Object.keys(d).length !== campos.length ||
        campos.some(c => !Object.hasOwn(d, c)) ||
        d.consentimientoConfirmado !== true ||
        d.revisionConfirmada !== true
    ) {
        throw new ErrorSolicitud(
            400,
            "Se requiere consentimiento y revision explicitos."
        );
    }

    return {
        origen: leerTexto(d.origen, 100),
        evidencia: leerTexto(d.evidencia, 500)
    };
}

async function leerImagen(
    request: NextRequest
): Promise<Uint8Array> {

    const longitud = request.headers.get(
        "content-length"
    );

    if (longitud !== null) {

        if (!/^\d+$/.test(longitud)) {
            throw new ErrorSolicitud(
                400,
                "Longitud invalida."
            );
        }

        const bytes = Number(longitud);

        if (
            !Number.isSafeInteger(bytes) ||
            bytes > MAX_BYTES
        ) {
            throw new ErrorSolicitud(
                413,
                "La fotografia supera 4 MiB."
            );
        }

        if (bytes === 0) {
            throw new ErrorSolicitud(
                400,
                "Fotografia vacia."
            );
        }
    }

    if (!request.body) {
        throw new ErrorSolicitud(
            400,
            "Fotografia requerida."
        );
    }

    const lector = request.body.getReader();

    const partes: Uint8Array[] = [];

    let total = 0;

    try {

        while (true) {

            const { done, value } =
                await lector.read();

            if (done) break;

            total += value.byteLength;

            if (total > MAX_BYTES) {

                await lector.cancel().catch(() => {});

                throw new ErrorSolicitud(
                    413,
                    "La fotografia supera 4 MiB."
                );
            }

            partes.push(value);
        }

    } finally {

        lector.releaseLock();
    }

    if (
        total === 0 ||
        (
            longitud !== null &&
            total !== Number(longitud)
        )
    ) {
        throw new ErrorSolicitud(
            400,
            "Fotografia incompleta."
        );
    }

    return Buffer.concat(partes, total);
}

async function limpiarImagen(clave: string) {

    try {

        const resultado =
            await eliminarImagenTemporal(clave);

        return resultado.eliminada === true;

    } catch {

        return false;
    }
}

export async function POST(request: NextRequest) {

    if (!verificarSesionAdmin(request)) {
        return error("Sesion requerida.", 401);
    }

    if (
        request.headers.get("origin") !==
        request.nextUrl.origin
    ) {
        return error("Origen no autorizado.", 403);
    }

    if (
        process.env.VIPACK_GUIAS_AUTORIZACION_ENABLED
            !== "true" ||

        process.env.VIPACK_GUIAS_REGISTRO_ENABLED
            !== "true" ||

        process.env.VIPACK_R2_ENABLED !== "true"
    ) {
        return error(
            "Registro de autorizacion deshabilitado.",
            503
        );
    }

    const tipoDeclarado = request.headers.get(
        "content-type"
    )?.trim().toLowerCase();

    if (
        tipoDeclarado !== "image/jpeg" &&
        tipoDeclarado !== "image/png"
    ) {
        return error(
            "Solo se permiten fotografias JPG o PNG.",
            415
        );
    }

    const referencia = request.headers.get(
        "x-vipack-referencia"
    );

    if (
        !referencia ||
        referencia.length > 4096 ||
        !/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(
            referencia
        )
    ) {
        return error(
            "Referencia de autorizacion requerida.",
            400
        );
    }

    let claveTemporal: string | null = null;

    // Si la llamada SQL pudo ejecutarse, no se elimina
    // la imagen hasta conocer el resultado definitivo.
    let registroIniciado = false;

    try {

        const consentimiento =
            leerConsentimiento(request);

        let verificacion:
            Awaited<
                ReturnType<
                    typeof verificarReferenciaAutorizacion
                >
            >;

        try {

            verificacion =
                await verificarReferenciaAutorizacion(
                    referencia
                );

        } catch {

            return error(
                "Referencia invalida, vencida o modificada.",
                409
            );
        }

        const { datos, cliente } = verificacion;

        const imagen = await leerImagen(request);

        let tipoReal: string;

        try {

            tipoReal = detectarTipoImagen(imagen);

        } catch {

            return error(
                "Formato de fotografia invalido.",
                415
            );
        }

        if (tipoReal !== tipoDeclarado) {
            return error(
                "El formato declarado no coincide.",
                415
            );
        }

        if (
            hashImagen(imagen) !== datos.sha256Imagen
        ) {
            return error(
                "La fotografia no corresponde a la autorizacion.",
                409
            );
        }

        const supabase = getSupabaseAdmin();

        const existente = await supabase
            .from("notificaciones_guias_imagenes")
            .select("id")
            .eq("paqueteria", datos.paqueteria)
            .eq("rastreo", datos.rastreo)
            .limit(1);

        if (
            existente.error ||
            !Array.isArray(existente.data)
        ) {
            return error(
                "No se pudo comprobar duplicados.",
                503
            );
        }

        if (existente.data.length > 0) {
            return error(
                "Esta guia ya tiene un registro.",
                409
            );
        }

        try {

            const identidad =
                await verificarIdentidadExclusiva(
                    datos.idCliente
                );

            if (
                identidad.telefono !== cliente.telefono ||
                identidad.nombre !== cliente.nombre ||
                identidad.idCliente !== datos.idCliente
            ) {
                throw new Error("Identidad modificada");
            }

        } catch {

            return error(
                "Identidad no verificable.",
                409
            );
        }

        if (datos.expira * 1000 <= Date.now()) {
            return error(
                "Referencia vencida.",
                409
            );
        }

        const almacenada =
            await guardarImagenTemporal(imagen);

        claveTemporal = almacenada.clave;

        if (
            almacenada.sha256 !== datos.sha256Imagen ||
            almacenada.tipo !== tipoReal ||
            almacenada.bytes !== imagen.byteLength
        ) {
            throw new Error(
                "Integridad de almacenamiento incorrecta"
            );
        }

        // Revalidacion posterior a la carga de R2.
        try {

            const identidadFinal =
                await verificarIdentidadExclusiva(
                    datos.idCliente
                );

            if (
                identidadFinal.telefono !== cliente.telefono ||
                identidadFinal.nombre !== cliente.nombre ||
                identidadFinal.idCliente !== datos.idCliente ||
                datos.expira * 1000 <= Date.now()
            ) {
                throw new Error("Identidad modificada");
            }

        } catch {

            const eliminada =
                await limpiarImagen(claveTemporal);

            return responder({
                success: false,
                error: "Identidad modificada o referencia vencida.",
                imagenTemporalEliminada: eliminada,
                envioAutorizado: false
            }, 409);
        }

        registroIniciado = true;

        const resultado = await supabase.rpc(
            "registrar_autorizacion_guia_imagen",
            {
                p_id_cliente: datos.idCliente,
                p_nombre: cliente.nombre,
                p_telefono: cliente.telefono,
                p_paqueteria: datos.paqueteria,
                p_rastreo: datos.rastreo,
                p_cantidad: datos.cantidadBultos,
                p_servicio: datos.servicio,
                p_destino: datos.destino,
                p_sha256: datos.sha256Imagen,
                p_clave_imagen: claveTemporal,
                p_referencia: datos.referencia,
                p_expira: new Date(
                    datos.expira * 1000
                ).toISOString(),
                p_origen: consentimiento.origen,
                p_evidencia: consentimiento.evidencia
            }
        );

        if (resultado.error) {

            // Errores SQL explicitos de restricciones:
            // la transaccion de esta llamada fue rechazada.
            if (
                ["23505", "23514"].includes(
                    resultado.error.code
                )
            ) {

                const eliminada =
                    await limpiarImagen(claveTemporal);

                return responder({
                    success: false,
                    error:
                        resultado.error.code === "23505"
                            ? "Registro duplicado."
                            : "Autorizacion rechazada.",
                    imagenTemporalEliminada: eliminada,
                    envioAutorizado: false
                }, 409);
            }

            return responder({
                success: false,
                error: "Resultado del registro no confirmado.",
                estadoRegistro: "incierto",
                requiereConciliacion: true,
                envioAutorizado: false
            }, 503);
        }

        if (
            !Array.isArray(resultado.data) ||
            resultado.data.length !== 1
        ) {
            return responder({
                success: false,
                error: "Resultado del registro no confirmado.",
                estadoRegistro: "incierto",
                requiereConciliacion: true,
                envioAutorizado: false
            }, 503);
        }

        const fila = resultado.data[0];

        if (
            !fila ||
            typeof fila.id_notificacion !== "string" ||
            !UUID.test(fila.id_notificacion) ||
            fila.estado_notificacion !== "autorizado"
        ) {
            return responder({
                success: false,
                error: "Resultado del registro no confirmado.",
                estadoRegistro: "incierto",
                requiereConciliacion: true,
                envioAutorizado: false
            }, 503);
        }

        return responder({
            success: true,
            idNotificacion: fila.id_notificacion,
            estado: "autorizado",
            autorizacionRegistrada: true,
            consentimientoRegistrado: true,
            imagenTemporalRegistrada: true,
            envioAutorizado: false,
            whatsappEnviado: false
        }, 201);

    } catch (e) {

        if (
            claveTemporal &&
            !registroIniciado
        ) {
            await limpiarImagen(claveTemporal);
        }

        if (e instanceof ErrorSolicitud) {
            return error(e.message, e.status);
        }

        if (registroIniciado) {
            return responder({
                success: false,
                error: "Resultado del registro no confirmado.",
                estadoRegistro: "incierto",
                requiereConciliacion: true,
                envioAutorizado: false
            }, 503);
        }

        return error(
            "No fue posible completar el registro.",
            503
        );
    }
}