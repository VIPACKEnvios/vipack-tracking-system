BEGIN;

CREATE OR REPLACE FUNCTION public.existe_restriccion_whatsapp_guia(
    p_id_cliente bigint,
    p_telefono text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.consentimientos_whatsapp_clientes c
        WHERE (
            c.id_cliente = p_id_cliente
            OR c.telefono = p_telefono
        )
        AND c.autorizado = false
    );
$$;

REVOKE ALL ON FUNCTION
public.existe_restriccion_whatsapp_guia(bigint,text)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
public.existe_restriccion_whatsapp_guia(bigint,text)
TO service_role;

COMMIT;