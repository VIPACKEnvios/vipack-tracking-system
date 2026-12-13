BEGIN;

CREATE TABLE IF NOT EXISTS public.consentimientos_whatsapp_clientes (
    id_cliente bigint PRIMARY KEY,
    telefono text NOT NULL CHECK (telefono ~ '^[0-9]{10}$'),
    autorizado boolean NOT NULL DEFAULT false,
    origen text NOT NULL,
    evidencia text NOT NULL,
    fecha_autorizacion timestamptz,
    fecha_actualizacion timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT consentimiento_cliente_valido CHECK (
        NOT autorizado OR (
            fecha_autorizacion IS NOT NULL
            AND length(trim(origen)) > 0
            AND length(trim(evidencia)) > 0
        )
    )
);

ALTER TABLE public.consentimientos_whatsapp_clientes
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.consentimientos_whatsapp_clientes
FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE
ON public.consentimientos_whatsapp_clientes
TO service_role;

CREATE OR REPLACE FUNCTION public.consultar_consentimiento_whatsapp_cliente(
    p_id_cliente bigint,
    p_telefono text
)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.consentimientos_whatsapp_clientes
        WHERE id_cliente = p_id_cliente
          AND telefono = p_telefono
          AND autorizado = true
          AND fecha_autorizacion IS NOT NULL
    );
$function$;

CREATE OR REPLACE FUNCTION public.obtener_consentimiento_whatsapp_cliente(
    p_id_cliente bigint,
    p_telefono text
)
RETURNS TABLE(
    origen text,
    evidencia text,
    fecha_autorizacion timestamptz
)
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
    SELECT c.origen, c.evidencia, c.fecha_autorizacion
    FROM public.consentimientos_whatsapp_clientes c
    WHERE c.id_cliente = p_id_cliente
      AND c.telefono = p_telefono
      AND c.autorizado = true
      AND c.fecha_autorizacion <= now()
      AND length(trim(c.origen)) BETWEEN 1 AND 100
      AND length(trim(c.evidencia)) BETWEEN 1 AND 500;
$function$;

REVOKE ALL ON FUNCTION
public.consultar_consentimiento_whatsapp_cliente(bigint,text)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
public.obtener_consentimiento_whatsapp_cliente(bigint,text)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
public.consultar_consentimiento_whatsapp_cliente(bigint,text)
TO service_role;

GRANT EXECUTE ON FUNCTION
public.obtener_consentimiento_whatsapp_cliente(bigint,text)
TO service_role;

COMMIT;