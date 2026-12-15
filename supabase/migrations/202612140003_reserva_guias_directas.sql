BEGIN;

CREATE OR REPLACE FUNCTION public.reservar_notificacion_guia_imagen(
    p_id uuid,
    p_id_cliente bigint,
    p_telefono text,
    p_sha256 text
)
RETURNS SETOF public.notificaciones_guias_imagenes
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
    UPDATE public.notificaciones_guias_imagenes
    SET
        estado = 'procesando',
        intentos = 1,
        fecha_reserva = now(),
        actualizado_en = now()
    WHERE
        id = p_id
        AND id_cliente = p_id_cliente
        AND telefono_destino = p_telefono
        AND sha256_imagen = p_sha256
        AND estado = 'autorizado'
        AND intentos = 0
        AND fecha_autorizacion IS NOT NULL
        AND clave_imagen_temporal IS NOT NULL
        AND referencia_autorizacion IS NOT NULL
        AND nombre_cliente_autorizado IS NOT NULL
        AND fecha_reserva IS NULL
        AND twilio_sid IS NULL
        AND imagen_eliminada_en IS NULL
        AND NOT public.existe_restriccion_whatsapp_guia(
            p_id_cliente,
            p_telefono
        )
    RETURNING *;
$$;

REVOKE ALL ON FUNCTION
public.reservar_notificacion_guia_imagen(
    uuid, bigint, text, text
)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
public.reservar_notificacion_guia_imagen(
    uuid, bigint, text, text
)
TO service_role;

COMMIT;