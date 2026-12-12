import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase-admin";

export async function consultarConsentimientoCliente(
    idCliente: number,
    telefono: string
): Promise<boolean> {

    if (
        !Number.isSafeInteger(idCliente) ||
        idCliente <= 0 ||
        !/^\d{10}$/.test(telefono)
    ) {
        return false;
    }

    const supabase = getSupabaseAdmin();

    const { data, error } = await supabase.rpc(
        "consultar_consentimiento_whatsapp_cliente",
        {
            p_id_cliente: idCliente,
            p_telefono: telefono
        }
    );

    if (error) {
        throw new Error(
            "No se pudo consultar el consentimiento."
        );
    }

    return data === true;
}

export type ConsentimientoCliente = {
    origen: string;
    evidencia: string;
    fecha_autorizacion: string;
};

export async function obtenerConsentimientoCliente(
    idCliente: number,
    telefono: string
): Promise<ConsentimientoCliente | null> {

    if (
        !Number.isSafeInteger(idCliente) ||
        idCliente <= 0 ||
        !/^\d{10}$/.test(telefono)
    ) {
        return null;
    }

    const supabase = getSupabaseAdmin();

    const { data, error } = await supabase.rpc(
        "obtener_consentimiento_whatsapp_cliente",
        {
            p_id_cliente: idCliente,
            p_telefono: telefono
        }
    );

    if (error) {
        throw new Error(
            "No se pudo recuperar el consentimiento."
        );
    }

    if (!Array.isArray(data) || data.length !== 1) {
        return null;
    }

    const registro = data[0];

    if (
        typeof registro.origen !== "string" ||
        !registro.origen.trim() ||
        registro.origen.length > 100 ||
        typeof registro.evidencia !== "string" ||
        !registro.evidencia.trim() ||
        registro.evidencia.length > 500 ||
        typeof registro.fecha_autorizacion !== "string"
    ) {
        return null;
    }

    const fecha = Date.parse(registro.fecha_autorizacion);

    if (!Number.isFinite(fecha) || fecha > Date.now()) {
        return null;
    }

    return {
        origen: registro.origen,
        evidencia: registro.evidencia,
        fecha_autorizacion: registro.fecha_autorizacion
    };
}
