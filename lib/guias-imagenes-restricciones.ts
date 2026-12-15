import { createClient } from "@supabase/supabase-js";

export async function existeRestriccionWhatsAppGuia(
    idCliente: number,
    telefono: string
): Promise<boolean> {

    if (
        !Number.isSafeInteger(idCliente) ||
        idCliente <= 0 ||
        !/^\d{10}$/.test(telefono)
    ) {
        throw new Error("Identidad del destinatario invalida.");
    }

    const supabase = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    const { data, error } = await supabase.rpc(
        "existe_restriccion_whatsapp_guia",
        {
            p_id_cliente: idCliente,
            p_telefono: telefono
        }
    );

    if (error || typeof data !== "boolean") {
        throw new Error(
            "No se pudieron verificar las restricciones de WhatsApp."
        );
    }

    return data;
}