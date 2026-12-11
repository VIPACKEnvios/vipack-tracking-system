import { NextRequest, NextResponse } from "next/server";

import { verificarSesionAdmin } from "@/lib/vipack-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { verificarIdentidadExclusiva } from "@/lib/guias-imagenes-identidad";

import {
    hashImagen,
    detectarTipoImagen,
    guardarImagenTemporal,
    eliminarImagenTemporal,
    verificarExistenciaImagenTemporal
} from "@/lib/guias-imagenes-r2";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 4 * 1024 * 1024;

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

function responder(
    datos: Record<string, unknown>,
    status = 200
) {

    return NextResponse.json(
        {
            ...datos,
            envioAutorizado: false,
            whatsappEnviado: false
        },
        {
            status,
            headers: {
                "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff",
                "Referrer-Policy": "no-referrer"
            }
        }
    );
}

function error(
    mensaje: string,
    status: number,
    incierto = false
) {

    return responder({
        success: false,
        error: mensaje,
        requiereConciliacion: incierto
    }, status);
}

async function leerImagen(
    request: NextRequest
): Promise<Uint8Array> {

    if (!request.body) {
        throw new Error("Imagen ausente");
    }

    const reader = request.body.getReader();

    const partes: Uint8Array[] = [];

    let total = 0;

    try {

        while (true) {

            const { done, value } =
                await reader.read();

            if (done) break;

            total += value.byteLength;

            if (total > MAX_BYTES) {

                await reader.cancel();

                throw new Error("Imagen excesiva");
            }

            partes.push(value);
        }

        if (total === 0) {
            throw new Error("Imagen vacia");
        }

        return Buffer.concat(partes);

    } finally {

        reader.releaseLock();
    }
}

