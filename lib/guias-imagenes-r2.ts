import {
    S3Client,
    PutObjectCommand,
    GetObjectCommand,
    DeleteObjectCommand,
    HeadObjectCommand,
} from "@aws-sdk/client-s3";

import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createHash, randomUUID } from "node:crypto";

const BUCKET = "vipack-guias-temporales";

export const MAX_IMAGEN_BYTES = 10 * 1024 * 1024;

type TipoImagen = "image/jpeg" | "image/png" | "image/webp";

function verificarServidor() {
    if (typeof window !== "undefined") {
        throw new Error("Modulo exclusivo del servidor.");
    }
}

function obtenerCliente() {
    verificarServidor();

    if (process.env.VIPACK_R2_ENABLED !== "true") {
        throw new Error("Almacenamiento R2 desactivado.");
    }

    const endpoint = process.env.VIPACK_R2_ENDPOINT;
    const accessKeyId = process.env.VIPACK_R2_ACCESS_KEY;
    const secretAccessKey = process.env.VIPACK_R2_SECRET_KEY;

    if (!endpoint || !accessKeyId || !secretAccessKey) {
        throw new Error("Configuracion R2 incompleta.");
    }

    if (!/^https:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com\/?$/i.test(endpoint)) {
        throw new Error("Endpoint R2 invalido.");
    }

    return new S3Client({
        region: "auto",
        endpoint,
        credentials: {
            accessKeyId,
            secretAccessKey,
        },
        maxAttempts: 2,
    });
}

export function hashImagen(datos: Uint8Array): string {
    return createHash("sha256").update(datos).digest("hex");
}

export function detectarTipoImagen(datos: Uint8Array): TipoImagen {
    if (!datos.length || datos.length > MAX_IMAGEN_BYTES) {
        throw new Error("Tamano de imagen invalido.");
    }

    const b = Buffer.from(datos);

    if (
        b.length >= 3 &&
        b[0] === 0xff &&
        b[1] === 0xd8 &&
        b[2] === 0xff
    ) {
        return "image/jpeg";
    }

    if (
        b.length >= 8 &&
        b.subarray(0, 8).equals(
            Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
        )
    ) {
        return "image/png";
    }

    if (
        b.length >= 12 &&
        b.toString("ascii", 0, 4) === "RIFF" &&
        b.toString("ascii", 8, 12) === "WEBP"
    ) {
        return "image/webp";
    }

    throw new Error("Formato de imagen no permitido.");
}

function validarClave(clave: string) {
    if (!/^guias\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.(jpg|png|webp)$/.test(clave)) {
        throw new Error("Clave de almacenamiento invalida.");
    }
}

export async function guardarImagenTemporal(datos: Uint8Array) {
    const tipo = detectarTipoImagen(datos);

    const extension =
        tipo === "image/jpeg" ? "jpg" :
        tipo === "image/png" ? "png" : "webp";

    const clave = `guias/${randomUUID()}.${extension}`;
    const sha256 = hashImagen(datos);

    const cliente = obtenerCliente();

    try {
        await cliente.send(new PutObjectCommand({
            Bucket: BUCKET,
            Key: clave,
            Body: datos,
            ContentType: tipo,
            CacheControl: "private, no-store",
            Metadata: {
                sha256,
            },
        }), {
            abortSignal: AbortSignal.timeout(30000),
        });

        return {
            clave,
            tipo,
            sha256,
            bytes: datos.length,
        };
    } finally {
        cliente.destroy();
    }
}

export async function recuperarImagenTemporal(clave: string) {
    validarClave(clave);

    const cliente = obtenerCliente();

    try {
        const objeto = await cliente.send(new GetObjectCommand({
            Bucket: BUCKET,
            Key: clave,
        }), {
            abortSignal: AbortSignal.timeout(30000),
        });

        if (!objeto.Body) {
            throw new Error("Imagen no disponible.");
        }

        if (
            !objeto.ContentLength ||
            objeto.ContentLength > MAX_IMAGEN_BYTES
        ) {
            if (
                "destroy" in objeto.Body &&
                typeof objeto.Body.destroy === "function"
            ) {
                objeto.Body.destroy();
            }
            throw new Error("Tamano almacenado invalido.");
        }

        const datos = await objeto.Body.transformToByteArray();

        const tipo = detectarTipoImagen(datos);
        const sha256 = hashImagen(datos);

        if (
            objeto.Metadata?.sha256 !== sha256 ||
            objeto.ContentType !== tipo ||
            objeto.ContentLength !== datos.length
        ) {
            throw new Error("Integridad de imagen incorrecta.");
        }

        return {
            datos,
            tipo,
            sha256,
        };
    } finally {
        cliente.destroy();
    }
}

export async function firmarImagenTemporal(
    clave: string,
    segundos = 300
) {
    validarClave(clave);

    if (
        !Number.isInteger(segundos) ||
        segundos < 60 ||
        segundos > 900
    ) {
        throw new Error("Vigencia de URL invalida.");
    }

    const cliente = obtenerCliente();

    try {
        return await getSignedUrl(
            cliente,
            new GetObjectCommand({
                Bucket: BUCKET,
                Key: clave,
            }),
            { expiresIn: segundos }
        );
    } finally {
        cliente.destroy();
    }
}

export async function eliminarImagenTemporal(clave: string) {
    validarClave(clave);

    const cliente = obtenerCliente();

    try {
        await cliente.send(new DeleteObjectCommand({
            Bucket: BUCKET,
            Key: clave,
        }), {
            abortSignal: AbortSignal.timeout(30000),
        });

        try {
            await cliente.send(new HeadObjectCommand({
                Bucket: BUCKET,
                Key: clave,
            }), {
                abortSignal: AbortSignal.timeout(30000),
            });
        } catch (error) {
            const e = error as {
                $metadata?: { httpStatusCode?: number };
            };

            if (e.$metadata?.httpStatusCode === 404) {
                return { eliminada: true };
            }

            throw error;
        }

        throw new Error("Eliminacion no confirmada.");
    } finally {
        cliente.destroy();
    }
}

export async function verificarExistenciaImagenTemporal(
    clave: string
): Promise<"existente" | "ausente"> {

    if (
        typeof clave !== "string" ||
        !/\.(jpg|png)$/.test(clave)
    ) {
        throw new Error("Referencia multimedia invalida.");
    }

    validarClave(clave);

    const cliente = obtenerCliente();

    try {

        await cliente.send(
            new HeadObjectCommand({
                Bucket: BUCKET,
                Key: clave,
            }),
            {
                abortSignal: AbortSignal.timeout(30000),
            }
        );

        return "existente";

    } catch (error: unknown) {

        if (
            error &&
            typeof error === "object"
        ) {

            const e = error as {
                name?: string;
                $metadata?: {
                    httpStatusCode?: number;
                };
            };

            if (
                e.$metadata?.httpStatusCode === 404 &&
                (
                    e.name === "NotFound" ||
                    e.name === "NoSuchKey"
                )
            ) {
                return "ausente";
            }
        }

        throw error;

    } finally {

        cliente.destroy();
    }
}
