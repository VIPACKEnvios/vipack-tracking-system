import "server-only";

import {
    createHmac,
    timingSafeEqual,
    randomUUID
} from "node:crypto";

import {
    verificarIdentidadExclusiva
} from "@/lib/guias-imagenes-identidad";

import type {
    ClienteGuiaVerificado
} from "@/lib/guias-imagenes-cliente";

const VIGENCIA = 600;
const CONTEXTO = "vipack-guias-identidad:v1";

type DatosIdentidad = {
    version: 1;
    referencia: string;
    idCliente: number;
    nombre: string;
    firmaGuia: string;
    expira: number;
};

function obtenerSecreto(): string {

    if (
        process.env.VIPACK_GUIAS_AUTORIZACION_ENABLED
            !== "true"
    ) {
        throw new Error("Autorizacion deshabilitada");
    }

    const secreto =
        process.env.VIPACK_GUIAS_AUTORIZACION_SECRET;

    if (
        !secreto ||
        Buffer.byteLength(secreto, "utf8") < 32
    ) {
        throw new Error("Configuracion no disponible");
    }

    return secreto;
}

function validarFirmaGuia(valor: string): boolean {

    return (
        typeof valor === "string" &&
        /^[a-f0-9]{64}$/.test(valor)
    );
}

function calcularFirma(
    secreto: string,
    payload: string,
    telefono: string
): Buffer {

    return createHmac("sha256", secreto)
        .update(
            JSON.stringify([
                CONTEXTO,
                payload,
                telefono
            ])
        )
        .digest();
}

function validarDatos(
    valor: unknown
): valor is DatosIdentidad {

    if (
        !valor ||
        typeof valor !== "object" ||
        Array.isArray(valor)
    ) {
        return false;
    }

    const d = valor as Record<string, unknown>;

    const ahora = Math.floor(Date.now() / 1000);

    const campos = [
        "version",
        "referencia",
        "idCliente",
        "nombre",
        "firmaGuia",
        "expira"
    ];

    return (
        Object.keys(d).length === campos.length &&

        campos.every(
            campo => Object.hasOwn(d, campo)
        ) &&

        d.version === 1 &&

        typeof d.referencia === "string" &&

        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
            d.referencia
        ) &&

        typeof d.idCliente === "number" &&
        Number.isSafeInteger(d.idCliente) &&
        d.idCliente > 0 &&

        typeof d.nombre === "string" &&
        d.nombre.trim().length > 0 &&
        d.nombre.length <= 200 &&

        typeof d.firmaGuia === "string" &&
        validarFirmaGuia(d.firmaGuia) &&

        typeof d.expira === "number" &&
        Number.isSafeInteger(d.expira) &&
        d.expira > ahora &&
        d.expira <= ahora + VIGENCIA
    );
}

export function generarIdentidadFirmada(
    cliente: ClienteGuiaVerificado,
    firmaGuia: string
) {

    const secreto = obtenerSecreto();

    if (
        !cliente ||
        !Number.isSafeInteger(cliente.idCliente) ||
        cliente.idCliente <= 0 ||

        typeof cliente.nombre !== "string" ||
        !cliente.nombre.trim() ||
        cliente.nombre.length > 200 ||

        !/^\d{10}$/.test(cliente.telefono) ||

        !validarFirmaGuia(firmaGuia)
    ) {
        throw new Error("Identidad invalida");
    }

    const datos: DatosIdentidad = {
        version: 1,
        referencia: randomUUID(),
        idCliente: cliente.idCliente,
        nombre: cliente.nombre,
        firmaGuia,
        expira:
            Math.floor(Date.now() / 1000) +
            VIGENCIA
    };

    const payload = Buffer.from(
        JSON.stringify(datos),
        "utf8"
    ).toString("base64url");

    const firma = calcularFirma(
        secreto,
        payload,
        cliente.telefono
    ).toString("base64url");

    return {
        token: `v1.${payload}.${firma}`,
        expiraEn: new Date(
            datos.expira * 1000
        ).toISOString()
    };
}

export async function verificarIdentidadFirmada(
    token: string,
    idCliente: number,
    firmaGuia: string
) {

    const secreto = obtenerSecreto();

    if (
        typeof token !== "string" ||
        token.length > 4096 ||

        !/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(
            token
        ) ||

        !Number.isSafeInteger(idCliente) ||
        idCliente <= 0 ||

        !validarFirmaGuia(firmaGuia)
    ) {
        throw new Error("Identidad firmada invalida");
    }

    const [, payload, firma] = token.split(".");

    let datos: unknown;

    try {

        const bytes = Buffer.from(
            payload,
            "base64url"
        );

        if (
            bytes.toString("base64url") !== payload
        ) {
            throw new Error("Codificacion invalida");
        }

        datos = JSON.parse(
            bytes.toString("utf8")
        );

    } catch {
        throw new Error("Identidad firmada invalida");
    }

    if (
        !validarDatos(datos) ||
        datos.idCliente !== idCliente ||
        datos.firmaGuia !== firmaGuia
    ) {
        throw new Error(
            "Identidad vencida o no corresponde a la guia"
        );
    }

    const cliente =
        await verificarIdentidadExclusiva(idCliente);

    const esperada = calcularFirma(
        secreto,
        payload,
        cliente.telefono
    );

    const recibida = Buffer.from(
        firma,
        "base64url"
    );

    if (
        recibida.toString("base64url") !== firma ||
        recibida.length !== esperada.length ||

        !timingSafeEqual(
            recibida,
            esperada
        )
    ) {
        throw new Error(
            "Identidad alterada o telefono modificado"
        );
    }

    if (
        cliente.nombre !== datos.nombre ||
        !validarDatos(datos)
    ) {
        throw new Error(
            "Identidad modificada o vencida"
        );
    }

    return {
        cliente,
        identidadVerificada: true as const,
        envioAutorizado: false as const
    };
}