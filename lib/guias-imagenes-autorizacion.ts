import "server-only";

import {
    createHmac,
    timingSafeEqual
} from "node:crypto";

import {
    obtenerClienteGuiaVerificado
} from "@/lib/guias-imagenes-cliente";

export type ReferenciaAutorizacion = {
    version: 1;
    referencia: string;
    expira: number;
    idCliente: number;
    nombre: string;
    paqueteria: "paquetexpress" | "castores";
    rastreo: string;
    sha256Imagen: string;
    cantidadBultos: number;
    servicio: "domicilio" | "ocurre";
    destino: string;
};

function validarDatos(
    valor: unknown
): valor is ReferenciaAutorizacion {

    if (
        !valor ||
        typeof valor !== "object" ||
        Array.isArray(valor)
    ) {
        return false;
    }

    const d = valor as Record<string, unknown>;

    const campos = [
        "version",
        "referencia",
        "expira",
        "idCliente",
        "nombre",
        "paqueteria",
        "rastreo",
        "sha256Imagen",
        "cantidadBultos",
        "servicio",
        "destino"
    ];

    if (
        Object.keys(d).length !== campos.length ||
        campos.some(campo => !Object.hasOwn(d, campo))
    ) {
        return false;
    }

    const ahora = Math.floor(Date.now() / 1000);

    return (
        d.version === 1 &&

        typeof d.referencia === "string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
            d.referencia
        ) &&

        typeof d.expira === "number" &&
        Number.isSafeInteger(d.expira) &&
        d.expira > ahora &&
        d.expira <= ahora + 600 &&

        typeof d.idCliente === "number" &&
        Number.isSafeInteger(d.idCliente) &&
        d.idCliente > 0 &&

        typeof d.nombre === "string" &&
        d.nombre.trim().length > 0 &&
        d.nombre.length <= 200 &&

        typeof d.rastreo === "string" &&

        (
            (
                d.paqueteria === "paquetexpress" &&
                /^\d{12}$/.test(d.rastreo)
            ) ||
            (
                d.paqueteria === "castores" &&
                /^\d{11}$/.test(d.rastreo)
            )
        ) &&

        typeof d.sha256Imagen === "string" &&
        /^[a-f0-9]{64}$/.test(d.sha256Imagen) &&

        typeof d.cantidadBultos === "number" &&
        Number.isSafeInteger(d.cantidadBultos) &&
        d.cantidadBultos > 0 &&
        d.cantidadBultos <= 2147483647 &&

        (
            d.servicio === "domicilio" ||
            d.servicio === "ocurre"
        ) &&

        typeof d.destino === "string" &&
        d.destino.trim().length > 0 &&
        d.destino.length <= 250 &&
        !/[\r\n]/.test(d.destino)
    );
}

export async function verificarReferenciaAutorizacion(
    token: string
) {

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

    if (
        typeof token !== "string" ||
        token.length > 4096 ||
        !/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)
    ) {
        throw new Error("Referencia invalida");
    }

    const [, payload, firma] = token.split(".");

    let datos: unknown;

    try {

        const bytes = Buffer.from(payload, "base64url");

        if (bytes.toString("base64url") !== payload) {
            throw new Error("Codificacion invalida");
        }

        datos = JSON.parse(bytes.toString("utf8"));

    } catch {
        throw new Error("Referencia invalida");
    }

    if (!validarDatos(datos)) {
        throw new Error("Referencia invalida o vencida");
    }

    const cliente =
        await obtenerClienteGuiaVerificado(
            datos.idCliente
        );

    const esperada = createHmac(
        "sha256",
        secreto
    ).update(
        JSON.stringify([
            "vipack-guias-autorizacion:v1",
            payload,
            cliente.telefono
        ])
    ).digest();

    const recibida = Buffer.from(firma, "base64url");

    if (
        recibida.toString("base64url") !== firma ||
        recibida.length !== esperada.length ||
        !timingSafeEqual(recibida, esperada)
    ) {
        throw new Error(
            "Referencia invalida o telefono modificado"
        );
    }

    if (cliente.nombre !== datos.nombre) {
        throw new Error("Nombre registrado modificado");
    }

    if (!validarDatos(datos)) {
        throw new Error("Referencia vencida");
    }

    return {
        datos,
        cliente,
        referenciaVerificada: true as const,
        envioAutorizado: false as const
    };
}