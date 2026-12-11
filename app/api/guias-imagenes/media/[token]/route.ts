import { validarTokenMultimedia } from "@/lib/guias-imagenes-token";

import {
    recuperarImagenTemporal,
} from "@/lib/guias-imagenes-r2";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ENVIO_BYTES = 4 * 1024 * 1024;

type Contexto = {
    params: Promise<{ token: string }>;
};

function respuestaError(
    status: number,
    soloCabeceras: boolean
) {
    return new Response(
        soloCabeceras ? null : "Recurso no disponible.",
        {
            status,
            headers: {
                "Content-Type": "text/plain; charset=utf-8",
                "Cache-Control": "private, no-store, max-age=0",
                "X-Content-Type-Options": "nosniff",
                "Referrer-Policy": "no-referrer",
            },
        }
    );
}

async function responder(
    contexto: Contexto,
    soloCabeceras: boolean
) {
    if (
        process.env.VIPACK_GUIAS_MEDIA_ENABLED !== "true" ||
        process.env.VIPACK_R2_ENABLED !== "true"
    ) {
        return respuestaError(404, soloCabeceras);
    }

    const { token } = await contexto.params;

    const autorizado = validarTokenMultimedia(token);

    if (!autorizado) {
        return respuestaError(404, soloCabeceras);
    }

    try {
        const imagen = await recuperarImagenTemporal(
            autorizado.clave
        );

        if (
            imagen.tipo !== "image/jpeg" &&
            imagen.tipo !== "image/png"
        ) {
            return respuestaError(404, soloCabeceras);
        }

        if (
            imagen.datos.length === 0 ||
            imagen.datos.length > MAX_ENVIO_BYTES
        ) {
            return respuestaError(404, soloCabeceras);
        }

        if (!validarTokenMultimedia(token)) {
            return respuestaError(404, soloCabeceras);
        }

        const datos = new Uint8Array(imagen.datos);

        return new Response(
            soloCabeceras ? null : datos,
            {
                status: 200,
                headers: {
                    "Content-Type": imagen.tipo,
                    "Content-Length": String(datos.length),
                    "Cache-Control": "private, no-store, max-age=0",
                    "X-Content-Type-Options": "nosniff",
                    "Referrer-Policy": "no-referrer",
                    "X-Robots-Tag": "noindex, nofollow, noarchive",
                    "Content-Disposition": "inline",
                },
            }
        );

    } catch {
        return respuestaError(404, soloCabeceras);
    }
}

export async function GET(
    _request: Request,
    contexto: Contexto
) {
    return responder(contexto, false);
}

export async function HEAD(
    _request: Request,
    contexto: Contexto
) {
    return responder(contexto, true);
}