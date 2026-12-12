BEGIN;

CREATE FUNCTION public.registrar_autorizacion_guia_imagen(
    p_id_cliente bigint,
    p_nombre text,
    p_telefono text,
    p_paqueteria text,
    p_rastreo text,
    p_cantidad integer,
    p_servicio text,
    p_destino text,
    p_sha256 text,
    p_clave_imagen text,
    p_referencia uuid,
    p_expira timestamptz,
    p_origen text,
    p_evidencia text
)
RETURNS TABLE (
    id_notificacion uuid,
    estado_notificacion text
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_id uuid;
    v_fecha_consentimiento timestamptz;
BEGIN

    IF p_referencia IS NULL
        OR p_expira IS NULL
        OR p_expira <= clock_timestamp()
        OR p_expira >
            clock_timestamp() + interval '10 minutes'
    THEN
        RAISE EXCEPTION
            'Referencia invalida o vencida'
            USING ERRCODE = '23514';
    END IF;

    IF p_nombre IS NULL
        OR length(trim(p_nombre)) NOT BETWEEN 1 AND 200
        OR p_origen IS NULL
        OR length(trim(p_origen)) NOT BETWEEN 1 AND 100
        OR p_evidencia IS NULL
        OR length(trim(p_evidencia)) NOT BETWEEN 1 AND 500
        OR p_clave_imagen IS NULL
    THEN
        RAISE EXCEPTION
            'Consentimiento incompleto'
            USING ERRCODE = '23514';
    END IF;

    SELECT c.fecha_autorizacion
    INTO v_fecha_consentimiento
    FROM public.consentimientos_whatsapp_clientes c
    WHERE c.id_cliente = p_id_cliente
      AND c.telefono = p_telefono
      AND c.autorizado = true
      AND c.fecha_autorizacion <= clock_timestamp()
      AND trim(c.origen) = trim(p_origen)
      AND trim(c.evidencia) = trim(p_evidencia)
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Consentimiento vigente no localizado'
            USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.notificaciones_guias_imagenes (
        id_cliente,
        paqueteria,
        rastreo,
        cantidad_bultos,
        servicio,
        destino,
        telefono_destino,
        sha256_imagen
    )
    VALUES (
        p_id_cliente,
        p_paqueteria,
        p_rastreo,
        p_cantidad,
        p_servicio,
        trim(p_destino),
        p_telefono,
        p_sha256
    )
    RETURNING id INTO v_id;

    UPDATE public.notificaciones_guias_imagenes
    SET clave_imagen_temporal = p_clave_imagen
    WHERE id = v_id;

    IF p_expira <= clock_timestamp() THEN
        RAISE EXCEPTION
            'Referencia vencida durante el registro'
            USING ERRCODE = '23514';
    END IF;

    UPDATE public.notificaciones_guias_imagenes
    SET
        estado = 'autorizado',
        referencia_autorizacion = p_referencia,
        nombre_cliente_autorizado = trim(p_nombre),
        fecha_autorizacion = v_fecha_consentimiento,
        origen_autorizacion = trim(p_origen),
        evidencia_autorizacion = trim(p_evidencia)
    WHERE id = v_id
      AND estado = 'pendiente'
      AND intentos = 0;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'No se pudo registrar la autorizacion';
    END IF;

    RETURN QUERY
    SELECT n.id, n.estado
    FROM public.notificaciones_guias_imagenes n
    WHERE n.id = v_id;

END;
$$;

REVOKE ALL ON FUNCTION
public.registrar_autorizacion_guia_imagen(
    bigint, text, text, text, text,
    integer, text, text, text, text,
    uuid, timestamptz, text, text
)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
public.registrar_autorizacion_guia_imagen(
    bigint, text, text, text, text,
    integer, text, text, text, text,
    uuid, timestamptz, text, text
)
TO service_role;

COMMIT;