import { NextRequest, NextResponse } from "next/server";
import twilio from "twilio";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CALLBACK_URL =
    "https://vipack-envios.com/api/guias-imagenes/confirmacion";

export async function POST(request: NextRequest) {

    if (
        process.env.VIPACK_GUIAS_CONFIRMACIONES_ENABLED !== "true"
    ) {
        return new NextResponse(null, { status: 503 });
    }

    const token = process.env.TWILIO_AUTH_TOKEN;
    const firma = request.headers.get("x-twilio-signature");

    if (!token || !firma) {
        return new NextResponse(null, { status: 403 });
    }

    const tipo = request.headers.get("content-type") || "";

    if (!tipo.startsWith("application/x-www-form-urlencoded")) {
        return new NextResponse(null, { status: 415 });
    }

    if (!request.body) {
        return new NextResponse(null, { status: 400 });
    }

    const reader = request.body.getReader();
    const partes: Uint8Array[] = [];
    let total = 0;

    try {
        while (true) {
            const { done, value } = await reader.read();

            if (done) break;

            total += value.byteLength;

            if (total > 16384) {
                await reader.cancel();
                return new NextResponse(null, { status: 413 });
            }

            partes.push(value);
        }
    } catch {
        return new NextResponse(null, { status: 400 });
    } finally {
        reader.releaseLock();
    }

    const parametros = new URLSearchParams(
        Buffer.concat(partes).toString("utf8")
    );

    const datos: Record<string, string> = Object.create(null);

    for (const [clave, valor] of parametros) {
        if (Object.hasOwn(datos, clave)) {
            return new NextResponse(null, { status: 400 });
        }

        datos[clave] = valor;
    }

    const firmaValida = twilio.validateRequest(
        token,
        firma,
        CALLBACK_URL,
        datos
    );

    if (!firmaValida) {
        return new NextResponse(null, { status: 403 });
    }

    if (
        !/^SM[a-f0-9]{32}$/i.test(datos.MessageSid || "") ||
        datos.AccountSid !== process.env.TWILIO_ACCOUNT_SID
    ) {
        return new NextResponse(null, { status: 400 });
    }

    const estados: Record<string, string> = {
        sent: "enviado",
        delivered: "entregado",
        read: "entregado",
        failed: "fallido",
        undelivered: "fallido"
    };

    const estado = estados[datos.MessageStatus || ""];

    if (!estado) {
        return new NextResponse(null, { status: 204 });
    }

    const permitidos: Record<string, string[]> = {
        enviado: ["aceptado", "incierto"],
        entregado: ["aceptado", "enviado", "incierto"],
        fallido: ["aceptado", "enviado", "incierto"]
    };

    try {
        const supabase = getSupabaseAdmin();

        const { data: registros, error } = await supabase
            .from("notificaciones_guias_imagenes")
            .select("id,estado")
            .eq("twilio_sid", datos.MessageSid)
            .limit(2);

        if (error || !Array.isArray(registros)) {
            return new NextResponse(null, { status: 503 });
        }

        if (registros.length !== 1) {
            return new NextResponse(null, { status: 503 });
        }

        const registro = registros[0];

        if (registro.estado === "procesando") {
            return new NextResponse(null, { status: 503 });
        }

        if (!permitidos[estado].includes(registro.estado)) {
            return new NextResponse(null, { status: 204 });
        }

        const { data: actualizados, error: errorActualizacion } =
            await supabase
                .from("notificaciones_guias_imagenes")
                .update({ estado })
                .eq("id", registro.id)
                .eq("twilio_sid", datos.MessageSid)
                .in("estado", permitidos[estado])
                .select("id,estado");

        if (
            errorActualizacion ||
            !Array.isArray(actualizados)
        ) {
            return new NextResponse(null, { status: 503 });
        }

        if (actualizados.length !== 1) {
            const { data: vigente, error: errorConsulta } =
                await supabase
                    .from("notificaciones_guias_imagenes")
                    .select("estado")
                    .eq("id", registro.id)
                    .eq("twilio_sid", datos.MessageSid)
                    .single();

            if (errorConsulta || !vigente) {
                return new NextResponse(null, { status: 503 });
            }

            if (
                vigente.estado === estado ||
                vigente.estado === "entregado" ||
                vigente.estado === "fallido" ||
                (estado === "enviado" &&
                 vigente.estado === "entregado")
            ) {
                return new NextResponse(null, { status: 204 });
            }

            return new NextResponse(null, { status: 503 });
        }

        return new NextResponse(null, { status: 204 });

    } catch {
        return new NextResponse(null, { status: 503 });
    }
}
