import { NextRequest, NextResponse } from "next/server";

import { verificarSesionAdmin } from "@/lib/vipack-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import {
    verificarIdentidadExclusiva
} from "@/lib/guias-imagenes-identidad";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 2048;

const ESTADOS = new Set([
    "pendiente",
    "autorizado",
    "procesando",
    "aceptado",
    "enviado",
    "entregado",
    "fallido",
    "incierto",
    "cancelado"
]);

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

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
                "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff",
                "Referrer-Policy": "no-referrer"
            }
        }
    );
}

function error(
    mensaje: string,
    status: number
) {
    return responder({
        success: false,
        error: mensaje
    }, status);
}

async function leerEntrada(
    request: NextRequest
): Promise<unknown> {

    if (!request.body) {
        throw new Error("Cuerpo ausente");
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
                throw new Error("Cuerpo excesivo");
            }

            partes.push(value);
        }

        const bytes = Buffer.concat(partes);

        return JSON.parse(
            new TextDecoder(
                "utf-8",
                { fatal: true }
            ).decode(bytes)
        );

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
        process.env.VIPACK_GUIAS_CONSULTA_ENABLED !== "true"
    ) {
        return error("Consulta desactivada.", 503);
    }

    const tipo = request.headers
        .get("content-type")
        ?.split(";")[0]
        .trim()
        .toLowerCase();

    if (tipo !== "application/json") {
        return error("Formato no permitido.", 415);
    }

    let entrada: unknown;

    try {
        entrada = await leerEntrada(request);
    } catch {
        return error("Solicitud invalida.", 400);
    }

    if (
        !entrada ||
        typeof entrada !== "object" ||
        Array.isArray(entrada)
    ) {
        return error("Solicitud invalida.", 400);
    }

    const datos = entrada as Record<string, unknown>;

    const campos = [
        "idCliente",
        "paqueteria",
        "rastreo",
        "sha256Imagen"
    ];

    if (
        Object.keys(datos).length !== campos.length ||
        !campos.every(
            campo => Object.hasOwn(datos, campo)
        )
    ) {
        return error("Campos invalidos.", 400);
    }

    const {
        idCliente,
        paqueteria,
        rastreo,
        sha256Imagen
    } = datos;

    if (
        typeof idCliente !== "number" ||
        !Number.isSafeInteger(idCliente) ||
        idCliente <= 0 ||
        (
            paqueteria !== "paquetexpress" &&
            paqueteria !== "castores"
        ) ||
        typeof rastreo !== "string" ||
        !(paqueteria === "paquetexpress"
            ? /^\d{12}$/
            : /^\d{11}$/).test(rastreo) ||
        typeof sha256Imagen !== "string" ||
        !/^[a-f0-9]{64}$/.test(sha256Imagen)
    ) {
        return error("Datos de consulta invalidos.", 400);
    }

    try {

        const cliente =
            await verificarIdentidadExclusiva(idCliente);

        const supabase = getSupabaseAdmin();

        const { data, error: errorBD } =
            await supabase
                .from("notificaciones_guias_imagenes")
                .select("id,id_cliente,paqueteria,rastreo,sha256_imagen,telefono_destino,nombre_cliente_autorizado,estado,intentos,clave_imagen_temporal,imagen_eliminada_en,actualizado_en,cantidad_bultos,servicio,destino")
                .eq("paqueteria", paqueteria)
                .eq("rastreo", rastreo)
                .limit(2);

        if (
            errorBD ||
            !Array.isArray(data) ||
            data.length > 1
        ) {
            return error(
                "No se pudo verificar el registro.",
                503
            );
        }

        if (data.length === 0) {

            return responder({
                success: true,
                estado: "sin_registro",
                existeRegistro: false,
                requiereConciliacion: false
            });
        }

        const registro = data[0];

        if (
            Number(registro.id_cliente) !== idCliente ||
            registro.paqueteria !== paqueteria ||
            registro.rastreo !== rastreo ||
            registro.sha256_imagen !== sha256Imagen ||
            registro.telefono_destino !== cliente.telefono ||
            (
                registro.nombre_cliente_autorizado !== null &&
                registro.nombre_cliente_autorizado !== cliente.nombre
            )
        ) {

            return responder({
                success: false,
                estado: "conflicto",
                existeRegistro: true,
                requiereConciliacion: true,
                error: "Existe un registro que requiere revision."
            }, 409);
        }

        if (
            typeof registro.id !== "string" ||
            !UUID.test(registro.id) ||
            !ESTADOS.has(registro.estado) ||
            ![0, 1].includes(registro.intentos) ||
            !Number.isSafeInteger(registro.cantidad_bultos) ||
            registro.cantidad_bultos <= 0 ||
            registro.cantidad_bultos > 2147483647 ||
            (
                registro.servicio !== "domicilio" &&
                registro.servicio !== "ocurre"
            ) ||
            typeof registro.destino !== "string" ||
            !registro.destino.trim() ||
            registro.destino !== registro.destino.trim() ||
            registro.destino.length > 250 ||
            /[\r\n]/.test(registro.destino)
        ) {
            return error(
                "Estado persistente no verificable.",
                503
            );
        }

        const requiereConciliacion = [
            "pendiente",
            "procesando",
            "incierto"
        ].includes(registro.estado);

        const estadoImagen =
            registro.imagen_eliminada_en
                ? "eliminada"
                : registro.clave_imagen_temporal
                    ? "pendiente_verificacion"
                    : "sin_imagen";

        return responder({
            success: true,
            existeRegistro: true,
            idNotificacion: registro.id,
            estado: registro.estado,
            intentos: registro.intentos,
            estadoImagen,
            requiereConciliacion,
            actualizadoEn: registro.actualizado_en,
            datosRegistrados: {
                cantidadBultos: registro.cantidad_bultos,
                servicio: registro.servicio,
                destino: registro.destino
            }
        });

    } catch {

        return error(
            "No se pudo verificar la identidad o el registro.",
            503
        );
    }
}