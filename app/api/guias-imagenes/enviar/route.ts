import { existeRestriccionWhatsAppGuia } from "@/lib/guias-imagenes-restricciones";
import { NextRequest, NextResponse } from "next/server";
import twilio from "twilio";

import { verificarSesionAdmin } from "@/lib/vipack-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { verificarIdentidadExclusiva } from "@/lib/guias-imagenes-identidad";
import { recuperarImagenTemporal } from "@/lib/guias-imagenes-r2";
import { generarTokenMultimedia } from "@/lib/guias-imagenes-token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TABLA = "notificaciones_guias_imagenes";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

function responder(
    datos: Record<string, unknown>,
    status = 200
) {
    return NextResponse.json(datos, {
        status,
        headers: {
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff"
        }
    });
}

function error(
    mensaje: string,
    status: number,
    conciliacion = false
) {
    return responder({
        success: false,
        error: mensaje,
        requiereConciliacion: conciliacion,
        whatsappConfirmado: false
    }, status);
}

function limpiar(valor: string) {
    return valor
        .replace(/[\x00-\x1f\x7f]/g, " ")
        .replace(/\s+/gu, " ")
        .trim();
}

async function leerSolicitud(request: NextRequest) {
    if (!request.body) throw new Error("Solicitud vacia");

    const reader = request.body.getReader();
    const partes: Uint8Array[] = [];
    let total = 0;

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            total += value.byteLength;

            if (total > 2048) {
                await reader.cancel();
                throw new Error("Solicitud excesiva");
            }

            partes.push(value);
        }

        return JSON.parse(
            Buffer.concat(partes).toString("utf8")
        );
    } finally {
        reader.releaseLock();
    }
}

