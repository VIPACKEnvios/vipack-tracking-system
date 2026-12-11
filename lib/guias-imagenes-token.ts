import {
    createHmac,
    timingSafeEqual,
} from "node:crypto";

const MAX_VIGENCIA = 3600;

const PATRON_CLAVE =
    /^guias\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.(jpg|png)$/;

function obtenerSecreto(): string {
    if (typeof window !== "undefined") {
        throw new Error("Modulo exclusivo del servidor.");
    }

    if (process.env.VIPACK_GUIAS_MEDIA_ENABLED !== "true") {
        throw new Error("Acceso multimedia desactivado.");
    }

    const secreto = process.env.VIPACK_GUIAS_MEDIA_SECRET;

    if (!secreto || Buffer.byteLength(secreto) < 32) {
        throw new Error("Secreto multimedia no configurado.");
    }

    return secreto;
}

function firmar(contenido: string, secreto: string): string {
    return createHmac("sha256", secreto)
        .update("vipack-guias-media:v1:")
        .update(contenido)
        .digest("base64url");
}

export function generarTokenMultimedia(
    clave: string,
    segundos = 1800
): string {
    const secreto = obtenerSecreto();

    if (!PATRON_CLAVE.test(clave)) {
        throw new Error("Clave multimedia invalida.");
    }

    if (
        !Number.isInteger(segundos) ||
        segundos < 60 ||
        segundos > MAX_VIGENCIA
    ) {
        throw new Error("Vigencia multimedia invalida.");
    }

    const contenido = Buffer.from(
        JSON.stringify({
            clave,
            exp: Math.floor(Date.now() / 1000) + segundos,
        })
    ).toString("base64url");

    return `v1.${contenido}.${firmar(contenido, secreto)}`;
}

export function validarTokenMultimedia(
    token: string
): { clave: string; exp: number } | null {
    try {
        const secreto = obtenerSecreto();

        if (
            typeof token !== "string" ||
            token.length > 1024 ||
            !/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)
        ) {
            return null;
        }

        const [, contenido, firma] = token.split(".");

        const esperada = firmar(contenido, secreto);

        if (!timingSafeEqual(
            Buffer.from(firma),
            Buffer.from(esperada)
        )) {
            return null;
        }

        const datos = JSON.parse(
            Buffer.from(contenido, "base64url").toString("utf8")
        );

        const ahora = Math.floor(Date.now() / 1000);

        if (
            !datos ||
            typeof datos.clave !== "string" ||
            !PATRON_CLAVE.test(datos.clave) ||
            !Number.isSafeInteger(datos.exp) ||
            datos.exp <= ahora ||
            datos.exp > ahora + MAX_VIGENCIA
        ) {
            return null;
        }

        return {
            clave: datos.clave,
            exp: datos.exp,
        };

    } catch {
        return null;
    }
}