export async function POST(
    request: NextRequest
) {

    if (!verificarSesionAdmin(request)) {
        return error("Sesion requerida.", 401);
    }

    if (
        request.headers.get("origin") !==
        request.nextUrl.origin
    ) {
        return error("Origen no permitido.", 403);
    }

    if (
        process.env.VIPACK_GUIAS_RECUPERACION_ENABLED !== "true" ||
        process.env.VIPACK_GUIAS_CONSULTA_ENABLED !== "true" ||
        process.env.VIPACK_R2_ENABLED !== "true"
    ) {
        return error("Recuperacion desactivada.", 503);
    }

    const idNotificacion =
        request.headers.get("x-vipack-notificacion");

    const idClienteTexto =
        request.headers.get("x-vipack-cliente");

    const idCliente = Number(idClienteTexto);

    if (
        !idNotificacion ||
        !UUID.test(idNotificacion) ||
        !idClienteTexto ||
        !/^[1-9]\d*$/.test(idClienteTexto) ||
        !Number.isSafeInteger(idCliente)
    ) {
        return error("Referencia invalida.", 400);
    }

    const tipo = request.headers
        .get("content-type")
        ?.trim()
        .toLowerCase();

    if (
        tipo !== "image/jpeg" &&
        tipo !== "image/png"
    ) {
        return error("Formato no permitido.", 415);
    }

    const longitud =
        request.headers.get("content-length");

    if (
        longitud !== null &&
        (
            !/^\d+$/.test(longitud) ||
            Number(longitud) <= 0 ||
            Number(longitud) > MAX_BYTES
        )
    ) {
        return error("Tamano de imagen invalido.", 413);
    }

    let imagen: Uint8Array;

    try {

        imagen = await leerImagen(request);

    } catch {

        return error(
            "Imagen vacia o superior a 4 MiB.",
            400
        );
    }

    if (
        longitud !== null &&
        Number(longitud) !== imagen.byteLength
    ) {
        return error("Longitud incorrecta.", 400);
    }

    let sha256: string;

    try {

        if (detectarTipoImagen(imagen) !== tipo) {
            return error("Contenido de imagen invalido.", 415);
        }

        sha256 = hashImagen(imagen);

    } catch {

        return error("Imagen invalida.", 415);
    }

    let claveNueva: string | null = null;

    let actualizacionIniciada = false;

    const limpiarNueva = async () => {

        if (!claveNueva) return;

        try {

            await eliminarImagenTemporal(claveNueva);

            claveNueva = null;

        } catch {

            // El ciclo de vida de R2 limita
            // la permanencia del objeto residual.
        }
    };

    try {

        const cliente =
            await verificarIdentidadExclusiva(idCliente);

        const supabase = getSupabaseAdmin();

        const { data, error: errorBD } =
            await supabase
                .from("notificaciones_guias_imagenes")
                .select("id,id_cliente,nombre_cliente_autorizado,telefono_destino,sha256_imagen,estado,intentos,fecha_reserva,twilio_sid,clave_imagen_temporal,imagen_eliminada_en,referencia_autorizacion,fecha_autorizacion,recuperaciones_imagen")
                .eq("id", idNotificacion)
                .limit(2);

        if (
            errorBD ||
            !Array.isArray(data) ||
            data.length > 1
        ) {
            return error("Registro no verificable.", 503);
        }

        if (data.length === 0) {
            return error("Registro no disponible.", 404);
        }

        const registro = data[0];

        if (
            registro.id !== idNotificacion ||
            Number(registro.id_cliente) !== idCliente ||
            registro.nombre_cliente_autorizado !== cliente.nombre ||
            registro.telefono_destino !== cliente.telefono ||
            registro.sha256_imagen !== sha256 ||
            registro.estado !== "autorizado" ||
            registro.intentos !== 0 ||
            registro.fecha_reserva !== null ||
            registro.twilio_sid !== null ||
            registro.imagen_eliminada_en !== null ||
            !registro.referencia_autorizacion ||
            !registro.fecha_autorizacion ||
            typeof registro.clave_imagen_temporal !== "string"
        ) {
            return error(
                "La recuperacion no cumple las condiciones.",
                409
            );
        }

        const claveAnterior =
            registro.clave_imagen_temporal;

        const existencia =
            await verificarExistenciaImagenTemporal(
                claveAnterior
            );

        if (existencia === "existente") {

            return responder({
                success: true,
                estado: "autorizado",
                idNotificacion,
                imagenRecuperada: false,
                estadoImagen: "existente",
                requiereConciliacion: false
            });
        }

        if (existencia !== "ausente") {
            return error(
                "No se pudo confirmar la ausencia de la imagen.",
                503
            );
        }

        const almacenada =
            await guardarImagenTemporal(imagen);

        claveNueva = almacenada.clave;

        if (
            almacenada.sha256 !== sha256 ||
            almacenada.tipo !== tipo ||
            almacenada.bytes !== imagen.byteLength ||
            claveNueva === claveAnterior
        ) {

            if (claveNueva !== claveAnterior) {
                await limpiarNueva();
            }

            return error(
                "Integridad multimedia no verificable.",
                503
            );
        }

        const clienteActual =
            await verificarIdentidadExclusiva(idCliente);

        if (
            clienteActual.nombre !== cliente.nombre ||
            clienteActual.telefono !== cliente.telefono
        ) {

            await limpiarNueva();

            return error(
                "La identidad del cliente cambio.",
                409
            );
        }

        actualizacionIniciada = true;

        const resultado = await supabase.rpc(
            "recuperar_imagen_guia_autorizada",
            {
                p_id: idNotificacion,
                p_id_cliente: idCliente,
                p_telefono: clienteActual.telefono,
                p_sha256: sha256,
                p_clave_anterior: claveAnterior,
                p_clave_nueva: claveNueva
            }
        );

        if (resultado.error) {

            if (
                ["23505", "23514"].includes(
                    resultado.error.code
                )
            ) {

                await limpiarNueva();

                return error(
                    "Recuperacion rechazada.",
                    409
                );
            }

            return error(
                "Resultado incierto. Consultar antes de reintentar.",
                503,
                true
            );
        }

        if (
            Array.isArray(resultado.data) &&
            resultado.data.length === 0
        ) {

            await limpiarNueva();

            return error(
                "El registro cambio durante la recuperacion.",
                409
            );
        }

        if (
            !Array.isArray(resultado.data) ||
            resultado.data.length !== 1 ||
            resultado.data[0].id_notificacion !== idNotificacion ||
            !Number.isSafeInteger(resultado.data[0].recuperaciones) ||
            resultado.data[0].recuperaciones <= 0
        ) {

            return error(
                "Resultado incierto. Requiere conciliacion.",
                503,
                true
            );
        }

        return responder({
            success: true,
            idNotificacion,
            estado: "autorizado",
            imagenRecuperada: true,
            estadoImagen: "existente",
            recuperaciones:
                resultado.data[0].recuperaciones,
            requiereConciliacion: false
        });

    } catch {

        if (!actualizacionIniciada) {

            await limpiarNueva();

            return error(
                "No se pudo recuperar la imagen.",
                503
            );
        }

        return error(
            "Resultado incierto. No reintentar automaticamente.",
            503,
            true
        );
    }
}