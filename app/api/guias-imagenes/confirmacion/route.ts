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
        !/^(?:SM|MM)[a-f0-9]{32}$/i.test(datos.MessageSid || "") ||
        datos.AccountSid !== process.env.TWILIO_ACCOUNT_SID
    ) {
        return new NextResponse(null, { status: 400 });
    }

    const permitidos = new Set([
        "sent",
        "delivered",
        "read",
        "failed",
        "undelivered"
    ]);

    const estado = datos.MessageStatus || "";

    if (!permitidos.has(estado)) {
        return new NextResponse(null, { status: 204 });
    }

    try {
        const supabase = getSupabaseAdmin();

        const guardado = await supabase
            .from("confirmaciones_twilio_guias")
            .upsert(
                {
                    twilio_sid: datos.MessageSid,
                    estado_twilio: estado
                },
                {
                    onConflict: "twilio_sid,estado_twilio",
                    ignoreDuplicates: true
                }
            );

        if (guardado.error) {
            return new NextResponse(null, { status: 503 });
        }

        const conciliacion = await supabase.rpc(
            "conciliar_confirmaciones_guia",
            { p_sid: datos.MessageSid }
        );

        if (conciliacion.error) {
            return new NextResponse(null, { status: 503 });
        }

        return new NextResponse(null, { status: 204 });

    } catch {
        return new NextResponse(null, { status: 503 });
    }
}
