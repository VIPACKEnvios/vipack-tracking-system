import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase-admin";

import {
    normalizarTelefonoRegistrado,
    obtenerClienteGuiaVerificado,
    type ClienteGuiaVerificado
} from "@/lib/guias-imagenes-cliente";

const TAMANO_PAGINA = 500;
const MAXIMO_REGISTROS = 20000;

export async function verificarIdentidadExclusiva(
    idCliente: number
): Promise<ClienteGuiaVerificado> {

    const cliente =
        await obtenerClienteGuiaVerificado(idCliente);

    const supabase = getSupabaseAdmin();

    const ids = new Set<number>();

    let totalEsperado: number | null = null;
    let totalLeido = 0;
    let coincidencias = 0;
    let clienteEncontrado = false;

    for (
        let inicio = 0;
        inicio <= MAXIMO_REGISTROS;
        inicio += TAMANO_PAGINA
    ) {

        const { data, error, count } = await supabase
            .from("clientes_inventario")
            .select(
                "id_cliente,nombre,telefono_whatsapp,activo",
                { count: "exact" }
            )
            .order("id_cliente", { ascending: true })
            .range(
                inicio,
                inicio + TAMANO_PAGINA - 1
            );

        if (
            error ||
            !Array.isArray(data) ||
            count === null ||
            !Number.isSafeInteger(count) ||
            count < 1 ||
            count > MAXIMO_REGISTROS
        ) {
            throw new Error(
                "Catalogo no disponible o incompleto"
            );
        }

        if (totalEsperado === null) {
            totalEsperado = count;
        } else if (totalEsperado !== count) {
            throw new Error(
                "Catalogo modificado durante verificacion"
            );
        }

        for (const fila of data) {

            const id = Number(fila.id_cliente);

            if (
                !Number.isSafeInteger(id) ||
                id <= 0 ||
                ids.has(id)
            ) {
                throw new Error(
                    "Identidad duplicada o invalida"
                );
            }

            ids.add(id);

            const telefono =
                normalizarTelefonoRegistrado(
                    fila.telefono_whatsapp
                );

            if (telefono === cliente.telefono) {
                coincidencias++;
            }

            if (id === idCliente) {

                if (
                    fila.activo !== true ||
                    typeof fila.nombre !== "string" ||
                    fila.nombre.trim() !== cliente.nombre ||
                    telefono !== cliente.telefono
                ) {
                    throw new Error(
                        "Datos del cliente modificados"
                    );
                }

                clienteEncontrado = true;
            }
        }

        totalLeido += data.length;

        if (totalLeido === totalEsperado) {
            break;
        }

        if (
            totalLeido > totalEsperado ||
            data.length !== TAMANO_PAGINA
        ) {
            throw new Error("Catalogo incompleto");
        }
    }

    if (
        totalEsperado === null ||
        totalLeido !== totalEsperado ||
        !clienteEncontrado
    ) {
        throw new Error(
            "Identidad no verificable"
        );
    }

    if (coincidencias !== 1) {
        throw new Error(
            "Telefono compartido. Autorizacion bloqueada."
        );
    }

    const actualizado =
        await obtenerClienteGuiaVerificado(idCliente);

    if (
        actualizado.telefono !== cliente.telefono ||
        actualizado.nombre !== cliente.nombre
    ) {
        throw new Error(
            "Identidad modificada durante verificacion"
        );
    }

    return actualizado;
}