export async function GET(request: NextRequest) {
    if (!verificarSesionAdmin(request)) {
        return error("Sesion requerida.", 401);
    }

    const flags = [
        "VIPACK_GUIAS_ENVIO_ENABLED",
        "VIPACK_GUIAS_PLANTILLA_APROBADA",
        "VIPACK_GUIAS_MEDIA_ENABLED",
        "VIPACK_R2_ENABLED",
        "VIPACK_GUIAS_AUTORIZACION_ENABLED",
        "VIPACK_GUIAS_REGISTRO_ENABLED",
        "VIPACK_GUIAS_RECUPERACION_ENABLED",
        "VIPACK_GUIAS_CONSULTA_ENABLED"
    ];

    if (flags.some(flag => process.env[flag] !== "true")) {
        return error("Servicio de guias no habilitado.", 503);
    }

    const accountSid = process.env.TWILIO_ACCOUNT_SID || "";
    const authToken = process.env.TWILIO_AUTH_TOKEN || "";
    const remitente =
        process.env.TWILIO_WHATSAPP_FROM ||
        process.env.TWILIO_WHATSAPP_NUMBER || "";
    const plantilla = process.env.VIPACK_GUIAS_CONTENT_SID || "";
    const telefonoPrueba = process.env.VIPACK_GUIAS_TELEFONO_PRUEBA || "";
        const envioReal = process.env.VIPACK_GUIAS_ENVIO_REAL === "true";

    if (
        !/^AC[a-f0-9]{32}$/i.test(accountSid) ||
        !authToken ||
        !/^whatsapp:\+[1-9]\d{7,14}$/.test(remitente) ||
        !/^HX[a-f0-9]{32}$/i.test(plantilla) ||
        (!envioReal && !/^\d{10}$/.test(telefonoPrueba))
    ) {
        return error("Configuracion de envio incompleta.", 503);
    }

    const idCliente = Number(
        request.nextUrl.searchParams.get("idCliente")
    );

    if (!Number.isSafeInteger(idCliente) || idCliente <= 0) {
        return error("Cliente invalido.", 400);
    }

    try {
        const cliente = await verificarIdentidadExclusiva(idCliente);

        if ((!envioReal && cliente.telefono !== telefonoPrueba)) {
            return error("Cliente fuera del modo de pruebas.", 403);
        }

        if ((await existeRestriccionWhatsAppGuia(
            idCliente,
            cliente.telefono
        ))) {
            return error("El destinatario tiene una restriccion de WhatsApp.", 403);
        }

        return responder({
            success: true,
            disponible: true,
            idCliente
        });

    } catch {
        return error("No se pudo verificar el cliente.", 503);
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
        return error("Origen no permitido.", 403);
    }

    if (
        process.env.VIPACK_GUIAS_ENVIO_ENABLED !== "true" ||
        process.env.VIPACK_GUIAS_PLANTILLA_APROBADA !== "true" ||
        process.env.VIPACK_GUIAS_MEDIA_ENABLED !== "true" ||
        process.env.VIPACK_R2_ENABLED !== "true"
    ) {
        return error("Envio de guias desactivado.", 503);
    }

    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const remitente =
        process.env.TWILIO_WHATSAPP_FROM ||
        process.env.TWILIO_WHATSAPP_NUMBER;

    const plantilla = process.env.VIPACK_GUIAS_CONTENT_SID;

    if (
        !accountSid ||
        !/^AC[a-f0-9]{32}$/i.test(accountSid) ||
        !authToken ||
        !remitente ||
        !/^whatsapp:\+[1-9]\d{7,14}$/.test(remitente) ||
        !plantilla ||
        !/^HX[a-f0-9]{32}$/i.test(plantilla)
    ) {
        return error("Configuracion de envio incompleta.", 503);
    }

    let solicitud;

    try {
        solicitud = await leerSolicitud(request);
    } catch {
        return error("Solicitud invalida.", 400);
    }

    if (
        !solicitud ||
        typeof solicitud !== "object" ||
        Object.keys(solicitud).sort().join(",") !==
            "confirmarEnvio,idCliente,idNotificacion,sha256Imagen" ||
        solicitud.confirmarEnvio !== true ||
        typeof solicitud.idNotificacion !== "string" ||
        !UUID.test(solicitud.idNotificacion) ||
        !Number.isSafeInteger(solicitud.idCliente) ||
        solicitud.idCliente <= 0 ||
        typeof solicitud.sha256Imagen !== "string" ||
        !/^[a-f0-9]{64}$/.test(solicitud.sha256Imagen)
    ) {
        return error("Datos de envio invalidos.", 400);
    }

    const {
        idNotificacion,
        idCliente,
        sha256Imagen
    } = solicitud;

    const supabase = getSupabaseAdmin();

    let reservaIniciada = false;
    let reservaConfirmada = false;
    let proveedorInvocado = false;
    let sidAceptado: string | null = null;

    async function registrarResultado(
        estado: "aceptado" | "fallido" | "incierto",
        codigo: string,
        sid?: string
    ) {
        const cambios: Record<string, unknown> = {
            estado,
            error_codigo: codigo || null
        };

        if (sid) {
            cambios.twilio_sid = sid;
            cambios.fecha_aceptacion =
                new Date().toISOString();
        }

        const resultado = await supabase
            .from(TABLA)
            .update(cambios)
            .eq("id", idNotificacion)
            .eq("estado", "procesando")
            .eq("intentos", 1)
            .select("id,estado");

        return (
            !resultado.error &&
            Array.isArray(resultado.data) &&
            resultado.data.length === 1 &&
            resultado.data[0].id === idNotificacion &&
            resultado.data[0].estado === estado
        );
    }

    try {

        const cliente =
            await verificarIdentidadExclusiva(idCliente);

        const telefonoPrueba = process.env.VIPACK_GUIAS_TELEFONO_PRUEBA || "";
        const envioReal = process.env.VIPACK_GUIAS_ENVIO_REAL === "true";

        if (
            (!envioReal && !telefonoPrueba) ||
            (!envioReal && !/^\d{10}$/.test(telefonoPrueba)) ||
            (!envioReal && cliente.telefono !== telefonoPrueba)
        ) {
            return error(
                "Envio restringido al numero autorizado de pruebas.",
                403
            );
        }

        const consulta = await supabase
            .from(TABLA)
            .select("*")
            .eq("id", idNotificacion)
            .limit(2);

        if (
            consulta.error ||
            !Array.isArray(consulta.data) ||
            consulta.data.length !== 1
        ) {
            return error("Registro no verificable.", 409);
        }

        const guia = consulta.data[0];

        if ((await existeRestriccionWhatsAppGuia(
            idCliente,
            cliente.telefono
        ))) {
            return error(
                "El destinatario tiene una restriccion de WhatsApp.",
                403
            );
        }

        if (
            Number(guia.id_cliente) !== idCliente ||
            guia.nombre_cliente_autorizado !== cliente.nombre ||
            guia.telefono_destino !== cliente.telefono ||
            guia.sha256_imagen !== sha256Imagen ||
            guia.estado !== "autorizado" ||
            guia.intentos !== 0 ||
            guia.fecha_reserva !== null ||
            guia.twilio_sid !== null ||
            guia.imagen_eliminada_en !== null ||
            !guia.fecha_autorizacion ||
            !guia.referencia_autorizacion ||
            !guia.origen_autorizacion ||
            !guia.evidencia_autorizacion ||
            typeof guia.clave_imagen_temporal !== "string"
        ) {
            return error(
                "Guia no autorizada o previamente procesada.",
                409
            );
        }

        const imagen = await recuperarImagenTemporal(
            guia.clave_imagen_temporal
        );

        if (
            imagen.sha256 !== sha256Imagen ||
            imagen.datos.byteLength > 4 * 1024 * 1024 ||
            !["image/jpeg", "image/png"].includes(imagen.tipo)
        ) {
            return error("Fotografia original no verificable.", 409);
        }

        // Comprueba la configuracion multimedia antes de reservar.
        generarTokenMultimedia(guia.clave_imagen_temporal);

        const clienteActual =
            await verificarIdentidadExclusiva(idCliente);

        if (
            clienteActual.nombre !== cliente.nombre ||
            clienteActual.telefono !== cliente.telefono
        ) {
            return error("Identidad modificada.", 409);
        }

        const existentes = await supabase
            .from("envios")
            .select("id,guia,paqueteria")
            .like("guia", `%${guia.rastreo}%`);

        if (existentes.error || !Array.isArray(existentes.data)) {
            return error(
                "No se pudo verificar el historial de envios.",
                503
            );
        }

        const duplicada = existentes.data.some(item => {
            const carrier = String(item.paqueteria || "")
                .toUpperCase()
                .replace(/[^A-Z0-9]/g, "");

            const numeros = String(item.guia || "")
                .split(/[,;|\s]+/)
                .filter(Boolean);

            return (
                carrier === String(guia.paqueteria).toUpperCase() &&
                numeros.includes(guia.rastreo)
            );
        });

        if (duplicada) {
            return error(
                "Esta guia ya existe en Envios. Revisar historial.",
                409
            );
        }

        reservaIniciada = true;

        const reserva = await supabase.rpc(
            "reservar_notificacion_guia_imagen",
            {
                p_id: idNotificacion,
                p_id_cliente: idCliente,
                p_telefono: clienteActual.telefono,
                p_sha256: sha256Imagen
            }
        );

        if (reserva.error || !Array.isArray(reserva.data)) {
            return error("Reserva incierta. No reintentar.", 503, true);
        }

        if (reserva.data.length === 0) {
            return error("Guia previamente reservada o modificada.", 409);
        }

        if (
            reserva.data.length !== 1 ||
            reserva.data[0].id !== idNotificacion ||
            reserva.data[0].estado !== "procesando" ||
            reserva.data[0].intentos !== 1
        ) {
            return error("Reserva no verificable.", 503, true);
        }

        reservaConfirmada = true;

        const reservada = reserva.data[0];

        if (
            reservada.clave_imagen_temporal !==
                guia.clave_imagen_temporal ||
            reservada.sha256_imagen !== sha256Imagen ||
            reservada.telefono_destino !== cliente.telefono ||
            Number(reservada.id_cliente) !== idCliente ||
            reservada.nombre_cliente_autorizado !== cliente.nombre ||
            reservada.imagen_eliminada_en !== null
        ) {
            const guardado = await registrarResultado(
                "fallido", "REGISTRO_MODIFICADO"
            );

            return error("Registro modificado.", 409, !guardado);
        }

        const identidadFinal =
            await verificarIdentidadExclusiva(idCliente);

        if (
            identidadFinal.nombre !== cliente.nombre ||
            identidadFinal.telefono !== cliente.telefono
        ) {
            const guardado = await registrarResultado(
                "fallido", "IDENTIDAD_MODIFICADA"
            );

            return error("Identidad modificada.", 409, !guardado);
        }

        const token = generarTokenMultimedia(
            reservada.clave_imagen_temporal,
            3600
        );

        const nombre = limpiar(cliente.nombre).split(" ")[0];

        const paqueteria =
            reservada.paqueteria === "paquetexpress"
                ? "Paquetexpress"
                : reservada.paqueteria === "castores"
                    ? "Castores"
                    : "";

        const servicio =
            reservada.servicio === "domicilio"
                ? "Domicilio"
                : reservada.servicio === "ocurre"
                    ? "Ocurre"
                    : "";

        const destino = limpiar(reservada.destino);

        if (
            !nombre ||
            !paqueteria ||
            !servicio ||
            !destino ||
            !Number.isSafeInteger(reservada.cantidad_bultos) ||
            reservada.cantidad_bultos <= 0
        ) {
            const guardado = await registrarResultado(
                "fallido", "VARIABLES_INVALIDAS"
            );

            return error("Datos de plantilla invalidos.", 409, !guardado);
        }

        if ((await existeRestriccionWhatsAppGuia(
            idCliente,
            identidadFinal.telefono
        ))) {
            throw new Error("Restriccion de WhatsApp registrada.");
        }

        const client = twilio(accountSid, authToken, {
            autoRetry: false,
            timeout: 20000
        });

        proveedorInvocado = true;

        const mensaje = await client.messages.create({
            from: remitente,
            to: `whatsapp:+521${identidadFinal.telefono}`,
            contentSid: plantilla,
            statusCallback: "https://vipack-envios.com/api/guias-imagenes/confirmacion",
            contentVariables: JSON.stringify({
                "1": nombre,
                "2": paqueteria,
                "3": reservada.rastreo,
                "4": String(reservada.cantidad_bultos),
                "5": destino,
                "6": servicio,
                "7": token
            })
        });

        if (!/^(?:SM|MM)[a-f0-9]{32}$/i.test(mensaje.sid)) {
            throw new Error("SID no verificable");
        }

        sidAceptado = mensaje.sid;

        const registrado = await registrarResultado(
            "aceptado", "", sidAceptado
        );

        if (registrado) {
            try {
                const resultado = await supabase.rpc(
                    "conciliar_confirmaciones_guia",
                    { p_sid: sidAceptado }
                );

                if (resultado.error) {
                    return responder({
                        success: false,
                        idNotificacion,
                        estado: "aceptado",
                        twilioAceptado: true,
                        whatsappConfirmado: false,
                        requiereConciliacion: true
                    }, 503);
                }
            } catch {
                return responder({
                    success: false,
                    idNotificacion,
                    estado: "aceptado",
                    twilioAceptado: true,
                    whatsappConfirmado: false,
                    requiereConciliacion: true
                }, 503);
            }
        }


        return responder({
            success: registrado,
            idNotificacion,
            estado: registrado ? "aceptado" : "incierto",
            twilioAceptado: true,
            whatsappConfirmado: false,
            requiereConciliacion: !registrado
        }, registrado ? 200 : 503);

    } catch {

        if (reservaConfirmada) {
            try {
                await registrarResultado(
                    proveedorInvocado ? "incierto" : "fallido",
                    proveedorInvocado
                        ? "RESULTADO_NO_CONFIRMADO"
                        : "VALIDACION_PREVIA_FALLIDA",
                    sidAceptado || undefined
                );
            } catch {
                // Conservar la reserva. No reintentar.
            }
        }

        return error(
            reservaIniciada
                ? "Operacion no confirmada. Revisar historial."
                : "No se pudo verificar el envio.",
            503,
            reservaIniciada
        );
    }
}
