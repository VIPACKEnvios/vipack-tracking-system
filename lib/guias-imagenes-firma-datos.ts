import "server-only";

import { createHash } from "node:crypto";

const campos = [
    "destinatario",
    "telefono",
    "direccion",
    "colonia",
    "codigoPostal",
    "ciudad",
    "estado"
] as const;

const limites = [200, 30, 300, 150, 10, 150, 100];

export function firmarDatosIdentificacion(
    entrada: unknown
): string {

    if (
        !entrada ||
        typeof entrada !== "object" ||
        Array.isArray(entrada)
    ) {
        throw new Error("Datos de identificacion invalidos");
    }

    const datos = entrada as Record<string, unknown>;

    const valores = campos.map((campo, indice) => {

        const valor = datos[campo] ?? "";

        if (
            typeof valor !== "string" ||
            valor.length > limites[indice]
        ) {
            throw new Error("Campo de identificacion invalido");
        }

        return valor.trim();
    });

    if (!valores[0] && !valores[1]) {
        throw new Error("Identificacion incompleta");
    }

    return createHash("sha256")
        .update(
            JSON.stringify([
                "vipack-datos-identificacion:v1",
                valores
            ])
        )
        .digest("hex");
}