import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase-admin";

export type ClienteGuiaVerificado = {
    idCliente: number;
    nombre: string;
    telefono: string;
    telefonoParcial: string;
};

export function normalizarTelefonoRegistrado(
    valor: unknown
): string | null {

    if (typeof valor !== "string") {
        return null;
    }

    const texto = valor.trim();

    if (!/^\+?[\d\s().-]+$/.test(texto)) {
        return null;
    }

    let telefono = texto.replace(/\D/g, "");

    if (
        telefono.length === 13 &&
        telefono.startsWith("521")
    ) {
        telefono = telefono.slice(3);

    } else if (
        telefono.length === 12 &&
        telefono.startsWith("52")
    ) {
        telefono = telefono.slice(2);
    }

    return /^\d{10}$/.test(telefono)
        ? telefono
        : null;
}

export async function obtenerClienteGuiaVerificado(
    idCliente: number
): Promise<ClienteGuiaVerificado> {

    if (
        !Number.isSafeInteger(idCliente) ||
        idCliente <= 0
    ) {
        throw new Error("ID de cliente invalido");
    }

    const supabase = getSupabaseAdmin();

    const { data, error } = await supabase
        .from("clientes_inventario")
        .select(
            "id_cliente,nombre,telefono_whatsapp,activo"
        )
        .eq("id_cliente", idCliente)
        .limit(2);

    if (error) {
        throw new Error("Catalogo no disponible");
    }

    if (!data || data.length !== 1) {
        throw new Error(
            "Cliente inexistente o duplicado"
        );
    }

    const registro = data[0];

    if (
        Number(registro.id_cliente) !== idCliente ||
        registro.activo !== true
    ) {
        throw new Error(
            "Cliente no disponible para envios"
        );
    }

    const nombre =
        typeof registro.nombre === "string"
            ? registro.nombre.trim()
            : "";

    const telefono = normalizarTelefonoRegistrado(
        registro.telefono_whatsapp
    );

    if (!nombre || !telefono) {
        throw new Error(
            "Datos registrados incompletos"
        );
    }

    return {
        idCliente,
        nombre,
        telefono,
        telefonoParcial: `******${telefono.slice(-4)}`
    };
}

export async function revalidarTelefonoAutorizado(
    idCliente: number,
    telefonoAutorizado: string
): Promise<ClienteGuiaVerificado> {

    if (!/^\d{10}$/.test(telefonoAutorizado)) {
        throw new Error(
            "Telefono autorizado invalido"
        );
    }

    const cliente =
        await obtenerClienteGuiaVerificado(idCliente);

    if (cliente.telefono !== telefonoAutorizado) {
        throw new Error(
            "El telefono registrado cambio. Envio bloqueado."
        );
    }

    return cliente;
}